import { useState, useEffect, useRef } from 'react';
import { Item } from '../App';

interface PickerProps {
  items: Item[];
  result: Item | null;
  setResult: (item: Item) => void;
  isRepeat: boolean;
  setIsRepeat: (value: boolean) => void;
}

function Picker({ items, result, setResult, isRepeat, setIsRepeat }: PickerProps) {
  const [isSpinning, setIsSpinning] = useState(false);
  const [displayItem, setDisplayItem] = useState<Item | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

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

  const doPick = () => {
    if (items.length === 0 || isSpinning) return;

    setIsSpinning(true);
    
    let count = 0;
    const maxCount = 10;
    const intervalTime = 50;
    
    const interval = setInterval(() => {
      const randomIndex = Math.floor(Math.random() * items.length);
      setDisplayItem(items[randomIndex]);
      count++;

      if (count >= maxCount) {
        clearInterval(interval);
        const array = new Uint32Array(1);
        crypto.getRandomValues(array);
        const finalIndex = array[0] % items.length;
        const selected = items[finalIndex];
        setDisplayItem(selected);
        setResult(selected);
        setIsSpinning(false);
        playSuccessSound();
      }
    }, intervalTime);
  };

  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isSpinning && items.length > 0) {
        e.preventDefault();
        doPick();
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [items, isSpinning]);

  return (
    <div className="picker">
      <h2>抽取</h2>
      
      <div className="result-display">
        {displayItem ? (
          displayItem.type === 'text' ? (
            <span className={isSpinning ? 'spinning' : ''}>
              {displayItem.content}
            </span>
          ) : (
            <img 
              src={displayItem.content} 
              alt="result"
              className={isSpinning ? 'spinning' : ''}
            />
          )
        ) : (
          <span className="placeholder">点击按钮或按空格键开始抽取</span>
        )}
      </div>

      <button
        className="pick-button"
        onClick={doPick}
        disabled={items.length === 0 || isSpinning}
      >
        {isSpinning ? '抽取中...' : '🎲 开始抽取'}
      </button>

      {result && !isSpinning && (
        <div className="result-info">
          <p>抽取结果已产生！</p>
          <button onClick={() => setResult(null as any)}>清除结果</button>
        </div>
      )}

      <div className="repeat-option">
        <label>
          <input
            type="checkbox"
            checked={isRepeat}
            onChange={(e) => setIsRepeat(e.target.checked)}
          />
          <span>允许重复抽取</span>
        </label>
        {!isRepeat && items.length === 0 && (
          <p className="warning">所有抽取项已使用完毕！</p>
        )}
      </div>

      {items.length === 0 && (
        <p className="warning">请先添加抽取项</p>
      )}
    </div>
  );
}

export default Picker;