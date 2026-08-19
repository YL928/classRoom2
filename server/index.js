// 随机抽取程序 · 远程认证服务入口
//
// 启动：npm install && npm start（读取 .env 配置）
// 功能：认证号生成 / 设备绑定 / 激活校验 / Web 管理后台
// 安全：HTTPS(可选) · IP 限流 · 防重放(ts+nonce) · Ed25519 签名令牌 · SQLite 存储

import express from 'express';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { config } from './config.js';
import * as crypto from './crypto.js';
import * as db from './db.js';
import { state } from './state.js';
import { rateLimit, adminAuth, errorHandler } from './middleware.js';
import * as api from './api.js';
import * as admin from './admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------- 初始化 ----------

db.initDb(config.dbPath);
const keypair = crypto.loadOrGenerateKeypair(config.privateKeyPath, config.publicKeyPath);
state.keypair = keypair;
state.config = config;
state.adminPwHash = crypto.hashAdminPassword(config.adminPassword);

// 定期清理过期会话
setInterval(() => {
  try {
    db.cleanupSessions(Date.now());
  } catch (e) {
    console.error('[auth] 清理会话失败:', e);
  }
}, 10 * 60 * 1000).unref();

// ---------- 路由 ----------

const app = express();
app.set('trust proxy', true); // 反代场景取真实客户端 IP
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

// 公开 API：限流 + 处理器内防重放
app.use('/api/v1', rateLimit);
app.post('/api/v1/activate', api.activate);
app.post('/api/v1/verify', api.verify);
app.get('/api/v1/server-time', api.serverTime);

// 管理后台 API：限流 + 会话校验（登录接口除外）
app.use('/api/admin', rateLimit);
app.post('/api/admin/login', admin.login);
app.get('/api/admin/keys', adminAuth, admin.listLicenses);
app.post('/api/admin/keys', adminAuth, admin.generate);
app.get('/api/admin/bindings', adminAuth, admin.listBindings);
app.post('/api/admin/revoke', adminAuth, admin.revoke);
app.post('/api/admin/restore', adminAuth, admin.restore);

// 管理后台页面
app.get(['/', '/admin'], (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.use(errorHandler);

// ---------- 启动（HTTPS 优先） ----------

function listen(server) {
  server.listen(config.port, () => {
    console.log('[auth] 管理后台: http://localhost:' + config.port + '/admin');
    console.log('[auth] 客户端公钥(base64，嵌入客户端 AUTH_PUBLIC_KEY):');
    console.log(keypair.publicKeyB64);
  });
}

if (config.tlsCert && config.tlsKey) {
  const server = https.createServer(
    { cert: fs.readFileSync(config.tlsCert), key: fs.readFileSync(config.tlsKey) },
    app
  );
  console.log('[auth] 已启用 HTTPS');
  listen(server);
} else {
  console.warn('[auth] 未配置 TLS_CERT/TLS_KEY，以明文 HTTP 运行。生产环境务必启用 HTTPS！');
  listen(http.createServer(app));
}
