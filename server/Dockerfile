# 认证服务容器镜像（Node 22 + 内置 SQLite，零原生依赖）
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8443 \
    DB_PATH=/app/data/auth.db \
    PRIVATE_KEY_PATH=/app/data/keys/ed25519_private.txt \
    PUBLIC_KEY_PATH=/app/data/keys/ed25519_public.txt

WORKDIR /app

# 先复制依赖清单以利用 Docker 构建缓存
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund

# 复制源码
COPY index.js config.js crypto.js db.js state.js middleware.js api.js admin.js admin.html ./

RUN mkdir -p /app/data

EXPOSE 8443
VOLUME ["/app/data"]

HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=12 \
  CMD wget -q -O /dev/null http://127.0.0.1:8443/api/v1/server-time || exit 1

CMD ["node", "index.js"]
