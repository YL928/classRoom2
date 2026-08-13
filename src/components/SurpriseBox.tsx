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
  const [inputValue, setInputValue] = useState('');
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

  const handleAddTextItem = () => {
    const trimmed = inputValue.trim();
    if (trimmed) {
      const existingContents = new Set(items.map(item => item.content));
      if (!existingContents.has(trimmed)) {
        const newItem: Item = {
          id: Date.now().toString() + '-' + Math.random(),
          type: 'text',
          content: trimmed
        };
        setItems(prev => shuffleArray([...prev, newItem]));
        setRevealedItems(new Set());
        setInputValue('');
      }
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
                      <div className="joker-face">
                        <svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                          <ellipse cx="60" cy="22" rx="34" ry="15" fill="#f59e0b"/>
                          <path d="M28 26 Q22 10 40 12" stroke="#f59e0b" strokeWidth="6" fill="none" strokeLinecap="round"/>
                          <path d="M52 10 Q56 -2 68 4" stroke="#ef4444" strokeWidth="6" fill="none" strokeLinecap="round"/>
                          <path d="M84 18 Q98 8 94 26" stroke="#3b82f6" strokeWidth="6" fill="none" strokeLinecap="round"/>
                          <ellipse cx="60" cy="62" rx="34" ry="38" fill="#fdf2f8" stroke="#e5e7eb" strokeWidth="2"/>
                          <path d="M40 44 Q48 40 56 44" stroke="#111827" strokeWidth="2.5" fill="none" strokeLinecap="round"/>
                          <path d="M64 44 Q72 40 80 44" stroke="#111827" strokeWidth="2.5" fill="none" strokeLinecap="round"/>
                          <ellipse cx="48" cy="56" rx="4.5" ry="6" fill="#111827"/>
                          <ellipse cx="72" cy="56" rx="4.5" ry="6" fill="#111827"/>
                          <circle cx="34" cy="72" r="5" fill="#fda4af" opacity="0.8"/>
                          <circle cx="86" cy="72" r="5" fill="#fda4af" opacity="0.8"/>
                          <circle cx="60" cy="68" r="8" fill="#ef4444"/>
                          <circle cx="57" cy="65" r="2.5" fill="#fca5a5"/>
                          <path d="M44 82 Q60 96 76 82 Q68 88 60 88 Q52 88 44 82 Z" fill="#7f1d1d"/>
                          <path d="M32 98 Q42 112 60 100 Q78 112 88 98 Q76 118 60 112 Q44 118 32 98 Z" fill="#3b82f6"/>
                        </svg>
                      </div>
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
          <div className="input-group">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="输入惊喜内容..."
              onKeyPress={(e) => e.key === 'Enter' && handleAddTextItem()}
              className="surprise-input"
            />
            <button onClick={handleAddTextItem} className="add-option-btn">
              添加
            </button>
          </div>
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