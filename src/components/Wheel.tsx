import { useState, useRef, useEffect, useCallback } from 'react';
import './Wheel.css';

interface WheelProps {
  options: string[];
  isRepeat: boolean;
  setOptions: React.Dispatch<React.SetStateAction<string[]>>;
  setIsRepeat: (value: boolean) => void;
}

function Wheel({ options, setOptions, isRepeat, setIsRepeat }: WheelProps) {
  const [isSpinning, setIsSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationRef = useRef<number | null>(null);

  const colors = [
    '#667eea', '#764ba2', '#f093fb', '#f5576c',
    '#4facfe', '#00f2fe', '#43e97b', '#38f9d7',
    '#ff9a9e', '#fecfef', '#a18cd1', '#fbc2eb'
  ];

  const drawWheel = useCallback((currentRotation: number) => {
    const canvas = canvasRef.current;
    if (!canvas || options.length === 0) return;

    const ctx = canvas.getContext('2d');
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const radius = Math.min(centerX, centerY) - 15;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const segmentAngle = (2 * Math.PI) / options.length;
    const rotationRad = (currentRotation * Math.PI) / 180;
    const topOffset = Math.PI * 1.5;

    options.forEach((option, index) => {
      const startAngle = rotationRad + topOffset + index * segmentAngle;
      const endAngle = startAngle + segmentAngle;
      const midAngle = startAngle + segmentAngle / 2;

      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.arc(centerX, centerY, radius, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = colors[index % colors.length];
      ctx.fill();

      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2;
      ctx.stroke();

      const textRadius = radius * 0.65;
      const textX = centerX + Math.cos(midAngle) * textRadius;
      const textY = centerY + Math.sin(midAngle) * textRadius;

      ctx.save();
      ctx.translate(textX, textY);
      ctx.rotate(midAngle + Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'white';
      ctx.font = 'bold 14px Microsoft YaHei';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 2;

      let text = option;
      const maxWidth = radius * 0.4;
      if (ctx.measureText(text).width > maxWidth) {
        while (ctx.measureText(text + '..').width > maxWidth && text.length > 0) {
          text = text.slice(0, -1);
        }
        text += '..';
      }
      ctx.fillText(text, 0, 0);
      ctx.restore();
    });

    ctx.beginPath();
    ctx.arc(centerX, centerY, 25, 0, 2 * Math.PI);
    ctx.fillStyle = '#667eea';
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(centerX, centerY, 8, 0, 2 * Math.PI);
    ctx.fillStyle = 'white';
    ctx.fill();
  }, [options, colors]);

  useEffect(() => {
    drawWheel(rotation);
  }, [rotation, drawWheel]);

  useEffect(() => {
    const handleResize = () => {
      drawWheel(rotation);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [rotation, drawWheel]);

  const playSuccessSound = () => {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      
      const audioContext = audioContextRef.current;
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);
      
      oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
      oscillator.frequency.setValueAtTime(1100, audioContext.currentTime + 0.1);
      oscillator.frequency.setValueAtTime(1320, audioContext.currentTime + 0.2);
      
      gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.5);
      
      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + 0.5);
    } catch (error) {
      console.warn('无法播放音效:', error);
    }
  };

  const getRandomIndex = () => {
    const array = new Uint32Array(1);
    crypto.getRandomValues(array);
    return array[0] % options.length;
  };

  const spin = () => {
    if (options.length === 0 || isSpinning) return;

    setIsSpinning(true);
    setResult(null);

    const targetIndex = getRandomIndex();
    const segmentAngle = 360 / options.length;
    
    const targetCenter = targetIndex * segmentAngle + segmentAngle / 2;
    const randomOffset = (Math.random() - 0.5) * segmentAngle * 0.6;
    const finalAngle = 360 - (targetCenter + randomOffset);
    
    const minSpins = 5;
    const maxSpins = 10;
    const totalSpins = minSpins + Math.random() * (maxSpins - minSpins);
    const finalRotation = rotation + totalSpins * 360 + finalAngle;

    const duration = 4000 + Math.random() * 2000;
    const startTime = Date.now();
    const startRotation = rotation;
    const diffRotation = finalRotation - startRotation;

    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      const easeOut = 1 - Math.pow(1 - progress, 3);
      const currentRotation = startRotation + diffRotation * easeOut;
      
      setRotation(currentRotation);

      if (progress < 1) {
        animationRef.current = requestAnimationFrame(animate);
      } else {
        setIsSpinning(false);
        
        const segmentAngle = 360 / options.length;
        const topOffset = 0;
        
        const normalizedRotation = ((currentRotation % 360) + 360) % 360;
        const pointerAngle = (topOffset - normalizedRotation + 360) % 360;
        
        const finalIndex = Math.floor(pointerAngle / segmentAngle) % options.length;
        
        const winner = options[finalIndex];
        setResult(winner);
        playSuccessSound();

        if (!isRepeat && finalIndex < options.length) {
          setOptions(options.filter((_, index) => index !== finalIndex));
        }
      }
    };

    animate();
  };

  useEffect(() => {
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, []);

  const [inputValue, setInputValue] = useState('');

  const handleAddOption = () => {
    const trimmed = inputValue.trim();
    if (trimmed && !options.includes(trimmed)) {
      setOptions([...options, trimmed]);
      setInputValue('');
      setResult(null);
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    file.text().then((content: string) => {
      const lines = content.split('\n').filter(line => line.trim());
      const uniqueLines = [...new Set(lines.map(line => line.trim()))];
      const newLines = uniqueLines.filter(line => !options.includes(line));
      setOptions([...options, ...newLines]);
      setResult(null);
    });

    e.target.value = '';
  };

  return (
    <div className="wheel-container">
      <div className="wheel-header">
        <h2>🎰 大转盘</h2>
        <p className="wheel-subtitle">使用加密随机数生成真正的随机结果</p>
      </div>

      <div className="wheel-content">
        <div className="wheel-section">
          <div className="wheel-wrapper">
            <div className="pointer"></div>
            <canvas
              ref={canvasRef}
              width={500}
              height={500}
              className="wheel-canvas"
            />
          </div>

          {result && !isSpinning && (
            <div className="wheel-result">
              <div className="result-badge">🎉 中奖</div>
              <div className="result-text">{result}</div>
            </div>
          )}
        </div>

        <div className="wheel-controls">
          <button
            className="spin-button"
            onClick={spin}
            disabled={options.length === 0 || isSpinning}
          >
            {isSpinning ? '🎡 转动中...' : '🎲 开始抽奖'}
          </button>

          <button
            className={`repeat-toggle-btn ${!isRepeat ? 'active' : ''}`}
            onClick={() => setIsRepeat(!isRepeat)}
            disabled={isSpinning}
          >
            {isRepeat ? '🔄 允许重复抽选' : '🚫 不重复抽选'}
          </button>

          {!isRepeat && (
            <p className="repeat-hint">抽中后将从列表中移除</p>
          )}
        </div>

        <div className="wheel-import">
          <div className="input-group">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="输入抽奖项..."
              onKeyPress={(e) => e.key === 'Enter' && handleAddOption()}
              className="wheel-input"
            />
            <button onClick={handleAddOption} className="add-option-btn">
              添加
            </button>
          </div>
          <label htmlFor="wheel-txt-input" className="import-label">
            📄 导入 TXT 文件
          </label>
          <input
            id="wheel-txt-input"
            type="file"
            accept=".txt,text/plain"
            onChange={handleFileImport}
            className="file-input"
          />
          {options.length > 0 && (
            <button 
              onClick={() => {
                if (confirm('确定要清空所有选项吗？')) {
                  setOptions([]);
                }
              }}
              className="clear-btn"
            >
              🗑️ 清空列表
            </button>
          )}
        </div>

        {options.length > 0 && (
          <div className="wheel-options">
            <h3>当前选项 ({options.length})</h3>
            <div className="options-grid">
              {options.map((option, index) => (
                <div key={index} className="option-item" style={{ backgroundColor: colors[index % colors.length] }}>
                  {option}
                </div>
              ))}
            </div>
          </div>
        )}

        {options.length === 0 && (
          <p className="empty-hint">请导入 TXT 文件添加抽奖选项</p>
        )}
      </div>
    </div>
  );
}

export default Wheel;