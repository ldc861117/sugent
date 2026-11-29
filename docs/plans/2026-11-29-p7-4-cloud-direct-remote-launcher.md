# Wave P7.4 云端直发发射器、流式异步回执与派单可观测补丁

> 创建时间：2026-11-29
> 状态：已完成并全绿验收

## 商业策略自省四问（Pre-Plan Commercial Reflection Gate）

1. **付费锚点（Why Pay & Moat）**：彻底打通“手机随时随地派单 + 合盖不靠 Mac 中转 + 停顿必达微信拍板”的商业闭环，解决同机部署环境下单机无法重负载编码却又要 24 小时远程调度云端沙盒的痛点。
2. **合规与分发（Distribution & ToS Risk）**：基于官方 `agy --remote-agent --output-format stream-json` 与标准 Google SSH OAuth，零逆向接口、零硬编码凭证，容器内加 `remoteOnly` 硬锁防止误在 GCE 本地跑重任务。
3. **离线退路（Sovereignty Fallback）**：Mac 在线时继续支持本机触手直派全量仓与 `edge:tentacle` 兜底；未挂载云端发射器且本机离线时诚实挂起入队等待，不谎报已发射。
4. **一人公司运维杠杆（OPC Ops Leverage）**：遵循 GCE 零新增常驻容器与零额外常驻内存原则（`310 MB` 可用内存护栏），仅在 `compose.remote-agy.yml` 只读挂载单文件 `agy` 与凭证目录，按需点名拉起、交接流后即退出。

## 本次修复的四个真实断点

1. [edge-tentacle.ts](../../src/cli/edge-tentacle.ts) 漏传 `allowedWorkspaceRoots` 导致仅按 `sidecars` 白名单误杀 `sugent` / `child-self`；同时 `remoteAgent: true` 在 [antigravity-dispatcher.ts](../../src/sugent/antigravity-dispatcher.ts) 不应受本机工作区路径拦截。
2. 将 `agy --remote-agent` 从 60 秒阻塞 `execFile` 升级为 `spawn` + `stream-json` 异步握手托管（含未知 `--project` 自动去参重试一次 + 结束回调通知）。
3. [steward-host-service.ts](../../src/sugent/steward-host-service.ts) 在存在可用发射器时优先云端直发、绕开 Mac 跳转，并给 GCE 加上 `SUGENT_REMOTE_AGENT_ONLY=1` 本地禁止护栏；补齐 `recentCommands` 在 `steward_fleet` 中的可观测返回。
4. 在 [deploy/gce-hub/](../../deploy/gce-hub/README.md) 增加 `compose.remote-agy.yml` 与 `setup-remote-agy.sh`，一键完成零常驻内存挂载。

## 验收门禁

- `npm run typecheck`、`npm run test:sugent` 与 `npm run verify:sugent`（含第 38 节与 `docs:check`）全部通过。
