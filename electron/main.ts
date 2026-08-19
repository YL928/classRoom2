import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'path';
import fs from 'fs';
import * as auth from './auth';

const CHILD_WIDTH = 300;
const CHILD_HEIGHT = 200;

let mainWin: BrowserWindow | null = null;
let childWin: BrowserWindow | null = null;
let lastCountdownState: unknown = null;
let lastChildOpacity = 0.92;

// 日志输出：终端使用 ASCII 避免 Windows 控制台编码乱码，同时写入 UTF-8 日志文件
let logFilePath: string | null = null;

function logTopmost(line: string) {
  const entry = `[${new Date().toLocaleTimeString()}] ${line}`;
  console.log(entry);
  if (logFilePath) {
    try {
      fs.appendFileSync(logFilePath, entry + '\n', 'utf8');
    } catch {
      // 忽略日志写入失败
    }
  }
}

// Windows 硬置顶：直接调用 user32.SetWindowPos(HWND_TOPMOST)，绕过 Electron
// setAlwaysOnTop 在透明无边框窗口上的失效问题。koffi 基于 N-API，Electron 下无需编译。
type ForceTopmostFn = (hwnd: Buffer, show: boolean) => boolean;

function initForceTopmost(): ForceTopmostFn | null {
  if (process.platform !== 'win32') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    // BOOL SetWindowPos(HWND hWnd, HWND hWndInsertAfter, int X, int Y, int cx, int cy, UINT uFlags)
    const setWindowPos = user32.func('SetWindowPos', 'bool', [
      'int64',
      'int64',
      'int32',
      'int32',
      'int32',
      'int32',
      'uint32'
    ]);
    const HWND_TOPMOST = -1n;
    const SWP_NOSIZE = 0x0001;
    const SWP_NOMOVE = 0x0002;
    const SWP_NOACTIVATE = 0x0010;
    const SWP_SHOWWINDOW = 0x0040;
    const flagsBase = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE;
    return (hwnd: Buffer, show: boolean) => {
      const handle = hwnd.readBigInt64LE();
      // SWP_SHOWWINDOW 仅在窗口被隐藏后恢复时加上，避免重复调用触发透明窗口强制重绘（闪烁）
      const flags = flagsBase | (show ? SWP_SHOWWINDOW : 0);
      return setWindowPos(handle, HWND_TOPMOST, 0, 0, 0, 0, flags);
    };
  } catch (error) {
    console.error('[force-topmost] koffi 加载失败，回退到 setAlwaysOnTop:', error);
    return null;
  }
}

const forceTopmost = initForceTopmost();

function loadAppPage(win: BrowserWindow, query: Record<string, string> = {}) {
  if (process.env.NODE_ENV === 'development') {
    const url = new URL('http://localhost:5173/');
    Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, value));
    win.loadURL(url.toString());
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'), { query });
  }
}

function createChildWindow() {
  if (childWin && !childWin.isDestroyed()) {
    childWin.focus();
    return;
  }

  try {
    // getDisplayNearestPoint 需要 {x, y} 对象，getPosition() 返回数组，必须转换
    const [px, py] = mainWin
      ? mainWin.getPosition()
      : [screen.getCursorScreenPoint().x, screen.getCursorScreenPoint().y];
    const display = screen.getDisplayNearestPoint({ x: px, y: py });
    const workArea = display.workArea;

    childWin = new BrowserWindow({
      width: CHILD_WIDTH,
      height: CHILD_HEIGHT,
      transparent: true,
      frame: false,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      show: false,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
        webSecurity: false,
        allowRunningInsecureContent: true,
        // 演示 PPT 时主窗口被全屏遮挡，禁用后台节流保证倒计时定时器正常跳动
        backgroundThrottling: false
      }
    });

    // 全屏范围自由浮动：置顶于所有窗口之上；仅 macOS 支持屏幕保护层级与跨工作区
    childWin.setAlwaysOnTop(true);
    if (process.platform === 'darwin') {
      childWin.setAlwaysOnTop(true, 'screen-saver');
      childWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    childWin.setOpacity(lastChildOpacity);

    // Windows/Linux 下窗口失焦后可能被其他应用覆盖。
    // Windows 使用原生 SetWindowPos(HWND_TOPMOST) 硬置顶；其他平台回退到 moveTop + setAlwaysOnTop。
    const keepOnTop = () => {
      if (childWin && !childWin.isDestroyed()) {
        // 被其他程序（如 PPT 全屏播放）隐藏/最小化后，先恢复显示再置顶
        const wasHidden = !childWin.isVisible();
        if (childWin.isMinimized()) childWin.restore();
        if (wasHidden) childWin.show();
        let native = false;
        if (forceTopmost) {
          try {
            native = forceTopmost(childWin.getNativeWindowHandle(), wasHidden);
          } catch (error) {
            console.error('[force-topmost] SetWindowPos 调用失败:', error);
          }
        }
        // 原生调用成功即生效，不再叠加 moveTop/setAlwaysOnTop，避免互相干扰
        if (!native) {
          childWin.moveTop();
          childWin.setAlwaysOnTop(true);
        }
        logTopmost(
          `child-window-topmost native=${native ? 'ok' : 'no'} visible=${childWin.isVisible()} alwaysOnTop=${childWin.isAlwaysOnTop()}`
        );
      }
    };
    // 置顶重断言策略：失焦/聚焦时立即抬升（事件驱动），配合 5s 低频兜底。
    // 避免高频 SetWindowPos：Win7 下与 PowerPoint 全屏播放等置顶窗口互相争抢，
    // 每次调用都会触发窗口重绘/合成，表现为子窗口（或覆盖区域）持续闪烁。
    childWin.on('blur', keepOnTop);
    childWin.on('focus', keepOnTop);
    const topmostTimer = setInterval(keepOnTop, 5000);

    // 初始位置：靠近母窗口所在显示器，避免脱离可视范围
    const x = Math.round(workArea.x + workArea.width - CHILD_WIDTH - 24);
    const y = Math.round(workArea.y + 24);
    childWin.setPosition(Math.max(workArea.x, x), Math.max(workArea.y, y));

    // 部分 Windows 环境下透明窗口 ready-to-show 不触发，增加兜底显示
    const showFallback = setTimeout(() => {
      if (childWin && !childWin.isDestroyed()) {
        childWin.show();
      }
    }, 800);

    childWin.once('ready-to-show', () => {
      childWin?.show();
      keepOnTop();
    });
    childWin.on('closed', () => {
      clearInterval(topmostTimer);
      clearTimeout(showFallback);
      childWin = null;
    });

    loadAppPage(childWin, { child: '1' });

    // 渲染进程异常退出时（Win7 下透明窗口 + GPU 问题可能导致），自动重载页面恢复显示
    childWin.webContents.on('render-process-gone', (_event, details) => {
      console.error('[child-window] 渲染进程异常退出:', details.reason);
      if (childWin && !childWin.isDestroyed()) {
        loadAppPage(childWin, { child: '1' });
        keepOnTop();
      }
    });
  } catch (error) {
    console.error('创建独立子窗口失败:', error);
  }
}

app.whenReady().then(() => {
  // 日志文件写入用户数据目录（UTF-8），终端乱码时可查看此文件
  logFilePath = path.join(app.getPath('userData'), 'child-window.log');

  // 认证 IPC：渲染进程通过 invoke 调用
  ipcMain.handle('auth:get-status', () => auth.getAuthStatus());
  ipcMain.handle('auth:activate', (_event, key: string) => auth.activate(String(key ?? '')));
  ipcMain.handle('auth:check', () => auth.checkAuth());

  mainWin = new BrowserWindow({
    width: 1000,
    height: 750,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false,
      allowRunningInsecureContent: true,
      // 演示 PPT 时主窗口被全屏遮挡，禁用后台节流保证倒计时定时器正常跳动
      backgroundThrottling: false
    }
  });

  loadAppPage(mainWin);

  mainWin.on('closed', () => {
    if (childWin && !childWin.isDestroyed()) {
      childWin.close();
    }
    mainWin = null;
  });
});

// ---------- 子窗口与母窗口之间的 IPC 通信 ----------

ipcMain.on('create-child-window', () => {
  createChildWindow();
});

ipcMain.on('close-child-window', () => {
  if (childWin && !childWin.isDestroyed()) {
    childWin.close();
  }
});

ipcMain.on('set-child-opacity', (_event, opacity: number) => {
  const value = Math.max(0.15, Math.min(1, Number(opacity) || 1));
  lastChildOpacity = value;
  if (childWin && !childWin.isDestroyed()) {
    childWin.setOpacity(value);
  }
});

// 母窗口 → 子窗口：同步倒计时状态
ipcMain.on('sync-countdown-to-child', (_event, state: unknown) => {
  lastCountdownState = state;
  if (childWin && !childWin.isDestroyed()) {
    childWin.webContents.send('countdown-state', state);
  }
});

// 子窗口加载完成，母窗口回传最近一次状态
ipcMain.on('child-window-ready', () => {
  if (childWin && !childWin.isDestroyed() && lastCountdownState !== null) {
    childWin.webContents.send('countdown-state', lastCountdownState);
  }
});

// 子窗口 → 母窗口：控制指令（开始/暂停、重置、静音）
ipcMain.on('child-control', (_event, action: unknown) => {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('parent-control', action);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
