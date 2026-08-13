import { useState, useEffect } from 'react';
import ItemEditor from './components/ItemEditor';
import Picker from './components/Picker';
import Wheel from './components/Wheel';
import SurpriseBox from './components/SurpriseBox';
import Countdown from './components/Countdown';
import FloatingTimer from './components/FloatingTimer';
import { isElectron, createChildWindow, syncCountdownToChild, onParentControl } from './electronApi';
import './styles.css';

export interface Item {
  id: string;
  type: 'text' | 'image';
  content: string;
}

type TabType = 'picker' | 'wheel' | 'surprise' | 'countdown';

function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [result, setResult] = useState<Item | null>(null);
  const [isEditorCollapsed, setIsEditorCollapsed] = useState(false);
  const [isRepeat, setIsRepeat] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('picker');
  const [wheelOptions, setWheelOptions] = useState<string[]>([]);
  const [countdownDuration, setCountdownDuration] = useState(5);
  const [countdownSecondsLeft, setCountdownSecondsLeft] = useState(5 * 60);
  const [countdownRunning, setCountdownRunning] = useState(false);
  const [countdownMuted, setCountdownMuted] = useState(false);
  const [countdownFinished, setCountdownFinished] = useState(false);

  // 倒计时状态变化时同步到独立子窗口
  useEffect(() => {
    if (!isElectron) return;
    syncCountdownToChild({
      duration: countdownDuration,
      secondsLeft: countdownSecondsLeft,
      isRunning: countdownRunning,
      isMuted: countdownMuted,
      hasFinished: countdownFinished
    });
  }, [countdownDuration, countdownSecondsLeft, countdownRunning, countdownMuted, countdownFinished]);

  // 响应独立子窗口发出的控制指令
  useEffect(() => {
    if (!isElectron) return;
    onParentControl((action) => {
      if (action.type === 'toggle-running') {
        if (countdownRunning) {
          setCountdownRunning(false);
        } else if (countdownSecondsLeft > 0) {
          setCountdownFinished(false);
          setCountdownRunning(true);
        }
      } else if (action.type === 'reset') {
        setCountdownRunning(false);
        setCountdownFinished(false);
        setCountdownSecondsLeft(countdownDuration * 60);
      } else if (action.type === 'toggle-mute') {
        setCountdownMuted((muted) => !muted);
      }
    });
  }, [countdownRunning, countdownSecondsLeft, countdownDuration]);

  const handleResult = (selectedItem: Item) => {
    setResult(selectedItem);
    
    if (!isRepeat) {
      setItems(items.filter(item => item.id !== selectedItem.id));
    }
  };

  return (
    <div className="app">
      <header>
        <h1>随机抽取工具</h1>
      </header>
      
      <div className="tab-nav">
        <button 
          className={`tab-btn ${activeTab === 'picker' ? 'active' : ''}`}
          onClick={() => setActiveTab('picker')}
        >
          🎯 随机抽取
        </button>
        <button 
          className={`tab-btn ${activeTab === 'wheel' ? 'active' : ''}`}
          onClick={() => setActiveTab('wheel')}
        >
          🎰 大转盘
        </button>
        <button 
          className={`tab-btn ${activeTab === 'surprise' ? 'active' : ''}`}
          onClick={() => setActiveTab('surprise')}
        >
          🎁 惊喜盲盒
        </button>
        <button 
          className={`tab-btn ${activeTab === 'countdown' ? 'active' : ''}`}
          onClick={() => setActiveTab('countdown')}
        >
          ⏱️ 倒计时
        </button>
      </div>

      {activeTab === 'picker' && (
        <main className={isEditorCollapsed ? 'collapsed' : ''}>
          <div className={`editor-container ${isEditorCollapsed ? 'collapsed' : ''}`}>
            <button 
              className="collapse-btn"
              onClick={() => setIsEditorCollapsed(!isEditorCollapsed)}
            >
              {isEditorCollapsed ? '▶ 展开编辑区' : '◀ 收起编辑区'}
            </button>
            {!isEditorCollapsed && (
              <ItemEditor items={items} setItems={setItems} />
            )}
          </div>
          <div className="picker-container">
            <Picker 
              items={items} 
              result={result} 
              setResult={handleResult}
              isRepeat={isRepeat}
              setIsRepeat={setIsRepeat}
            />
          </div>
        </main>
      )}

      {activeTab === 'wheel' && (
        <main className="wheel-main">
          <Wheel 
            options={wheelOptions}
            setOptions={setWheelOptions}
            isRepeat={isRepeat}
            setIsRepeat={setIsRepeat}
          />
        </main>
      )}

      {activeTab === 'surprise' && (
        <main className="surprise-main">
          <SurpriseBox isRepeat={isRepeat} />
        </main>
      )}

      {activeTab === 'countdown' && (
        <main className="countdown-main">
          <div className="countdown-column">
            {isElectron && (
              <button className="child-window-open-btn" onClick={createChildWindow}>
                🪟 独立子窗口
              </button>
            )}
            <Countdown
              duration={countdownDuration}
              secondsLeft={countdownSecondsLeft}
              isRunning={countdownRunning}
              isMuted={countdownMuted}
              hasFinished={countdownFinished}
              onDurationChange={setCountdownDuration}
              onSecondsLeftChange={setCountdownSecondsLeft}
              onRunningChange={setCountdownRunning}
              onMutedChange={setCountdownMuted}
              onFinishedChange={setCountdownFinished}
            />
          </div>
          <FloatingTimer
            secondsLeft={countdownSecondsLeft}
            isRunning={countdownRunning}
            isMuted={countdownMuted}
            duration={countdownDuration}
            hasFinished={countdownFinished}
            onRunningChange={setCountdownRunning}
            onMutedChange={setCountdownMuted}
            onFinishedChange={setCountdownFinished}
            onSecondsLeftChange={setCountdownSecondsLeft}
          />
        </main>
      )}
    </div>
  );
}

export default App;