# Wave P7.4 云端直发发射器、流式异步回执与派单可观测补丁

> 创建时间：2026-11-29
> 状态：已完成并全绿验收

## 商业策略自省四问（Pre-Plan Commercial Reflection Gate）

1. **付费锚点（Why Pay & Moat）**：彻底打通“手机随时随地派单 + 合盖不靠 Mac 中转 + 停顿必达微信拍板”的商业闭环，解决同机部署环境下单机无法重负载编码却又要 24 小时远程调度云端沙盒的痛点。
2. **合规与分发（Distribution & ToS Risk）**：基于官方 `agy --remote-agent -i` PTY 驱动与标准 Google SSH OAuth，零逆向接口、零硬编码凭证，容器内加 `remoteOnly` 硬锁防止误在 GCE 本地跑重任务。
3. **离线退路（Sovereignty Fallback）**：Mac 在线时继续支持本机触手直派全量仓与 `edge:tentacle` 兜底；未挂载云端发射器且本机离线时诚实挂起入队等待，不谎报已发射。
4. **一人公司运维杠杆（OPC Ops Leverage）**：遵循 GCE 零新增常驻容器与零额外常驻内存原则（`310 MB` 可用内存护栏），仅在 `compose.remote-agy.yml` 只读挂载单文件 `agy` 与凭证目录，按需点名拉起、交接流后即退出。

## 本次修复的四个真实断点

1. [edge-tentacle.ts](../../src/cli/edge-tentacle.ts) 漏传 `allowedWorkspaceRoots` 导致仅按 `sidecars` 白名单误杀 `sugent` / `child-self`；同时 `remoteAgent: true` 在 [antigravity-dispatcher.ts](../../src/sugent/antigravity-dispatcher.ts) 不应受本机工作区路径拦截。
2. 实测 `agy 1.5.20` 明确拒绝 `--remote-agent` 与 `-p/--print` 混用，因此将 `agy --remote-agent` 升级为 `AntigravityDispatcher` Python PTY 驱动 `-i <prompt>` 异步握手托管（实时读 `cli.log` `Created conversation <UUID>`、自动处理首次引导、未知 `--project` 自动去参重试一次、结束回调通知并自动 `/exit` 保持 `0 MB` 常驻占用）。
3. [steward-host-service.ts](../../src/sugent/steward-host-service.ts) 在存在可用发射器时优先云端直发、绕开 Mac 跳转，并给 GCE 加上 `SUGENT_REMOTE_AGENT_ONLY=1` 本地禁止护栏；补齐 `recentCommands` 在 `steward_fleet` 中的可观测返回。
4. 在 [deploy/gce-hub/](../../deploy/gce-hub/README.md) 使用 `compose.remote-agy.yml`（`./bin/agy` 只读挂载 + `sugent-node-home:/home/node` 命名卷防 uid 错配）与 `setup-remote-agy.sh`，一键完成零常驻内存挂载与容器内 OAuth 校验。

## 验收门禁

- `npm run typecheck`、`npm run test:sugent` 与 `npm run verify:sugent`（含第 38 节与 `docs:check`）全部通过。
