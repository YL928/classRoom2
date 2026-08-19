// 主进程认证模块：
// - 硬件指纹采集（MachineGuid / MAC / 磁盘序列号 / 主机名 / CPU）
// - 激活 / 在线校验（HTTPS，带 ts+nonce 防重放）
// - 设备令牌离线校验（内置 Ed25519 公钥）+ 本地缓存（离线宽限 7 天）

import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import https from 'https';
import os from 'os';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { app } from 'electron';

// ---------- 配置（部署时按需修改） ----------

/** 认证服务器地址：本地开发用 http://localhost:8443，上线改为 HTTPS 域名 */
const AUTH_SERVER_URL = process.env.AUTH_SERVER_URL || 'http://localhost:8443';

/** 服务器 Ed25519 公钥（base64）：必须在服务端首次启动后替换为生成的公钥 */
const AUTH_PUBLIC_KEY =
  process.env.AUTH_PUBLIC_KEY || 'SrTaukrsGF0aTgIMxOhJKXsVZaVdsKWNTjJ4ZS7vlvE=';

/** 指纹盐：防止简单的字典碰撞（非秘密） */
const FP_SALT = 'random-picker-auth-fp-v1';

/** 在线校验间隔：距上次校验 < 24h 直接信任本地缓存 */
const VERIFY_INTERVAL_MS = 24 * 3600 * 1000;
/** 离线宽限：网络不可用时最长离线使用时长 */
const OFFLINE_GRACE_MS = 7 * 24 * 3600 * 1000;

const execAsync = promisify(exec);

// ---------- 硬件指纹采集 ----------

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function macAddresses(): string[] {
  const list: string[] = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets).sort()) {
    for (const net of nets[name] ?? []) {
      if (!net.internal && net.mac && net.mac !== '00:00:00:00:00:00') {
        list.push(net.mac.toUpperCase());
      }
    }
  }
  return [...new Set(list)].slice(0, 2);
}

/** 读取 Windows 注册表 MachineGuid（稳定且唯一） */
async function windowsMachineGuid(): Promise<string | null> {
  try {
    const { stdout } = await execAsync(
      'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
      { timeout: 5000, windowsHide: true }
    );
    const m = stdout.match(/([0-9a-fA-F]{8}-[0-9a-fA-F-]{27,36})/);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

/** 读取主磁盘序列号（部分系统需管理员权限，失败自动降级） */
async function diskSerial(): Promise<string | null> {
  try {
    const { stdout } = await execAsync('wmic diskdrive get serialnumber', {
      timeout: 5000,
      windowsHide: true,
    });
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^serialnumber$/i.test(l));
    const serial = lines[0];
    return serial && serial.length >= 4 ? serial : null;
  } catch {
    return null;
  }
}

/** 计算设备指纹（sha256 哈希，服务端只保存指纹不保存原始硬件信息） */
export async function collectDeviceFingerprint(): Promise<{ fingerprint: string; label: string }> {
  const [guid, disk] = await Promise.all([windowsMachineGuid(), diskSerial()]);
  const macs = macAddresses();
  const host = os.hostname();
  const cpu = os.cpus()[0]?.model ?? '';

  const fingerprint = sha256(FP_SALT + JSON.stringify([guid, disk, macs, host, cpu]));
  return { fingerprint, label: host.slice(0, 80) };
}

// ---------- 认证状态持久化 ----------

interface AuthState {
  deviceToken: string;
  fingerprint: string;
  activatedAt: number;
  expiresAt: number;
  lastVerifiedAt: number;
}

function stateFile(): string {
  return path.join(app.getPath('userData'), 'auth.json');
}

function loadState(): AuthState | null {
  try {
    const raw = fs.readFileSync(stateFile(), 'utf8');
    const data = JSON.parse(raw);
    if (!data.deviceToken) return null;
    return data;
  } catch {
    return null;
  }
}

function saveState(state: AuthState): void {
  fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2));
}

// ---------- 设备令牌本地校验（Ed25519） ----------

function publicKey(): crypto.KeyObject {
  const raw = Buffer.from(AUTH_PUBLIC_KEY.trim(), 'base64');
  return crypto.createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
    format: 'jwk',
  });
}

interface DeviceTokenPayload {
  v: number;
  license_id: string;
  fp: string;
  activated_at: number;
  expires_at: number;
}

function verifyTokenLocally(encoded: string): DeviceTokenPayload | null {
  try {
    const parts = encoded.split('.');
    if (parts.length !== 2) return null;
    const payload = Buffer.from(parts[0], 'base64url');
    const sig = Buffer.from(parts[1], 'base64url');
    if (!crypto.verify(null, payload, publicKey(), sig)) return null;
    return JSON.parse(payload.toString('utf8'));
  } catch {
    return null;
  }
}

// ---------- 服务端请求（ts + nonce 防重放） ----------

function apiRequest(method: 'POST' | 'GET', urlPath: string, body?: unknown): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(AUTH_SERVER_URL + urlPath);
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      url,
      {
        method,
        headers: { 'Content-Type': 'application/json' },
        timeout: 10_000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, data: JSON.parse(raw) });
          } catch {
            reject(new Error('服务器响应解析失败'));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', (e) => reject(new Error(e.message)));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function buildBody(payload: Record<string, unknown>) {
  return {
    ts: Date.now(),
    nonce: crypto.randomBytes(16).toString('hex'),
    ...payload,
  };
}

// ---------- 对外接口（供 IPC 调用） ----------

export interface AuthStatus {
  activated: boolean;
  fingerprint?: string;
  deviceLabel?: string;
  activatedAt?: number;
  expiresAt?: number;
  lastVerifiedAt?: number;
}

export function getAuthStatus(): AuthStatus {
  const st = loadState();
  if (!st) return { activated: false };
  return {
    activated: true,
    fingerprint: st.fingerprint,
    activatedAt: st.activatedAt,
    expiresAt: st.expiresAt,
    lastVerifiedAt: st.lastVerifiedAt,
  };
}

/** 激活：认证号 -> 设备令牌并缓存 */
export async function activate(licenseKey: string): Promise<{ ok: boolean; code: string; message: string }> {
  const { fingerprint, label } = await collectDeviceFingerprint();
  let res;
  try {
    res = await apiRequest('POST', '/api/v1/activate', {
      key: licenseKey.trim(),
      fingerprint,
      device_label: label,
      ...buildBody({}),
    });
  } catch (e) {
    return { ok: false, code: 'NETWORK_ERROR', message: '无法连接认证服务器，请检查网络后重试' };
  }
  const data = res.data;
  if (res.status === 200 && data.ok) {
    saveState({
      deviceToken: data.device_token,
      fingerprint,
      activatedAt: Date.now(),
      expiresAt: data.expires_at,
      lastVerifiedAt: Date.now(),
    });
    return { ok: true, code: 'OK', message: data.message || '激活成功' };
  }
  return { ok: false, code: data.code ?? 'SERVER_ERROR', message: data.message ?? '服务器错误' };
}

export type CheckResult =
  | { ok: true }
  | { ok: false; code: string; message: string };

/** 启动检查：本地校验 + 定期联网校验（带离线宽限） */
export async function checkAuth(): Promise<CheckResult> {
  const st = loadState();
  if (!st) {
    return { ok: false, code: 'NOT_ACTIVATED', message: '本机尚未激活' };
  }

  // 1) 本地校验令牌签名与设备指纹绑定
  const token = verifyTokenLocally(st.deviceToken);
  if (!token || token.fp !== st.fingerprint) {
    return { ok: false, code: 'TOKEN_INVALID', message: '激活凭证无效，请重新激活' };
  }
  if (Date.now() > st.expiresAt) {
    return { ok: false, code: 'KEY_EXPIRED', message: '认证号已过期，请联系管理员续期' };
  }

  // 2) 距上次校验 24h 内直接放行
  if (Date.now() - st.lastVerifiedAt < VERIFY_INTERVAL_MS) {
    return { ok: true };
  }

  // 3) 联网校验
  try {
    const res = await apiRequest('POST', '/api/v1/verify', {
      device_token: st.deviceToken,
      ...buildBody({}),
    });
    if (res.status === 200 && res.data.ok) {
      st.lastVerifiedAt = Date.now();
      saveState(st);
      return { ok: true };
    }
    return { ok: false, code: res.data.code ?? 'SERVER_ERROR', message: res.data.message ?? '校验失败' };
  } catch {
    // 网络失败：允许离线宽限期内继续使用
    if (Date.now() - st.lastVerifiedAt < OFFLINE_GRACE_MS) {
      return { ok: true };
    }
    return { ok: false, code: 'NETWORK_REQUIRED', message: '离线使用期限已过，请联网校验后使用' };
  }
}
