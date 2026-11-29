# Sugent 云端自主运行、主动沟通与工具自知能力全景审计报告（Review）

- **审计日期**：2026-11-29
- **审计基线**：`ldc861117/sugent` `main`（含 `Wave P7.4/P7.5` `e88f6dc` SIGWINCH 远端 PTY 探针与 `Wave P8` `4582e7e`）
- **配套规划文档**：[`docs/plans/2026-11-29-p9-autonomous-initiative-and-capability-loop.md`](../docs/plans/2026-11-29-p9-autonomous-initiative-and-capability-loop.md)
- **审计目标**：逐行核验 Sugent 当前是否具备「在云端自主开始与组织工作 + 遇阻主动与主理人沟通 + 联网信息收集 + 过程工具能力自知」的真实闭环，并梳理向「主动工作占比 `> 50%`」演进的成熟方法论与跨项目对齐契约。

---

## 一、五大核心能力维度总评矩阵

| 评估维度 | 当前就绪度 | 实盘结论摘要 |
| :--- | :---: | :--- |
| **1. 云端「组织工作」能力** | **85%（已成型）** | 常驻 `sugent-gce-hub` 担任驻场甲方幕僚长，已具备四档研发委托路由（`fast_fix` / `native_plan` / `multi_repo_joint` / `tasks_queue_teamwork`）、行程预判切 `Antigravity Remote` 云端沙盒、多仓防漏收尾与 DSH 后台任务队列（[`TaskService`](../src/tasks/service.ts)）。 |
| **2. 云端「自主开始工作」能力** | **30%（半被动）** | 具备 Cron/事件规则巡检与早报/提醒/记忆园丁定时脉搏，以及拉取 `/ops` 已签发指令执行；但**尚无内生动机立项器**——不会从「遗留停滞工作」或「主理人近期兴趣启发」自主立项开干，主动工作占比远未达 `50%`。 |
| **3. 遇问题「主动与主理人沟通」** | **80%（双轨已通，含接缝断点）** | DSH 任务 `needs_you` 提问/预算续期与 Antigravity 停顿「经验动态代拍 + 微信 3 行单选卡 + 配额降级飞书」均已落盘；但云端沙盒微信直发、拍板直连唤醒与 TUI 礼貌发问提取仍存在 3 处代码接缝。 |
| **4. 互联网搜索与信息收集** | **75%（底座强，前后台割裂）** | 宿主 [`SearchService`](../src/agent/search.ts) 已内置免 Key 三级回退（`Exa 公开 MCP → Bing → DuckDuckGo`）与 5 种商业/自建源，DSH 具备 `web_search` + `web_fetch` + 飞书/Notion 连接器；但顶层幕僚脑 `StewardLlmAgent` 尚未直挂轻量搜索工具。 |
| **5. 过程手头工具与能力自知** | **40%（静态有余，动态预检缺失）** | [`CapabilityAwarenessEngine`](../src/sugent/capability-awareness.ts) 能感知编译版本漂移、静态工具表与已装 `SKILL.md`；但缺少立项与执行前的**动态能力预检门（`CapabilityPreflightGate`）**，无法在开干前自动判断权限/连接器/网络/仓库脏状态是否支撑并做降级或解锁请示。 |

---

## 二、已落地核心运行时能力逐行核验表

| 能力模块 | 源码位置 | 已验证工程机制 |
| :--- | :--- | :--- |
| **GCE 云端常驻主脑与零内存沙盒发射** | [`deploy/gce-hub/compose.yml`](../deploy/gce-hub/compose.yml)、[`compose.remote-agy.yml`](../deploy/gce-hub/compose.remote-agy.yml)、[`antigravity-dispatcher.ts`](../src/sugent/antigravity-dispatcher.ts) | `sugent-gce-hub` 独占微信官方 `iLink` 长轮询，`SUGENT_REMOTE_AGENT_ONLY=1` 物理禁止在 GCE 跑本地重编译；通过只读挂载 `./bin/agy` + Python PTY `-i <prompt>`（含 `SIGWINCH` 重绘空闲检测）按需拉起 Google 托管云端沙盒，平时 `0 MB` 额外常驻内存。 |
| **四档研发编排与多仓防漏监理** | [`director-synergy-orchestrator.ts:170-343`](../src/sugent/director-synergy-orchestrator.ts) | `planAntigravityDelegation` 自动按复杂度选派活模式并注入北极星目标、红线与校准经验；`decideExecutionEnvironment` 识别合盖/35 分钟内待办/双人护窗切云端沙盒，并对离线未推送本地改动执行 `defer_dirty_local_protection`；`auditMultiRepoCloseout` 逐仓校验门禁与漏提交打回。 |
| **中途经验代拍与微信 3 行请示卡** | [`director-synergy-orchestrator.ts:554-674`](../src/sugent/director-synergy-orchestrator.ts)、[`src/app.ts:1236-1297`](../src/app.ts) | 正常完工静默入 `StereoscopicAtlas` 零打扰；遇停顿/报错时，命中已结晶先例且非敏感问题自动代拍续跑（留痕且支持纠偏永久收紧），否则经 `pushToOwner`（带 iLink 水位保护与飞书降级）推 3 行单选卡，微信回 `1/2/3` 或 `/pse` 拍板。 |
| **DSH 后台任务、规则与 `needs_you` 协商** | [`src/tasks/service.ts:1-210`](../src/tasks/service.ts)、[`src/app.ts:562-596`](../src/app.ts) | 单任务独立工作目录与会话、最多 4h 时长与默认 `$1` 预算护栏（耗尽主动问是否续 `$1`）；代理报 `needs_you` 时带默认项可边问边做不依赖部分，无默认项则挂起等主理人引用回复；外部 `RuleEvents` 100% 经 `0o400` 安全信封隔离。 |
| **多源容灾联网搜索与生态连接** | [`src/agent/search.ts:21-736`](../src/agent/search.ts)、[`dsh-runtime/plugins/amb-web-search.mjs`](../dsh-runtime/plugins/amb-web-search.mjs)、[`src/agent/connections.ts`](../src/agent/connections.ts) | 免 Key 自动按 `Exa MCP → cn.bing/www.bing（含相关性防假页校验） → DuckDuckGo` 容灾轮询，支持 `Tavily / Exa / 博查 / 智谱 / SearXNG`；DSH 内置 `web_fetch` 正文深读；`ConnectionService` 支持已授权飞书与 Notion 读写。 |

---

## 三、源码级六大真实断点与缺口清单（Review 核心发现）

### A 类：影响「Mac 合盖全云端直发与追问续跑」的 3 处接线断点

1. **断点 A1 · 微信/Web 顶层幕僚脑漏接 `dispatchDirectorCoding` 云端直发器**
   - **代码证据**：[`steward-host-service.ts:884`](../src/sugent/steward-host-service.ts) 将 `StewardLlmAgent` 的 `toolsPort.dispatchEdgeAntigravity` 绑定到了同步入队函数 `this.dispatchEdgeAntigravity(input)`（`2946` 行），而真正调用 `dispatcher.startNewSession({ remoteAgent: true })` 的逻辑位于 `this.dispatchDirectorCoding(input)`（`4242` 行，目前仅被 DSH `steward_fleet` 与 Gemini `/mcp/gemini` 调用）。
   - **实盘后果**：当 Mac 合盖离线、主理人在手机微信给 Sugent 发编码指令时，指令只会以 `targetNodeId: "cloud-hub"` 躺在 `edgeHub` 队列中并回复“已派发至云端沙盒”，**并不会实际拉起 `agy --remote-agent` 进程**。
2. **断点 A2 · 微信回 `1/2/3` 拍板后未直连唤醒云端沙盒会话**
   - **代码证据**：[`steward-host-service.ts:4330-4349`](../src/sugent/steward-host-service.ts) 的 `executeDirectorSynergyOp("respond_pause")` 收到主理人拍板回复后，固定向 `local-mac` 等边缘节点塞入 `dispatch_antigravity_resume` 队列，未识别 `antigravity-remote` 会话并直接调用 `this.dispatcher.resumeSession({ conversationId, content: res.relayPrompt, remoteAgent: true, backgroundStream: true })`。
   - **实盘后果**：云端沙盒即使发出了微信请示卡，在 Mac 关机期间主理人回 `1/2/3` 也无法把决策送回云端会话续跑。
3. **断点 A3 · `agy --remote-agent` TUI 交互态中途提问缺少结构化提取兜底**
   - **代码证据**：[`antigravity-dispatcher.ts:215-408`](../src/sugent/antigravity-dispatcher.ts) 因 `agy 1.5.20` 拒绝 `--remote-agent` 与 `-p --output-format stream-json` 混用，改由 Python PTY + `SIGWINCH` 屏幕快照提取末行文本并以 `exit_code = 0` 正常 `/exit`。
   - **实盘后果**：进程非零退出能准确报 `error_blocked` 推微信告警；但若远端 Agent 在回复文本里向主理人提出架构/需求问题并正常停在输入提示符（未主动 POST `/amb/api/steward/edge/session-stop`），`parseAgyStreamFinalOutcome` 会因缺少 `ask_question` JSON 字段将其归为 `idle_completed` 静默吸收，漏发微信拍板卡。

### B 类：制约「主动工作占比 `> 50%` 与工具自知闭环」的 3 处结构性缺口

4. **缺口 B1 · 缺乏内生动机采集与主动配比调度器（当前仍为纯被动触发）**
   - **代码证据**：[`steward-host-service.ts:2571-2651`](../src/sugent/steward-host-service.ts) 的 `runScheduledPulse` 与 [`src/app.ts:803-864`](../src/app.ts) 仅执行已有提醒排空、群纪要提纯与周度园丁，没有任何从「遗留停滞 `[AI]` 工单 / 临期未准备承诺」或「跨天对话兴趣词 / `organicCuriosities`」生成自主工作议程的逻辑。
5. **缺口 B2 · 顶层幕僚脑 `StewardLlmAgent` 缺乏轻量联网检索直挂能力**
   - **代码证据**：[`steward-llm-agent.ts:232-251`](../src/sugent/steward-llm-agent.ts) 的 18 个工具中不含联网搜索，`SearchService` 仅通过内部 `/dsh/search` 桥暴露给重型 DSH 会话。单步快探（`< 60s`）若每次都新建 DSH 任务文件夹与会话，启动开销与心智负担过重。
6. **缺口 B3 · 缺少立项前动态能力与权限自检门（`CapabilityPreflightGate`）**
   - **代码证据**：[`capability-awareness.ts`](../src/sugent/capability-awareness.ts) 仅枚举静态工具描述与编译清单，不检查运行态 `SearchService.view()`、飞书/Notion 账号连接态、项目 `Tier 0` 本地隐私锁、本机 Git 脏工作区或自主探索专属日预算余量。

---

## 四、自主型 Agent 成熟规划方法论对标与跨项目比对锚点

为便于你在本地与另一份项目规划进行横向比对合并，以下总结本次 [`Wave P9 规划`](../docs/plans/2026-11-29-p9-autonomous-initiative-and-capability-loop.md) 所选用的成熟方法论及跨仓协同边界建议：

### 4.1 为什么采用「BDI × 主动推理 × HTN 三速粒度 × OODA/Reflexion」组合？

- **淘汰方案（AutoGPT / BabyAGI 开放式自举循环）**：把大目标一次性递归拆成十几条子任务无限自跑，缺乏信念/能力重验与硬停止条件，实战中极易跑偏刷屏、烧光配额。
- **采纳方案四支柱**：
  1. **BDI 认知漏斗（发散收集 Desire，单槽锁死 Intention）**：允许从遗留工作、兴趣启发、待印证假设、外部增量多路并发收集候选，但同一时刻最多只允许 **1 个并发自主议程** 进入执行态，主理人实时对话随时抢占。
  2. **主动推理双价值评分（Pragmatic + Epistemic）**：兼顾“清历史欠账（实用收敛）”与“顺兴趣探路补盲（认知探索）”，通过 `ProactivePacingController` 将 7 日主动工作占比稳定维持在 `55%–70%`。
  3. **HTN 三速动作跨度（拒绝所有活动都长时多步）**：按 `S · Micro`（`< 60s` 轻量直搜快探，~50%）/ `M · Meso`（`3–12m` DSH 多源 `web_search` + `web_fetch` 简报起草，~35%）/ `L · Macro`（`15–45m` 云端沙盒隔离分支施工，~15%）分层匹配工具链。
  4. **可验证产物（Artifact）与后验权重回流**：无实体产物与停止条件不立项；80% 以上 `S/M` 静默落盘归入晨报/间隙卡，遇**缺工具权限 / 路线分叉 / 门禁连败**立即发微信 3 行单选卡沟通；主理人采纳升权、忽略或叫停即刻降权冷却。

### 4.2 本地跨项目比对检查清单（Cross-Project Alignment Checklist）

当你把本报告、[`Wave P9 规划`](../docs/plans/2026-11-29-p9-autonomous-initiative-and-capability-loop.md)与另一项目（如 `agy-fleet-config` / `/ops` 或外部编排系统）拉回本地比对时，建议重点核对以下 5 个正交边界，避免两个项目重复建设冲突：

1. **谁负责「跨项目动机挑单」vs 谁负责「单仓工蜂施工」？**
   - 建议由 **Sugent 云端主脑** 统一做跨生活/跨项目的四源动机采集（因为它独占全渠道聊天兴趣记忆、五维承诺账本与双人护窗），选定研发类 `L · Macro` 议程后再按 `TASKS.md`（`#slug + AC`）契约下发给 Antigravity / `agy-fleet-config` 执行，**不在两个仓各写一套冲突的定时抢单器**。
2. **状态卡与工单锁写主权是否冲突？**
   - 严守 `STATUS.md`（`review_state: pending_review`）与 `TASKS.md`（`[ ] -> [/] -> [x]`，严禁 AI 代勾 `[我]`/`[等外部]`/`[观察窗]`）单一真值契约；自主任务在离线 Mac 存在未推送改动（`dirtyCount > 0 || aheadCount > 0`）时必须强制挂起或降级为纯外网调研简报。
3. **主动沟通出口是否唯一？**
   - 对主理人的主动提问与请缨建议统一收口至 Sugent `pushToOwner`（共享免打扰时间窗、双人 `M3` 留白护窗、微信 iLink 配额水位折叠与 `1/2/3` 回复路由），避免多个后台进程各自发通知造成多头打扰。
4. **互联网信息收集的产物落点在哪？**
   - 跨项目通用行业/技术兴趣简报落入 Sugent `<dataDir>/sugent-stewardship/briefs/` 并挂入 `StereoscopicAtlas`；特定代码仓的架构预研定稿后才写入对应仓库的 `docs/plans/` 或 `research/`。
5. **预算与熔断红线是否双保险？**
   - 云端自主循环独立设日预算软顶（如 `$0.80/天`）+ 单议程硬顶（`$0.05 / $0.25 / $1.00`）+ 8 跳级联熔断 + 可逆操作围栏（禁外发、禁直推主分支、禁动实盘资金）。
