# Wave P9.4 实盘止血与日常体验收口方案（A1–A4）

- **日期**：2026-11-29
- **阶段定位**：紧随 Wave P9.3 合龙后的零新概念实盘体验止血与闭环修复（不新增架构概念、不破坏上游隔离边界）
- **触发依据**：线上 GCE 常驻中枢网页对话实盘截图暴露的 6 项真实摩擦（总耗时 `6m 46s`、单次 `steward_fleet` `40s` 且漏查 10.5 万轮原话层、`agentapi new-conversation 退出码 1` 吞错/夜间免打扰丢回执/无云端兜底、网页对话框尚不支持粘贴图片、内部字段裸露与公私串台）。

---

## 0. 商业策略自省四问（AGENTS.md §3.3 强制门禁）

| 自省维度 | 核验结论 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 属于**开源引流基座的确定性打磨**，直接抬升“全天候跨渠道不失忆（10.5 万轮原话毫秒级召回）+ 贴图 3 秒参谋 + 云端无缝兜底研发派单”的日活体感，放大 Sugent 相比纯终端编码面板与割裂聊天壳的核心优势。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 100% 合规，仅处理用户主动粘贴/选择的图片（MIME 白名单 `png/jpeg/gif/webp` + 体积硬上限）与本地/官方 `agy --remote-agent` 调度，零非官方逆向接口、零硬编码密钥。 |
| **3. 离线退路（Sovereignty Fallback）** | 在 `mode: "none"` 免登录离线主权模式下，`StereoscopicAtlas` FTS5 直取、`ChatTranscriptRecall` 本地检索、网页本地贴图与本机 `agentapi` 诊断 100% 单机闭环运行。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 零新增后台守护进程与配置项：自动消除 54k 节点全表扫描、透传 `agentapi` 真实错误、夜间免打扰失败回执并入既有晨报队列、符合条件的本机派单失败自动切云端沙盒兜底，进一步降低日常人工排障税。 |

---

## 1. 四项实施任务（A1 + A2 + A3 + A4）

### A1：Web `steward_fleet` 54k 节点快查 + 10.5 万轮原话层贯通 + 工具轨迹可读化
1. [`src/sugent/stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts)：
   - 维护增量 `maxNodeUpdatedMs` 并新增 `listRecentNodes(...)`，避免 [`buildOwnerAgentBrief`](../../src/sugent/steward-host-service.ts) 每轮克隆 5.4 万节点数组；
   - 在 `recallStereoscopic` 中为大库（`nodes.size > 256`）补齐两条快路径：
     - **FTS5 候选直取**：非向量检索且 `atlas_fts` 有命中时，仅对 `<= 256` 候选节点做 ACL/时间信任/词法打分与图邻居扩展，杜绝 5.4 万节点全量扫描；
     - **空查询 Top-K 线性筛选**：空查询按时间信任取前 `maxNodes` 时使用有界 Top-K 堆/插入排序，消除 5.4 万元素全排序分配。
2. [`src/sugent/steward-host-service.ts`](../../src/sugent/steward-host-service.ts) 与 [`dsh-runtime/plugins/amb-steward-fleet.mjs`](../../dsh-runtime/plugins/amb-steward-fleet.mjs)：
   - `recallOwnerPanoramicForDsh(q)` 在非画像查询时跳过冗余的 `buildHolisticOwnerPortraitSnapshot()`（与重复 `syncDuoMembraneToAtlas()`），并接入 `this.chatRecall.recallChatHistory({ query: q, channel: "all", ownerOnly: true, limit: 8 })`，让 Web DSH 对话也能召回 10.5 万轮 Takeout/微信/网页原话；
   - 为 `steward_fleet` 新增 `action: "recall_chat_history"`（支持 `query` / `channel` / `daysBack` / `limit`）。
3. [`src/agent/host.ts`](../../src/agent/host.ts)：
   - 扩展 `summarizeCall` 识别 `steward_fleet` 的 `action`（如 `steward_fleet: recall_memory · ...` / `steward_fleet: panoramic_portrait` / `steward_fleet: overview`），消除前端折叠轨迹空白标签。

### A2：本机派单排障透传 + 免打扰不丢回执 + `AGENTAPI_FAILED` 云端自动兜底
1. [`src/sugent/antigravity-dispatcher.ts`](../../src/sugent/antigravity-dispatcher.ts)：
   - `runExecFile` 在 `err` 发生且 `stderr` 为空时自动回填 `err.message`（如 `ENOENT` / 超时）；
   - `AgentApiRunner.newConversation` 与 `sendMessage` 返回 `stdout`/`stderr`，`AntigravityDispatcher` 将首行诊断摘要拼接到错误消息，终结无信息的 `退出码 1`。
2. [`src/sugent/steward-host-service.ts`](../../src/sugent/steward-host-service.ts) 与 [`src/web/server.ts`](../../src/web/server.ts)：
   - 新增 `recordDeferredOwnerNotice(...)` 将免打扰时段或发送失败的重要回执写入 `ProactiveCadence` 晨报队列（落盘 `atlas.db`），次日 `drainMorning` 自动汇总推送，彻底根除静默丢告警；
   - 新增 `handleEdgeCommandAck(cmdId, input)` 统一承接 `/amb/api/steward/edge/commands/:id/ack`：当本机 `local_antigravity` 派单因 `agentapi`/环境问题失败，且云端具备 `remoteLauncherReady` 且目标仓无未推送本地脏改动时，自动切走 `antigravity_remote_sandbox` 云端沙盒重派（带防循环标记）并回报主理人。

### A3：网页对话框粘贴图片 / 拖拽 / 选图多模态发送闭环
1. [`src/web/server.ts`](../../src/web/server.ts)：
   - `/amb/api/bots/:id/chat` 与 `/chat/stream` 放宽 JSON 上限至 `16 MB`，新增严格校验的 `images` 字段（`image/png|jpeg|gif|webp`，最多 4 张，单张解码 `<= 10 MB`），允许纯图发送（无文字也可发），经 `webEvent` 组装标准 `InboundPart` 复用 `BotRuntime.storeInbound` + `inboundImages` + `steer` 全链路。
2. [`ui/lib/chat-images.js`](../../ui/lib/chat-images.js)、[`ui/lib/api.js`](../../ui/lib/api.js)、[`ui/screens/chat.js`](../../ui/screens/chat.js)、[`ui/css/chat.css`](../../ui/css/chat.css) 与 [`ui/locales/{zh-CN,en}/chat.js`](../../ui/locales/zh-CN/chat.js)：
   - 支持在输入框直接 `Cmd/Ctrl+V` 粘贴截图、拖拽图片进输入框（复用既有 `.composer.drag` 视觉反馈）及点击 `+` 菜单选择图片；
   - 发送前展示可删除缩略图条，发出后在用户消息气泡内展示原图缩略图，页面刷新后自动识别持久化的 `[图片 inbox/...]` 路径经 `/amb/api/conversations/:id/file` 回显缩略图；不将大体积 base64 塞入 `localStorage` outbox。

### A4：LLM 代理首包超时防死等 + 提示词去内部术语与防公私串台
1. [`src/agent/bridge.ts`](../../src/agent/bridge.ts)：
   - 为上游模型代理增加可配置的响应首包超时 `SUGENT_LLM_HEADERS_TIMEOUT_MS`（默认 `120_000 ms`，范围 `15_000–600_000 ms`），收到响应头即刻清除计时器（不打断长流式生成），避免坏连接白白死等 5 分钟。
2. [`src/sugent/steward-host-service.ts`](../../src/sugent/steward-host-service.ts)：
   - 净化 `buildOwnerAgentBrief` 里的底层架构词，明确要求回复用自然人话（禁露 `relationalGrounding`、`hasDuoMemory`、`宿主机回环`、`ecmd-*` 等内部实现词），且私人/关系话题不顺手调用 `overview` 将无关编码工单报错硬插回复尾部；引导使用 `steward_fleet(action='recall_chat_history')` 查历史原话。

---

## 2. 验收门禁（DoD）

- 新增专项测试 [`test/sugent-p9-4-live-friction-and-web-image-paste.unit.test.ts`](../../test/sugent-p9-4-live-friction-and-web-image-paste.unit.test.ts) 覆盖 A1–A4 全部核心路径与回归边界；
- 在 [`scripts/verify-sugent.mjs`](../../scripts/verify-sugent.mjs) 增加 Wave P9.4 契约验收段；
- `npm run typecheck`、`npm run test:sugent`、`npm run verify:sugent` 100% 全绿；
- 更新 [`docs/decisions/steward-notes.md`](../decisions/steward-notes.md) 与根目录 [`STATUS.md`](../../STATUS.md)。
