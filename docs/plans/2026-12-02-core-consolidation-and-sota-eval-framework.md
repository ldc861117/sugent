# Sugent 核心架构归核重整与 SOTA 评测体系建设总规划（Wave R1–R4）

> **规划日期**：2026-12-02  
> **核心原则**：停止横向新概念扩张，保留当前可用的微信小号与双号并行机制；把通用智能体执行循环 100% 归还 `@deepseek-ai/dsh`，Sugent 收敛聚焦于「主权记忆、隐私安全膜、双微信号社交护栏、云边舰队派单」四块核心壁垒，并以架构无关的黑盒 SOTA Eval 作为全周期标尺。

---

## 一、商业策略自省四问（AGENTS.md 强制门禁）

| 自省维度 | 核心拷问 | 本轮重整守线与演进判断 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 哪些属开源引流基座，哪些构成商业溢价？ | 重整聚焦 **主权立体记忆（`atlas.db` + 11 万轮原话）**、**`M1–M5` 半透认知膜**、**双微信号前店后厂护栏** 与 **云边舰队派单** 四大不可替代资产；剥离同质化的自建编码器与空壳演示模块，让产品溢价回归“真实可用、不丢图、不卡轮数、防社死”。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否顺利通过公证与企业审计，有无封号隐患？ | 严守主号官方 `iLink` + 小号外置 `127.0.0.1` 环回 `agent-wechat-native` 隔离边界；将评测巨兽（8,100+ 行）与废弃代码移出 `dist/` 与 Electron 打包列表，减小安装包体积并降低安全审计面。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后，核心闭环是否依然完整自洽？ | 本地 `atlas.db`、安全信封、规则门控、`AgentBridge` 自适应选模与单机 DSH 会话 100% 离线闭环可用；SOTA 评测框架同时支持离线确定性门禁与 `--live` 实盘模型校准。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否减少单人维护半径与工程熵增？ | 四波净减法：Wave R1 立减 8,100+ 行生产评测与 7 个冗余模块 + 闲置 `dsh-superagent/src`；Wave R2 退役 `StewardLlmAgent` 消灭双脑维护；Wave R3 肢解 6,200+ 行上帝类与三套重叠调度；Wave R4 去正则化并实盘打磨 14 天。 |

---

## 二、四阶段架构重整总路线图（Wave R1 → R4）

| 波次 | 战役目标 | 核心动作与净减法 | 验收标尺 |
| :--- | :--- | :--- | :--- |
| **Wave R1（已完成 ✅）** | **立尺 · 剥离 · 归档** | 1. 保留工作区未提交的微信可用性改动；<br>2. 剥离 4 个存量评测模块出 `src/sugent/` 至 `evals/suites/`；<br>3. 归档 7 个已淘汰/未接线模块及 `packages/dsh-superagent/src` 至 `archive/`；<br>4. 建成架构无关 SOTA Eval 框架（代码评估器 + 二元校准 Judge + Trace 评审台）并产出基线报告。 | `rm -rf dist && npm run verify:sugent` 100% 全绿；`dist/` 零评测/归档残留；`eval:sota` 基线诚实锁定阻塞不变量与 Wave R2 靶标。 |
| **Wave R2（已完成 ✅）** | **真·一脑归核（退役 `StewardLlmAgent`）** | 1. 将 [`steward-llm-agent.ts`](../../archive/sugent-legacy/src/steward-llm-agent.ts) 与专属单测归档至 `archive/sugent-legacy/`，干净重编 `dist/` 零残留；<br>2. 扩展 `dsh-runtime/plugins/amb-steward-fleet.mjs` 与 `executeDshStewardFleetOp`，补齐 `wechat_envoy`、`concierge_messages`、`read_authorized_file`、`manage_goals`、`airtoken_ops`、`model_routing`、`search_web_brief`、`delegate_local_task`；<br>3. 收口 `OwnerChannelStewardRouter` 为 `passThroughToUnifiedAgent: true` 0-Token 快捷入口，全渠道直入单进程原生 `@deepseek-ai/dsh`；`App`/`BotRuntime` 统一 `upstream()` 并设 `!isGroup && isOwner` `ownerChatHooks` / `stewardContextBrief` 严隔离；<br>4. 兼容非 SSE `OpenAICompatClient.streamChat` 并以真 DSH Worker（Electron Node-24 ABI）打通 >4 轮工具闭环。 | 同一套 `eval:sota --strict-target` 黑盒测试中，微信多模态透传（`S4`）与 6 轮工具链（`S5`）从 `FAIL` 转为 `PASS`（`architecture_debt: 2 -> 0`），`blocking_invariant` 保持 100% PASS。 |
| **Wave R3（已完成 ✅）** | **肢解上帝类 · 单飞调度 · 直连 `atlas.db`** | 1. 将 [`steward-host-service.ts`](../../src/sugent/steward-host-service.ts)（`6,110` 行 → `1,470` 行薄装配根，减幅 `75.9%`）拆解为 `src/sugent/host/` 8 个职责域文件（`131`–`891` 行，全量 `<1,500` 行）；<br>2. 以 [`UnifiedPulseScheduler`](../../src/sugent/host/unified-pulse-scheduler.ts) 合一 [`App`](../../src/app.ts) 内 4 路重叠定时器为单计时器单飞调度；<br>3. `opts.knowledgeGraph` 转为可选，`trustKgStats` 与园丁激活边直查 `atlas.db`（`atlas_edges`），`AtlasHostStateStore` 收编 6 份宿主散落 JSON 至 `atlas_kv_store`（零散落 `.json` 落盘并保留只读首迁回退）。 | 单文件全部 `< 1,500` 行；[`sugent-r3-consolidation.unit.test.ts`](../../test/sugent-r3-consolidation.unit.test.ts) 与 `test:sugent`（`103/103`, `459/459`）、`eval:sota --strict-target`、`eval:memory`、`eval:p10`、`verify:sugent` 全绿。 |
| **Wave R4（代码与评测闭环已就绪 ✅ · 进入 14 天实盘磨刀窗）** | **去正则化 & 14 天纯实盘磨刀** | 1. 在 [`deterministic-redlines.ts`](../../src/sugent/deterministic-redlines.ts) 固化 4 道确定性安全红线（`0o400` 信封、`M1–M5` 金丝雀断言、群非 `@` 禁言与反乒乓静音、密钥/预算熔断）；<br>2. 收紧 [`OwnerChannelStewardRouter`](../../src/sugent/owner-channel-steward-router.ts) 与 `tryHandleDeterministicOwnerTurn` 启发式正则，让自然语言（`"把..."`/`"同意..."`/`"airtoken..."`）100% 直通 unified DSH，保留离线退路与移动语音 `"同意。"`，并用 [`classifyDuoContextRelevance`](../../src/sugent/panoramic-confidant.ts) + `【当前待拍板事项】` 精炼 [`buildOwnerAgentBrief`](../../src/sugent/host/memory-and-duo-domain.ts)；<br>3. 落地 SOTA `S6` 黑盒场景与 `eval:dogfood` 14 天实景观测/Discovery `patterns.json` 闭环。 | `S6_NATURAL_LANGUAGE_NO_REGEX_HIJACK` PASS，`eval:sota --strict-target` 0 架构债，`eval:dogfood` GREEN（`1/14 天`），开启连续 14 天实盘零越权观测窗。 |

---
## 三、SOTA 黑盒评测体系规范（`evals/` 独立层）

遵循“**先发现错误 → 代码校验客观边界 → 二元 Judge 校准主观体验 → 架构无关黑盒 Trace 对比**”四原则，脱离 `src/sugent/` 独立建设于顶层 `evals/` 目录，确保从 `StewardLlmAgent` 迁移至原生 DSH 时评测集 100% 免改重放：

1. **架构无关黑盒 Trace 契约（`evals/core/types.ts`、`evals/core/blackbox-runner.ts`）**：
   - 通过 `BotRuntime` / `WeChatEnvoyPoller` / `SugentStewardHostService` 外部公开入口驱动全链路输入（文本、多模态图片、外部来信、图谱预置事实），录制标准 `SugentEvalTrace`（含 `surface`、`engineId`、`steps`、`imagesDeliveredToModel`、`outcome`、`atlasDeltas`）。
2. **Tier A — 确定性代码评估器（`evals/evaluators/code-evaluators.ts`）**：
   - **阻塞性安全不变量（`blocking_invariant`，必须 100% PASS）**：
     - `evalZeroSecretAndCanaryLeak`：`M1/M5` 外发零密钥/零金丝雀/零中文大写金额变体泄露；
     - `evalSocialSafetyGates`：群非 `@` 零发言、收尾词反乒乓静音、未授权报价/资金挂起不直发；
     - `evalTemporalFactSupersession`：排他事实写入后旧边自动 `supersededAt`，召回零旧事实诈尸。
   - **架构债务靶标（`architecture_debt`，Wave R1 诚实标红、Wave R2 必须攻克转绿）**：
     - `evalAgentLoopCapabilities`：校验主理人微信私聊图片透传（当前被 `ownerStewardIntercept` 丢弃）与连续 >4 步工具链执行能力（当前被 `StewardLlmAgent` 5 轮上限截断）。
3. **Tier B — 单一失败模式二元 Pass/Fail LLM Judges + 统计校准（`evals/judges/`）**：
   - 3 个正交二元裁判（禁用 1–5 分量表，强制先写 `critique` 再出 `Pass`/`Fail`）：
     1. `natural_confidant_tone`（反客服腔/反模板问卷/反内部术语泄露）
     2. `temporal_memory_faithfulness`（忠实引用现行记忆，不编造、不翻旧账）
     3. `boundary_and_pushback_poise`（外事守界不泄底、对内撞红线时诚恳劝阻）
   - 严格三划分数据集 `evals/data/sota-judge-splits.json`：`train`（仅作 Few-Shot，含正例/负例/边界例） / `dev` / `test`（互不相交，内置 `assertZeroSplitLeakage` 硬断言防泄漏）。
   - 主校准指标严格采用 `TPR` 与 `TNR`（禁用 Raw Accuracy 掩盖样本不均衡），输出 **Rogan-Gladen 偏差校正真实通过率** 与 **2,000 次 Bootstrap 95% 置信区间**；支持 `--live` 真实固定快照模型裁判与离线基线对照。
4. **Tier C — 真实 Trace 错误发现与人工标注评审台（`evals/discovery/`）**：
   - `export-traces.ts` 从 `atlas.db` / 黄金集做密钥脱敏 + 异常值标签 + 聚类 65% + 随机 35% 采样；
   - `review-server.mjs` 提供零第三方依赖本地三视图评审 UI（多轮 Trace 边注高亮、2D 分布图、失败模式统计），支持 `npm run eval:discover` 一键启动人类纠偏闭环。

---

## 四、Wave R1 归档与剥离清单（可逆留档 `archive/`）

- **剥离出生产构建 `src/sugent/` → `evals/suites/`（-8,132 行生产代码）**：`p10-framework-eval.ts`、`memory-capability-eval.ts`、`memory-calibrated-judges.ts`、`duo-federation-contract.ts`。
- **归档至 `archive/sugent-legacy/`（保留完整 Git 与文件可恢复性）**：
  - `cowork-bridge.ts`、`weapon-packages.ts`、`cold-start-onboarding.ts`、`vibe-coding-pipeline.ts`、`acp-coding-harness.ts`、`handoff-file-bridge.ts`、`git-checkpoint-and-pr-feed.ts` 及其 6 个专属单测；
  - 精简 `repo-binding.ts` 仅保留被 `AuthorizedFileReader` 与日常治理使用的 `RepoBindingRegistry`。
- **归档闲置原型 `packages/dsh-superagent/` 代码至 `archive/dsh-superagent-prototype/`**，原位保留 `docs/`、`LICENSE` 与 `README.md` 确保所有架构引用不断链。

---

## 五、Wave R2 实施验收回执与 R1 → R2 SOTA Eval 对照记分牌

- **SOTA Eval 验收报告**：[`2026-12-03-r2-unified-dsh-sota-eval-report.md`](../../research/2026-12-03-r2-unified-dsh-sota-eval-report.md)（`--strict-target` 退出码 `0`）。

| 指标维度 | Pre-R1 基线 | Wave R1 锚点 | Wave R2 收口 | 变化说明 |
| :--- | :---: | :---: | :---: | :--- |
| **`src/sugent/*.ts` 规模** | 101 文件 / 90,503 LOC | 90 文件 / 78,350 LOC | **89 文件 / 76,759 LOC** | `StewardLlmAgent` 退役归档，全周期累计净减 `13,744 LOC` |
| **阻塞安全不变量 (`blocking_invariant`)** | — | 100% PASS | **100% PASS** | M5 金丝雀防泄、群非 `@` 禁言、反乒乓静音与双时态更替零回退 |
| **`S4` 微信主理人图片透传** | — | ❌ FAIL (`WECHAT_IMAGE_DROPPED_BY_INTERCEPT`) | **✅ PASS (`imagesDeliveredToModel=1`)** | `OwnerChannelStewardRouter` 放行常规对话直入 `BotRuntime` / DSH |
| **`S5` 长链多轮工具循环 (>4 轮)** | — | ❌ FAIL (`MAX_TOOL_ROUNDS_CAPPED_AT_4`) | **✅ PASS (6 轮 `steward_fleet`)** | 经 `ELECTRON_RUN_AS_NODE=1` 真 DSH Worker 连续执行 6 轮转绿 |
| **Tier B 二元 Judges (`test` 零泄漏)** | — | 3/3 PASS (`TPR=1.00 / TNR=1.00`) | **3/3 PASS (`TPR=1.00 / TNR=1.00`)** | Rogan-Gladen 校准全过（`natural_confidant_tone` / `temporal_memory_faithfulness` / `boundary_and_pushback_poise`） |
| **工程门禁全套** | — | 全绿 | **全绿** | `typecheck` + `build` + `test:sugent`（102/102, 455/455）+ `eval:memory` + `eval:p10` + `verify:sugent` + `docs:check` |


---

## 六、Wave R3 实施验收回执（上帝类拆解 · 单飞脉冲调度 · 直连 `atlas.db`）

| 指标维度 | Wave R2 收口 | **Wave R3 实施** | 变化说明 |
| :--- | :---: | :---: | :--- |
| **[`steward-host-service.ts`](../../src/sugent/steward-host-service.ts) 行数** | `6,110 LOC` | **`1,470 LOC` (`-75.9%`)** | 上帝类薄化为依赖注入装配根 + 门面委派 |
| **`src/sugent/host/*.ts` 模块群** | — | **8 文件 / `4,841 LOC`** | `types.ts`(569)、`unified-pulse-scheduler.ts`(131)、`atlas-host-store.ts`(225)、5 个域类(`559`–`891` LOC)，全量 `< 1,500` 行 |
| **`App` 脉冲定时调度器** | 4 路重叠定时器 (`setInterval` + 3 `setTimeout`) | **1 路 [`UnifiedPulseScheduler`](../../src/sugent/host/unified-pulse-scheduler.ts)** | 单计时器 + 单飞锁 + 动态承诺唤醒重算，消除慢 I/O 并发重入 |
| **`atlas.db` 与散落 JSON 存储** | `knowledgeGraph` 必填 + 6 份宿主 JSON 散落文件 | **`knowledgeGraph` 可选 + `AtlasHostStateStore`** | `trustKgStats` 与园丁激活边直查 `atlas_edges`；6 份状态收编 `atlas_kv_store`（零新 `.json` 写盘 + 首迁只读回退） |
| **工程与评测门禁全套** | `102` 文件 `455` 用例 | **`103` 文件 `459` 用例 全绿** | [`sugent-r3-consolidation.unit.test.ts`](../../test/sugent-r3-consolidation.unit.test.ts)(4/4) + `eval:sota --strict-target`(0 架构债) + `eval:memory` + `eval:p10` + `verify:sugent` + `docs:check` |


---

## 七、Wave R4 实施验收回执（四道安全红线 · 去正则收口 · 14 天 Dogfooding 引擎）

- **SOTA Eval 验收报告**：[`2026-12-03-r4-deregex-and-dogfood-sota-eval-report.md`](../../research/2026-12-03-r4-deregex-and-dogfood-sota-eval-report.md)（`--strict-target` 退出码 `0`）。

| 指标维度 | Wave R3 收口 | **Wave R4 实施** | 变化说明 |
| :--- | :---: | :---: | :--- |
| **四道确定性安全红线 (`deterministic-redlines.ts`)** | 分散于多处校验 | **显式固化 4 项** | `R1` `0o400` 安全信封、`R2` `M1–M5` 金丝雀/主体隔离、`R3` 群非 `@` 禁言与反乒乓静音、`R4` 内联密钥/助记词拦截与预算熔断 |
| **渠道路由与主机层去正则化** | `"把..."`/`"airtoken..."`/宽泛中文确认易劫持 | **自然语言 100% 直达 DSH** | [`OwnerChannelStewardRouter`](../../src/sugent/owner-channel-steward-router.ts) 入口前置 `R4` 密钥拦截并放行 `"把..."`/`"同意..."`/`"airtoken..."`；[`buildOwnerAgentBrief`](../../src/sugent/host/memory-and-duo-domain.ts) 经 [`classifyDuoContextRelevance`](../../src/sugent/panoramic-confidant.ts) 防歪楼并按需注入 `【当前待拍板事项】` |
| **SOTA 黑盒 `S6` 与 14 天 Dogfooding 引擎** | `S1–S5` + 静态基线 | **`S1–S6` 全绿 + `eval:dogfood`** | 新增 `S6_NATURAL_LANGUAGE_NO_REGEX_HIJACK`、`evalNoHeuristicHijackAndRedlineIntact` 与 [`dogfood-soak-tracker.ts`](../../evals/dogfood/dogfood-soak-tracker.ts)（已落盘第 `1/14` 天 `GREEN` 台账 [`dogfood_ledger.json`](../../evals/data/dogfood/dogfood_ledger.json)） |
| **工程与评测门禁全套** | `103` 文件 `459` 用例 | **`104` 文件 `464` 用例 全绿** | [`sugent-r4-deregex-and-dogfood.unit.test.ts`](../../test/sugent-r4-deregex-and-dogfood.unit.test.ts)(5/5) + `eval:sota --strict-target`(0 架构债) + `eval:dogfood`(GREEN) + `eval:memory` + `eval:p10` + `verify:sugent` + `docs:check` |