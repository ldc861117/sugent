#!/usr/bin/env bash
# 在 GCE 宿主机检查并一次性就绪 `agy --remote-agent` 零常驻内存云端直发器
set -euo pipefail

AGY_BIN="${SUGENT_HOST_AGY_BIN:-}"
if [ -z "$AGY_BIN" ]; then
  for cand in "./bin/agy" "$HOME/.gemini/bin/agy" "$HOME/.local/bin/agy" "/usr/local/bin/agy"; do
    if [ -x "$cand" ]; then
      AGY_BIN="$cand"
      break
    fi
  done
fi

echo "=== 1. GCE 宿主机内存与挂载检查 ==="
free -m || true
if [ -z "$AGY_BIN" ] || [ ! -x "$AGY_BIN" ]; then
  echo "未找到 Linux 版 agy CLI 二进制（推荐放在 ./bin/agy 或 ~/.gemini/bin/agy）。" >&2
  echo "提示：也可通过 SUGENT_HOST_AGY_BIN 指定路径。" >&2
  exit 1
fi
echo "检测到 agy 二进制：$AGY_BIN ($("$AGY_BIN" --version 2>/dev/null || echo 'version ok'))"

echo ""
echo "=== 2. 叠加挂载（使用 Docker 命名卷 sugent-node-home:/home/node 防 uid 权限错配） ==="
echo "  docker compose -f compose.yml -f compose.remote-agy.yml up -d"

echo ""
echo "=== 3. 验证容器内云端沙盒登录态 ==="
if docker exec sugent-gce-hub /usr/local/bin/agy models </dev/null >/dev/null 2>&1; then
  echo "容器内 agy 凭证校验通过（支持 Watchtower 自动滚动升级持久化）。"
else
  echo "尚未检测到有效 OAuth 登录态，请在终端执行一次无浏览器 PTY 授权："
  echo "  docker exec -it -e SSH_CONNECTION=\"1 1 1 1\" -e TERM=xterm-256color sugent-gce-hub /usr/local/bin/agy"
  echo "按 Enter 打印 Google 授权 URL 到电脑浏览器确认，再把授权码贴回终端完成首次引导。"
  exit 2
fi
