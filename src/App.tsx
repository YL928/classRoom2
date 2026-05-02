import { useState } from 'react';
import ItemEditor from './components/ItemEditor';
import Picker from './components/Picker';
import './styles.css';

export interface Item {
  id: string;
  type: 'text' | 'image';
  content: string;
}

function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [result, setResult] = useState<Item | null>(null);
  const [isEditorCollapsed, setIsEditorCollapsed] = useState(false);

  return (
    <div className="app">
      <header>
        <h1>随机抽取程序</h1>
      </header>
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
          <Picker items={items} result={result} setResult={setResult} />
        </div>
      </main>
    </div>
  );
}

export default App;