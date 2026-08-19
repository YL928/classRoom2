import { useEffect, useState, useCallback } from 'react';
import { checkAuth, activateLicense, isElectron } from '../electronApi';
import './AuthGate.css';

/** 认证失败码 -> 用户友好提示 */
const ERROR_HINTS: Record<string, string> = {
  NOT_ACTIVATED: '本机尚未激活，请输入认证号完成激活',
  LICENSE_INVALID: '认证号无效或输入有误，请核对后重试',
  LICENSE_REVOKED: '认证号已被吊销，请联系管理员',
  KEY_EXPIRED: '认证号已过期，请联系管理员续期',
  KEY_ALREADY_USED: '认证号已在其他设备上激活，无法在本机使用',
  DEVICE_REVOKED: '本设备绑定已被注销，请联系管理员',
  TOKEN_INVALID: '本机激活凭证已失效，请重新激活',
  NETWORK_ERROR: '无法连接认证服务器，请检查网络后重试',
  NETWORK_REQUIRED: '离线使用期限已过，需要联网校验后才能继续使用',
  TS_EXPIRED: '本机时间与服务器偏差过大，请校准系统时间',
  REPLAY_DETECTED: '请求异常，请重试',
  RATE_LIMITED: '请求过于频繁，请稍后再试',
  SERVER_ERROR: '服务器暂时不可用，请稍后重试',
};

function friendlyMessage(code: string, fallback: string): string {
  return ERROR_HINTS[code] ?? (fallback || '操作失败，请重试');
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<'checking' | 'denied' | 'granted'>('checking');
  const [error, setError] = useState('');
  const [inputKey, setInputKey] = useState('');
  const [activating, setActivating] = useState(false);

  const runCheck = useCallback(async () => {
    setPhase('checking');
    setError('');
    const result = await checkAuth();
    if (result?.ok) {
      setPhase('granted');
    } else {
      setPhase('denied');
      setError(friendlyMessage(result?.code ?? '', result?.message ?? ''));
    }
  }, []);

  useEffect(() => {
    // 非 Electron 环境（浏览器开发预览）直接放行
    if (!isElectron) {
      setPhase('granted');
      return;
    }
    runCheck();
  }, [runCheck]);

  const handleActivate = async () => {
    const key = inputKey.trim();
    if (!key) {
      setError('请输入认证号');
      return;
    }
    setActivating(true);
    setError('');
    const result = await activateLicense(key);
    setActivating(false);
    if (result?.ok) {
      setPhase('granted');
    } else {
      setError(friendlyMessage(result?.code ?? '', result?.message ?? ''));
    }
  };

  if (phase === 'checking') {
    return (
      <div className="auth-gate">
        <div className="auth-spinner" />
        <p className="auth-hint">正在校验授权…</p>
      </div>
    );
  }

  if (phase === 'denied') {
    return (
      <div className="auth-gate">
        <div className="auth-card">
          <h1 className="auth-title">🔑 软件授权</h1>
          <p className="auth-subtitle">随机抽取程序</p>
          {error && <p className="auth-error">{error}</p>}
          <input
            className="auth-input"
            type="text"
            placeholder="请输入认证号（如 PK1-XXXX-XXXX-XXXX-XXXX）"
            value={inputKey}
            onChange={(e) => setInputKey(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleActivate()}
            disabled={activating}
            autoFocus
          />
          <button className="auth-btn" onClick={handleActivate} disabled={activating}>
            {activating ? '激活中…' : '激 活'}
          </button>
          <button className="auth-retry" onClick={runCheck} disabled={activating}>
            重新校验
          </button>
          <p className="auth-footer">已激活的设备在离线状态下可继续使用</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export default AuthGate;
