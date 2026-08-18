import { useEffect, useRef, useCallback } from 'react';
import './Countdown.css';

interface CountdownProps {
  duration: number;
  secondsLeft: number;
  isRunning: boolean;
  isMuted: boolean;
  hasFinished: boolean;
  onDurationChange: (value: number) => void;
  onSecondsLeftChange: (value: number | ((prev: number) => number)) => void;
  onRunningChange: (value: boolean) => void;
  onMutedChange: (value: boolean) => void;
  onFinishedChange: (value: boolean) => void;
}

function Countdown({
  duration,
  secondsLeft,
  isRunning,
  isMuted,
  hasFinished,
  onDurationChange,
  onSecondsLeftChange,
  onRunningChange,
  onMutedChange,
  onFinishedChange,
}: CountdownProps) {
  const intervalRef = useRef<number | null>(null);
  const endAtRef = useRef(0); // 倒计时结束时刻（时间戳），用于按真实时间计算剩余秒数
  const audioContextRef = useRef<AudioContext | null>(null);
  const alarmTimeoutsRef = useRef<number[]>([]);

  const formatTime = useCallback((seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return {
      hours: hrs.toString().padStart(2, '0'),
      minutes: mins.toString().padStart(2, '0'),
      seconds: secs.toString().padStart(2, '0')
    };
  }, []);

  const time = formatTime(secondsLeft);

  const clearAlarmTimeouts = () => {
    alarmTimeoutsRef.current.forEach(id => clearTimeout(id));
    alarmTimeoutsRef.current = [];
  };

  const playAlarmSound = useCallback(() => {
    if (isMuted) return;
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }

      const audioContext = audioContextRef.current;

      if (audioContext.state === 'suspended') {
        audioContext.resume();
      }

      // 播放2次柔和的铃铛声（钟声余韵，自然衰减）
      const chimeCount = 2;
      const chimeInterval = 1.2;

      for (let i = 0; i < chimeCount; i++) {
        const startTime = audioContext.currentTime + i * chimeInterval;

        // 铃铛音色：基频 + 非整数泛音（谐波叠加模拟钟声）
        const harmonics = [
          { ratio: 1.0, gain: 0.4 },   // 基频 660Hz (E5)
          { ratio: 2.0, gain: 0.15 },  // 八度泛音
          { ratio: 2.74, gain: 0.1 },  // 钟声特征泛音（小三度偏高）
          { ratio: 4.2, gain: 0.05 }   // 高频泛音
        ];

        harmonics.forEach(({ ratio, gain }) => {
          const oscillator = audioContext.createOscillator();
          const gainNode = audioContext.createGain();

          oscillator.connect(gainNode);
          gainNode.connect(audioContext.destination);

          oscillator.type = 'sine';
          oscillator.frequency.setValueAtTime(660 * ratio, startTime);

          gainNode.gain.setValueAtTime(0, startTime);
          gainNode.gain.linearRampToValueAtTime(gain, startTime + 0.02);
          gainNode.gain.exponentialRampToValueAtTime(0.001, startTime + 1.8);

          oscillator.start(startTime);
          oscillator.stop(startTime + 1.9);
        });
      }
    } catch (error) {
      console.warn('无法播放提醒音效:', error);
    }
  }, [isMuted]);

  useEffect(() => {
    if (isRunning && secondsLeft > 0) {
      // 首次启动时基于当前剩余秒数计算结束时刻；暂停/恢复后重新计算
      if (endAtRef.current === 0) {
        endAtRef.current = Date.now() + secondsLeft * 1000;
      }

      // 按真实时间计算剩余秒数：即使定时器被延迟（如系统休眠），显示也始终与真实时间一致
      intervalRef.current = window.setInterval(() => {
        const remaining = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
        if (remaining <= 0) {
          endAtRef.current = 0;
          onSecondsLeftChange(0);
          onRunningChange(false);
          onFinishedChange(true);
          return;
        }
        onSecondsLeftChange(remaining);
      }, 500);
    } else {
      // 暂停/重置时清除结束时刻，下次启动重新计算
      endAtRef.current = 0;
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [isRunning, secondsLeft, onSecondsLeftChange, onRunningChange, onFinishedChange]);

  // 倒计时结束时触发声音提醒
  useEffect(() => {
    if (hasFinished) {
      playAlarmSound();
      // 重复播放2次警报（间隔2秒）
      const repeatCount = 3;
      for (let i = 1; i < repeatCount; i++) {
        const timeoutId = window.setTimeout(() => {
          playAlarmSound();
        }, i * 2000);
        alarmTimeoutsRef.current.push(timeoutId);
      }
    }
    return () => {
      clearAlarmTimeouts();
    };
  }, [hasFinished, playAlarmSound]);

  // 组件卸载时清理
  useEffect(() => {
    return () => {
      clearAlarmTimeouts();
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newDuration = parseInt(e.target.value);
    onDurationChange(newDuration);
    if (!isRunning) {
      onSecondsLeftChange(newDuration * 60);
      onFinishedChange(false);
    }
  };

  const startCountdown = () => {
    if (!isRunning && secondsLeft > 0) {
      clearAlarmTimeouts();
      onFinishedChange(false);
      onRunningChange(true);
    }
  };

  const resetCountdown = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
    clearAlarmTimeouts();
    onRunningChange(false);
    onFinishedChange(false);
    onSecondsLeftChange(duration * 60);
  };

  const toggleMute = () => {
    if (isMuted) {
      onMutedChange(false);
    } else {
      // 静音时清除正在播放的警报
      clearAlarmTimeouts();
      onMutedChange(true);
    }
  };

  const getTimerColor = () => {
    const totalSeconds = duration * 60;
    const percentage = (secondsLeft / totalSeconds) * 100;
    if (percentage > 50) return '#48bb78';
    if (percentage > 20) return '#ed8936';
    return '#f5576c';
  };

  return (
    <div className="countdown-container">
      <div className="countdown-header">
        <h2>⏱️ 倒计时</h2>
        <p className="countdown-subtitle">设置倒计时时长并开始计时</p>
      </div>

      <div className="countdown-content">
        <div className="timer-display">
          <div className="time-block">
            <span className="time-value" style={{ color: getTimerColor() }}>{time.hours}</span>
            <span className="time-label">时</span>
          </div>
          <span className="time-separator">:</span>
          <div className="time-block">
            <span className="time-value" style={{ color: getTimerColor() }}>{time.minutes}</span>
            <span className="time-label">分</span>
          </div>
          <span className="time-separator">:</span>
          <div className="time-block">
            <span className="time-value" style={{ color: getTimerColor() }}>{time.seconds}</span>
            <span className="time-label">秒</span>
          </div>
        </div>

        {hasFinished && (
          <div className="countdown-complete">
            🎉 时间到！
          </div>
        )}

        <div className="slider-section">
          <div className="slider-label">
            <span>倒计时时长：</span>
            <span className="duration-value">{duration} 分钟</span>
          </div>
          <input
            type="range"
            min="1"
            max="60"
            value={duration}
            onChange={handleSliderChange}
            className="duration-slider"
            disabled={isRunning}
          />
          <div className="slider-range">
            <span>1 分钟</span>
            <span>60 分钟</span>
          </div>
        </div>

        <div className="countdown-controls">
          <button
            className={`control-btn start-btn ${isRunning ? 'running' : ''}`}
            onClick={startCountdown}
            disabled={isRunning || secondsLeft === 0}
          >
            {isRunning ? '⏳ 倒计时中' : '▶ 开始'}
          </button>
          <button
            className="control-btn reset-btn"
            onClick={resetCountdown}
            disabled={secondsLeft === duration * 60 && !isRunning}
          >
            🔄 重置
          </button>
          <button
            className={`control-btn mute-btn ${isMuted ? 'muted' : ''}`}
            onClick={toggleMute}
            title={isMuted ? '声音提醒已关闭' : '声音提醒已开启'}
          >
            {isMuted ? '🔇 静音' : '🔊 提醒'}
          </button>
        </div>

        <div className="progress-bar-container">
          <div 
            className="progress-bar"
            style={{ 
              width: `${(secondsLeft / (duration * 60)) * 100}%`,
              backgroundColor: getTimerColor()
            }}
          />
        </div>
      </div>
    </div>
  );
}

export default Countdown;
