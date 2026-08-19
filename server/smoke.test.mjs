// 认证服务冒烟测试（用例提取自 deploy-test.sh 全链路冒烟测试）
//
// 运行前提：认证服务已启动（npm start），或 BASE_URL 指向已部署实例
//   npm run test:smoke                                        # 默认本机 8443
//   BASE_URL=http://127.0.0.1:8443 npm run test:smoke         # 指定服务地址
// 环境变量：
//   BASE_URL           服务地址（默认 http://localhost:8443）
//   ADMIN_PASSWORD     管理后台密码（默认 admin123456）
//   RATE_LIMIT_TEST=1  启用限流压测（默认跳过；该用例会耗尽当前 IP 限流额度约 1 分钟）
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const BASE = (process.env.BASE_URL || 'http://localhost:8443').replace(/\/+$/, '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123456';
const RATE_LIMIT_TEST = process.env.RATE_LIMIT_TEST === '1';

const ts = () => Date.now();
const nonce = () => crypto.randomBytes(16).toString('hex');
const fingerprint = (n) => String(n).padStart(64, '0');

// 用例按顺序串行执行，共享状态保存在此
const st = { token: '', licenseId: '', licenseKey: '', deviceToken: '' };
let revoked = false;

async function req(path, { method = 'POST', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON 响应体 */ }
  return { status: res.status, data };
}

describe('认证服务冒烟测试（deploy-test.sh 用例）', () => {
  before(async () => {
    const res = await req('/api/v1/server-time', { method: 'GET' });
    assert.equal(res.status, 200, `服务不可达（${BASE}），请先执行 npm start`);
  });

  // 兜底清理：即使中间用例失败也吊销测试认证号
  after(async () => {
    if (!revoked && st.token && st.licenseId) {
      try {
        await req('/api/admin/revoke', { body: { license_id: st.licenseId }, token: st.token });
      } catch { /* 清理失败不阻塞测试结果 */ }
    }
  });

  test('1. 服务存活与时间接口', async () => {
    const res = await req('/api/v1/server-time', { method: 'GET' });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.ok, true);
    assert.ok(Number.isInteger(res.data.ts));
  });

  test('2. 管理后台登录', async () => {
    const res = await req('/api/admin/login', { body: { password: ADMIN_PASSWORD } });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.ok(res.data.token, '未返回会话令牌');
    st.token = res.data.token;
  });

  test('3. 生成测试认证号', async () => {
    const res = await req('/api/admin/keys', {
      body: { count: 1, valid_days: 30, max_devices: 1, note: 'smoke-test' },
      token: st.token,
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    st.licenseKey = res.data.keys[0].key;
    st.licenseId = res.data.keys[0].license_id;
    assert.match(st.licenseKey, /^PK1-/);
  });

  test('4. 设备激活', async () => {
    const res = await req('/api/v1/activate', {
      body: { key: st.licenseKey, fingerprint: fingerprint(1), device_label: 'smoke-test', ts: ts(), nonce: nonce() },
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.ok(res.data.device_token, '未返回设备令牌');
    st.deviceToken = res.data.device_token;
  });

  test('5. 设备令牌在线校验', async () => {
    const res = await req('/api/v1/verify', {
      body: { device_token: st.deviceToken, ts: ts(), nonce: nonce() },
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.status, 'valid');
  });

  test('6. 防重放（同 nonce 重复使用被拒）', async () => {
    const body = { device_token: st.deviceToken, ts: ts(), nonce: nonce() };
    const first = await req('/api/v1/verify', { body });
    assert.equal(first.status, 200, JSON.stringify(first.data)); // 首次占用 nonce
    const replay = await req('/api/v1/verify', { body });
    assert.equal(replay.status, 400, JSON.stringify(replay.data));
    assert.equal(replay.data.code, 'REPLAY_DETECTED');
  });

  test('7. 篡改设备令牌被拒', async () => {
    const res = await req('/api/v1/verify', {
      body: { device_token: st.deviceToken.slice(0, -2) + 'AA', ts: ts(), nonce: nonce() },
    });
    assert.equal(res.status, 400, JSON.stringify(res.data));
    assert.equal(res.data.code, 'TOKEN_INVALID');
  });

  test('8. 第二设备绑定被拒（max_devices=1）', async () => {
    const res = await req('/api/v1/activate', {
      body: { key: st.licenseKey, fingerprint: fingerprint(2), device_label: 'smoke-test-2', ts: ts(), nonce: nonce() },
    });
    assert.equal(res.status, 409, JSON.stringify(res.data));
    assert.equal(res.data.code, 'KEY_ALREADY_USED');
  });

  test('9. 清理测试数据（吊销认证号）', async () => {
    const res = await req('/api/admin/revoke', { body: { license_id: st.licenseId }, token: st.token });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    revoked = true;
  });

  // 放最后：压测会耗尽当前 IP 限流额度，避免影响吊销清理
  test('10. 限流压测（可选）', { skip: !RATE_LIMIT_TEST }, async () => {
    let hit = 0;
    for (let i = 0; i < 45; i++) {
      const res = await req('/api/v1/server-time', { method: 'GET' });
      if (res.status === 429) hit++;
    }
    assert.ok(hit > 0, '45 次请求未触发限流（RATE_LIMIT_PER_MINUTE 是否配置过低？）');
  });
});
