# Wave P9 规划方案：云端内生自驱闭环、能力前置自检与三速主动工作流（P9.0–P9.4）

> 创建时间：2026-11-29
> 状态：已合并升级为统一主规划 [`2026-11-29-p9-unified-microkernel-and-autonomous-initiative.md`](./2026-11-29-p9-unified-microkernel-and-autonomous-initiative.md)（本文保留为线 A 原始架构草案备查；实施以统一主规划为准）
> 前置实盘审计报告：[`research/2026-11-29-cloud-autonomy-and-proactive-loop-review.md`](../../research/2026-11-29-cloud-autonomy-and-proactive-loop-review.md)
> 目标指标：以只读质量遥测「有效主动前置率（`EffectiveProactiveShare`）」替代硬性数量配额（详见统一主规划反 Goodhart 公理），遇能力缺口或决策分叉 100% 主动结构化沟通。

---

## Pre-Plan Commercial Reflection Gate（AGENTS.md §3.3 强制商业策略自省四问）

| 自省维度 | 核验结论 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | **核心商业溢价锚点（全天候主动参谋与前 80% 铺垫能力）**。市面上绝大多数本地面板（T3 Code、普通 Chat 客户端）是“你不问它不动”的被动工具；大厂办公套件虽有推送但绑定单一生态。Sugent 依托跨天全渠道记忆（微信 + Web + Gemini `@Sugent` + `/ops` 舰队）与云端常驻主脑，在主理人合盖休息或忙别的事时，主动围绕「遗留烂尾工作」与「近期兴趣线索」做联网情报深挖、前置资料齐套与云端沙盒预施工，把“被动问答器”真正升级为“主动替老板把活干在前面的幕僚长”。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 联网搜索复用宿主合规 [`SearchService`](../../src/agent/search.ts)（带 Key 正规 API `Tavily / Exa / 博查 / 智谱 / SearXNG` + 免 Key 公开源自动冷却回退，遇反爬/人机验证页严格触发 `blocked` 冷却切换，**绝不破解或绕过验证页**）；外部网页摘要入脑前强制经 [`security-envelope.ts`](../../src/sugent/security-envelope.ts) `0o400` 只读隔离防间接提示词注入；云端施工继续走官方 `agy --remote-agent`。 |
| **3. 离线退路（Sovereignty Fallback）** | `mode: "none"` 免登录单机模式下，内生自驱循环在本机守护进程内对本地五维账本、立体图谱、本地绑定仓与局域网 SearXNG / 本地工具 100% 自洽运行；断网时 `CapabilityPreflightGate` 自动识别离线态，将依赖外网的调研平稳降级为本地代码巡检、图谱睡眠重整与档案归拢，零报错空转。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 严守 [`000-philosophy.md`](../../packages/dsh-superagent/docs/000-philosophy.md) *Few concepts. Few settings.* 与 GCE `1.5 GB` 内存红线：不新增任何重型常驻容器或复杂配置表单，直接复用既有 `runStewardPulseTick` 脉搏、[`TaskService`](../../src/tasks/service.ts) DSH 会话池、[`SearchService`](../../src/agent/search.ts) 与 [`DirectorSynergyOrchestrator`](../../src/sugent/director-synergy-orchestrator.ts)，仅在 `src/sugent/` 新增单一内聚编排器 `autonomous-initiative-loop.ts`。 |

---

## 一、核心矛盾破局：为什么「主动工作 > 50%」不等于「高频打扰刷屏」？

传统 Agent 往往陷入两个极端：
1. **纯被动木偶（0% 主动）**：主理人不发消息就完全静止，遗留的半截方案、快过期的承诺、昨天聊到一半的新方向全部原地积灰。
2. **早期 AutoGPT / BabyAGI 陷阱（盲目发散空转）**：无限自我派生子任务，3 轮后偏离北极星目标、烧穿预算、在聊天窗口狂刷无用长文，违背注意力经济学。

Sugent 的解法是将**「后台主动干活比例」**与**「前台打断主理人频次」**彻底正交解耦：

- **定义主动工作率（`ProactiveWorkRatio`）**：
  - `ProactiveWorkRatio = 自主发起并产出可验证成果的活动数 / (自主发起活动数 + 被动响应指令活动数)`，目标维持在 **`55%–70%`**。
- **注意力守恒法则**：
  - **80% 以上的微/中程主动工作在后台静默完成铺垫**（查清外部资料、补齐半截草案、核验分支健康度、沉淀星图节点），结果归入「晨间对齐简报」或「心流间隙汇总卡」；
  - **仅在 3 类高价值时刻立即主动敲微信与你沟通**：① 手头工具/权限不足以支撑关键步骤；② 调研或施工发现重大路线分叉需你拍板；③ 高时效性风险或重大遗留阻塞。

---

## 二、自主型 Agent 成熟规划方法论对比与 Sugent 四维融合架构

参考多智能体系统与前沿自主 Agent 工程实践，Sugent 放弃单一无约束循环，采用 **「BDI 认知筛选 × 主动推理双驱动 × HTN 三速粒度 × OODA/Reflexion 可验证闭环」** 融合方法论：

| 成熟方法论 | 核心机制 | 解决什么工程痛点 | 在 Sugent 中的具体映射 |
| :--- | :--- | :--- | :--- |
| **1. BDI 架构**（Belief-Desire-Intention） | 严格区分 **Beliefs**（世界与自身能力状态）、**Desires**（多源候选想法池）、**Intentions**（当前唯一承诺执行的议程） | 防止把“想到的所有点子”同时开坑导致并发雪崩与注意力碎片化 | `StereoscopicAtlas` + `CapabilitySnapshot` 为 Belief；四源采集入 Desire 池；每次脉搏最多激活 **1 个**并发自主 Intention（主理人实时任务随时抢占） |
| **2. 主动推理 & Voyager 课程**（Active Inference） | 同时最大化**实用价值（Pragmatic Value）**与**认知价值（Epistemic Value）** | 既能清扫确定性的“遗留欠账”，又能顺着主理人“兴趣好奇”做探索性信息收集 | 实用驱动对接 `STATUS.md` / `TASKS.md` / 临期承诺；认知驱动对接近期聊天兴趣词、`organicCuriosities` 与 `EpistemicDigestionLoop` 待印证假设 |
| **3. 分层动作跨度**（HTN · S/M/L 三速工作流） | 按任务复杂度与收益比切分动作时间窗，拒绝“杀鸡用牛刀” | 响应“并非每个活动都是长时多步骤”——查一条技术动态只需 30 秒，不应拉起 30 分钟重型编排 | **`S · Micro`**（1–3 步快探，~50%）、**`M · Meso`**（4–12 步专题检索/起草，~35%）、**`L · Macro`**（多阶段云端沙盒研发，~15%） |
| **4. OODA + Reflexion 闭环** | 立项必带**停止条件（Stop Criteria）**与**实体成果（Artifact）**，交付反馈反向校准动机权重 | 根治“干了半天没结论”与“反复推主理人不关心的方向” | 无目标产物不立项；主理人“追问/采纳”自动升权深挖，“忽略/叫停”写入心智日志自动降权冷却 |

---

## 三、联网搜索、信息收集与手头工具支撑度全景盘点

围绕“它能否做互联网搜索和信息收集，以及过程中如何判断手头工具是否支撑”，当前代码底座的真实能力与待补缺口如下：

### 3.1 已有信息收集与执行工具底座（可直接调用）

1. **多源容灾联网搜索（[`src/agent/search.ts`](../../src/agent/search.ts) · `SearchService`）**：
   - **免 Key 默认三级回退链**：`Exa 公开 MCP (mcp.exa.ai)` → `必应网页 (cn.bing.com / www.bing.com，含词项相关性防假结果校验)` → `DuckDuckGo HTML`，自动优先选用上次成功源，遇限流（`429`）或拦截页自动冷却 10 分钟切换。
   - **商业/自建高配源**：原生支持 **Tavily、Exa API、博查（Bocha 中文增强）、智谱（Zhipu）、自建 SearXNG**，Key 异常自动无缝回退免费源。
2. **深度网页正文阅读与研究（DSH `@deepseek-ai/dsh-web` + [`amb-web-search.mjs`](../../dsh-runtime/plugins/amb-web-search.mjs)）**：
   - 后台 [`TaskService`](../../src/tasks/service.ts) 会话同时具备 `web_search`（搜索列表）与 `web_fetch`（抓取目标网页正文深读）、本地授权文档全文读取（[`AuthorizedFileReader`](../../src/sugent/authorized-file-reader.ts)）与脚本处理能力，天然适合 5–10 分钟的专题情报综述。
3. **跨平台私域与舰队感知源**：
   - [`ConnectionService`](../../src/agent/connections.ts)：已支持连接授权后的 **飞书（Feishu 文档/日历/多维表）** 与 **Notion**；
   - 内部全景源：`/ops` 全舰队项目状态与治理文档（`steward_fleet`）、全渠道聊天历史（`ChatTranscriptRecall`）、白名单项目群纪要（`GroupChatScribe`）、Gemini `@Sugent` 跨端沉淀（[`gemini-connected-mcp.ts`](../../src/sugent/gemini-connected-mcp.ts)）；
   - 云端重装沙盒：`Antigravity Remote`（`agy --remote-agent`）内置 GitHub CLI (`gh`)、Google Workspace 插件与完整编译测试沙盒。

### 3.2 现存 3 个能力盲区与补齐设计

1. **顶层幕僚脑缺轻量直搜工具**：目前 `SearchService` 仅暴露给 DSH 子进程，[`StewardLlmAgent`](../../src/sugent/steward-llm-agent.ts) 做单步微查证（`S · Micro`）时无法直接联网检索。
   - **补齐**：在 `StewardLlmAgent` 挂载轻量只读工具 `search_web_brief(query, maxResults)`，直调宿主 `SearchService`，且返回摘要强制包裹非信任数据标记防提示词注入。
2. **缺少立项前「能力与权限动态预检（`CapabilityPreflightGate`）」**：现有 [`CapabilityAwarenessEngine`](../../src/sugent/capability-awareness.ts) 只看编译清单，不看实时可用性。
   - **补齐**：新增确定性预检函数 `evaluateCapabilityPreflight()`，在每个自主任务开干前核查：**搜索后端是否全冷却/断网、目标飞书/Notion 连接是否已绑定、目标项目是否属 `Tier 0 local_only` 且 Mac 离线、云端 `agy` 发射器是否就绪且无本地未推送脏改动、自主预算池是否有余量**。
3. **上一轮审计定位的 3 个云端执行接缝**（列为 `P9.0` 前置必清项）：
   - 将 `StewardLlmAgent` 的 `toolsPort.dispatchEdgeAntigravity` 改接至 [`dispatchDirectorCoding`](../../src/sugent/steward-host-service.ts#L4242)，修复微信合盖派单只入队不拉起 `agy` 的断点；
   - 在 `executeDirectorSynergyOp("respond_pause")` 中补齐云端会话直调 `dispatcher.resumeSession({ remoteAgent: true })`，打通微信回 `1/2/3` 直接唤醒云端沙盒；
   - 在云端委托提示词注入 `/amb/api/steward/edge/session-stop` 停顿直报指引，并增强 PTY 输出尾部问句/选项启发式识别，防止云端中途提问被误判为 `idle_completed`。

---

## 四、六段式云端自主运行闭环（Goal → Capability → Horizon → Artifact → Dialogue → Reflection）

```mermaid
flowchart TD
    A["1. 四源动机采集 (MotivationHarvester)<br/>遗留停滞工作 · 近期兴趣启发 · 待印证假设 · 外部显著增量"] --> B["2. 能力与边界预检 (CapabilityPreflightGate)<br/>搜索/连接器可达 · 仓库隐私与脏改动 · 自主日预算 · 可逆性红线"]
    B -->|"READY"| C["3. 三速议程立项 (AgendaPlanner · Proactive >50%)<br/>S: 单步快探(<60s) / M: 专题深挖(3-12m) / L: 云端沙盒施工(15-45m)"]
    B -->|"DEGRADE_HORIZON"| C
    B -->|"BLOCKED_CAPABILITY (高价值)"| E["5. 主动沟通门控 (Proactive Dialogue)"]
    C --> D["4. 分层自主执行与成果物化 (Execution & Verifiable Artifact)<br/>Steward直搜 / DSH web_search+web_fetch / Antigravity Remote"]
    D -->|"遇路线分叉 / 缺权限 / 报错阻断"| E
    D -->|"顺畅完成 -> 产出简报/草案/快照"| F["6. 交付分层与反馈消化 (Delivery & Epistemic Feedback)<br/>S/M 静默入库或合入晨报 · L 必审交卷 · 采纳升权/忽略降权"]
    E -->|"微信 3 行单选卡 (含推荐默认项)<br/>主理人回 1/2/3 解锁或拍板"| D
```

### 4.1 第一段：四源内生动机采集（从哪自己找活干？）

每次空闲脉搏（默认每 45 分钟评估一次，避开主理人高频输入期与双人留白护窗）从四条轨道生成 `InitiativeCandidate`：

1. **遗留与烂尾工作轨道（`unfinished_backlog`）**：
   - 全舰队 `STATUS.md` 中 `## 在途` / `## 下一步` 标注为 `[AI]` 且停滞超过 24 小时的条目（严禁触碰 `[我]` / `[等外部]` / `[观察窗]` 现实关口）；
   - 项目 `TASKS.md` 中带明确 `AC:` 验收标准但尚未认领的 `[ ]` 工单；
   - 五维账本中 72 小时内临期但尚未生成准备材料的 `CommitmentItem`（如待回访客户、待审合同、线下待办前置材料）。
2. **兴趣启发与好奇探索轨道（`interest_curiosity`）**：
   - 扫描近 7 天跨渠道对话（微信私聊、Web、Gemini `@Sugent`）中主理人表现出兴趣但未深入展开的话题（如新提起的 Agent 架构、开源项目、行业竞品、量化因子或内容选题）；
   - 读取 [`panoramic-confidant.ts`](../../src/sugent/panoramic-confidant.ts) 生成的 `organicCuriosities` 与 `isUnderSpecified` 留白项目（如长期停留在初始化态的储备阵地），发起一次外部现状摸底或切入点提案。
3. **认知核查与知识保鲜轨道（`epistemic_refresh`）**：
   - [`EpistemicDigestionLoop`](../../src/sugent/silicon-identity-core.ts) 中停留在 `sandbox` 待外部事实印证的判断，或关注技术栈的新版本破坏性变更查证。
4. **外部事件增量轨道（`external_delta`）**：
   - 经 `ZeroTokenProbeTracker` + `scoreEventSalience` 判定为 `IMPORTANT` 以上的 GitHub CI 失败、PR 审查意见或预设情报源更新。

### 4.2 第二段：能力前置自检与可逆性铁律（能不能干、安不安全？）

每个候选议程立项前必须通过双门禁：

- **能力支撑度三态裁决**：
  - `READY`：所需搜索、文件、连接器、沙盒全部在线，按原定档位执行；
  - `DEGRADE_HORIZON`：部分重工具受限但核心信息可达（例如 Mac 关机导致某本地仓不可写，自动从 `L · 改代码` 降级为 `M · 联网检索技术方案并起草预研简报`）；
  - `BLOCKED_CAPABILITY`：核心工具缺失（如需要读飞书文档但未绑定飞书账号，或云端 `agy` OAuth 过期）。低优先级候选直接挂起等待；高优先级候选立即转入**主动沟通请求解锁**。
- **自主行动「可逆性红线」（硬约束，不可关闭）**：
  - 自主发起的任务**允许**：联网搜索抓网页、读已授权文档、写研究简报草稿、更新 `S1` 候选记忆节点、在云端沙盒建隔离分支/隐藏 Checkpoint 跑测试；
  - 自主发起的任务**严禁未经拍板执行**：以主理人名义向外部联系人/群发消息（`M5` 硬锁）、直接推送或合并生产主分支、删除用户数据、执行任何涉及真实资金的 `AirToken` 实盘变更。

### 4.3 第三段：三速粒度规划与 `>50%` 主动配比控制

并非每件事都要大动干戈。`AgendaPlanner` 为每个立项议程强制生成四要素契约（**目标 `goal` · 粒度 `horizon` · 预期产物 `expectedArtifact` · 停止条件 `stopCondition`**）：

1. **`S · Micro`（单步微探，1–3 步，预算上限 `$0.05`）**：
   - 例子：主理人白天提过某个开源库或论文 → 调 `search_web_brief` 查清最新架构亮点与维护状态，提炼 3 条核心结论写入 `StereoscopicAtlas` `domain_work` 节点。
2. **`M · Meso`（专题深挖与铺垫，4–12 步，预算上限 `$0.25`）**：
   - 例子：针对“自主型 Agent 规划方法与竞品对比”或某项遗留方案 → 派发云端 `TaskService` DSH 任务，组合 `web_search` + `web_fetch` 深读 3–5 篇一手工程文档，对照本仓代码写出一份结构化研究简报落盘至 `sugent-stewardship/briefs/`。
3. **`L · Macro`（云端沙盒预施工，多步验证，预算上限 `$1.00`）**：
   - 例子：`sugent` 仓库存在明确的已定稿小里程碑或遗留测试缺口 → 先对大改动发「3 行主动请缨卡」（小修补可直接拉隔离分支预跑），调 `dispatchDirectorCoding` 在 `Antigravity Remote` 完成编码与全门禁验证，带着干净 Diff 交卷等你点头。

**主动比例调节器（`ProactivePacingController`）**：
- 实时统计最近 7 天 `self_initiated` 与 `reactive` 工作单元数，并维护独立**自主日预算上限**（默认 `$0.80/天`，保留至少 50% 总额度给主理人即时对话）；
- 当 `ProactiveWorkRatio < 0.55` 且自主日预算充裕时，优先激活高分 `S / M` 兴趣探路与遗留铺垫任务，确保日常运行中超过一半的价值产出由 Sugent 主动发起完成。

### 4.4 第四 & 五段：遇到问题时的主动沟通协议（怎么跟你高效商量？）

当自主工作在立项预检或执行中途遇到阻碍时，严格遵循 [`000-philosophy.md`](../../packages/dsh-superagent/docs/000-philosophy.md) **“一次只问一个具体问题 + 结构化选项 + 诚实汇报局限”**：

1. **场景 A：手头工具/权限不足（Capability Gap Escalation）**
   - 触发：需要飞书/Notion/私有仓权限、`agy` 登录态失效、或特定付费搜索源配额耗尽且免费源搜不到深网内容。
   - 话术结构（3 行微信卡）：
     - 第 1 行：`🔧 我正主动帮你推进「<事项>」，卡在工具权限上`
     - 第 2 行：`缺口：<具体缺什么工具/授权>；当前已用现有工具完成：<已完成的前置部分>`
     - 第 3 行：`回 1 先按降级方案出初稿 / 回 2 暂存等你授权后再跑 / 回 3 不用忙这个`
2. **场景 B：调研发现预期外事实或路线分叉（Decision Fork Escalation）**
   - 触发：联网检索发现原计划依赖的接口已废弃（如 `agy --remote-agent` 不支持 `-p`）、或存在两个利弊鲜明的架构方向。
   - 协同机制：附带 Sugent 结合你过往品味给出的**推荐默认项（Recommended）**。低风险分叉边汇报边按推荐项先行铺垫；核心/架构分叉零驻留挂起，你在微信回 `1/2/3` 或语音转文字说一句倾向，即刻续跑原会话。
3. **场景 C：客观门禁受阻（Gate Failure Escalation）**
   - 触发：连续 2 轮单测/类型检查未过或外部网络超时，触发熔断停止盲目重试，带着精简根因摘要主动请示。

### 4.5 第六段：成果交付与认知反馈闭环（越干越准）

1. **可审阅成果仓（`Brief & Artifact Shelf`）**：所有自主产出的简报与预研草稿统一落盘于 `<dataDir>/sugent-stewardship/briefs/` 并同步建立 `StereoscopicAtlas` 溯源边（附原始 URL 信源与生成时间），你在微信、Web 工作台或 Gemini `@Sugent` 均可随时调阅全文。
2. **反馈闭环自适应**：
   - 主理人回复展开讨论、采纳进正式计划或点确认 → `EpistemicDigestionLoop` 记 `confirmed`，同主题簇后续可从 `S` 升级为 `M/L` 深入推进；
   - 主理人回复“别弄这个”或连续 2 次对同类主动简报无视 → 记 `falsified` 并为该主题加 14 天静默冷却，防止自我感动式瞎忙。

---

## 五、分阶段落地路线（Wave P9.0 → P9.4 TDD 实施拆解）

- [ ] **P9.0 [AI] 焊死云端直发与拍板续跑 3 处前置断点**
  - 修复 [`steward-host-service.ts`](../../src/sugent/steward-host-service.ts) 中 `StewardLlmAgent` 工具端口未走 `dispatchDirectorCoding` 的漏接；
  - 升级 `executeDirectorSynergyOp("respond_pause")` 支持云端沙盒会话直接调用 `dispatcher.resumeSession({ remoteAgent: true, backgroundStream: true })`；
  - 增强 `AntigravityDispatcher` 云端委托提示词与 PTY 尾部停顿问句识别，补齐单元测试。
- [ ] **P9.1 [AI] 顶层幕僚轻量联网搜索工具（`search_web_brief`）与 `CapabilityPreflightGate`**
  - 将宿主 [`SearchService`](../../src/agent/search.ts) 以安全信封过滤后的只读工具 `search_web_brief` 接入 `StewardLlmAgent`；
  - 实现纯函数级 `evaluateCapabilityPreflight`（核验搜索可达性、连接器授权态、隐私分级/节点在线态、云端发射器与本地 Git 脏状态、自主日预算余量）。
- [ ] **P9.2 [AI] `autonomous-initiative-loop.ts` 内生动机采集、BDI 立项与 `S/M/L` 三速调度核**
  - 实现四源候选采集（`STATUS.md`/`TASKS.md`/临期承诺、近 7 天对话兴趣词与 `organicCuriosities`、待印证心智假设、显著外部增量）；
  - 实现 `ProactivePacingController`（追踪 7 日 `ProactiveWorkRatio > 50%` 与独立自主日预算上限 `$0.80`）及单并发槽位立项状态机。
- [ ] **P9.3 [AI] 宿主脉冲合龙、实体简报落盘与「遇阻/分叉」微信主动沟通卡**
  - 接入 `App.runStewardPulseTick()` 空闲窗口自动驱动：`S` 级直调轻量搜索入图谱、`M` 级下发 `TaskService` 产出带信源简报、`L` 级联动云端请缨/预施工；
  - 打通 `BLOCKED_CAPABILITY` 与路线分叉 3 行微信单选卡及 `1/2/3` 回复恢复执行闭环。
- [ ] **P9.4 [AI] 主理人采纳/忽略后验反馈回流与契约门禁验收**
  - 将主理人对主动成果的回复信号回写 `EpistemicDigestionLoop` 升降动机权重；在 `#/steward` 总览展示当前 7 日主动工作占比与最新自主简报入口；
  - 新增 `test/sugent-p9-autonomous-loop.unit.test.ts` 并接入 `scripts/verify-sugent.mjs`，确保 `npm run typecheck`、`npm run test:sugent` 与 `npm run verify:sugent` 100% 全绿。
