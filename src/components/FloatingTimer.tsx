import { useState, useRef, useEffect, useCallback } from 'react';
import './FloatingTimer.css';

interface FloatingTimerProps {
  secondsLeft: number;
  isRunning: boolean;
  isMuted: boolean;
  duration: number;
  hasFinished: boolean;
  onRunningChange: (value: boolean) => void;
  onMutedChange: (value: boolean) => void;
  onFinishedChange: (value: boolean) => void;
  onSecondsLeftChange: (value: number | ((prev: number) => number)) => void;
}

const WINDOW_WIDTH = 280;
const WINDOW_HEIGHT = 300;
const BUTTON_HEIGHT = 56;

function FloatingTimer({
  secondsLeft,
  isRunning,
  isMuted,
  duration,
  hasFinished,
  onRunningChange,
  onMutedChange,
  onFinishedChange,
  onSecondsLeftChange,
}: FloatingTimerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const windowRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; left: number; top: number } | null>(null);

  const formatTime = useCallback((seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }, []);

  const getTimerColor = useCallback(() => {
    const totalSeconds = duration * 60;
    const percentage = (secondsLeft / totalSeconds) * 100;
    if (percentage > 50) return '#48bb78';
    if (percentage > 20) return '#ed8936';
    return '#f5576c';
  }, [duration, secondsLeft]);

  // 将窗口限制在可视区域内，保证任何屏幕尺寸下都可操作
  const clampPosition = useCallback((left: number, top: number) => {
    const w = windowRef.current?.offsetWidth ?? WINDOW_WIDTH;
    const h = windowRef.current?.offsetHeight ?? WINDOW_HEIGHT;
    return {
      left: Math.max(8, Math.min(left, Math.max(8, window.innerWidth - w - 8))),
      top: Math.max(8, Math.min(top, Math.max(8, window.innerHeight - h - 8))),
    };
  }, []);

  const toggleWindow = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    // 默认出现在右下角悬浮按钮上方
    setPosition(clampPosition(
      window.innerWidth - WINDOW_WIDTH - 16,
      window.innerHeight - WINDOW_HEIGHT - BUTTON_HEIGHT - 32
    ));
    setIsMinimized(false);
    setIsOpen(true);
  };

  const handleDragMove = (e: MouseEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    setPosition(clampPosition(
      drag.left + e.clientX - drag.startX,
      drag.top + e.clientY - drag.startY
    ));
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    document.removeEventListener('mousemove', handleDragMove);
    document.removeEventListener('mouseup', handleDragEnd);
  };

  const handleDragStart = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      left: position.left,
      top: position.top,
    };
    document.addEventListener('mousemove', handleDragMove);
    document.addEventListener('mouseup', handleDragEnd);
  };

  // 窗口打开期间监听窗口尺寸变化，自动校正位置防止移出屏幕
  useEffect(() => {
    if (!isOpen) return;
    const onResize = () => {
      setPosition(prev => clampPosition(prev.left, prev.top));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isOpen, clampPosition]);

  const toggleRunning = () => {
    if (isRunning) {
      onRunningChange(false);
    } else if (secondsLeft > 0) {
      onFinishedChange(false);
      onRunningChange(true);
    }
  };

  const handleReset = () => {
    onRunningChange(false);
    onFinishedChange(false);
    onSecondsLeftChange(duration * 60);
  };

  const handleMute = () => {
    onMutedChange(!isMuted);
  };

  const progress = Math.max(0, Math.min(100, (secondsLeft / (duration * 60)) * 100));

  return (
    <>
      <button
        className={`float-toggle-btn ${isOpen ? 'active' : ''}`}
        onClick={toggleWindow}
        title={isOpen ? '关闭倒计时浮窗' : '打开倒计时浮窗'}
        aria-label="倒计时浮窗开关"
      >
        {isOpen ? '✕' : '⏱️'}
      </button>

      {isOpen && (
        <div
          ref={windowRef}
          className={`float-window ${isMinimized ? 'minimized' : ''}`}
          style={{ left: position.left, top: position.top }}
        >
          <div className="float-window-header" onMouseDown={handleDragStart}>
            <span className="float-window-title">⏱️ 倒计时浮窗</span>
            <div className="float-window-controls">
              <button
                className="float-window-btn minimize"
                onClick={() => setIsMinimized(!isMinimized)}
                title={isMinimized ? '展开' : '最小化'}
              >
                {isMinimized ? '▢' : '—'}
              </button>
              <button
                className="float-window-btn close"
                onClick={() => setIsOpen(false)}
                title="关闭"
              >
                ✕
              </button>
            </div>
          </div>

          {!isMinimized && (
            <div className="float-window-body">
              <div className="float-time" style={{ color: getTimerColor() }}>
                {formatTime(secondsLeft)}
              </div>
              <div className="float-progress">
                <div
                  className="float-progress-bar"
                  style={{ width: `${progress}%`, backgroundColor: getTimerColor() }}
                />
              </div>
              {hasFinished && (
                <div className="float-finished">🎉 时间到！</div>
              )}
              <div className="float-controls">
                <button
                  className={`float-ctrl-btn start ${isRunning ? 'running' : ''}`}
                  onClick={toggleRunning}
                  disabled={!isRunning && secondsLeft === 0}
                >
                  {isRunning ? '⏸ 暂停' : '▶ 开始'}
                </button>
                <button
                  className="float-ctrl-btn reset"
                  onClick={handleReset}
                  disabled={!isRunning && secondsLeft === duration * 60}
                  title="重置"
                >
                  🔄
                </button>
                <button
                  className={`float-ctrl-btn mute ${isMuted ? 'muted' : ''}`}
                  onClick={handleMute}
                  title={isMuted ? '声音提醒已关闭' : '声音提醒已开启'}
                >
                  {isMuted ? '🔇' : '🔊'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default FloatingTimer;
