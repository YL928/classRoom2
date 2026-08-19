// 端到端冒烟测试：登录 -> 生成认证号 -> 激活 -> 校验 -> 防重放 -> 第二设备拒绝 -> 吊销
// 运行前需先启动服务（node index.js）
import crypto from 'node:crypto';

const BASE = process.env.BASE_URL || 'http://localhost:8443';
const ts = () => Date.now();
const nonce = () => crypto.randomBytes(16).toString('hex');

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name} ${extra}`); }
}

async function req(path, method, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

// 1. 登录
const login = await req('/api/admin/login', 'POST', { password: 'admin123456' });
check('管理员登录', login.status === 200 && login.data.ok, JSON.stringify(login.data));
const token = login.data.token;

// 2. 生成认证号
const gen = await req('/api/admin/keys', 'POST', { count: 1, valid_days: 365, max_devices: 1, note: 'e2e' }, token);
check('生成认证号', gen.status === 200 && gen.data.keys.length === 1, JSON.stringify(gen.data));
const key = gen.data.keys[0].key;
const licenseId = gen.data.keys[0].license_id;
console.log('  认证号:', key);

// 3. 激活
const fpA = 'a'.repeat(64);
const act = await req('/api/v1/activate', 'POST', {
  key, fingerprint: fpA, device_label: '测试机A', ts: ts(), nonce: nonce(),
});
check('激活成功', act.status === 200 && act.data.ok, JSON.stringify(act.data));
const deviceToken = act.data.device_token;

// 4. 校验
const ver = await req('/api/v1/verify', 'POST', {
  device_token: deviceToken, ts: ts(), nonce: nonce(),
});
check('在线校验通过', ver.status === 200 && ver.data.status === 'valid', JSON.stringify(ver.data));

// 5. 防重放：重复使用同一 nonce
const replayBody = { device_token: deviceToken, ts: ts(), nonce: 'fixed-nonce-123' };
await req('/api/v1/verify', 'POST', replayBody);
const replay2 = await req('/api/v1/verify', 'POST', replayBody);
check('防重放（同 nonce 拒绝）', replay2.status === 400 && replay2.data.code === 'REPLAY_DETECTED', JSON.stringify(replay2.data));

// 6. 过期时间戳
const stale = await req('/api/v1/verify', 'POST', {
  device_token: deviceToken, ts: ts() - 9999999, nonce: nonce(),
});
check('过期时间戳拒绝', stale.status === 400 && stale.data.code === 'TS_EXPIRED', JSON.stringify(stale.data));

// 7. 篡改令牌
const tampered = await req('/api/v1/verify', 'POST', {
  device_token: deviceToken.slice(0, -2) + 'AA', ts: ts(), nonce: nonce(),
});
check('篡改令牌拒绝', tampered.status === 400 && tampered.data.code === 'TOKEN_INVALID', JSON.stringify(tampered.data));

// 8. 第二台设备激活被拒（max_devices=1）
const actB = await req('/api/v1/activate', 'POST', {
  key, fingerprint: 'b'.repeat(64), device_label: '测试机B', ts: ts(), nonce: nonce(),
});
check('第二设备拒绝', actB.status === 409 && actB.data.code === 'KEY_ALREADY_USED', JSON.stringify(actB.data));

// 9. 伪造认证号（乱输入）
const fake = await req('/api/v1/activate', 'POST', {
  key: 'PK1-AAAA-BBBB-CCCC-DDDD', fingerprint: fpA, ts: ts(), nonce: nonce(),
});
check('伪造认证号拒绝', fake.status === 400, JSON.stringify(fake.data));

// 10. 吊销后校验失败
const rev = await req('/api/admin/revoke', 'POST', { license_id: licenseId }, token);
check('吊销认证号', rev.status === 200 && rev.data.ok);
const verAfter = await req('/api/v1/verify', 'POST', {
  device_token: deviceToken, ts: ts(), nonce: nonce(),
});
check('吊销后校验失败', verAfter.status === 403 && verAfter.data.code === 'LICENSE_REVOKED', JSON.stringify(verAfter.data));

// 11. 管理鉴权：无 token 访问
const noAuth = await req('/api/admin/keys', 'GET');
check('无令牌访问管理 API 被拒', noAuth.status === 401);

// 12. 限流
const limit = await req('/api/v1/server-time', 'GET');
check('server-time 正常', limit.status === 200);

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
