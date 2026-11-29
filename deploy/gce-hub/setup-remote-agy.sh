#!/usr/bin/env bash
# 在 GCE 宿主机检查并一次性就绪 `agy --remote-agent` 零常驻内存云端直发器
set -euo pipefail

AGY_BIN="${SUGENT_HOST_AGY_BIN:-}"
if [ -z "$AGY_BIN" ]; then
  for cand in "$HOME/.gemini/bin/agy" "$HOME/.local/bin/agy" "/usr/local/bin/agy"; do
    if [ -x "$cand" ]; then
      AGY_BIN="$cand"
      break
    fi
  done
fi

echo "=== 1. GCE 宿主机内存与挂载检查 ==="
free -m || true
if [ -z "$AGY_BIN" ] || [ ! -x "$AGY_BIN" ]; then
  echo "未找到 agy CLI 二进制。请先在宿主机安装 Linux 版 agy CLI。" >&2
  echo "提示：也可通过 SUGENT_HOST_AGY_BIN 指定绝对路径。" >&2
  exit 1
fi
echo "检测到 agy 二进制：$AGY_BIN ($("$AGY_BIN" --version 2>/dev/null || echo 'version ok'))"

CLI_DIR="${SUGENT_HOST_GEMINI_CLI_DIR:-$HOME/.gemini/antigravity-cli}"
mkdir -p "$CLI_DIR"
# 确保容器内 uid=1000 (node) 可读写刷新后的凭证与本地日志缓存
chmod 755 "$HOME/.gemini" "$CLI_DIR" 2>/dev/null || true

echo ""
echo "=== 2. 验证远程云端沙盒登录态 ==="
if "$AGY_BIN" models </dev/null >/dev/null 2>&1; then
  echo "agy 凭证校验通过。"
else
  echo "尚未检测到有效 OAuth 登录态，请先交互运行一次完成无浏览器授权："
  echo "  $AGY_BIN --remote-agent -p \"ping\" </dev/null"
  echo "按终端提示复制 URL 到电脑浏览器确认，并把授权码贴回终端。"
  exit 2
fi

echo ""
echo "=== 3. 挂载进 sugent-gce-hub（零新增容器 / 平时 0 MB 常驻内存） ==="
echo "请确认 Docker 容器内 node (uid 1000) 对 $CLI_DIR 具备读写权限，然后执行："
echo "  SUGENT_HOST_AGY_BIN=\"$AGY_BIN\" SUGENT_HOST_GEMINI_CLI_DIR=\"$CLI_DIR\" docker compose -f compose.yml -f compose.remote-agy.yml up -d"
