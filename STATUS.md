---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-11-30T14:16:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

修复 Antigravity 派单与停止卡死并恢复 GCE 线上

## 最近完成

- 修复本地与云端 Antigravity 派单与云端项目精准匹配（[`antigravity-dispatcher.ts`](./src/sugent/antigravity-dispatcher.ts)、[`director-synergy-orchestrator.ts`](./src/sugent/director-synergy-orchestrator.ts)、[`steward-host-service.ts`](./src/sugent/steward-host-service.ts)、[`edge-tentacle.ts`](./src/cli/edge-tentacle.ts)、[`amb-steward-fleet.mjs`](./dsh-runtime/plugins/amb-steward-fleet.mjs)、[`gemini-connected-mcp.ts`](./src/sugent/gemini-connected-mcp.ts)）：
  - `launchd` 无 `ANTIGRAVITY_LS_ADDRESS` 时自动走独立 `agy` CLI，适配 `agy 1.5.20` 嵌套 `stream-json` 与 20s 握手超时；显式云端派单与 `gce-remote`/`cloud-hub` 不再被本机在线截胡或落入幽灵节点；
  - 新增 `SUGENT_REMOTE_PROJECT_MAP` / 显式 `remoteProject` 解析、`owner/repo -> repo` 短名优先重试与 PTY 拦截 `Cloud project "..." not found, using the default project`，严格阻止静默落入空白 `CLI Project`。
- 修复网页对话“点击停止永久卡死”（[`chat.js`](./ui/screens/chat.js)、[`api.js`](./ui/lib/api.js)、[`chat-outbox.js`](./ui/lib/chat-outbox.js)、[`live.ts`](./src/web/live.ts)、[`host.ts`](./src/agent/host.ts)、[`manager.ts`](./src/agent/manager.ts)、[`bridge.ts`](./src/agent/bridge.ts)）：
  - 前端 `/stop` 8s 超时、12s 收尾兜底与二击/再按 Esc 强制解锁；后端 `LiveTurns.stop()` 25s 兜底、`closeHarness()` 超时 `SIGKILL` 与 `AgentBridge` 180s 响应体空闲超时。
- 新增回归测试 [`sugent-dispatch-and-stop-guard.unit.test.ts`](./test/sugent-dispatch-and-stop-guard.unit.test.ts)。

## 在途

- [AI] 合入本次修复 PR 至 `main`、重载本机 `edge-tentacle` 并重置 GCE `airtoken-micro` 验证线上恢复
- [观察窗·2026-12-02] 备用机助理微信号 5–7 天移动流量日常养号静默期（关联 P3.6）

## 下一步

1. [AI] 完成 PR 合入、确认 GHCR 新镜像构建、重启本机 `ai.sugent.edge-tentacle` 并验证 GCE `sugent-gce-hub` 与 `airtoken` 恢复健康
2. [我·2026-12-02] 养号满期当天拿备用手机扫一次二维码确认登录助理微信号（关联 P3.7）

## 卡点

- 无（GCE `airtoken-micro` 复位及服务复核执行中）
