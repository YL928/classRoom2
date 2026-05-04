import { useState, useRef } from 'react';
import { Item } from '../App';
import './SurpriseBox.css';

interface SurpriseBoxProps {
  isRepeat: boolean;
}

function SurpriseBox({ isRepeat }: SurpriseBoxProps) {
  const [items, setItems] = useState<Item[]>([]);
  const [revealedItems, setRevealedItems] = useState<Set<string>>(new Set());
  const [flippingItems, setFlippingItems] = useState<Set<string>>(new Set());
  const [confettiItems, setConfettiItems] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const txtFileInputRef = useRef<HTMLInputElement>(null);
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
      
      oscillator.frequency.setValueAtTime(523, audioContext.currentTime);
      oscillator.frequency.setValueAtTime(659, audioContext.currentTime + 0.1);
      oscillator.frequency.setValueAtTime(784, audioContext.currentTime + 0.2);
      oscillator.frequency.setValueAtTime(1047, audioContext.currentTime + 0.3);
      
      gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.6);
      
      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + 0.6);
    } catch (error) {
      console.warn('无法播放音效:', error);
    }
  };

  const handleCardClick = (itemId: string) => {
    if (revealedItems.has(itemId) || flippingItems.has(itemId)) return;

    setFlippingItems(prev => new Set(prev).add(itemId));
    
    setTimeout(() => {
      setRevealedItems(prev => new Set(prev).add(itemId));
      setFlippingItems(prev => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
      setConfettiItems(prev => new Set(prev).add(itemId));
      playSuccessSound();

      setTimeout(() => {
        setConfettiItems(prev => {
          const next = new Set(prev);
          next.delete(itemId);
          return next;
        });
      }, 3000);

      if (!isRepeat) {
        setItems(prev => prev.filter(item => item.id !== itemId));
      }
    }, 1000);
  };

  const shuffleArray = <T,>(array: T[]): T[] => {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const array = new Uint32Array(1);
      crypto.getRandomValues(array);
      const j = array[0] % (i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    
    if (!files || files.length === 0) {
      return;
    }

    const newItems: Item[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const objectUrl = URL.createObjectURL(file);
      
      if (objectUrl) {
        newItems.push({
          id: Date.now().toString() + i + '-' + Math.random(),
          type: 'image',
          content: objectUrl
        });
      }
    }

    if (newItems.length > 0) {
      setItems(prev => shuffleArray([...prev, ...newItems]));
      setRevealedItems(new Set());
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleTxtFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    file.text().then((content: string) => {
      const lines = content.split('\n').filter(line => line.trim());
      const existingContents = new Set(items.map(item => item.content));
      const seenInFile = new Set<string>();
      const uniqueNewItems: Item[] = [];
      
      lines.forEach((line, index) => {
        const trimmedLine = line.trim();
        if (!seenInFile.has(trimmedLine) && !existingContents.has(trimmedLine)) {
          seenInFile.add(trimmedLine);
          uniqueNewItems.push({
            id: Date.now().toString() + index + '-' + Math.random(),
            type: 'text',
            content: trimmedLine
          });
        }
      });

      if (uniqueNewItems.length > 0) {
        setItems(prev => shuffleArray([...prev, ...uniqueNewItems]));
        setRevealedItems(new Set());
      }
    });

    if (txtFileInputRef.current) {
      txtFileInputRef.current.value = '';
    }
  };

  return (
    <div className="surprise-container">
      <div className="surprise-header">
        <h2>🎁 惊喜盲盒</h2>
        <p className="surprise-subtitle">点击任意卡片查看惊喜</p>
      </div>

      <div className="surprise-content">
        <div className="cards-grid">
          {items.map((item) => {
            const isRevealed = revealedItems.has(item.id);
            const isFlipping = flippingItems.has(item.id);
            const showConfetti = confettiItems.has(item.id);
            
            return (
              <div key={item.id} className="surprise-card-wrapper">
                <div 
                  className={`surprise-card ${isFlipping ? 'flipping' : ''} ${isRevealed ? 'revealed' : ''}`}
                  onClick={() => handleCardClick(item.id)}
                >
                  <div className="card-inner">
                    <div className="card-front">
                      <div className="joker-face">🤡</div>
                    </div>
                    <div className="card-back">
                      {item.type === 'text' ? (
                        <div className="reveal-text">{item.content}</div>
                      ) : (
                        <img src={item.content} alt="surprise" className="reveal-image" />
                      )}
                    </div>
                  </div>
                </div>
                
                {showConfetti && (
                  <div className="card-confetti-container">
                    {Array.from({ length: 20 }).map((_, i) => (
                      <div
                        key={i}
                        className="card-confetti-piece"
                        style={{
                          left: `${Math.random() * 100}%`,
                          backgroundColor: ['#ff4757', '#667eea', '#764ba2', '#f093fb', '#f5576c', '#ffd700'][i % 6],
                          animationDelay: `${Math.random() * 0.5}s`
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {items.length === 0 && (
          <p className="empty-hint">请添加抽奖选项</p>
        )}

        <div className="surprise-import">
          <label htmlFor="surprise-txt-input" className="import-label">
            📄 导入 TXT 文件
          </label>
          <input
            id="surprise-txt-input"
            ref={txtFileInputRef}
            type="file"
            accept=".txt,text/plain"
            onChange={handleTxtFileSelect}
            className="file-input"
          />
          
          <label htmlFor="surprise-file-input" className="import-label" style={{ marginTop: '10px', background: 'linear-gradient(135deg, #667eea, #764ba2)' }}>
            📁 选择图片文件（支持多选）
          </label>
          <input
            id="surprise-file-input"
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileSelect}
            className="file-input"
          />
          
          {items.length > 0 && (
            <button 
              onClick={() => {
                if (confirm('确定要清空所有卡片吗？')) {
                  setItems([]);
                  setRevealedItems(new Set());
                }
              }}
              className="clear-btn"
            >
              🗑️ 清空全部
            </button>
          )}
        </div>

        {items.length > 0 && (
          <div className="surprise-stats">
            <p>共 {items.length} 个惊喜，已翻开 {revealedItems.size} 个</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default SurpriseBox;