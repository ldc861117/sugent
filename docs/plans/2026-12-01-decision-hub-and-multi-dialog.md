# Sugent 统一参谋决策闭环（Needs you）与侧栏并行多对话实施方案

> 日期：2026-12-01 | 状态：实施中 | 关联阶段：Wave P10+ 体验闭环深化

---

## 0. 商业策略自省四问（AGENTS.md §3.3 强制门禁）

| 自省维度 | 核心拷问与结论 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | **开源引流基座**：本地多议题并行工作台、呈批五要素聚合与线程内讨论闭环 100% 开源开放，彻底消除“多 Agent 看护税”与“单通道阻塞”。**商业付费增值**：相比大厂办公全家桶与纯代码并发面板（T3 Code），Sugent 将五维生命账本、关系红线墓碑（`StereoscopicAtlas`）与 15 秒防社死反悔窗前置注入每一张决策卡，构成跨模型不失忆的高确定性决策护城河，并通过 `Auth Broker` E2EE 漫游把待拍板卡与回执同步至移动端。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 纯本地 TypeScript + Preact ESM 架构，零新增原生依赖与系统弹窗，不影响 macOS 公证 / Windows 签名与既有 `app.asar` 只读边界；外事回复仍严格经过 `conciergeBridge` 15 秒冷静期与二次确认闸门。 |
| **3. 离线退路（Sovereignty Fallback）** | `mode: "none"` 免登录离线模式下，本地 SQLite（`atlas.db` KV 与 `Store`）完整承载 `WebDialogThreadRegistry` 与 `SugentDecisionHub`，规则与背景检索全部零外部网络/零强依赖 LLM 确定性运行。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 收口 `Steward Hub` 与右下角浮动抽屉的重复审批队列到单一 `Needs you` 入口，减少 3 处维护面；采用薄适配器接入 `App` 与 `server.ts`，确保双上游合并零冲突、单人维护半径收敛。 |

---

## 1. 核心架构与数据契约

### 1.1 唯一大脑 × 并行多议题（`src/sugent/dialog-threads.ts`）

- **唯一大脑共享**：所有 Web 议题线程（`console` 主对话 + `dlg-<ts36>-<hex4>` 并行议题）均通过 `PostTurnDigester` 与 `StereoscopicAtlas` 共享同一套五维立体记忆与人格宪章。
- **执行与上下文隔离**：
  - Web 会话 ID 由硬编码 `${botId}:web:console` 扩展为 `${botId}:web:${threadId}`（主对话保留 `"console"` 100% 向后兼容）。
  - 严格通过 `isUserWebThreadId(peerId)` 过滤用户议题（`peerId === "console" || /^dlg-[a-zA-Z0-9_-]{1,60}$/.test(peerId)`），排除 `ops-cmd-*` 等内部系统会话。
  - `app.queue` 按 `web:${botId}:${threadId}` 隔离、`LiveTurns` 与 `BotRuntime.tails` 按 `conversationId` 隔离，不同线程可真并发流式执行而不互相触发 `steer()` 串词。

### 1.2 统一参谋决策闭环（`src/sugent/decision-hub.ts`）

- **单一收口**：合并两类待决策源：
  1. 上游 AMB 底座来源（`approval`、`question`、`failed` 任务、`rule`、`suggest`、`delivery`、`budget`、`login`）。
  2. Sugent 幕僚决策闸门（`steward:concierge:*`、`steward:cooling:*`、`steward:group-digest:*`、`steward:vibe:*`、`steward:ag-pause:*`、`steward:autonomy:*`、`steward:skill:*`、`steward:mind:*`、`steward:disambig:*`）。
- **参谋五要素结构（`DecisionBriefItem`）**：
  1. `whyAndOrigin`：触发来源、前置步骤、原文或所属任务/项目入口。
  2. `contextAndGuardrails`：零 LLM 确定性检索 `StereoscopicAtlas` 与 `StewardshipLedger`（关系禁忌、承诺冲突、红线墓碑）。
  3. `recommendation`：`recommendedActionId` + 一句话推荐理由与利弊。
  4. `options[].consequencePreview`：每个按钮写明下游触发动作、影响面与可逆冷静期；支持内联自定义回复/草稿改写。
  5. `receipts`（`DecisionReceiptRecord`，持久化于 `atlas.db` KV `decision_hub_receipts_v1`，上限 50 条、TTL 7 天）：拍板后记录下游执行状态（`succeeded` / `cooling` / `failed`）并在 `#/needs` 底部展示可折叠回执追踪区。
- **「先聊聊（Discuss）」闭环**：
  - `POST /steward/decisions/:id/discuss` 拉起或复用绑定 `linkedDecisionId` 的 `dlg-*` 议题并预置五要素简报。
  - `buildOwnerAgentBrief(conversationId)` 注入当前绑定决策上下文；模型可通过 `steward_fleet(action="decision_hub", subAction="list"|"inspect"|"act")` 在对话确认后直接确定性拍板并核销原卡片。

---

## 2. 接口与界面契约

- **后端 HTTP API**：
  - `GET /amb/api/steward/dialogs?bot=<botId>` / `POST /amb/api/steward/dialogs` / `PATCH /amb/api/steward/dialogs/:threadId` / `DELETE /amb/api/steward/dialogs/:threadId`
  - `GET /amb/api/steward/decisions` / `POST /amb/api/steward/decisions/:id/act` / `POST /amb/api/steward/decisions/:id/discuss`
  - `GET|POST /amb/api/bots/:id/chat`、`/chat/stream`、`/chat/live`、`/chat/model` 均支持可选 `thread` / `threadId`（默认 `"console"`）。
  - `POST /amb/api/attention/:id/:action` 对 `steward:*` 自动委派至 `SugentDecisionHub.act()`。
- **前端视图收敛**：
  - **左侧栏（`ui/screens/sidebar.js`）**：`Chat` 行集成 `+` 新建议题按钮，下方展示主对话与活跃并行议题（含运行脉冲点、讨论徽标、重命名与删除）。
  - **`Needs you`（`ui/screens/needs-you.js`）**：展示五要素决策卡、悬停动作后果预览、内联改稿/自定义回复、`💬 先聊聊` 跳转、15s 撤回条及近期回执折叠栏。
  - **`Steward Hub`（`ui/components/jarvis-workbench.js`）**：移除重复内联审批队列，改为单条汇总横幅引流至 `#/needs`，聚焦五维账本、目标、Vibe 启动与路由态势。

---

## 3. 验收门禁

1. `test/sugent-decision-and-multi-dialog.unit.test.ts`：覆盖并行多议题无串词并发、`ops-cmd-*` 隔离、五要素聚合、执行回执持久化与「先聊聊→工具拍板」全链路。
2. `npm run typecheck && npm run test:sugent && npm run verify:sugent`（含第 49 节契约）100% 通过。
