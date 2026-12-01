# Sugent 本地 Antigravity 桌面直连派工与 CLI 权限/假完工闭环加固方案

> 日期：2026-12-01 | 状态：已完成 | 关联阶段：Wave P7/P9.4/P10+ 本地派工链路加固

---

## 0. 商业策略自省四问（AGENTS.md §3.3 强制门禁）

| 自省维度 | 核心拷问与结论 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | **开源引流基座**：本地 Antigravity 桌面 Sidecar 桥接、精确项目归属匹配、`agy` CLI 会话级权限同步及诚实中断/假完工拦截全部 100% 开源透明。**商业付费增值**：彻底打通「手机微信 / Web 唯一大脑 -> 本机 Antigravity 桌面端可视化施工 -> 阻塞秒级推拍板卡 / 干净仓自动兜底」的免盯盘体验，让主理人打开 Antigravity 桌面端即可看见并接管派单，消除“桌面无显示 + 静默假完工”的看护税。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 严格复用 Antigravity 官方公开机制：`ConversationService`（`CreateConversation` / `GetConversation` / `UpdateConversation`）、`agentapi send-message` 与官方 `~/.gemini/config/sidecars/` 托管边车（`127.0.0.1` 回环随机端口 + 32 字节 Bearer Token `0o600` 持久化）。严禁传入 `--dangerously-skip-permissions`，CLI 兜底仅按用户已开启的本地策略生成最小会话级 `--settings` 与 `--project`。 |
| **3. 离线退路（Sovereignty Fallback）** | `mode: "none"` 免登录离线主权模式下，本地 `edge-tentacle`、Sidecar 桥接与 `AntigravityDispatcher` 100% 在本机回环运行，无任何外部云端强依赖或遥测。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 通过一次性幂等安装命令（`npm run edge:desktop-sidecar:install`）将桥接进程托管给 Antigravity 自身 Sidecar 生命周期，随桌面端启停自动注入 `ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN`，零额外常驻 LaunchAgent 运维负担。 |

---

## 1. 实盘根因复盘（会话 `60046637-49fc-4295-95c0-ac7823cc5238`）

1. **桌面列表不可见与项目归属错位**：
   - `edge-tentacle` 运行在 macOS `launchd` 下，环境变量不含 `ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN`，导致 `shouldPreferAgyForLocal()` 总是跳过桌面端并回退到无头 `agy` CLI。
   - `agy` CLI 落入 `~/.gemini/antigravity-cli` 独立轨迹库及 `default-cli-project`；桌面 `ConversationService/GetConversation` 返回 `not_found`，影子行标题为空（`title: ""`）导致显示为 `60046637` 且未跨表面去重。
2. **第 2 步软拒绝导致假完工（`7 steps / 22s / dirtyCount=0`）**：
   - 用户在 `~/.gemini/config/config.json` 开启了 `AGENT_PERMISSION_PRESET_TURBO`，但 `~/.gemini/antigravity-cli/settings.json` 不存在，CLI 默认回退为 `toolPermission=request-review`。
   - 首条 `Bash` 命令触发 `Print mode: soft-denying tool confirmation "Bash" at step 2` -> `CancelCascadeInvocation` -> `agy` 仍以退出码 `0` 退出。
   - `parseAgyStreamFinalOutcome` 与 `inspectSessionPauseAndSummary` 未识别软拒绝与末尾 `ERROR` 步；`EdgeTentacleRunner` 在异步拉起瞬间即回执 `completed` 且 `postRemoteSessionStop` 未补传终端 `/ack`；`ingestDirectSessionStop` 默认对本地回调施加 60 秒 `unviewedGraceMs` 吞掉了即刻停顿通知。

---

## 2. 架构设计

### 2.1 官方 Sidecar 回环桌面桥（`src/sugent/antigravity-desktop-bridge.ts`）
- `resolveLocalAntigravityProjectMatch`：扫描 `~/.gemini/config/projects/*.json`，过滤侧车与虚拟默认项目，按精确目录集合匹配优先（单仓 `sugent` 命中 `522706a6-...`，绝不误落多仓联合项目 `sugent+Andy-web`）。
- `startSugentDesktopBridgeServer` + `src/cli/antigravity-desktop-sidecar.ts`：由 Antigravity Sidecar 托管启动，绑定 `127.0.0.1` 随机端口并写入 `0o600` 状态文件，代理 `ConversationService`（`CreateConversation` / `GetConversation` / `UpdateConversation`）与 `agentapi send-message`。
- `stageSugentDesktopBridgeSidecar`：幂等写入 `~/.gemini/config/sidecars/sugent-desktop-bridge/sidecar.json` 并无损合并启用 `config.json`（保留备份 `.sugent.bak`）。

### 2.2 桌面优先调度 × CLI 权限/项目同步 × 真实状态感知
- `AntigravityDispatcher` 本地新建会话优先连接桌面桥调用 `CreateConversation(projectId, title, prompt, tags)`，并后台轮询 `GetConversation` 至 `RUN_STATE_IDLE`/`CANCELLING` 后结合制品检查触发 `onBackgroundComplete`；本地续传优先探测桌面桥 `GetConversation`，桌面会话走 `sendMessage`，CLI-only 会话（如 `60046637`）无缝透传 `agy` CLI。
- `buildSafeAgyCliArgv` 支持在本地/远端均传入 `--project` 与 `--settings`，由 `resolveLocalAgySessionSettings` 只读映射用户 `config.json` 权限配置（严禁 `--dangerously-skip-permissions`）。
- `parseAgyStreamFinalOutcome` 拦截工具权限软拒绝、`CancelCascadeInvocation` 与 `WAITING` 状态；`inspectSessionPauseAndSummary` 识别 `transcript.jsonl` 末尾 `ERROR` 步；`AntigravityStateReader` 派生 `preview` 标题并去重 `CORTEX_TRAJECTORY_SOURCE_CLI` 影子行。
- `EdgeTentacleRunner` 对异步任务先回执 `accepted`，终态由 `postRemoteSessionStop` 补发 `completed`/`failed` `/ack` 与 `unviewedGraceMs: 0` 的 `session-stop`，`ingestDirectSessionStop` 对 `error_blocked` 强制零延迟通知且 `handleEdgeCommandAck` 将权限拒绝纳入干净仓云端兜底范围。
