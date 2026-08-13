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
