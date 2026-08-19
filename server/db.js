// 数据访问层：使用 Node 内置 node:sqlite（DatabaseSync，零原生依赖）。
// 认证号 / 设备绑定 / 管理会话三张表，启用 WAL 提升读写并发。

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const STATUS_UNUSED = 'unused';
export const STATUS_ACTIVATED = 'activated';
export const STATUS_REVOKED = 'revoked';
export const BINDING_ACTIVE = 'active';
export const BINDING_REVOKED = 'revoked';

let db = null;

export function initDb(dbPath) {
  fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS licenses (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      license_id TEXT NOT NULL UNIQUE,
      key        TEXT NOT NULL UNIQUE,
      status     TEXT NOT NULL DEFAULT 'unused',
      issued_at  INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      max_devices INTEGER NOT NULL DEFAULT 1,
      note       TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status);

    CREATE TABLE IF NOT EXISTS bindings (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      license_id      TEXT NOT NULL,
      device_fp       TEXT NOT NULL,
      device_label    TEXT NOT NULL DEFAULT '',
      activated_at    INTEGER NOT NULL,
      last_verified_at INTEGER NOT NULL,
      status          TEXT NOT NULL DEFAULT 'active',
      UNIQUE(license_id, device_fp)
    );
    CREATE INDEX IF NOT EXISTS idx_bindings_license ON bindings(license_id);

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token      TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
  `);
  return db;
}

export function getDb() {
  if (!db) throw new Error('数据库未初始化');
  return db;
}

// ---------- 认证号 ----------

export function insertLicense({ licenseId, key, issuedAt, expiresAt, maxDevices, note }) {
  const stmt = getDb().prepare(
    `INSERT INTO licenses (license_id, key, status, issued_at, expires_at, max_devices, note, created_at)
     VALUES (?, ?, 'unused', ?, ?, ?, ?, ?)`
  );
  stmt.run(licenseId, key, issuedAt, expiresAt, maxDevices, note, issuedAt);
}

export function getLicense(licenseId) {
  return getDb()
    .prepare('SELECT * FROM licenses WHERE license_id = ?')
    .get(licenseId) ?? null;
}

export function setLicenseStatus(licenseId, status) {
  getDb().prepare('UPDATE licenses SET status = ? WHERE license_id = ?').run(status, licenseId);
}

export function listLicenses() {
  return getDb()
    .prepare('SELECT * FROM licenses ORDER BY created_at DESC')
    .all();
}

// ---------- 设备绑定 ----------

export function insertBinding({ licenseId, deviceFp, deviceLabel, now }) {
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO bindings (license_id, device_fp, device_label, activated_at, last_verified_at, status)
       VALUES (?, ?, ?, ?, ?, 'active')`
    )
    .run(licenseId, deviceFp, deviceLabel, now, now);
}

export function getBinding(licenseId, deviceFp) {
  return getDb()
    .prepare('SELECT * FROM bindings WHERE license_id = ? AND device_fp = ?')
    .get(licenseId, deviceFp) ?? null;
}

export function countActiveBindings(licenseId) {
  const row = getDb()
    .prepare(`SELECT COUNT(*) AS c FROM bindings WHERE license_id = ? AND status = 'active'`)
    .get(licenseId);
  return row.c;
}

export function listBindings() {
  return getDb()
    .prepare('SELECT * FROM bindings ORDER BY activated_at DESC')
    .all();
}

export function setBindingStatus(licenseId, deviceFp, status) {
  getDb()
    .prepare('UPDATE bindings SET status = ? WHERE license_id = ? AND device_fp = ?')
    .run(status, licenseId, deviceFp);
}

export function revokeAllBindings(licenseId) {
  getDb()
    .prepare(`UPDATE bindings SET status = 'revoked' WHERE license_id = ?`)
    .run(licenseId);
}

export function touchBinding(licenseId, deviceFp, now) {
  getDb()
    .prepare('UPDATE bindings SET last_verified_at = ? WHERE license_id = ? AND device_fp = ?')
    .run(now, licenseId, deviceFp);
}

// ---------- 管理会话 ----------

export function createSession(token, expiresAt) {
  getDb().prepare('INSERT INTO admin_sessions (token, expires_at) VALUES (?, ?)').run(token, expiresAt);
}

export function validateSession(token, now) {
  const row = getDb().prepare('SELECT expires_at FROM admin_sessions WHERE token = ?').get(token);
  return row !== undefined && row.expires_at > now;
}

export function cleanupSessions(now) {
  getDb().prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(now);
}
