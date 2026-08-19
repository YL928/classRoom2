#!/usr/bin/env bash
# ============================================================
# 认证服务 · 一键部署测试脚本（支持 Docker 容器化部署）
# 依据 server/DEPLOY.md「验证部署是否成功」章节实现全链路冒烟测试：
#   服务存活 → 管理登录 → 生成认证号 → 激活 → 校验 →
#   防重放 → 篡改拒绝 → 第二设备拒绝 → 限流 → 清理测试数据
#
# 用法:
#   ./deploy-test.sh docker [管理密码] [端口]     # Docker 模式：构建镜像并容器化测试
#   ./deploy-test.sh [服务器地址] [管理密码]        # 直连模式：测试已部署的服务
# 示例:
#   ./deploy-test.sh docker admin123456 8443
#   ./deploy-test.sh https://auth.example.com yourpassword
# 环境变量:
#   ADMIN_PASSWORD / PORT / BASE_URL 可替代位置参数
#   RATE_LIMIT_TEST=0 跳过限流压测（该步骤会临时耗尽当前 IP 的限流额度）
#   KEEP_CONTAINER=1  测试结束后保留容器与数据卷（便于排查）
#   DOCKER_IMAGE / DOCKER_CONTAINER 自定义镜像与容器名
# 依赖: curl、sed、head、od、date（Docker 模式另需 docker）
# ============================================================

set -uo pipefail

RATE_LIMIT_TEST="${RATE_LIMIT_TEST:-1}"

# ---------- 参数解析：docker / standalone 两种模式 ----------

MODE="${1:-standalone}"
if [[ "$MODE" == "docker" ]]; then
  ADMIN_PASSWORD="${2:-${ADMIN_PASSWORD:-admin123456}}"
  PORT="${3:-${PORT:-8443}}"
  BASE_URL="http://localhost:$PORT"
  DOCKER_IMAGE="${DOCKER_IMAGE:-auth-server:test}"
  DOCKER_CONTAINER="${DOCKER_CONTAINER:-auth-server-test}"
  DOCKER_VOLUME="${DOCKER_VOLUME:-auth-server-test-data}"
else
  MODE="standalone"
  BASE_URL="${1:-${BASE_URL:-http://127.0.0.1:8443}}"
  ADMIN_PASSWORD="${2:-${ADMIN_PASSWORD:-}}"
fi
BASE_URL="${BASE_URL%/}"

if [[ "$MODE" == "standalone" && -z "$ADMIN_PASSWORD" ]]; then
  echo "用法: $0 docker [管理密码] [端口]      # Docker 容器化测试" >&2
  echo "      $0 [服务器地址] [管理密码]       # 直连测试已部署的服务" >&2
  exit 2
fi

PASS=0
FAIL=0
TOKEN=""
TEST_LICENSE_ID=""
TEST_KEY=""
DEVICE_TOKEN=""
TEST_FP="$(printf '%064d' 1)"   # 64 位十六进制测试指纹

# ---------- 工具函数 ----------

ts() { echo "$(( $(date +%s) * 1000 ))"; }
nonce() { head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# 发起 POST 请求，结果写入全局 RESP_CODE / RESP_BODY
api_post() { # $1=path $2=json [$3=Bearer token]
  local path="$1" json="$2" auth=()
  [[ $# -ge 3 && -n "$3" ]] && auth=(-H "Authorization: Bearer $3")
  local resp
  resp="$(curl -s -m 15 -w $'\n%{http_code}' "${auth[@]}" \
    -X POST "$BASE_URL$path" -H 'Content-Type: application/json' -d "$json")"
  RESP_CODE="$(printf '%s' "$resp" | tail -n1)"
  RESP_BODY="$(printf '%s' "$resp" | sed '$d')"
}

# JSON 字段提取（无需 jq）：先匹配字符串值，再匹配数字值
json_field() { # $1=json $2=字段名
  local out
  out="$(sed -n "s/.*\"$2\":\"\\([^\"]*\\)\".*/\\1/p" <<<"$1" | head -n1)"
  if [[ -z "$out" ]]; then
    out="$(sed -n "s/.*\"$2\":\\([0-9]*\\).*/\\1/p" <<<"$1" | head -n1)"
  fi
  printf '%s' "$out"
}

check() { # $1=名称 $2=退出码（0=通过）
  if [[ "$2" == "0" ]]; then
    PASS=$((PASS + 1)); echo "  ✅ $1"
  else
    FAIL=$((FAIL + 1)); echo "  ❌ $1"
  fi
}

# 校验最近一次响应：HTTP 码 + code 字段（$2 为空则只校验 HTTP 码）
resp_has() { # $1=期望HTTP码 $2=期望code字段
  [[ "$RESP_CODE" == "$1" ]] || return 1
  if [[ -n "${2:-}" ]]; then
    [[ "$(json_field "$RESP_BODY" code)" == "$2" ]] || return 1
  fi
  return 0
}

header() { echo; echo "── $1 ──"; }

# ---------- Docker 模式：构建 / 启动 / 等待就绪 / 清理 ----------

docker_available() {
  command -v docker >/dev/null 2>&1 || { echo "❌ 未检测到 docker 命令"; return 1; }
  docker info >/dev/null 2>&1 || { echo "❌ Docker 守护进程不可用（是否已启动 Docker Desktop？）"; return 1; }
}

docker_build() {
  echo "构建镜像 $DOCKER_IMAGE ..."
  docker build -t "$DOCKER_IMAGE" .
}

docker_start() {
  # 清理上次测试的容器与数据卷，保证每次测试环境干净
  docker rm -f "$DOCKER_CONTAINER" >/dev/null 2>&1 || true
  docker volume rm "$DOCKER_VOLUME" >/dev/null 2>&1 || true
  local hmac
  hmac="$(openssl rand -hex 24 2>/dev/null || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  docker run -d --name "$DOCKER_CONTAINER" -p "$PORT:8443" \
    -e ADMIN_PASSWORD="$ADMIN_PASSWORD" \
    -e HMAC_SECRET="$hmac" \
    -e RATE_LIMIT_PER_MINUTE="${RATE_LIMIT_PER_MINUTE:-30}" \
    -e DB_PATH=/app/data/auth.db \
    -e PRIVATE_KEY_PATH=/app/data/keys/ed25519_private.txt \
    -e PUBLIC_KEY_PATH=/app/data/keys/ed25519_public.txt \
    -v "$DOCKER_VOLUME":/app/data \
    "$DOCKER_IMAGE"
}

docker_wait_ready() { # 轮询 server-time，最多 60 秒
  local i code
  for i in $(seq 1 60); do
    code="$(curl -s -m 3 -o /dev/null -w '%{http_code}' "$BASE_URL/api/v1/server-time" 2>/dev/null)"
    [[ "$code" == "200" ]] && return 0
    sleep 1
  done
  echo "❌ 容器启动超时（$BASE_URL），最近日志："
  docker logs "$DOCKER_CONTAINER" 2>&1 | tail -n 20
  return 1
}

docker_cleanup() {
  if [[ "${KEEP_CONTAINER:-0}" != "1" ]]; then
    docker rm -f "$DOCKER_CONTAINER" >/dev/null 2>&1 || true
    docker volume rm "$DOCKER_VOLUME" >/dev/null 2>&1 || true
    echo "已清理测试容器与数据卷"
  else
    echo "KEEP_CONTAINER=1：保留容器 $DOCKER_CONTAINER 供排查"
  fi
}

# ---------- 开始 ----------

echo "=============================================="
if [[ "$MODE" == "docker" ]]; then
  echo "认证服务 Docker 容器化测试"
else
  echo "认证服务部署测试（直连模式）"
fi
echo "服务器: $BASE_URL"
echo "时间:   $(date '+%Y-%m-%d %H:%M:%S %Z')"
echo "=============================================="

if [[ "$MODE" == "docker" ]]; then
  header "0. 构建并启动 Docker 容器"
  docker_available || exit 1
  docker_build || exit 1
  docker_start || { echo "❌ 容器启动失败（检查端口 $PORT 是否被占用）"; exit 1; }
  trap 'docker_cleanup' EXIT
  docker_wait_ready || exit 1
  echo "  ✅ 容器已就绪"
fi

# 1. 服务存活
header "1. 服务存活与时间接口"
api_post "/api/v1/server-time" "{}"
[[ "$RESP_CODE" == "200" ]]; check "server-time 返回 200 (实际: $RESP_CODE)" $?

# 2. 管理登录
header "2. 管理后台登录"
api_post "/api/admin/login" "{\"password\":\"$ADMIN_PASSWORD\"}"
[[ "$RESP_CODE" == "200" ]]; check "登录返回 200 (实际: $RESP_CODE)" $?
TOKEN="$(json_field "$RESP_BODY" token)"
[[ -n "$TOKEN" ]]; check "获取到会话令牌" $?
if [[ -z "$TOKEN" ]]; then
  echo "  登录失败响应: $RESP_BODY"
  echo; echo "测试结束: 无法登录管理后台，中止后续步骤。"
  exit 1
fi

# 3. 生成测试认证号
header "3. 生成测试认证号"
api_post "/api/admin/keys" '{"count":1,"valid_days":30,"max_devices":1,"note":"deploy-test"}' "$TOKEN"
[[ "$RESP_CODE" == "200" ]]; check "生成返回 200 (实际: $RESP_CODE)" $?
TEST_KEY="$(json_field "$RESP_BODY" key)"
TEST_LICENSE_ID="$(json_field "$RESP_BODY" license_id)"
[[ -n "$TEST_KEY" ]]; check "获取到认证号: ${TEST_KEY:-空}" $?

# 4. 激活
header "4. 设备激活"
api_post "/api/v1/activate" "{\"key\":\"$TEST_KEY\",\"fingerprint\":\"$TEST_FP\",\"device_label\":\"deploy-test\",\"ts\":$(ts),\"nonce\":\"$(nonce)\"}"
[[ "$RESP_CODE" == "200" ]]; check "激活返回 200 (实际: $RESP_CODE)" $?
DEVICE_TOKEN="$(json_field "$RESP_BODY" device_token)"
[[ -n "$DEVICE_TOKEN" ]]; check "获取到设备令牌" $?

# 5. 在线校验
header "5. 设备令牌在线校验"
api_post "/api/v1/verify" "{\"device_token\":\"$DEVICE_TOKEN\",\"ts\":$(ts),\"nonce\":\"$(nonce)\"}"
[[ "$RESP_CODE" == "200" ]]; check "校验返回 200 (实际: $RESP_CODE)" $?
[[ "$(json_field "$RESP_BODY" status)" == "valid" ]]; check "校验状态为 valid" $?

# 6. 防重放（同一 nonce 重复使用）
header "6. 防重放"
REPLAY_NONCE="$(nonce)"
REPLAY_JSON="{\"device_token\":\"$DEVICE_TOKEN\",\"ts\":$(ts),\"nonce\":\"$REPLAY_NONCE\"}"
api_post "/api/v1/verify" "$REPLAY_JSON"
api_post "/api/v1/verify" "$REPLAY_JSON"
resp_has 400 REPLAY_DETECTED; check "重复 nonce 被拒绝(REPLAY_DETECTED)" $?

# 7. 篡改令牌
header "7. 篡改设备令牌"
api_post "/api/v1/verify" "{\"device_token\":\"${DEVICE_TOKEN%??}AA\",\"ts\":$(ts),\"nonce\":\"$(nonce)\"}"
resp_has 400 TOKEN_INVALID; check "篡改令牌被拒绝(TOKEN_INVALID)" $?

# 8. 第二台设备（max_devices=1 时应拒绝）
header "8. 第二设备绑定拒绝"
api_post "/api/v1/activate" "{\"key\":\"$TEST_KEY\",\"fingerprint\":\"$(printf '%064d' 2)\",\"device_label\":\"deploy-test-2\",\"ts\":$(ts),\"nonce\":\"$(nonce)\"}"
resp_has 409 KEY_ALREADY_USED; check "第二设备返回 409(KEY_ALREADY_USED)" $?

# 9. 限流（可选，会临时耗尽当前 IP 额度）
if [[ "$RATE_LIMIT_TEST" == "1" ]]; then
  header "9. 限流压测（持续约 5 秒）"
  HIT_429=0
  for _ in $(seq 1 45); do
    code="$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$BASE_URL/api/v1/server-time")"
    [[ "$code" == "429" ]] && HIT_429=$((HIT_429 + 1))
  done
  if [[ "$HIT_429" -gt 0 ]]; then
    PASS=$((PASS + 1)); echo "  ✅ 限流生效（$HIT_429 次请求被限流）"
  else
    FAIL=$((FAIL + 1)); echo "  ❌ 未触发限流（45 次请求全部放行）"
  fi
  echo "  ⚠️ 当前 IP 限流额度已耗尽，需等待 1 分钟后恢复"
else
  echo "  （已跳过，RATE_LIMIT_TEST=0）"
fi

# 10. 清理测试数据
header "10. 清理测试数据"
api_post "/api/admin/revoke" "{\"license_id\":\"$TEST_LICENSE_ID\"}" "$TOKEN"
[[ "$RESP_CODE" == "200" ]]; check "吊销测试认证号 (实际: $RESP_CODE)" $?

# ---------- 汇总 ----------

echo
echo "=============================================="
echo "测试结果: $PASS 通过, $FAIL 失败"
if [[ "$FAIL" -eq 0 ]]; then
  echo "✅ 全部通过，部署正常"
else
  echo "❌ 存在失败项，请检查上方输出与服务端日志"
fi
echo "=============================================="
exit $(( FAIL > 0 ? 1 : 0 ))
