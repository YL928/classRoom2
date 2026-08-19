// 服务配置：全部通过环境变量注入（复制 .env.example 为 .env 使用）
// 密码与密钥不落盘于代码，便于按环境差异化配置。

function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

export const config = {
  port: Number(env('PORT', 8443)),
  dbPath: env('DB_PATH', 'auth.db'),
  adminPassword: env('ADMIN_PASSWORD', 'admin123456'),
  // 认证号 HMAC 密钥（防篡改校验）
  hmacSecret: env('HMAC_SECRET', 'change-me-hmac-secret'),
  // Ed25519 密钥对（base64 文件，不存在则自动生成）
  privateKeyPath: env('PRIVATE_KEY_PATH', 'keys/ed25519_private.txt'),
  publicKeyPath: env('PUBLIC_KEY_PATH', 'keys/ed25519_public.txt'),
  // IP 限流：每 IP 每分钟最大请求数
  rateLimitPerMinute: Number(env('RATE_LIMIT_PER_MINUTE', 30)),
  // HTTPS 证书（同时配置 cert/key 才启用 TLS，否则明文 HTTP）
  tlsCert: env('TLS_CERT', ''),
  tlsKey: env('TLS_KEY', ''),
  // 防重放时间戳允许偏差（毫秒）
  replayWindowMs: Number(env('REPLAY_WINDOW_MS', 300_000)),
};
