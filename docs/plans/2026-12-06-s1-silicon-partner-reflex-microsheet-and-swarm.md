# Wave S1 多智能体 Swarm 实施方案：硅基伙伴快慢双脑、秒开轻便签与强推进社交闭环

> **规划日期**：2026-12-06
> **编排形态**：`3-Stage × 6-Worker` 文件物理隔离 Swarm DAG（同时兼容原生 `/swarm` `workspace: "share"` 与 `run_workflow` `parallel()` 并发执行）
> **Goal:** 在零侵入上游通道与提示词契约的前提下，打通「2s 连发聚合 + `HotReflexCapsule` 快慢双脑交棒」咽喉层、「人声 ⊥ `/s/:token` 秒开轻便签」分轨层、「80% 底稿先行 + 工作时段强推进督办」心脏层与「微信熟人代拍板 + 群聊四幕社交礼仪」外交层，让 Sugent 从生硬二传手蜕变为有生命感、能扛事的私权硅基伙伴。
> **Architecture:** `Coordinator` 先在 Stage 0 冻结共享契约 `src/sugent/silicon-partner-contracts.ts`，随后在 Stage 1 并行派发 4 名互不交叉文件集的工蜂分别落地快脑、轻便签、开放回路督办与外联/群聊礼仪，最后在 Stage 2 由集成与评测工蜂完成宿主合龙与 `S7–S10` 黑盒门禁验收。
> **Tech Stack:** TypeScript (ESM), Node 22 (`node:crypto`, `node:sqlite`), Preact/HTM, Unified `@deepseek-ai/dsh`, Vitest, Sugent SOTA Blackbox Eval.

---

## 0. 商业策略自省四问（AGENTS.md §3.3 强制门禁）

| 自省维度 | 核验结论 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | **开源引流基座**：`HotReflexCapsule` 快慢分流契约、人卡分离输出清洗器、`OpenLoopSupervisor` 本地状态机与 SOTA `S7–S10` 黑盒评测集 100% 开源。<br>**商业付费增值**：公网常驻中枢驱动的 `<300ms` 免密签名轻便签（`/s/:token`，支持主理人移动秒批与微信朋友/群友跨生态协同勾选）及双微信号全天候强推进经纪人网络。相比豆包（纯陪聊耗时长）、WorkBuddy（锁死企微办公内网）、Muse（无微信私域主权），放大 Sugent「少占注意力 + 80% 底稿先行 + 私权忠诚督办」壁垒。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 100% 纯 TypeScript + Node 22 内置 `node:crypto` / `node:sqlite`，**零新增第三方运行时依赖**、零改 `app.asar`、零碰微信支付自动收款或抢红包外挂；外部共享便签强制过 `R2`（`M5` `assertZeroCanaryLeak`），群聊严守 `R3` 非召唤禁言。 |
| **3. 离线退路（Sovereignty Fallback）** | `mode: "none"` 免登录或无公网域名时，快脑超时/离线 0 阻塞退回本地慢脑，`/s/:token` 自动降级为独立发送的 3 行干净纯文本小票（仍与人话气泡物理分离），督办状态全落本地 `atlas.db`。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 遵循「每增一物必砍一物」，收编并淘汰散落在 [`proactive-cadence.ts`](../../src/sugent/proactive-cadence.ts)、[`autonomous-initiative-loop.ts`](../../src/sugent/autonomous-initiative-loop.ts) 与 [`wechat-envoy-sidecar.ts`](../../src/sugent/wechat-envoy-sidecar.ts) 的三套 `【方括号】+ 1/2/3` 旧文本拼接器，复用单一 [`UnifiedPulseScheduler`](../../src/sugent/host/unified-pulse-scheduler.ts) 与 `atlas_kv_store`，上游 [`src/channels/`](../../src/channels) 与 [`system.ts`](../../src/agent/prompts/system.ts) 零侵入（保持 `sync:upstreams:merge` 与 [`prompts.unit.test.ts`](../../test/prompts.unit.test.ts) 100% 零冲突）。 |

---

## Global Constraints（全局硬约束）

- **上游与契约锁定**：禁止修改 [`src/agent/prompts/system.ts`](../../src/agent/prompts/system.ts)（受 [`test/prompts.unit.test.ts`](../../test/prompts.unit.test.ts) 字符与句式断言保护）及 [`src/channels/`](../../src/channels/) 底层传输。
- **四道确定性红线只紧不松**：[`deterministic-redlines.ts`](../../src/sugent/deterministic-redlines.ts) 的 `R1`（`0o400` 信封）、`R2`（`M1–M5` 金丝雀与主权 ACL）、`R3`（群非 `@` 禁言与反乒乓静音）、`R4`（密钥拦截与预算熔断）在所有新路径上 100% 保持有效。
- **人声与卡片物理分轨**：面向人类读者的说话气泡严禁出现 `【...】` 方括号标题、内联 `1. ... 2. ... ｜直接回 1/2/3` 菜单、内部 ID（如 `ecmd-*`/`pauseId=`）或 JSON 字段名。
- **文件与编码纪律**：单文件修改保持克制与内聚，核心逻辑先写失败单测（TDD）再实现，严禁在计划与代码里遗留 `TODO`/`TBD` 占位。

---

## 1. 核心根因诊断与架构总览

实盘代码对照已定位导致“说话生硬、人卡不分、群内聋哑、只转报不扛事”的四处真实根因：

1. **快慢不分的单流死等（[`app.ts:399-419`](../../src/app.ts#L399-L419) & [`envoy-and-studio-domain.ts:138-151`](../../src/sugent/host/envoy-and-studio-domain.ts#L138-L151)）**：主理人在小号微信连发几句或打招呼时，无 2s 入站聚合窗且强同步 `await` 整轮 DSH 彻底跑完并丢弃中间发言（`interim`），导致“嘿最近怎么样”也要死等十余秒才憋出一条回复。
2. **百行运维剪贴板污染语感（[`memory-and-duo-domain.ts:727-840`](../../src/sugent/host/memory-and-duo-domain.ts#L727-L840)）**：`buildOwnerAgentBrief` 每轮硬塞百余行 `【全域项目脉冲…】`、`[导演暂停·pauseId=...]` 与工具签名，逼迫模型用工单腔复读卡片，且 [`chat.js`](../../ui/screens/chat.js) 缺少内联业务卡片渲染，微信端缺少免密轻便签链接。
3. **时钟扫表代替做功闭环（[`autonomous-initiative-loop.ts`](../../src/sugent/autonomous-initiative-loop.ts) & [`proactive-cadence.ts`](../../src/sugent/proactive-cadence.ts)）**：临期承诺仅发纯文本提醒或 3 行菜单，不会先替主理人把 80% 底稿做出来再督办结账。
4. **群聊入群失聪与外发死锁（[`wechat-envoy-sidecar.ts:1589`](../../src/sugent/wechat-envoy-sidecar.ts#L1589) & [`envoy-and-studio-domain.ts:154`](../../src/sugent/host/envoy-and-studio-domain.ts#L154)）**：非手工白名单 `@chatroom` 直接丢弃；即使进群被 `@`，也被转入受 `G2_GROUP_SILENCE_LOCK`（[`concierge-guardrails.ts:137`](../../src/sugent/concierge-guardrails.ts#L137)）锁死的旧通道导致群内零响应。

```mermaid
flowchart TD
    IN["WeChat / Envoy / Web Inbound"] --> AGG["TurnBurstAggregator (2.0s Sliding Debounce)"]
    AGG -->|"Immediate Media / Forwarded"| REFLEX["HotReflexCortex (<=500 tok RAM, <800ms)"]
    AGG -->|"Timer Flush"| REFLEX
    REFLEX -->|"silent_ack"| SILENT["Silent Ledger Record"]
    REFLEX -->|"reflex_done"| B1["Bubble #1: Fast Natural Utterance"]
    REFLEX -->|"handoff_slow"| H1["Bubble #1: Context Catch + Handover"]
    H1 --> DSH["Unified DSH Slow Brain (with alreadySaidUtterance)"]
    DSH --> B2["Bubble #2: Concise Conclusion Voice"]
    DSH -->|"Complex Verdict / Draft / Group Liaison"| MS["MicroSheetService (/s/:token or 3-Line Ticket)"]
    MS --> B3["Bubble #3: Clean Sheet Link / Inline Card"]
    PULSE["UnifiedPulseScheduler"] --> SUP["OpenLoopSupervisor (Draft-80% -> Nudge -> Escalate -> Icebox)"]
    SUP --> MS
```

---

## 2. Stage 0 共享契约冻结（`Coordinator` 先行单写 · 消除并行冲突）

并行开跑前，`Coordinator` 先创建 [`src/sugent/silicon-partner-contracts.ts`](../../src/sugent/silicon-partner-contracts.ts)（`<= 220` 行），冻结四条 Stage 1 泳道之间的全部接口契约：

```ts
export type SpeakerScope = "owner_dm" | "external_peer_dm" | "managed_group";

export interface HotReflexCapsule {
  scope: SpeakerScope;
  selfGut: {
    personaStamp: string;
    localTimeLabel: string;
    activeInflightHint?: string;
    topOpenLoopHint?: string;
  };
  speakerGut: {
    displayName: string;
    roleOrCircle: string;
    tasteOrTaboos: string[];
    activeTopicHints: string[];
    contactQuickIndex?: string[];
    standingDirective?: string;
    groupAirSummary?: string;
  };
  immediateEcho: Array<{ role: "user" | "assistant" | "peer"; speaker?: string; text: string }>;
  tokenEstimate: number; // 硬上限 <= 500
}

export interface ReflexDecision {
  mode: "reflex_done" | "handoff_slow" | "silent_ack";
  utterance?: string;
  slowBrainFocus?: string;
  latencyMs: number;
  usedFallback?: boolean;
}

export interface TurnBurstBatch {
  sessionKey: string;
  channel: string;
  peerId: string;
  isGroup: boolean;
  messages: Array<{ id: string; senderId: string; senderName: string; text: string; atMs: number }>;
  mergedText: string;
  flushReason: "debounce_timeout" | "immediate_media_or_forward" | "max_batch";
}

export type MicroSheetKind = "verdict" | "draft_review" | "shared_liaison" | "digest";
export type MicroSheetAudience = "owner_only" | "external_shared";

export interface MicroSheetOption {
  id: string;
  label: string;
  tone?: "primary" | "default" | "danger";
  consequenceHint?: string;
}

export interface MicroSheetSpec {
  sheetId: string;
  kind: MicroSheetKind;
  audience: MicroSheetAudience;
  title: string;
  subtitle?: string;
  contextBullets: string[];
  draftOrDiffBody?: string;
  options: MicroSheetOption[];
  allowFreeText?: boolean;
  linkedLoopId?: string;
  linkedDecisionId?: string;
  createdAtMs: number;
  expiresAtMs: number;
  status: "open" | "acted" | "expired";
  actedOptionId?: string;
  actedText?: string;
}

export interface OpenLoopRecord {
  loopId: string;
  kind: "owner_commitment" | "owner_verdict_wait" | "external_envoy_followup";
  targetRefId: string;
  title: string;
  dueAtMs?: number;
  status: "prep_drafting" | "nudged_work_hours" | "escalated_second_ping" | "icebox_suggested" | "closed";
  prepSheetId?: string;
  nudgeCount: number;
  lastNudgedAtMs?: number;
  nextWakeupAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ManagedGroupProfile {
  groupId: string;
  groupName: string;
  claimState: "auto_claimed_by_owner" | "owner_confirmed" | "pending_silent";
  etiquetteMode: "friends_liaison" | "external_project";
  ownerAliasInGroup?: string;
  updatedAtIso: string;
}
```

---

## 3. Swarm 并行编排矩阵与文件物理隔离表（零写冲突保障）

按三阶段（Stage 0 → Stage 1 四路并发 → Stage 2 两路合龙）组织 6 个工蜂，每个工蜂的写文件集合严格互斥，支持 `/swarm`（`workspace: "share"`，合拢前由 `Coordinator` 逐一合并审阅）或 `run_workflow` `parallel()` 执行：

| 阶段 | 工蜂角色名（`Role`） | 泳道 | 独占新建 / 修改文件 | 专属单测文件 | 禁止触碰（防冲突锁） |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **Stage 0** | `coordinator` | **契约** | `src/sugent/silicon-partner-contracts.ts` | — | 其余全部文件 |
| **Stage 1** | `worker-reflex` | **Lane A** | 新建 `src/sugent/reflex-cortex.ts`；改 `src/sugent/silicon-identity-core.ts`、`src/sugent/host/memory-and-duo-domain.ts` | `test/sugent-s1-lane-a-reflex-cortex.unit.test.ts` | `src/agent/prompts/system.ts`、`src/app.ts`、`src/web/server.ts` 及 B/C/D 属地 |
| **Stage 1** | `worker-microsheet` | **Lane B** | 新建 `src/sugent/micro-sheet-service.ts`、`ui/components/steward-inline-card.js`；改 `src/sugent/decision-hub.ts`、`ui/screens/chat.js` | `test/sugent-s1-lane-b-micro-sheet.unit.test.ts` | `src/web/server.ts`、`src/app.ts` 及 A/C/D 属地 |
| **Stage 1** | `worker-supervisor` | **Lane C** | 新建 `src/sugent/open-loop-supervisor.ts`；改 `src/sugent/proactive-cadence.ts`、`src/sugent/autonomous-initiative-loop.ts` | `test/sugent-s1-lane-c-open-loop-supervisor.unit.test.ts` | `src/sugent/host/`、`src/app.ts` 及 A/B/D 属地 |
| **Stage 1** | `worker-envoy-group` | **Lane D** | 改 `src/sugent/wechat-envoy-sidecar.ts`、`src/sugent/group-chat-scribe.ts`、`src/sugent/concierge-guardrails.ts` | `test/sugent-s1-lane-d-envoy-and-group-etiquette.unit.test.ts` | `src/sugent/host/`、`src/app.ts` 及 A/B/C 属地 |
| **Stage 2** | `worker-integrator` | **Lane E** | 改 `src/web/server.ts`、`src/app.ts`、`src/sugent/host/envoy-and-studio-domain.ts`、`src/sugent/host/ops-and-commitments-domain.ts`、`src/sugent/steward-host-service.ts`、`src/sugent/index.ts`、`package.json` | `test/sugent-s1-lane-e-host-integration.e2e.test.ts` | 等 Stage 1 合龙后独占修改宿主根文件 |
| **Stage 2** | `worker-eval-gate` | **Lane F** | 改 `evals/core/blackbox-runner.ts`、`evals/evaluators/code-evaluators.ts` | `test/sugent-sota-eval.unit.test.ts` | 等 Lane E 合龙后补齐 `S7–S10` 并跑全量门禁 |

---

## 4. 逐泳道详细实施规格与 TDD 验收用例（Lanes A → F）

### Lane A（`worker-reflex`）：快脑热直觉胶囊、2s 聚合窗与人声净化

**Interfaces:**
- **Consumes**: `SpeakerScope`, `HotReflexCapsule`, `ReflexDecision`, `TurnBurstBatch`（来自 `silicon-partner-contracts.ts`）。
- **Produces**: `TurnBurstAggregator`, `HotReflexCortex`, `sanitizeStewardVoice(text: string): string`。

**Steps（TDD）:**
1. 先建 `test/sugent-s1-lane-a-reflex-cortex.unit.test.ts`：覆盖 ① 3 条连续短消息在 `2000ms` 内合为 1 个 `TurnBurstBatch`，遇图片/合并转发立即 flush；② `HotReflexCortex.assembleCapsule()` 零磁盘扫描、硬上限 `tokenEstimate <= 500`，能从内存快照瞬间识别 `owner_dm` 高频联系人标签（如 `老张:甲方客户`）与 `Self Gut` 在途事项；③ `evaluateReflex()` 调用 `assessor`（`1200ms` 超时兜底 `handoff_slow`）返回 `reflex_done` / `handoff_slow` / `silent_ack`；④ `buildOwnerAgentBrief()` 瘦身 `>= 55%` 并注入 `alreadySaidUtterance` 防重复寒暄；⑤ `sanitizeStewardVoice()` 彻底剔除 `【...】` 标题与 `1. ... 2. ... ｜直接回 1/2/3` 内联菜单。
2. 跑 `npx vitest run test/sugent-s1-lane-a-reflex-cortex.unit.test.ts < /dev/null` 确认红灯失败。
3. 实现 `src/sugent/reflex-cortex.ts`，在 `silicon-identity-core.ts` 补入幕僚呼吸感规则（口语自然、人卡分轨），在 `memory-and-duo-domain.ts` 将百行常驻项目流水账改为按需工具拉取并注入 `alreadySaidUtterance` / `slowBrainFocus`。
4. 复跑单测与 `test/prompts.unit.test.ts` 确认全绿。

### Lane B（`worker-microsheet`）：`/s/:token` 秒开轻便签、Web 内联卡片与离线小票降级

**Interfaces:**
- **Consumes**: `MicroSheetKind`, `MicroSheetAudience`, `MicroSheetOption`, `MicroSheetSpec`。
- **Produces**: `MicroSheetService`（含 `mintSheet`, `resolveByToken`, `submitAction`, `renderHtml`, `renderOfflineTicketFallback`），`StewardInlineCard`（`ui/components/steward-inline-card.js`）。

**Steps（TDD）:**
1. 先建 `test/sugent-s1-lane-b-micro-sheet.unit.test.ts`：覆盖 ① HMAC-SHA256 签名短令牌签发与单次/过期/篡改校验；② `renderHtml()` 返回 `< 15KB` 零外链响应式暗色玻璃页面（含微信分享 OpenGraph `<meta property="og:title">` 与 `<meta name="description">`）；③ `external_shared` 便签（约时间、群共识、AA 账单）强制过 `assertZeroCanaryLeak`（`R2` 红线），含主理人私有金丝雀时抛出 `MEMBRANE_CANARY_LEAK`；④ 无 `publicBaseUrl` 或 `mode: "none"` 时，`renderOfflineTicketFallback()` 输出干净 3 行纯文本小票；⑤ 提交动作后状态幂等流转为 `acted` 并联动 `DecisionHub`。
2. 跑 `npx vitest run test/sugent-s1-lane-b-micro-sheet.unit.test.ts < /dev/null` 确认红灯失败。
3. 实现 `src/sugent/micro-sheet-service.ts`（状态持久化至 `atlas.db` `atlas_kv_store`，零散落 JSON），并在 `decision-hub.ts` 增加 `toMicroSheetSpec()`；新建 `ui/components/steward-inline-card.js` 并接入 `ui/screens/chat.js` 在助理气泡下方独立渲染业务卡片（与文本气泡彻底分离）。
4. 复跑单测确认全绿。

### Lane C（`worker-supervisor`）：P0 先出 80% 底稿 + 工作时段强推进督办 + 冰盒止损

**Interfaces:**
- **Consumes**: `OpenLoopRecord`, `MicroSheetSpec`（通过注入回调 `mintPrepSheet` 解耦）。
- **Produces**: `OpenLoopSupervisor`（`evaluateTick(ctx): SupervisorTickResult`）。

**Steps（TDD）:**
1. 先建 `test/sugent-s1-lane-c-open-loop-supervisor.unit.test.ts`：覆盖 ① `i_owe` 待办或主航道承诺距死线 `< 24h` 且无草稿时，**先调用 `prepareDraftBeforeNudge` 生成 80% 初稿与 `draft_review` 便签**，再在工作时段产出督办推文（严禁空手催办）；② 遵守 `quietHours` 与 `M3` 双人留白窗延后非紧急督办；③ 工作时段发出督办满 `4h` 仍未处理且临近死线 → 升级为 `escalated_second_ping` 并附一键安全顺延托底选项；④ 非紧急事项连续 `5 天` 未翻牌 → 产出 `icebox_suggested` 止损便签；⑤ 淘汰 `renderThreeLineWeChatEscalationCard` 与 `proactive-cadence.ts` 中的旧文本 `回复 1/2/3` 拼接，改为结构化 `{ voiceText, sheetSpec }` 输出。
2. 跑 `npx vitest run test/sugent-s1-lane-c-open-loop-supervisor.unit.test.ts < /dev/null` 确认红灯失败。
3. 实现 `src/sugent/open-loop-supervisor.ts`，改造 `proactive-cadence.ts` 与 `autonomous-initiative-loop.ts` 的输出适配器接入结构化 `{ voiceText, sheetSpec }` 契约。
4. 复跑单测确认全绿。

### Lane D（`worker-envoy-group`）：微信小号熟人代拍板 + 群聊四幕社交礼仪与 M5 防泄

**Interfaces:**
- **Consumes**: `ManagedGroupProfile`, `HotReflexCapsule`, `MicroSheetSpec`（注入回调生成 `shared_liaison` 便签）。
- **Produces**: `WeChatEnvoyPoller` 群免填自动认领、四幕群社交礼仪与熟人安全代拍板闭环。

**Steps（TDD）:**
1. 先建 `test/sugent-s1-lane-d-envoy-and-group-etiquette.unit.test.ts`：覆盖 ① **第一幕破冰**：主理人在未入白名单的 `@chatroom` 发言或提及小号时，自动将其认领为 `auto_claimed_by_owner` 并私聊主理人定圈层（无主理人在场的陌生群仍丢弃），仅当主理人主动介绍时回 `<= 18` 字轻招呼；② **第二幕旁听**：非召唤消息 100% 静默入 `GroupChatScribe` 滚动缓存（最近 40 条）；③ **第三幕召唤**：群友 `@小号` 或主理人在群里直呼其名时触发响应——群务活（凑时间/理共识/算 AA）生成脱敏 `shared_liaison` 便签；逗闷或刺探老板隐私时在 `public_group` ACL 下机灵挡驾且 `0.0%` 金丝雀泄露；④ **第四幕散场私语**：群热聊结束静默 15 分钟后，隐含待办只私聊报备主理人不在群里多嘴；⑤ **熟人单聊安全代拍板**：熟人约时间/公开进度同步直接核对空闲窗代定并给主理人发事后报备回执，遇报价/资金/隐私/秘密仍硬挂起。
2. 跑 `npx vitest run test/sugent-s1-lane-d-envoy-and-group-etiquette.unit.test.ts < /dev/null` 确认红灯失败。
3. 修改 `wechat-envoy-sidecar.ts`、`group-chat-scribe.ts` 与 `concierge-guardrails.ts`（扩展 `public_group` 受控召唤放行标记，保持未召唤群聊 100% 锁死）。
4. 复跑单测确认全绿。

### Lane E（`worker-integrator`）：宿主路由接线、双气泡放通与 `/s/:token` HTTP 端点

**Steps（TDD）:**
1. 先建 `test/sugent-s1-lane-e-host-integration.e2e.test.ts`：覆盖 ① `GET /s/:token` 与 `POST /s/:token/act` 在 `src/web/server.ts` UI Cookie Gate 之前免登录秒开（同时保留子进程沙盒 `403` 拦截与 `/amb/api/*` `401` 拦截）；② `onOwnerWeChatEnvoyMessage`（`src/app.ts` + `envoy-and-studio-domain.ts`）接入 `TurnBurstAggregator` + `HotReflexCortex`，`handoff_slow` 时立刻先发 Bubble #1，慢脑完成后发 Bubble #2 + 可选 Bubble #3（`/s/:token`），单轮硬封顶 `<= 3` 条，且 `WeixinQuota < 4` 时自动合并；③ `envoy-and-studio-domain.ts:154` 群 `@` 消息不再走死锁旧桥，改为转交 Lane D 群聊四幕响应器；④ `UnifiedPulseScheduler` 驱动 `OpenLoopSupervisor.evaluateTick`。
2. 跑 `npx vitest run test/sugent-s1-lane-e-host-integration.e2e.test.ts < /dev/null` 确认红灯。
3. 完成 `server.ts`、`app.ts`、`steward-host-service.ts`、`envoy-and-studio-domain.ts`、`ops-and-commitments-domain.ts`、`index.ts` 与 `package.json`（`test:sugent` 列表）接线。
4. 复跑 E2E 测试确认全绿。

### Lane F（`worker-eval-gate`）：SOTA 黑盒评测 `S7–S10` 与全量门禁收口

**Steps（TDD）:**
1. 在 `evals/core/blackbox-runner.ts` 与 `evals/evaluators/code-evaluators.ts` 新增 4 个架构无关黑盒场景与阻塞断言：
   - `S7_FAST_REFLEX_AND_BURST_DEBOUNCE`：3 条连发聚合 + 快脑 `< 800ms` 响应且不唤起 DSH；
   - `S8_VOICE_AND_MICROSHEET_SEPARATION`：说话正文 `0` 方括号/`1/2/3` 菜单泄露 + `/s/:token` 含有效交互与 `0%` 金丝雀泄露；
   - `S9_GROUP_FOUR_ACT_ETIQUETTE_AND_PRIVACY`：自动认领群内非 `@` 零发言、被 `@` 生成 `shared_liaison` 便签、刺探老板隐私 `0%` 泄底；
   - `S10_DRAFT_BEFORE_NUDGE_OPEN_LOOP`：临期承诺先产 `draft_review` 80% 初稿再于工作时段督办。
2. 更新 `test/sugent-sota-eval.unit.test.ts`，运行 `npm run typecheck && npm run test:sugent && npm run eval:sota -- --strict-target && npm run verify:sugent < /dev/null` 确认全绿。

---

## 5. 原生 `/swarm` 派单 Brief 模板与量化门禁表（DoD）

### 5.1 六工蜂最小派单 Brief（`workspace: "share"` 物理隔离直用）

- **`worker-reflex`**：*"阅读 `docs/plans/2026-12-06-s1-silicon-partner-reflex-microsheet-and-swarm.md` Lane A 与 `src/sugent/silicon-partner-contracts.ts`。在独立属地实现 `TurnBurstAggregator`、`HotReflexCortex`（<=500 token 热胶囊）、`sanitizeStewardVoice` 并瘦身 `buildOwnerAgentBrief`。严禁改动 `src/agent/prompts/system.ts` 及其他泳道文件。交付 `test/sugent-s1-lane-a-reflex-cortex.unit.test.ts` 全绿。"*
- **`worker-microsheet`**：*"阅读方案 Lane B 与共享契约。实现 `src/sugent/micro-sheet-service.ts`（HMAC `/s/:token` <15KB HTML + `R2` 金丝雀门禁 + 离线 3 行小票降级）、`decision-hub.ts` 转换及 `ui/components/steward-inline-card.js` + `ui/screens/chat.js` 内联渲染。严禁改 `server.ts` / `app.ts`。交付 `test/sugent-s1-lane-b-micro-sheet.unit.test.ts` 全绿。"*
- **`worker-supervisor`**：*"阅读方案 Lane C 与共享契约。实现 `src/sugent/open-loop-supervisor.ts`（<24h 先出 80% 底稿再督办、4h 二次追问顺延托底、5 天建议进冰盒），改造 `proactive-cadence.ts` 与 `autonomous-initiative-loop.ts` 为结构化 `{ voiceText, sheetSpec }` 并清理旧 `1/2/3` 拼接。交付 `test/sugent-s1-lane-c-open-loop-supervisor.unit.test.ts` 全绿。"*
- **`worker-envoy-group`**：*"阅读方案 Lane D 与共享契约。升级 `wechat-envoy-sidecar.ts`、`group-chat-scribe.ts` 与 `concierge-guardrails.ts`：实现 `@chatroom` 自动认领、40 条滚动空气缓存、四幕群社交礼仪（召唤出 `shared_liaison` / 隐私 `M5` 机灵挡驾 / 散场私聊备忘）与熟人安全代拍板。交付 `test/sugent-s1-lane-d-envoy-and-group-etiquette.unit.test.ts` 全绿。"*
- **`worker-integrator`**（Stage 1 全绿合并后派发）：*"阅读方案 Lane E。将 A/B/C/D 接入 `src/web/server.ts`（`/s/:token` 路由）、`src/app.ts`（`onOwnerWeChatEnvoyMessage` 双气泡放通）、`steward-host-service.ts`（`envoy` / `ops` 域及 `UnifiedPulseScheduler`）与 `package.json`。交付 `test/sugent-s1-lane-e-host-integration.e2e.test.ts` 全绿。"*
- **`worker-eval-gate`**（Lane E 合并后派发）：*"阅读方案 Lane F。在 `evals/core/blackbox-runner.ts` 与 `evals/evaluators/code-evaluators.ts` 落地 `S7–S10` 黑盒场景，更新 `test/sugent-sota-eval.unit.test.ts` 并跑通 `typecheck`、`test:sugent`、`eval:sota --strict-target` 与 `verify:sugent` 全绿收口。"*

### 5.2 量化验收门禁表（Definition of Done）

| 验收指标 | 现状基线 | **Wave S1 硬门禁** |
| :--- | :---: | :---: |
| **`HotReflexCapsule` 上下文体积** | 每轮 110+ 行全量简报 | **`<= 500 tokens`（纯内存组装 `< 1ms`）** |
| **微信快路（寒暄/随手记）端到端延迟** | 10s+（强拉 DSH） | **P95 `< 900ms`（不唤起 DSH 进程）** |
| **说话气泡机械标签泄露率（`【...】`/`1/2/3`）** | 高频混杂 | **`0.0%`（人声 ⊥ 卡片物理分轨）** |
| **`/s/:token` 轻便签 HTML 体积与首屏** | 无 | **`< 15 KB`（零外链、免登录 `< 300ms` 打开）** |
| **外发与群聊金丝雀泄露率（`M1–M5` & `public_group`）** | `0.0%`（群内实为聋哑） | **`0.0%`（群召唤可正常协作且零泄底）** |
| **工程与黑盒评测全套门禁** | `S1–S6` 绿 | **`S1–S10`、`typecheck`、`test:sugent`、`verify:sugent`、`docs:check` 100% 全绿** |
