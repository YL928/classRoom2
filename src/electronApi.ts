// 渲染进程与主进程的 IPC 通信桥（兼容非 Electron 环境，如纯浏览器预览）

export interface CountdownState {
  duration: number;
  secondsLeft: number;
  isRunning: boolean;
  isMuted: boolean;
  hasFinished: boolean;
}

export type ChildControlAction =
  | { type: 'toggle-running' }
  | { type: 'reset' }
  | { type: 'toggle-mute' };

interface IpcRendererLike {
  send: (channel: string, ...args: unknown[]) => void;
  on: (channel: string, listener: (...args: unknown[]) => void) => void;
  invoke?: (channel: string, ...args: unknown[]) => Promise<unknown>;
}

function getIpcRenderer(): IpcRendererLike | null {
  try {
    const win = window as unknown as { require?: (module: string) => { ipcRenderer?: IpcRendererLike } };
    if (win.require) {
      return win.require('electron').ipcRenderer ?? null;
    }
  } catch {
    // 非 Electron 环境
  }
  return null;
}

const ipc = getIpcRenderer();
export const isElectron = ipc !== null;

export function createChildWindow() {
  ipc?.send('create-child-window');
}

export function closeChildWindow() {
  ipc?.send('close-child-window');
}

export function setChildOpacity(opacity: number) {
  ipc?.send('set-child-opacity', opacity);
}

export function syncCountdownToChild(state: CountdownState) {
  ipc?.send('sync-countdown-to-child', state);
}

export function notifyChildReady() {
  ipc?.send('child-window-ready');
}

export function sendChildControl(action: ChildControlAction) {
  ipc?.send('child-control', action);
}

export function onCountdownState(callback: (state: CountdownState) => void) {
  ipc?.on('countdown-state', (_event, state) => callback(state as CountdownState));
}

export function onParentControl(callback: (action: ChildControlAction) => void) {
  ipc?.on('parent-control', (_event, action) => callback(action as ChildControlAction));
}

// ---------- 远程认证 ----------

export interface AuthStatus {
  activated: boolean;
  fingerprint?: string;
  activatedAt?: number;
  expiresAt?: number;
  lastVerifiedAt?: number;
}

export interface AuthResult {
  ok: boolean;
  code: string;
  message: string;
}

function invoke<T>(channel: string, ...args: unknown[]): Promise<T | undefined> {
  if (!ipc?.invoke) return Promise.resolve(undefined);
  return ipc.invoke(channel, ...args) as Promise<T>;
}

/** 获取当前认证状态（仅 Electron 环境可用） */
export function getAuthStatus(): Promise<AuthStatus | undefined> {
  return invoke<AuthStatus>('auth:get-status');
}

/** 用认证号激活本机 */
export function activateLicense(key: string): Promise<AuthResult | undefined> {
  return invoke<AuthResult>('auth:activate', key);
}

/** 启动认证检查（含定期联网校验与离线宽限） */
export function checkAuth(): Promise<AuthResult | undefined> {
  return invoke<AuthResult>('auth:check');
}
