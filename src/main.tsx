import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ChildWindow from './components/ChildWindow';
import AuthGate from './components/AuthGate';
import './styles.css';
import './components/ChildWindow.css';

// 独立子窗口通过 ?child=1 加载同一页面，渲染独立的子窗口界面
const isChildWindow = new URLSearchParams(window.location.search).get('child') === '1';

if (isChildWindow) {
  document.body.classList.add('child-page');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isChildWindow ? (
      <ChildWindow />
    ) : (
      // 主窗口经远程认证门禁后进入应用
      <AuthGate>
        <App />
      </AuthGate>
    )}
  </React.StrictMode>
);
