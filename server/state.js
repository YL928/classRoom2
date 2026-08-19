// 全局运行时状态（内存缓存：nonce 防重放、IP 限流计数）

export const state = {
  // nonce -> 过期时间(ms)
  nonces: new Map(),
  // ip -> { windowStartSec, count }
  rate: new Map(),
  // 由 index.js 在启动时注入
  keypair: null,
  config: null,
  adminPwHash: null,
};

/** 防重放校验：时间戳偏差 ≤ 窗口 + nonce 一次性。通过后在缓存登记（10 分钟有效）。 */
export function checkAndConsumeNonce(ts, nonce) {
  const { config, nonces } = state;
  const now = Date.now();
  if (typeof ts !== 'number' || Math.abs(now - ts) > config.replayWindowMs) {
    return { ok: false, code: 'TS_EXPIRED', message: '请求时间戳无效（偏差过大）' };
  }
  if (typeof nonce !== 'string' || nonce.length === 0 || nonce.length > 64) {
    return { ok: false, code: 'BAD_NONCE', message: 'nonce 参数无效' };
  }
  if (nonces.has(nonce)) {
    return { ok: false, code: 'REPLAY_DETECTED', message: '检测到重放请求' };
  }
  nonces.set(nonce, now + 600_000);
  if (nonces.size > 10_000) {
    for (const [k, v] of nonces) {
      if (v <= now) nonces.delete(k);
    }
  }
  return { ok: true };
}

/** 固定窗口 IP 限流：返回是否放行 */
export function checkRateLimit(ip) {
  const { config, rate } = state;
  const now = Math.floor(Date.now() / 1000);
  const key = ip;
  const entry = rate.get(key);
  if (!entry || entry.windowStart !== now) {
    rate.set(key, { windowStart: now, count: 1 });
    return true;
  }
  entry.count += 1;
  if (entry.count > config.rateLimitPerMinute) return false;
  return true;
}
