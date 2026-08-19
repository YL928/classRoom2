// 管理后台 API：登录、生成认证号、查看/吊销设备绑定

import {
  buildLicenseData,
  encodeLicense,
  randomLicenseId,
  daysSinceEpoch,
  hashAdminPassword,
  randomHex,
  timingSafeEqual,
} from './crypto.js';
import * as db from './db.js';
import { state } from './state.js';
import { ApiError, wrap } from './middleware.js';

const SESSION_TTL_MS = 12 * 3600 * 1000;

/** 管理登录：校验密码并签发会话令牌 */
export const login = wrap((req, res) => {
  const { password } = req.body || {};
  if (typeof password !== 'string') throw new ApiError('BAD_PASSWORD', '密码错误', 401);
  const input = hashAdminPassword(password);
  if (!timingSafeEqual(input, state.adminPwHash)) {
    throw new ApiError('BAD_PASSWORD', '密码错误', 401);
  }
  const now = Date.now();
  const token = randomHex(32);
  db.createSession(token, now + SESSION_TTL_MS);
  res.json({ ok: true, token, expires_at: now + SESSION_TTL_MS });
});

/** 批量生成认证号（写库，未激活前可吊销） */
export const generate = wrap((req, res) => {
  const { count = 1, valid_days = 365, max_devices = 1, note = '' } = req.body || {};
  const n = Math.min(100, Math.max(1, Number(count) || 1));
  const days = Math.min(3650, Math.max(1, Number(valid_days) || 365));
  const devices = Math.min(10, Math.max(1, Number(max_devices) || 1));
  const noteText = String(note).slice(0, 100);

  const now = Date.now();
  const issuedDays = daysSinceEpoch(now);
  const keys = [];
  for (let i = 0; i < n; i++) {
    const idBytes = randomLicenseId();
    const licenseId = idBytes.toString('hex');
    const data = buildLicenseData(idBytes, issuedDays, days, devices, state.config.hmacSecret);
    const key = encodeLicense(data);
    const expiresAt = now + days * 86_400_000;
    db.insertLicense({ licenseId, key, issuedAt: now, expiresAt, maxDevices: devices, note: noteText });
    keys.push({ key, license_id: licenseId, expires_at: expiresAt });
  }
  res.json({ ok: true, keys });
});

export const listLicenses = (req, res) => {
  res.json({ ok: true, licenses: db.listLicenses() });
};

export const listBindings = (req, res) => {
  const licenses = new Map(db.listLicenses().map((l) => [l.license_id, l]));
  const bindings = db.listBindings().map((b) => {
    const lic = licenses.get(b.license_id);
    return {
      ...b,
      key: lic?.key ?? '',
      license_status: lic?.status ?? '',
    };
  });
  res.json({ ok: true, bindings });
};

/** 吊销认证号（同时吊销其全部设备绑定） */
export const revoke = wrap((req, res) => {
  const { license_id } = req.body || {};
  if (!license_id || !db.getLicense(license_id)) {
    throw new ApiError('LICENSE_INVALID', '认证号不存在', 404);
  }
  db.setLicenseStatus(license_id, db.STATUS_REVOKED);
  db.revokeAllBindings(license_id);
  res.json({ ok: true });
});

/** 恢复认证号（状态回到未激活，可重新激活） */
export const restore = wrap((req, res) => {
  const { license_id } = req.body || {};
  if (!license_id || !db.getLicense(license_id)) {
    throw new ApiError('LICENSE_INVALID', '认证号不存在', 404);
  }
  db.setLicenseStatus(license_id, db.STATUS_UNUSED);
  res.json({ ok: true });
});
