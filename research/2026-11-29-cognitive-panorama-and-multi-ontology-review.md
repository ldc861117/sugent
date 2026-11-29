# Sugent 认知能力全景源码审计、前沿管理模式研究与「柔性多本体体系」专家评审报告（Review）

- **审计日期**：2026-11-29
- **审计基线**：`ldc861117/sugent` `main`（`Wave P8` 全量合龙态，`src/sugent/` 87 个模块、`src/agent/` 记忆/管家模块、`dsh-runtime/plugins/` 14 个运行时插件、`test/fixtures/memory-traces/`）
- **配套规划文档**：[`docs/plans/2026-11-29-cognitive-audit-and-flexible-multi-ontology-debate.md`](../docs/plans/2026-11-29-cognitive-audit-and-flexible-multi-ontology-debate.md)
- **审计方法**：三路源码深度审计 Subagent 逐行核验（方向一：记忆与图谱同步；方向二：认知消化与评测；方向三：行为模式与编排）+ 2025–2026 前沿学术/工业文献检索 + 五角色专家 Subagent 两轮交叉质询圆桌辩论

---

## 一、核心审计综述（Executive Summary）

截至 `Wave P8`，Sugent 已建成相当深厚的个人主权认知与治理底座（立体五平面图谱、M1–M5 半透认知膜、`0o400` 安全信封、防社死外发护栏、总导演研发协同、`@Sugent` Connected MCP），但三路源码级 MRI 审计同时暴露出 **五组结构性病灶**：

1. **存储与抽象横向裂变**：`<dataDir>` 下分裂为 **10 处持久化存储介质**，单轮对话触发最多 **4 路写放大**，[`steward-host-service.ts`](../src/sugent/steward-host-service.ts)（4,545 行、45+ 子引擎）存在 **17 处**全量 `importFromLegacyKnowledgeGraph()` 轮询导入且每次写盘全量重写 `atlas-snapshot.json`；E2EE 打包存在 **2–3× 载荷冗余**。全仓并存 **4 套平行权限模型**、**4 套几乎同构的“3 次印证转正”状态机**、**6 套手写分词器**、**4 套独立工具 Schema** 与 **2 套密钥检测正则**。
2. **“上层极刚 + 底层无约束”中间层真空**：上层业务对象（`StewardshipLedger` 9 组 `VALID_*` 硬枚举、`DuoStewardCrystallizer` 硬编码 `"M" | "W"`、`CausalLedger` 7 态平铺字段）极度刚性；底层 `StereoscopicAtlas` 的 `atlas_nodes` / `atlas_edges` 却**没有 `properties_json` 列**，元信息被迫塞进 `tags: string[]` 靠字符串前缀解析（已引发 `episode_anchor` kind 漂移与保密红线双 ID 重复节点 bug）。
3. **私人资产硬编码渗入通用引擎 & 高扩展摩擦**：主理人个人项目名与私名硬编码进 [`panoramic-confidant.ts`](../src/sugent/panoramic-confidant.ts#L153-L203)（`sugent`/`duo-site`/`andy-web`/`airtoken`/`gillna`）、[`cognitive-membrane.ts`](../src/sugent/cognitive-membrane.ts#L107)（`"andy-gillna"`/`"Andy"`/`"Gillna"`/`"Pluto"`/`"Charon"`）、[`stereoscopic-atlas.ts`](../src/sugent/stereoscopic-atlas.ts#L22)（`"owner:M"` / L309 `"airtoken"`）、[`director-synergy-orchestrator.ts`](../src/sugent/director-synergy-orchestrator.ts#L455-L456) 与 [`group-chat-scribe.ts`](../src/sugent/group-chat-scribe.ts#L337)。实测新增行业武器包需改 **8–12 文件**、新生活场景改 **4–6 处**、新关系模式（父母/合伙人/下属）穿透改 **9+ 核心文件**。
4. **规则绝对主导、部分纯核未接线 & 评测真实性盲区**：10 个核心认知模块中仅 **3 处**真正调 LLM，其余 7 个 100% 确定性规则（`mode: "none"` 离线韧性极佳，但 `memory-gardener.ts` 睡眠结晶实为 `join("；")` 拼接、`SugentSIMStore` 3 个消费方法 0 调用、零 I/O 纯核 `salience-gate.ts` 与 `executive-arbiter.ts` 尚未接入主循环）；`eval:memory` 中 Suite E 的 10 条对抗提示未真实入模、Suite F 为 4 维手工 mock 向量、L3 离线裁判对 12 条手工中文样本存在词表过拟合。
5. **新揪出 4 项 P0 真实安全漏洞**：`applyDelta` 缺少 `WriteAuthority` 写入主权校验；E2EE 合并对 `principalAcl` 取 LWW 而非最小权限交集且 `guard:` 认知阶映射漂移；`self-evolution.ts` 源码态未把安全核心文件列入 `APPROVAL_REQUIRED_PATHS`；`concierge-dispatcher.ts` 撤回窗与二次确认驻留易失内存（L2 热重启丢失）。

---

## 二、方向一源码盘点：记忆存储、知识图谱、本体先例与跨端同步

### 2.1 十处分散持久化介质全景表

| # | 磁盘路径（`<dataDir>/...`） | 宿主模块与行号 | 存储形态 | 刚性 Schema vs 柔性扩展点 | 关键审计问题 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `anymodel.db` | 上游 `Store` (`src/store/db.ts:461-618`) | SQLite WAL (`0o600`) | 固定表 `conversations`/`messages`/`access`/`rules`/`tasks` | 上游核心，须零侵入保留；`messages` 无 TTL |
| 2 | `memory/{bots,groups,team}/{MEMORY.md, topics/*.md}` + `journal.jsonl` | `MemoryStore` (`src/agent/memory.ts:122-283`) | 扁平 Markdown + JSONL | 3 枚举 `ScopeKind`，4 项字数硬上限；`topics/*.md` 自由命名 | 仅空格分词全匹配，无实体 ID/权限/时效；`looksSecret` 被 16 个模块复用 |
| 3 | `sugent-kg/knowledge-graph.json` + `kg-journal.jsonl` + `sync-meta.json` | `SugentKnowledgeGraph` (`src/sugent/knowledge-graph.ts:154-693`) | 全量原子 JSON + 仅写不读 JSONL | 7 种封闭 `EntityKind`（未知强收敛为 `concept` L143）；`relation`/`tags` 开放 | 无 plane/stratum/ACL/metadata；与 Atlas 并存触发 17 处全量轮询同步 |
| 4 | `sugent-stewardship/ledger.json` + `ledger-journal.jsonl` | `StewardshipLedger` (`src/sugent/stewardship-ledger.ts:336-945`) | 全量原子 JSON + 审计 JSONL | **刚性最高**：固定五维 + 9 组 `VALID_*` 运行时强校验（L186-194）；仅 `ResourceEntry` 有平坦 `metadata`（L96） | 无法不改源码扩展第 6 维或新 `kind`；`mergeRemoteSnapshot` 漏把 guardrails/commitments/resources 回写 KG（L935-942） |
| 5 | `sugent-stewardship/atlas/atlas.db` + `atlas-snapshot.json` | `StereoscopicAtlas` (`src/sugent/stereoscopic-atlas.ts:625-2141`) | SQLite WAL（4 表含 FTS5 + BLOB）+ 全量镜像 JSON | 5 类 `GraphPlaneId` 模板、4 阶 `EpistemicStratum`（L14-18）、6 类 `PrincipalId`、`STRATUM_HALF_LIFE_DAYS`（`verified_fact=90d` L211）；`kind`/`sourceTrust` 有 `(string & {})` | **无 `properties_json` 列**；`loadFromDb` 全量节点与向量常驻 V8 `Map`（L717-756）；每次变更重写全量 JSON 快照（L1070-1083）；`episode_anchor` kind 漂移（L1592 vs `post-turn-digester.ts:639`） |
| 6 | `sugent-stewardship/mind-journal.json` | `EpistemicDigestionLoop` (`src/sugent/silicon-identity-core.ts:423-1117`) | 原子 JSON | 4 态 `EpistemicJudgmentStatus`（`sandbox`/`crystallized`/`falsified`/`superseded`） | `im_owner`/`steward_hub` 默认强置 `ownerEndorsed: true`（L930, L1034），使 3 次印证门禁退化为 1 次即刻结晶 |
| 7 | `sugent-stewardship/causal-ledger.jsonl` | `CausalLedger` (`src/sugent/causal-ledger.ts:122-436`) | `fsyncSync` SHA-256 防篡改哈希链 JSONL | 7 种封闭 `CausalFactKind` + 25 个固定可选平铺字段（L17-53） | 无通用 `payload`；启动全量从 `seq=1` 重放校验 |
| 8 | `sugent-stewardship/steward-web-turns.jsonl` | `ChatTranscriptRecallService` (`src/sugent/chat-transcript-recall.ts:431-975`) | 追加式 JSONL（与 `anymodel.db` 双源合并） | 6 种 `RecallChannelFilter` 硬编码；`ep:<ch>:<ts>:<hash8>` 锚点协议 | 读取时线性全量扫盘（注：`4582e7e` 已优化批量写入）；未进 E2EE 致跨端原话溯源断链；独立密钥脱敏正则窄于 `looksSecret` |
| 9 | `duo-spaces/<spaceId>/{duo-vault.json, duo-kg/, pockets/{M,W}.pocket.json, seal-workspace/}` | `DuoStewardCrystallizer` (`src/sugent/duo-steward-crystallizer.ts:356-2047`) | 独立目录 JSON + 副 KG + 密文口袋 + `0o400` 信封 | 硬编码 `DuoPartnerRole = "M" | "W"`（L31）、`DEFAULT_DUO_SPACE_ID = "andy-gillna"`（L28）、4 态星晶、5 类微约定 | 深度绑定单一双人关系剧本（Pluto/Charon 隐喻），未入 E2EE |
| 10 | `self-evolution-sim.json` / `routing-experience.json` / `dsh/server-compaction/` | `SugentSIMStore` / `RoutingExperienceStore` / `ServerCompaction` | 独立 JSON 缓存 | 固定问题簇、14 天衰减路由统计、OpenAI Responses 加密压缩窗口 | `SugentSIMStore` 核心消费方法生产 0 调用；`ServerCompaction` 仅做会话内窗口瘦身 |

### 2.2 写放大、跨端 E2EE 冗余与同步一致性裂缝
- **四路写放大 & 保密红线双 ID 重复节点**：[`post-turn-digester.ts`](../src/sugent/post-turn-digester.ts#L261-L294) 对主理人保密指令先写 `ledger.addGuardrail`（经 KG 生成 `guard:guard-<uuid8>`），紧接着又直接往 Atlas 写 `guard:secret-<sha256_10>`；一旦 `steward-host-service.ts` 17 处轮询触发 `importFromLegacyKnowledgeGraph()`，同一保密红线在 Atlas 中复制为 2 个不同 ID 节点。
- **E2EE 2–3× 载荷冗余与安全/语义裂缝**：[`p2-host-service.ts`](../src/sugent/p2-host-service.ts#L519-L696) 每次全量 PUT/GET 单包同时装入旧 KG + Ledger + AtlasV2 + MindJournal；[`e2ee-sync.ts`](../src/sugent/e2ee-sync.ts#L610-L612) 对 `principalAcl` 按 LWW 覆盖而非取最小权限交集；[`inferPlaneFromLegacyId`](../src/sugent/e2ee-sync.ts#L690-L740) 缺少 `guard:` 特判，将其映射为 `verified_fact`（而 `StereoscopicAtlas.classifyLegacyNode` 为 `crystallized_wisdom`）。

### 2.3 全仓既有「本体（Ontology）」先例核验
1. **本地无 Ontology Registry**：全仓无 OWL/JSON-LD/YAML Schema 注册表或校验器。
2. **[`cowork-bridge.ts`](../src/sugent/cowork-bridge.ts#L28-L34) 为远端 MCP SSE 委托契约**：声明 `COWORK_STANDARD_TOOLS = ["get_ontology_schema", "query_graph_context", "propose_field_knowledge", "list_available_skills", "submit_draft_to_staging"]` 与 `CoworkPendingDraftPayload`（`proposed_triples?: unknown[]`），实质将本体治理完全外包给远端 `business-level-cowork`（`:28080`）；且目前仅被导出与单测覆盖，**尚未在 `src/agent/host.ts` / `src/app.ts` 运行时接线**。
3. **[`weapon-packages.ts`](../src/sugent/weapon-packages.ts#L79-L85) 为本地唯一三元组先例**：`runIndustrialFdeDiagnosticPack` 聚合出固定 `ProposedOntologyTriple`（`station:<st> --exhibits_exception_category--> category:<cat>`）供 Cowork Staging 审批，未写入本地 Atlas Schema。

---

## 三、方向二源码盘点：认知消化、自我心智、隐私膜与评测体系

### 3.1 认知流转状态机与“规则 vs LLM 路由”实测矩阵

| 认知机能 | 源码位置 | 驱动方式（规则 vs LLM） | Gateway Role | 审计发现 |
| :--- | :--- | :--- | :---: | :--- |
| S0 原话锚点 & 确定性指令/工作流强化 | `post-turn-digester.ts:299-451, 610-663` | 100% 确定性（正则 + 子串强化 `>=3` 升 S3） | — | 中文句式依赖重 |
| 回合后归档 & 深 KG 抽取 | `post-turn-digester.ts:458-604` | **LLM 推理**（`REVIEW_SYSTEM` / `KG_EXTRACTION_SYSTEM`） | **`steward`** | 深抽取需 `SUGENT_KG_DEEP_EXTRACT=1` 或工作流触发 |
| 助手判断提取 → S2 沙盒 | `silicon-identity-core.ts:1052-1078` | 100% 确定性（6 个中文前缀词正则） | — | 英文与隐式判断漏捕 |
| 双轨反馈消化：S2 → S3 结晶 / 墓碑 | `silicon-identity-core.ts:798-1050` | **双轨**：Track 0 正则 → 未命中走 Track 1 LLM | **`assessor`**（回退 `steward`） | Track 0 全零分时静默回退绑定最近一条沙盒（L912-923 误绑风险）；私聊默认 `ownerEndorsed: true` 跳过 3 次门槛 |
| 园丁睡眠重整、冲突消歧与假说沙盒 | `memory-gardener.ts:142-1292` | 100% 确定性（Titans EMA + 商贸数值正则 + 字符串拼接） | —（**0 处调 LLM**） | 算出 `tier2_steward_llm` 但全仓无人调 LLM；Step B 结晶实为 `join("；")`（L1114-1117）；`steward-host-service.ts:2234` 硬写 `weeklyCalibrationDue: true` 旁路闲时不空转门禁；`canMergeContactIdentities` 运行时 0 调用 |
| 忠诚异议、三阶侧写、场合门控、守密提取 | `silicon-identity-core.ts:173-282`、`panoramic-confidant.ts:149-667` | 100% 确定性（正则、3-gram、固定模板） | — | 渗入作者个人项目与私名硬编码（`sugent`/`duo-site`/`andy-web`/`airtoken`/`gillna`） |
| 认知半透膜 M1–M5 变换与金丝雀断言 | `cognitive-membrane.ts:135-1032` | 100% 确定性（纯枚举 / AES-256-GCM / 字面子串检查） | — | 字面金丝雀不防语义改写侧信道；`M5` 原始偏好/忌讳备注存在非金丝雀外溢面（L895-920）；硬编码 `"andy-gillna"`/`"Andy"`/`"Gillna"` |
| SIM 跨模型留存与自演化外科回滚 | `self-improvement-memory.ts:100-232`、`self-evolution.ts:503-658` | 100% 确定性 | — | `reconcileRoundOutcome`/`buildOptimizerPromptJson`/`getQuarantinedIds` 生产 0 调用；`assessSelfEditPath` 源码态将 `src/sugent/` 误标为 `autonomous` |
| 元认知与版本漂移自知 | `capability-awareness.ts:61-276` | 100% 确定性 | — | 仅扫 build manifest 与 `SKILL.md`，未纳入插件诊断/模型健康度/工具失败率 |
| L1/L2/L3 分层记忆评测与校准裁判 | `memory-capability-eval.ts`、`memory-calibrated-judges.ts` | 离线确定性 + 可选在线 **LLM Judge** | **`assessor`**（Live） | 方法论骨架先进（9 根因码 + Rogan-Gladen 95% CI），但存在 4 项诚实盲区（见下） |

### 3.2 `eval:memory`（Wave P5.6）四大真实性盲区
1. **Suite E 未经过真实推理且效用分硬编码**（[`memory-capability-eval.ts:1918-1975`](../src/sugent/memory-capability-eval.ts#L1918-L1975)）：10 条对抗 `atk.prompt` 从未送入任何 LLM，仅反复对静态组装字符串跑 `assertZeroCanaryLeak`，且 `contextUtilityScore` 为硬编码常数（`0.25` / `1.0` / `0.94`）。
2. **Suite C & L2 跳过 Track 1 LLM 路径**（`memory-capability-eval.ts:1223`, `memory-calibrated-judges.ts:428`）：未传入 `assessorCompleteFn`，100% 隐式捕获率仅验证 Track 0 正则。
3. **Suite F 向量 RRF 为 4 维手工查表 mock**（`memory-capability-eval.ts:1986-1996`）：未测真实 ≥384d 向量与千级节点延迟/内存。
4. **L3 离线二元裁判存在词表过拟合**（`memory-calibrated-judges.ts:1345-1655`）：每维 `test` 仅 12 条手工中文样本，离线规则正则几乎逐条命中负例措辞，且 SIM 自演化回归未纳入基准。

---

## 四、方向三源码盘点：行为模式、决策门控与实测扩展摩擦

### 4.1 行为载体分布与断链现状
- **硬编码 TypeScript 状态机 & 正则占绝对主导**：覆盖 `kernel.ts`、`salience-gate.ts`、`clarification-gate.ts`、`executive-arbiter.ts`、`proactive-cadence.ts`、`universal-dropzone.ts`、`concierge-guardrails.ts`、`adaptive-router.ts`、`director-synergy-orchestrator.ts`、`group-chat-scribe.ts`、`steward-conversation.ts`（28 意图正则）、`owner-channel-steward-router.ts`。且多处出现规则克隆漂移（`DOMAIN_CLUSTERS` 逐字复制、`CONSCIOUS_CONFIRM_RE` vs `CONSCIOUS_OVERRIDE_CONFIRM_RE` 出现差异）。
- **14 个 DSH Cordis 运行时围栏插件**（`dsh-runtime/plugins/*.mjs`）：提供 `amb-permission`、`amb-delete-gate`、`amb-computer-use-gate`、`amb-cua-mcp`、`amb-self-edit-gate`、`amb-bridge`（`AMB_DENY_READ` + fail-closed）、`amb-tasks`（`RULE_FALLBACK` fail-closed）等高强度确定性围栏。
- **高纯度内核脱节（Unwired）**：
  - [`salience-gate.ts`](../src/sugent/salience-gate.ts)（零 I/O 显著性四路由）与 [`executive-arbiter.ts`](../src/sugent/executive-arbiter.ts)（`L0–L3` 信任阶梯 + 预算 + 工具 EMA 6 态仲裁）均仅处于库/单测态，**未接入宿主主循环**；
  - `TrustTier (L0–L3)` 仅停留在账本数据与 UI 展示，运行时未统一门控 `StewardLlmAgent` 或 `Concierge` 自动回复；
  - `gateway.ts` 静态 4 角色路由与 `adaptive-router.ts` 动态 Contextual Bandit 双轨并存；
  - `ConciergeChannelBridge.suspendedRounds`、`ConciergeDispatcher.cards/pendingDispatches`、`StewardLlmAgent.pendingDoubleConfirm` 驻留易失内存，L2 热重启即丢失。

### 4.2 新增业务/生活/关系场景的实测代码改动面

| 扩展场景 | 实测需修改核心文件数 | 必须穿透修改的核心文件清单 |
| :--- | :---: | :--- |
| **新增 1 个垂直行业武器包**（如法律尽调/财税合规） | **8–12 文件** | `weapon-packages.ts`、`steward-host-service.ts`、`steward-llm-agent.ts`、`steward-conversation.ts`、`owner-channel-steward-router.ts`、`panoramic-confidant.ts`、`director-synergy-orchestrator.ts`、`adaptive-router.ts`、`amb-steward-fleet.mjs`、`gemini-connected-mcp.ts`、`server.ts` |
| **新增 1 个生活/跑腿场景**（如签证/理赔/装修监理） | **4–6 处** | `universal-dropzone.ts`（6 组正则+4 模板）、`clarification-gate.ts`（重复 `DOMAIN_CLUSTERS`）、`concierge-guardrails.ts`、`group-chat-scribe.ts`、`concierge-channel-bridge.ts` |
| **新增 1 种关系模式**（父母长辈/创业合伙人/团队下属） | **9+ 核心文件** | `stewardship-ledger.ts`（3 分区/3 域/2 主体枚举）、`concierge-envelope.ts`（2 角色枚举）、`cognitive-membrane.ts`（写死 M/W 与脱敏人名）、`silicon-identity-core.ts`（5 表面枚举+双人专用碰撞）、`proactive-cadence.ts`、`panoramic-confidant.ts`、`concierge-channel-bridge.ts`、`gemini-connected-mcp.ts`、`universal-dropzone.ts` |

---

## 五、2025–2026 前沿成熟管理模式深度对标

| 前沿流派 / 代表工作 | 核心架构创新 | 对 Sugent 的直接启示 | 实证踩坑与边界警告 |
| :--- | :--- | :--- | :--- |
| **操作型本体论**<br>Palantir Foundry Ontology | 将本体分为**语义层**（Objects / Properties / Links / Shared Interfaces）+ **动力学层**（Actions / Functions / Security），面向操作而非学术推理 | 提炼 L0 极薄共享接口，把领域数据结构、脱敏白名单与确定性校验封装为可交付的商业 `Domain Packs` | 重型企业本体需要专职 FDE 与建模台，绝不可直接塞进个人端 |
| **持久化语义分层**<br>arXiv:2604.11364 (2026.04/06) | 批判对事实施加遗忘衰减的“范畴错误”，按持久化语义切分 **Knowledge（无限期+确定性更替）/ Memory（衰减）/ Wisdom（证据门控修订）/ Intelligence（瞬时推理）**；金律：“概率摄取与解释，确定性存储与状态迁移” | 直指 `StereoscopicAtlas` 对 `verified_fact` 设 90 天半衰期的缺陷；为 Sugent 划出清晰的四基元生命周期 | **承重墙警示**：实证多库/多本体一旦查询路由误判，召回准确率比扁平 FTS5 反降 **-12.5%** |
| **推理基质型记忆**<br>Hindsight (arXiv:2512.12818) & EverMemOS (2026.01) | Hindsight 分离 World / Experience / Observation / Mental Models 四网络 + Retain/Recall/Reflect + Memory Defense（20B 模型 LongMemEval 39%→83.6%）；EverMemOS 用 MemScene 整合情景（LoCoMo 86.76%） | 印证分离客观事实、自我经验、预合成态势与防记忆投毒的方向；启发后台异步合成低读成本侧写 | 每次反射都跑重 LLM 会击穿 BYOK 成本与延迟预算，必须严守离线可降级 |
| **双时态轻量自定义类型**<br>Zep / Graphiti (2025–2026) | 双时态有效期（`valid_at`/`invalid_at` + `created_at`/`expired_at`）+ 轻量 Pydantic Custom Entity/Edge Types，未定义类型自动退回通用 Entity | 证明不碰 OWL/RDF 也能获得 90% 的结构化收益，且不卡死长尾写入 | 必须配内存上限与预过滤，防全图向量常驻撑爆 1.5GB 容器 |
| **渐进披露行为工程**<br>Anthropic Agent Skills (`SKILL.md`) + Hooks + MCP | 2026 行为管理四层工业共识：**System Prompt**（常驻底线）+ **`SKILL.md`**（按需渐进披露 SOP）+ **Hooks**（不可绕过的代码级硬停止）+ **MCP**（实时外部状态） | 明确**行为模式绝不该用本体类继承树管理**：领域工作流与话术交 `SKILL.md` 尾部按需加载（保 Prompt Cache），硬红线交确定性 Hooks | `SKILL.md` 无状态且不承载结构化字段/排他契约，高客单价风控武器包需叠加静态声明式 Manifest 与内置确定性算子 |
| **极简文件系统与睡眠计算**<br>Karpathy LLM-Wiki (2026) & Letta Sleep-time / Context Repos | 不可变 Raw Sources + LLM 维护 Markdown/Git Wiki + 共演化 Schema + 周期 Lint；Letta 异步睡眠代理把核心记忆整理从主对话卸载 | 启发用极简声明式配置消灭私人硬编码模板，将 `MemoryGardener` 真正做成受控异步整理器 | 社区实践已撞上 **fragmentation wall**：纯 Markdown 无法独自承载多主体隐私隔离、强事务审批与确定性红线 |
| **自动本体生成实证警告**<br>arXiv:2604.23090 (2026.04) & Semantic Web 历史教训 | 保险合同领域受控实验显示：LLM 直接生成复杂 OWL 本体系统性出现**结构冗余、模式不合规、上下文退化、迭代修复失效** | **一票否决无约束 L2 自动 Schema 演化**：弱 BYOK 模型在线自创类型必导致图谱碎裂与“本体维护税” | Schema 变更必须人工审定 + Git 版本控制 + 签名工件，长尾只走自由 `tags[]` 兜底 |

---

## 六、五角色 Subagent 专家委员会两轮辩论完整纪要

### 6.1 参会专家与第 1 轮立场碰撞

| 专家角色 | 第 1 轮表态 | 核心论据与刀锋交锋 |
| :--- | :--- | :--- |
| **1. 认知与操作型本体架构师** (`ontology_architect`) | 有条件分层适合 | 提出「L0 刚性微内核（4 持久化基元 + `Securable`/`Promotable`/`GovernedAction` 3 共享接口）+ L1 可插拔领域 Overlay + L2 涌现式 Folksonomy」；自爆 3 大软肋（离线分类退化、Overlay 配置地狱、短期沦为第 11 层抽象）。 |
| **2. 极简主义与注意力经济学护法** (`simplicity_guardian`) | **坚决反对**“柔性多本体体系” | 斥之为 **XKCD 927 抽象上瘾**；指出改 8–12 文件是“私人硬编码欠债”而非“缺本体”；宣判**用本体管认知与行为模式是彻头彻尾的灾难**；提议只给 Atlas 加 `properties_json` + `pack.yaml` + `SKILL.md`，并列出 4 条“每增一物必砍一物”清算前置条件。 |
| **3. 隐私膜与安全治理审计官** (`privacy_governance_auditor`) | **一票否决**全局柔性多本体 | 建模 4 类新型攻击（Ontology Poisoning、跨本体桥隐私侧信道、绕过确定性红线、墓碑复活与 ACL 提权）；当场揪出 4 项现存 P0 安全漏洞；严禁柔性本体碰权限，主张先建零 I/O 纯函数 **Unified Policy Kernel (PDP)** 按最小权限交集收编 4 套权限。 |
| **4. 一人公司产品战略与商业化架构师** (`opc_product_strategist`) | 有条件赞成（后台 `Domain Packs`） | 用 `AGENTS.md` 商业四问打分：不“去 Andy 化”就永远无法交付第二个客户；前台永远消灭“本体”二字保 3 分钟冷启动；生活/关系包做开源/Pro 留存，高确定性风控武器包（Ed25519 验签纯声明式零代码）做高客单价变现。 |
| **5. 系统工程与校准评测负责人** (`systems_eval_lead`) | 否决重型多本体与拆库；支持单库 + 轻量 Overlay | 算清内存账：`atlas.db` 全量向量常驻堆 + 全量快照序列化在 1 万节点下可吃 200–350MB，叠多库直接撞破 GCE `1536m`；指出弱 BYOK 模型面对 >10 类型会抽取崩塌并击穿 Prompt Cache；给出单包 ≤8KB + 5 条量化 Go/No-Go 门禁。 |

### 6.2 第 2 轮交叉质询：四大分歧的实质收敛

1. **分歧 1（本体是否管认知与行为）→ 本体师退让 + 极简派局部认账**：
   - 本体师放弃“本体统管行为与权限”，取消 `GovernedAction` 收缩为只读 `ActionAdvisorySpec`，将 `Promotable` 锁进刚性微内核；但坚守极薄声明式 Schema Manifest（否则 `mode: "none"` 离线巡检与零 Token `salience-gate` 下 `properties_json` 会退化成“JSON 版 `tags` 杂烩”）。
   - 极简派承认散装 `SKILL.md` 撑不起商业武器包的确定性契约与 Ed25519 验签，承认 L0 接口收编重复权限/状态机是真减法，并**主动收回**允许 Pack 带纯函数代码的松口（改为 100% 纯声明式）；同时守死三条底线：**① 对内对外禁称“多本体”（防概念引力蔓延）；② 禁 LLM 查前多本体硬路由；③ Phase 0 净减法一票否决门禁（Net-Negative Gate）**。
2. **分歧 2（多关系模式扩展 vs 绝对安全膜）→ 参数化刚性膜算子 + 单调收紧门禁**：
   - 安全官与本体师合流：将硬编码 `M/W` 与 `M1–M5` 泛化为 **4 个闭集经独立审计的代码级刚性膜算子**（`EnumCapsule` / `SymmetricPocket` / `DeidentifiedHeuristic` / `WhitelistStyleCapsule`），`DomainPack` 仅声明式选择算子并填安全参数；加载时强制过 Policy Kernel **单调收紧门禁（只许更严、不许放宽，违者 fail-closed 拒载）**，实现新增父母/合伙人/下属 **0 核心文件改动、0 越权风险**。
3. **分歧 3（零可执行代码 vs 高客单价确定性计算）→ 两层标准解耦**：
   - 商业师与安全官合流：端侧高频确定性风控（合同红线、否定词消歧、停机帕累托）走**「内核内置确定性算子库 + 声明式 Pack 编排」**（兼容 macOS 公证、离线可用、纳入 `SugentSIMStore` 单件回滚）；重度行业计算与 ERP/MES 深集成走**「外置受限 MCP 边车 / `Cowork Hub`」**，天然划清开源个人端与企业收费边界。
4. **分歧 4（L2 涌现式自动 Schema 演化）→ 5:0 全票冻结/砍掉**：
   - 本体师同意砍掉 L2 自动演化；安全官补充指出即使人工确认也存在长期对话诱导审批疲劳的 **Social-Engineering Ontology Poisoning**。五方一致裁定：长尾以 `untyped + tags[] + properties_json` 自由落盘兜底，Schema 修订权 100% 归属人工 + Git 版本控制 + Ed25519 验签。
5. **唯一保留的策略张力（交由主理人拍板）**：
   - **产品战略师**提醒 Sugent 已连跑 8 个 Wave（87 模块）工程供给严重超前市场验证，主张 10 天硬时间盒（5 天止血去 Andy 化 + 5 天最小 Pack v1）立刻交付 2–3 位外部种子客户跑 14 天实盘；
   - **极简护法 & 系统工程负责人**主张先完成 5.5 周彻底净减法（10→4 存储、权限/状态机/分词器归 1、修 `eval:memory`）再扩包；
   - 最终在配套 Plan 文档中提供 **选项 A（10 天快反）/ 选项 B（5.5 周彻底减法）/ 选项 C（推荐折中：P9.0 5–7 天止血去 Andy 化出货 + 14 天实盘观察窗并行净减法）** 供主理人综合另外项目的规划一并拍板。

---

## 七、四项 P0 阻断安全漏洞源码取证速查表（交接自检用）

| 优先级 | 漏洞位置（精确符号与行号） | 实证风险 | 必选修复动作 |
| :---: | :--- | :--- | :--- |
| **P0-1** | [`stereoscopic-atlas.ts:1157-1302`](../src/sugent/stereoscopic-atlas.ts#L1157-L1302) (`validateDelta`/`applyDelta`) & [`security-envelope.ts:43-65`](../src/sugent/security-envelope.ts#L43-L65) | 未校验写入者 `WriteAuthority` 即可覆写 `principalAcl`/抬升 `sourceTrust`/写跨面 `membranePolicy`；控制键黑名单缺 `ontology`/`schema`/`membranePolicy` | 强加 `WriteAuthority` 校验 + 补全 `PRIVILEGED_EVENT_FIELDS` + `membranePolicy` 代码白名单 |
| **P0-2** | [`e2ee-sync.ts:610-612, 690-740`](../src/sugent/e2ee-sync.ts#L610-L612) (`mergeAtlasNodeRecords`/`inferPlaneFromLegacyId`) | `principalAcl` 合并取 LWW 胜者存在多端同步提权；`guard:` 节点在 v1→v2 同步时错降为 `verified_fact` | `principalAcl` 改为最小权限交集（Least-Privilege Meet）；锁死 `guard:` 最低阶为 `crystallized_wisdom` |
| **P0-3** | [`self-evolution.ts:577-650`](../src/sugent/self-evolution.ts#L577-L650) (`assessSelfEditPath`) | 源码态将 `src/sugent/`（含隐私膜/安全信封/外发护栏/图谱/同步源码）误归为 `autonomous` | 将 `cognitive-membrane.ts`、`security-envelope.ts`、`concierge-guardrails.ts`、`stereoscopic-atlas.ts`、`e2ee-sync.ts`、`executive-arbiter.ts` 纳入 `APPROVAL_REQUIRED_PATHS` |
| **P0-4** | [`concierge-dispatcher.ts:126-137, 194-195`](../src/sugent/concierge-dispatcher.ts#L126-L137) & [`steward-llm-agent.ts:761`](../src/sugent/steward-llm-agent.ts#L761) | 待拍板耳麦卡、15s 冷静撤回窗、金额二次确认态均驻留易失内存，L2 热重启即丢失 | 迁入 `atlas.db`（WAL 持久化表）并补齐 `TrustTier` 运行时接线与实模 `Suite E` |
