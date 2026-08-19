// Express 中间件：IP 限流、管理会话校验、统一错误响应

import { checkRateLimit } from './state.js';
import { validateSession } from './db.js';

export class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** IP 限流中间件（对 /api 路径生效） */
export function rateLimit(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ ok: false, code: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试' });
  }
  next();
}

/** 管理后台会话校验（Authorization: Bearer <token>） */
export function adminAuth(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token || !validateSession(token, Date.now())) {
    return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', message: '会话已过期，请重新登录' });
  }
  next();
}

/** 统一错误处理：ApiError -> JSON，其余 -> 500 */
export function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ ok: false, code: err.code, message: err.message });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, code: 'BAD_JSON', message: '请求体不是合法 JSON' });
  }
  console.error('[auth] 未捕获错误:', err);
  return res.status(500).json({ ok: false, code: 'INTERNAL', message: '服务器内部错误' });
}

/** 包装异步路由处理器，统一捕获异常 */
export function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
