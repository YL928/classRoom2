import { useEffect, useState } from 'react';
import {
  CountdownState,
  onCountdownState,
  notifyChildReady,
  closeChildWindow
} from '../electronApi';
import './ChildWindow.css';

function formatTime(seconds: number) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

const DEFAULT_STATE: CountdownState = {
  duration: 5,
  secondsLeft: 5 * 60,
  isRunning: false,
  isMuted: false,
  hasFinished: false
};

function ChildWindow() {
  const [state, setState] = useState<CountdownState>(DEFAULT_STATE);

  // 通知母窗口子窗口已就绪，并订阅母窗口同步过来的倒计时状态
  useEffect(() => {
    notifyChildReady();
    onCountdownState(setState);
  }, []);

  const totalSeconds = state.duration * 60;
  const percentage = (state.secondsLeft / totalSeconds) * 100;
  const color = percentage > 50 ? '#48bb78' : percentage > 20 ? '#ed8936' : '#f5576c';

  return (
    <div className="child-window">
      <div className="child-header">
        <span className="child-title">⏱️ 倒计时</span>
        <button className="child-close" onClick={closeChildWindow} title="关闭子窗口">
          ✕
        </button>
      </div>

      <div className="child-body">
        <div className="child-time" style={{ color }}>
          {formatTime(state.secondsLeft)}
        </div>
      </div>
    </div>
  );
}

export default ChildWindow;
