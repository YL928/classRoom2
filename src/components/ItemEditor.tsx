import { useState, useRef } from 'react';
import { Item } from '../App';

interface ItemEditorProps {
  items: Item[];
  setItems: React.Dispatch<React.SetStateAction<Item[]>>;
}

function ItemEditor({ items, setItems }: ItemEditorProps) {
  const [textInput, setTextInput] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const txtFileInputRef = useRef<HTMLInputElement>(null);

  const addTextItem = () => {
    if (textInput.trim()) {
      setItems([...items, {
        id: Date.now().toString(),
        type: 'text',
        content: textInput.trim()
      }]);
      setTextInput('');
    }
  };

  const addImageItem = () => {
    if (imageUrl.trim()) {
      setItems([...items, {
        id: Date.now().toString(),
        type: 'image',
        content: imageUrl.trim()
      }]);
      setImageUrl('');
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
            id: Date.now().toString() + index,
            type: 'text' as const,
            content: trimmedLine
          });
        }
      });

      if (uniqueNewItems.length > 0) {
        setItems([...items, ...uniqueNewItems]);
      }
    });

    if (txtFileInputRef.current) {
      txtFileInputRef.current.value = '';
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    
    if (!files || files.length === 0) {
      return;
    }

    const newItems: Item[] = [];
    
    Array.from(files).forEach((file, index) => {
      const objectUrl = URL.createObjectURL(file);
      
      if (objectUrl) {
        newItems.push({
          id: Date.now().toString() + index,
          type: 'image',
          content: objectUrl
        });
      }
    });

    if (newItems.length > 0) {
      setItems((prevItems) => [...prevItems, ...newItems]);
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeItem = (id: string) => {
    setItems(items.filter(item => item.id !== id));
  };

  return (
    <div className="editor">
      <h2>添加抽取项</h2>
      
      <div className="section">
        <h3>文字项</h3>
        <div className="input-group">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="输入文字..."
            onKeyPress={(e) => e.key === 'Enter' && addTextItem()}
          />
          <button onClick={addTextItem}>添加文字</button>
        </div>
        <div className="quick-add">
          <span>快速添加多个（换行分隔）：</span>
          <textarea
            placeholder="输入多行文字，每行一个"
            onBlur={(e) => {
              const lines = e.target.value.split('\n').filter(l => l.trim());
              if (lines.length > 0) {
                const newItems = lines.map(line => ({
                  id: Date.now() + Math.random().toString(),
                  type: 'text' as const,
                  content: line.trim()
                }));
                setItems([...items, ...newItems]);
                e.target.value = '';
              }
            }}
          />
        </div>
        <div className="input-group" style={{ marginTop: '15px' }}>
          <label htmlFor="txt-file-input" className="file-input-label">
            📄 导入 TXT 文件
          </label>
          <input
            id="txt-file-input"
            ref={txtFileInputRef}
            type="file"
            accept=".txt,text/plain"
            onChange={handleTxtFileSelect}
            className="file-input"
          />
          <button 
            onClick={() => {
              if (confirm('确定要清空所有文字项吗？')) {
                setItems(items.filter(item => item.type !== 'text'));
              }
            }}
            style={{ marginTop: '10px', background: '#dc3545' }}
          >
            🗑️ 清空文字列表
          </button>
        </div>
      </div>

      <div className="section">
        <h3>图片项</h3>
        <div className="input-group">
          <input
            type="text"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="输入图片URL..."
          />
          <button onClick={addImageItem}>添加图片URL</button>
        </div>
        <div className="input-group" style={{ marginTop: '10px' }}>
          <label htmlFor="file-input" className="file-input-label">
            📁 选择本地图片文件
          </label>
          <input
            id="file-input"
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileSelect}
            className="file-input"
          />
        </div>
      </div>

      <div className="items-list">
        <h3>当前抽取项 ({items.length})</h3>
        {items.length > 0 && (
          <button 
            onClick={() => {
              if (confirm('确定要清空所有抽取项吗？')) {
                setItems([]);
              }
            }}
            style={{ marginBottom: '15px', background: '#6c757d' }}
          >
            🗑️ 清空全部
          </button>
        )}
        <div className="items-grid">
          {items.map((item, index) => (
            <div key={item.id} className="item-card">
              {item.type === 'text' ? (
                <span>{item.content}</span>
              ) : (
                <img src={item.content} alt={`item-${index}`} />
              )}
              <button
                className="remove-btn"
                onClick={() => removeItem(item.id)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        {items.length === 0 && (
          <p className="empty-state">暂无抽取项，请添加文字或图片</p>
        )}
      </div>
    </div>
  );
}

export default ItemEditor;