// 客户端公开 API：激活 / 在线校验 / 服务器时间

import {
  decodeLicense,
  verifyLicenseData,
  signDeviceToken,
  verifyDeviceToken,
} from './crypto.js';
import * as db from './db.js';
import { state, checkAndConsumeNonce } from './state.js';
import { ApiError, wrap } from './middleware.js';

const FP_RE = /^[0-9a-f]{64}$/;

/** 提取并校验 body 中的 ts + nonce（防重放） */
function replayGuard(body) {
  const r = checkAndConsumeNonce(body?.ts, body?.nonce);
  if (!r.ok) throw new ApiError(r.code, r.message, 400);
}

/** 激活：认证号 + 设备指纹 -> 设备令牌（Ed25519 签名） */
export const activate = wrap((req, res) => {
  replayGuard(req.body);

  const now = Date.now();
  const { key, fingerprint, device_label } = req.body;

  // 1) 解析认证号（HMAC 完整性校验）
  const decoded = decodeLicense(typeof key === 'string' ? key : '');
  if (!decoded.ok) throw new ApiError('LICENSE_INVALID', '认证号格式错误', 400);
  const verified = verifyLicenseData(decoded.data, state.config.hmacSecret);
  if (!verified.ok) throw new ApiError('LICENSE_INVALID', '认证号无效或已被篡改', 400);
  const licenseId = verified.licenseId.toString('hex');

  // 2) 校验设备指纹合法性
  if (typeof fingerprint !== 'string' || !FP_RE.test(fingerprint)) {
    throw new ApiError('BAD_FINGERPRINT', '设备指纹格式错误', 400);
  }

  // 3) 数据库校验认证号
  const license = db.getLicense(licenseId);
  if (!license) throw new ApiError('LICENSE_INVALID', '认证号不存在', 404);
  if (license.status === db.STATUS_REVOKED) throw new ApiError('LICENSE_REVOKED', '认证号已被吊销', 403);
  if (now > license.expires_at) throw new ApiError('KEY_EXPIRED', '认证号已过期', 403);

  // 4) 设备绑定：同设备重复激活 -> 刷新；新设备 -> 检查绑定数上限
  const binding = db.getBinding(licenseId, fingerprint);
  if (binding) {
    if (binding.status !== db.BINDING_ACTIVE) {
      throw new ApiError('DEVICE_REVOKED', '该设备绑定已被吊销', 403);
    }
  } else {
    const activeCount = db.countActiveBindings(licenseId);
    if (activeCount >= license.max_devices) {
      throw new ApiError('KEY_ALREADY_USED', '认证号已在其他设备上激活，或已达绑定数量上限', 409);
    }
    const label = (typeof device_label === 'string' ? device_label.trim() : '').slice(0, 80) || 'unknown-device';
    db.insertBinding({ licenseId, deviceFp: fingerprint, deviceLabel: label, now });
    if (license.status !== db.STATUS_ACTIVATED) {
      db.setLicenseStatus(licenseId, db.STATUS_ACTIVATED);
    }
  }

  // 5) 签发设备令牌
  const token = {
    v: 1,
    license_id: licenseId,
    fp: fingerprint,
    activated_at: now,
    expires_at: license.expires_at,
  };
  const encoded = signDeviceToken(token, state.keypair.privateKey);

  res.json({ ok: true, device_token: encoded, expires_at: license.expires_at, message: '激活成功' });
});

/** 在线校验：令牌签名、认证号状态、设备绑定是否有效 */
export const verify = wrap((req, res) => {
  replayGuard(req.body);

  const now = Date.now();
  const { device_token } = req.body;
  if (typeof device_token !== 'string' || device_token.length > 4096) {
    throw new ApiError('TOKEN_INVALID', '设备令牌格式错误', 400);
  }
  const parsed = verifyDeviceToken(device_token, state.keypair.publicKey);
  if (!parsed.ok) throw new ApiError('TOKEN_INVALID', parsed.error, 400);
  const token = parsed.token;

  const license = db.getLicense(token.license_id);
  if (!license) throw new ApiError('LICENSE_INVALID', '认证号不存在', 404);
  if (license.status === db.STATUS_REVOKED) throw new ApiError('LICENSE_REVOKED', '认证号已被吊销', 403);
  if (now > license.expires_at) throw new ApiError('KEY_EXPIRED', '认证号已过期', 403);

  const binding = db.getBinding(token.license_id, token.fp);
  if (!binding) throw new ApiError('DEVICE_NOT_BOUND', '设备未绑定此认证号', 403);
  if (binding.status !== db.BINDING_ACTIVE) throw new ApiError('DEVICE_REVOKED', '设备绑定已被吊销', 403);

  db.touchBinding(token.license_id, token.fp, now);

  res.json({
    ok: true,
    status: 'valid',
    activated_at: binding.activated_at,
    expires_at: license.expires_at,
    message: '校验通过',
  });
});

/** 服务器时间（供客户端校准时钟偏差） */
export const serverTime = (req, res) => {
  res.json({ ok: true, ts: Date.now() });
};
