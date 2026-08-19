// 密码学原语（全部使用 Node 内置 crypto，零第三方依赖）：
// - Ed25519 签名（认证号防伪造、设备令牌防篡改）
// - HMAC-SHA256（认证号完整性校验）
// - Crockford Base32（认证号可读编码，去除易混淆字符 I/L/O/U）
//
// 认证号格式：PK1-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX
// 数据 20 字节 = 载荷 14 字节 + HMAC 截断 6 字节，Base32 后恰好 32 字符。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const KEY_VERSION = 1;
const KEY_PREFIX = 'PK1';
const PAYLOAD_LEN = 14; // 版本1 + ID6 + 签发日4 + 有效期2 + 最大设备数1
const DATA_LEN = 20;
const ADMIN_SALT = Buffer.from('admin-pw-auth-server-v1');

// ---------- 密钥对管理 ----------
// 私钥文件保存 Ed25519 的 JWK（含 d 与 x），公钥文件保存原始 32 字节（base64）。

export function loadOrGenerateKeypair(privatePath, publicPath) {
  try {
    const jwk = JSON.parse(fs.readFileSync(privatePath, 'utf8'));
    if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519') throw new Error('密钥格式错误');
    const privateKey = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
    const publicKey = crypto.createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x },
      format: 'jwk',
    });
    return { privateKey, publicKey, publicKeyB64: Buffer.from(jwk.x, 'base64url').toString('base64') };
  } catch {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const jwk = privateKey.export({ format: 'jwk' });
    fs.mkdirSync(path.dirname(privatePath), { recursive: true });
    fs.writeFileSync(privatePath, JSON.stringify(jwk, null, 2));
    fs.writeFileSync(publicPath, Buffer.from(jwk.x, 'base64url').toString('base64'));
    console.log('[auth] 已生成 Ed25519 密钥对:', privatePath, publicPath);
    console.log('[auth] 请将公钥文件内容嵌入客户端常量 AUTH_PUBLIC_KEY');
    return { privateKey, publicKey, publicKeyB64: Buffer.from(jwk.x, 'base64url').toString('base64') };
  }
}

export function parsePublicKey(b64) {
  const raw = Buffer.from(b64.trim(), 'base64');
  if (raw.length !== 32) throw new Error('公钥长度错误（应为32字节）');
  return crypto.createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
    format: 'jwk',
  });
}

export function signEd25519(data, privateKey) {
  return crypto.sign(null, data, privateKey);
}

export function verifyEd25519(data, signature, publicKey) {
  try {
    return crypto.verify(null, data, publicKey, signature);
  } catch {
    return false;
  }
}

// ---------- 认证号生成/校验 ----------

/** 构建 20 字节认证号数据。licenseId 必须为 6 字节 Buffer。 */
export function buildLicenseData(licenseId, issuedDays, validDays, maxDevices, hmacSecret) {
  const payload = Buffer.alloc(PAYLOAD_LEN);
  payload[0] = KEY_VERSION;
  licenseId.copy(payload, 1);
  payload.writeUInt32BE(issuedDays, 7);
  payload.writeUInt16BE(validDays, 11);
  payload[13] = maxDevices;
  const mac = hmacTrunc(hmacSecret, payload, 6);
  return Buffer.concat([payload, mac]); // 20 字节
}

/** 校验认证号数据，返回 { licenseId, issuedDays, validDays, maxDevices } */
export function verifyLicenseData(data, hmacSecret) {
  if (data.length !== DATA_LEN) return { ok: false, error: '认证号长度错误' };
  if (data[0] !== KEY_VERSION) return { ok: false, error: '认证号版本不支持' };
  const payload = data.subarray(0, PAYLOAD_LEN);
  const mac = data.subarray(PAYLOAD_LEN);
  const expected = hmacTrunc(hmacSecret, payload, 6);
  if (!timingSafeEqual(mac, expected)) {
    return { ok: false, error: '认证号校验失败（可能被篡改或输入有误）' };
  }
  return {
    ok: true,
    licenseId: Buffer.from(payload.subarray(1, 7)),
    issuedDays: payload.readUInt32BE(7),
    validDays: payload.readUInt16BE(11),
    maxDevices: payload[13],
  };
}

/** 认证号 -> 用户可读文本（每 8 字符一组） */
export function encodeLicense(data) {
  const b32 = crockfordBase32Encode(data);
  const groups = b32.match(/.{1,8}/g).join('-');
  return `${KEY_PREFIX}-${groups}`;
}

/** 用户可读文本 -> 认证号数据（20 字节） */
export function decodeLicense(key) {
  const compact = key.trim().toUpperCase().replace(/-/g, '');
  if (!compact.startsWith(KEY_PREFIX)) return { ok: false, error: '认证号前缀错误' };
  try {
    const data = crockfordBase32Decode(compact.slice(KEY_PREFIX.length));
    if (data.length !== DATA_LEN) return { ok: false, error: '认证号长度错误' };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ---------- 设备令牌（激活凭证，Ed25519 签名） ----------

export function signDeviceToken(token, privateKey) {
  const payload = Buffer.from(JSON.stringify(token), 'utf8');
  const sig = signEd25519(payload, privateKey);
  return `${payload.toString('base64url')}.${sig.toString('base64url')}`;
}

export function verifyDeviceToken(encoded, publicKey) {
  const parts = encoded.split('.');
  if (parts.length !== 2) return { ok: false, error: '设备令牌格式错误' };
  try {
    const payload = Buffer.from(parts[0], 'base64url');
    const sig = Buffer.from(parts[1], 'base64url');
    if (!verifyEd25519(payload, sig, publicKey)) {
      return { ok: false, error: '设备令牌签名校验失败（已被篡改）' };
    }
    return { ok: true, token: JSON.parse(payload.toString('utf8')) };
  } catch {
    return { ok: false, error: '设备令牌解析失败' };
  }
}

// ---------- 工具 ----------

function hmacTrunc(secret, data, len) {
  return crypto.createHmac('sha256', secret).update(data).digest().subarray(0, len);
}

export function hashAdminPassword(password) {
  return crypto.createHash('sha256').update(ADMIN_SALT).update(password).digest();
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ALPHA_INDEX = new Map([...ALPHABET].map((c, i) => [c, i]));
// 兼容常见易混淆输入
ALPHA_INDEX.set('O', 0); ALPHA_INDEX.set('o', 0);
ALPHA_INDEX.set('I', 1); ALPHA_INDEX.set('i', 1); ALPHA_INDEX.set('L', 1); ALPHA_INDEX.set('l', 1);

export function crockfordBase32Encode(data) {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of data) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >> bits) & 0x1f];
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 0x1f];
  return out;
}

export function crockfordBase32Decode(text) {
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of text) {
    const v = ALPHA_INDEX.get(ch);
    if (v === undefined) throw new Error(`认证号包含非法字符: ${ch}`);
    buffer = (buffer << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

export function randomLicenseId() {
  return crypto.randomBytes(6);
}

export function randomHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function daysSinceEpoch(ms) {
  return Math.floor(ms / 86_400_000);
}
