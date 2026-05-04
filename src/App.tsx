import { useState } from 'react';
import ItemEditor from './components/ItemEditor';
import Picker from './components/Picker';
import Wheel from './components/Wheel';
import SurpriseBox from './components/SurpriseBox';
import './styles.css';

export interface Item {
  id: string;
  type: 'text' | 'image';
  content: string;
}

type TabType = 'picker' | 'wheel' | 'surprise';

function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [result, setResult] = useState<Item | null>(null);
  const [isEditorCollapsed, setIsEditorCollapsed] = useState(false);
  const [isRepeat, setIsRepeat] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('picker');
  const [wheelOptions, setWheelOptions] = useState<string[]>([]);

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
          />
        </main>
      )}

      {activeTab === 'surprise' && (
        <main className="surprise-main">
          <SurpriseBox isRepeat={isRepeat} />
        </main>
      )}
    </div>
  );
}

export default App;