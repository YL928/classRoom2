# 认证服务 · 生产部署说明

本文档覆盖认证服务的完整部署流程，重点说明**服务端公钥的获取与客户端配置**（这是首次部署最容易出错的一环），以及生产环境的安全加固。

---

## 目录

1. [部署前准备](#1-部署前准备)
2. [首次启动与密钥生成](#2-首次启动与密钥生成)
3. [公钥配置（关键步骤）](#3-公钥配置关键步骤)
4. [生产环境安全加固](#4-生产环境安全加固)
5. [验证部署是否成功](#5-验证部署是否成功)
6. [日常运维](#6-日常运维)
7. [常见问题](#7-常见问题)

---

## 1. 部署前准备

| 项目 | 要求 |
| --- | --- |
| Node.js | ≥ 22.5（内置 `node:sqlite`，零原生依赖） |
| 系统 | Linux / Windows / macOS 均可 |
| 公网 | 建议通过反向代理暴露 HTTPS 443 端口 |
| 域名 | 用于 HTTPS 证书（如已有证书可跳过） |

复制环境变量模板：

```bash
cd server
npm install
cp .env.example .env
```

`.env` 中必改的三项（生产环境）：

```ini
ADMIN_PASSWORD=替换为强密码
HMAC_SECRET=替换为一长串随机字符
RATE_LIMIT_PER_MINUTE=30
```

生成随机密钥的参考命令（Linux/macOS）：

```bash
openssl rand -hex 32   # 用作 HMAC_SECRET
```

---

## 2. 首次启动与密钥生成

```bash
npm start
```

首次启动会**自动生成 Ed25519 密钥对**，输出如下：

```
[auth] 已生成 Ed25519 密钥对: keys/ed25519_private.txt, keys/ed25519_public.txt
[auth] 请将公钥文件内容嵌入客户端常量 AUTH_PUBLIC_KEY
[auth] 管理后台: http://localhost:8443/admin
[auth] 客户端公钥(base64，嵌入客户端 AUTH_PUBLIC_KEY):
<一串base64字符，例如 SrTaukrsGF0aTgIMxOhJKXsVZaVdsKWNTjJ4ZS7vlvE=>
```

> ⚠️ **密钥对只在首次启动时生成**，之后每次启动都会复用。请妥善备份 `keys/` 目录：
> - `keys/ed25519_private.txt`：私钥，**必须保密**，泄露等于可伪造设备令牌
> - `keys/ed25519_public.txt`：公钥，需嵌入客户端，公开无风险
>
> 若私钥丢失，服务端换新密钥后，所有已激活设备的本地缓存令牌将失效，需要重新激活。

---

## 3. 公钥配置（关键步骤）

公钥的作用：客户端用它**离线验证**服务器签发的设备令牌，防止本地缓存被篡改伪造。

### 3.1 获取公钥

两种方式，内容一致：

1. 从启动日志复制 `客户端公钥(base64…)` 下方那一行；
2. 读取文件：`cat keys/ed25519_public.txt`。

### 3.2 填入客户端

打开客户端源码 `src/electron/auth.ts`（构建前）：

```ts
/** 服务器 Ed25519 公钥（base64）：必须在服务端首次启动后替换为生成的公钥 */
const AUTH_PUBLIC_KEY = '替换为第 3.1 步获取的公钥';

/** 认证服务器地址：本地开发用 http://localhost:8443，上线改为 HTTPS 域名 */
const AUTH_SERVER_URL = 'https://auth.your-domain.com';
```

| 配置项 | 值 | 说明 |
| --- | --- | --- |
| `AUTH_PUBLIC_KEY` | 服务端 `keys/ed25519_public.txt` 的内容 | 与服务器私钥一一对应，**不匹配则客户端无法离线校验，会反复要求联网** |
| `AUTH_SERVER_URL` | 生产环境为 HTTPS 地址，如 `https://auth.your-domain.com` | 客户端所有激活/校验请求的目标 |

### 3.3 校验配置是否匹配

替换后重新构建客户端（`npm run build`）。用如下方法确认公钥正确：

- 登录管理后台 → 生成一个测试认证号 → 在客户端激活成功即说明配置正确；
- 若激活报「激活凭证无效」或反复要求联网，通常是公钥与服务器不匹配（见[常见问题](#7-常见问题)）。

---

## 4. 生产环境安全加固

### 4.1 启用 HTTPS（推荐反向代理）

方案 A：Nginx 反向代理（推荐，证书续期简单）

```nginx
server {
    listen 443 ssl;
    server_name auth.your-domain.com;

    ssl_certificate     /etc/letsencrypt/live/auth.your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/auth.your-domain.com/privkey.pem;

    client_max_body_size 64k;

    location / {
        proxy_pass http://127.0.0.1:8443;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;   # 使限流取到真实客户端 IP
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

> 服务端已开启 `app.set('trust proxy', true)`，反代场景下 IP 限流能正确识别真实客户端。

方案 B：服务直启 HTTPS

```ini
TLS_CERT=/etc/ssl/auth.your-domain.com/fullchain.pem
TLS_KEY=/etc/ssl/auth.your-domain.com/privkey.pem
```

证书申请（Let's Encrypt + Caddy 自动续期最简单，也可用 certbot）。

### 4.2 其他加固项

- [ ] 修改 `ADMIN_PASSWORD` 为强密码
- [ ] 修改 `HMAC_SECRET` 为随机长字符串
- [ ] 服务器防火墙仅放行 443（反向代理）或 8443（直启）
- [ ] 私钥文件权限收紧：`chmod 600 keys/ed25519_private.txt`
- [ ] 数据库定期备份：`auth.db`（WAL 模式，备份前执行 `PRAGMA wal_checkpoint` 或直接复制 `auth.db` + `auth.db-wal`）
- [ ] 不要提交 `.env` 与 `keys/` 到版本库（已加入 `.gitignore`）

---

## 5. 验证部署是否成功

一键测试脚本（全链路冒烟测试，含服务存活/登录/生成/激活/校验/防重放/篡改拒绝/限流）：

```bash
# 赋予执行权限（首次）
chmod +x deploy-test.sh

# 运行（参数：服务器地址 + 管理密码）
./deploy-test.sh https://auth.example.com yourpassword

# 跳过限流压测（该步骤会临时耗尽当前 IP 限流额度）
RATE_LIMIT_TEST=0 ./deploy-test.sh https://auth.example.com yourpassword

# Docker 模式：本地构建镜像并容器化测试（测试环境快速验证，参数：docker + 管理密码 + 端口）
./deploy-test.sh docker admin123456 8443

# 测试结束后保留容器与数据卷（便于排查，默认自动清理）
KEEP_CONTAINER=1 ./deploy-test.sh docker admin123456 8443
```

> 脚本退出码：0 = 全部通过；1 = 存在失败项；2 = 参数缺失。测试产生的认证号会自动吊销清理。

Docker 模式说明：
- 依赖 Docker（`docker info` 可用），需在 `server/` 目录执行；首次运行会自动构建镜像并拉取数据卷
- 数据库、Ed25519 密钥对、管理员会话均落在数据卷 `/app/data`，测试结束自动清理（`KEEP_CONTAINER=1` 可保留）
- 也可用 Compose 手动启动（同目录 `.env` 可覆盖 `ADMIN_PASSWORD`/`HMAC_SECRET`/`RATE_LIMIT_PER_MINUTE`/`PORT`）：

```bash
cd server
docker compose up -d --build     # 启动后访问 http://localhost:8443/admin
docker compose logs -f           # 查看日志
docker compose down -v           # 停止并删除数据卷
```

手动验证（等价命令）：

```bash
# 1) 服务存活与时间接口（反代则替换为 https://auth.your-domain.com）
curl http://127.0.0.1:8443/api/v1/server-time

# 2) 管理后台可登录
curl -X POST http://127.0.0.1:8443/api/admin/login \
  -H 'Content-Type: application/json' \
  -d '{"password":"你的管理密码"}'
# 返回 {"ok":true,"token":"…"} 即正常

# 3) 限流生效（1 分钟内请求数超过上限返回 429）
```

浏览器访问 `https://auth.your-domain.com/admin`，登录后生成 1 个测试认证号，在客户端激活验证全链路。

---

## 6. 日常运维

| 操作 | 方式 |
| --- | --- |
| 生成认证号 | 管理后台 → 生成认证号（数量/有效期/可绑定设备数/备注） |
| 吊销 | 管理后台 → 认证号列表 → 吊销（同时吊销全部设备绑定，客户端下次校验即失效） |
| 恢复 | 管理后台 → 吊销状态 → 恢复（回到未激活，可重新激活） |
| 查看设备绑定 | 管理后台 → 设备绑定（认证号、指纹前 12 位、设备备注、激活/最近校验时间、状态） |
| 会话清理 | 自动（每 10 分钟清理过期管理会话） |
| 重启服务 | `npm start`（建议用 pm2/systemd 守护） |

pm2 示例：

```bash
npm install -g pm2
pm2 start server/index.js --name auth-server --cwd server
pm2 save && pm2 startup
```

---

## 7. 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| 客户端反复提示联网校验/激活凭证无效 | 客户端 `AUTH_PUBLIC_KEY` 与服务端公钥不匹配。重新核对启动日志或 `keys/ed25519_public.txt` 后重新打包 |
| 激活报「认证号无效」 | 认证号被篡改、已吊销、已过期或格式输入错误；服务端重建密钥对后旧认证号全部失效（需重新生成） |
| 激活报「已在其他设备激活」 | 该认证号绑定数已达上限；可提高可绑定设备数或对用户核发新认证号 |
| 管理后台登录被拒 | `ADMIN_PASSWORD` 变更后未重启服务，或会话过期（重新登录即可） |
| 激活/校验返回 429 | 触发限流，等待 1 分钟再试，或调大 `RATE_LIMIT_PER_MINUTE` |
| 客户端无法连接服务器 | 检查 `AUTH_SERVER_URL` 协议与端口、防火墙、反向代理配置 |
| 误删 keys 目录 | 服务端会重新生成新密钥对，但**所有已激活客户端需要重新激活**；建议定期备份 |
