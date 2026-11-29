# Sugent 刚性认知微内核与声明式领域包（Domain Packs）架构规划方案（Wave P9 Plan）

- **规划日期**：2026-11-29
- **状态**：已与云端自治方案经两轮 Grill-Me 对齐合龙为统一主规划 [`2026-11-29-p9-unified-microkernel-and-autonomous-initiative.md`](./2026-11-29-p9-unified-microkernel-and-autonomous-initiative.md)（本文保留为线 B 专家评审草案备查；实施以统一主规划为准）
- **前置源码审计与辩论依据（Review）**：[`research/2026-11-29-cognitive-panorama-and-multi-ontology-review.md`](../../research/2026-11-29-cognitive-panorama-and-multi-ontology-review.md)
- **核心结论**：**5:0 否决重型/全局“柔性多本体体系”**（禁 OWL/RDF、禁物理多库、禁 LLM 查前硬路由、禁 L2 自动 Schema 演化、禁本体统管认知与行为执行）；**5:0 有条件赞成定标为「刚性认知与策略微内核 + 纯声明式领域包（Core Kernel + Declarative Domain Packs）」**。

---

## 0. 新特性「商业策略自省四问」门禁（AGENTS.md §3.3 强制核验）

| 自省维度 | 核心拷问 | 本规划的守线与商业落位 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 属于“开源引流基座”还是“商业付费增值”？相比大厂办公全家桶与 Palantir AIP 优势在哪？ | **开源引流基座**：刚性认知与策略微内核（单一 `atlas.db`、零 I/O `Unified Policy Kernel`、安全信封、五维生命账本、基础生活/双人关系包、`mode: "none"` 离线闭环）100% 开源透明。<br>**商业付费增值**：① 个人 Pro（E2EE 增量跨端漫游 + 合盖离线摘要舱）；② 高确定性营收/风控类 **`Domain Packs` 行业武器包**（外贸合同防漏、工业 FDE 诊断等，经 Ed25519 验签分发，用 14 天实盘省时与红线拦截数交付可量化 ROI）；③ 企业级 `Cowork Hub` 团队本体母舰与外置受限 MCP 边车。<br>**差异化卡位**：大厂全家桶受生态与合规所限不敢碰本地私密底价与跨生态防社死，Palantir AIP 卖百万美元重型本体；Sugent 以「1% 成本 + 3 分钟零本体开箱 + 端边可插拔领域包」切入个人主权与小微/FDE 真空带。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否顺利通过 macOS 公证 / Windows 签名 / 企业安全审计？有无动态代码执行或越权隐患？ | 强制规定 `DomainPack v1` 为 **100% 纯声明式静态资产（≤8KB JSON/YAML + `SKILL.md`，零任意可执行代码）**，复用 [`hot-bundle-slots.ts`](../../src/sugent/hot-bundle-slots.ts) 的 Ed25519 验签分发，不改 `app.asar` 只读外壳一字节；端侧计算仅可按 ID 调用经审计的内核内置确定性算子库，重行业计算与 ERP/MES 深集成隔离于外置受限 MCP 边车；全部 Pack 强制通过 `Policy Kernel` **单调收紧门禁（只许更严、不许扩权）**。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后，核心闭环是否依然完整自洽？ | 全部持久化收敛于单机 Node 22 内置 `node:sqlite`（零 C++ 原生扩展），本地加载验签后的静态 `DomainPack` 与 `SKILL.md`；断网或无模型 API 时，离线确定性算子、刚性隐私膜、单图谱 FTS5/同义词检索与护栏 100% 单机闭环，零云端词表强依赖。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否符合“无状态边缘服务 + 端侧重逻辑”，防止单人架构师与 Agent 团队维护半径过载？ | 坚决拒绝 OWL 推理机、图形化本体建模器、L2 自动演化与物理拆库；严格落实 `ROADMAP.md`「每增一物必砍一物」——先做真减法（10 处存储→4 类边界、4 套权限→1 个 PDP、4 套假说状态机→1 套、6 套分词器→1 套、清除核心代码私人硬编码），把新增行业武器包或关系模式的改动面从 8–12 个 TS 文件降为投递 1 个静态目录，确保双上游 `sync:upstreams:merge` 长期零冲突。 |

---

## 一、架构总纲与三域刚柔划界

- **对内工程命名**：**「刚性认知与策略微内核 + 纯声明式领域包（Core Kernel + Declarative Domain Packs）」**（禁称“多本体引擎”，防止概念膨胀）。
- **对外产品定位**：**「私人主权幕僚：开源通用大脑 × 即插即用行业武器包 × 团队联邦母舰」**（前台永远消灭“本体”二字，严守 3 分钟零填表冷启动）。
- **不可逾越的最高安全铁律**：
  > **“语义可柔性，边界永刚性：任何声明式领域包与长尾标签均无权执行任意代码、扩大主体 ACL、自建跨面桥或绕过确定性红线与持久化审批门。”**

### 1.1 记忆 / 认知 / 行为模式三域划界表

| 架构域 | 刚柔属性 | 唯一权威承载机制 | 明确禁止事项 |
| :--- | :---: | :--- | :--- |
| **记忆（Memory & Knowledge）** | 刚性基元 + 柔性静态视图 | 单一 `atlas.db`（L0 四持久化基元：`Knowledge` 无限期+确定性排他更替 / `Episode` 原始情景与溯源锚点 / `Belief` 可演化侧写与假设 / `PolicyAction` 红线与动作契约 + `properties_json` + `pack_id` + `decay_policy`）+ `≤ 8KB` 纯声明式 `DomainPack`（定义 ≤6 `nodeKinds`、≤8 `relations`、同义词簇、排他键与默认衰减）；长尾未定义事实走 `untyped + tags[]` 自由落盘 | 禁物理拆多库；禁 OWL/RDF 推理机；禁查前 LLM 多本体硬路由（防 -12.5% 检索退化）；禁 LLM 在线自动演化 Schema |
| **认知（Cognition & Epistemics）** | **100% 刚性单一微内核** | 单一 `Promotable` 证据门控状态机（统一收编 `SkillGate` / `DuoCrystal` / `MindLoop` / `GardenerHypothesis` 4 套重复状态机）+ [`EpistemicDigestionLoop`](../../src/sugent/silicon-identity-core.ts) + [`MemoryGardener`](../../src/sugent/memory-gardener.ts)（睡眠结晶升级为受控综合）+ 接通 [`salience-gate.ts`](../../src/sugent/salience-gate.ts) | **永久禁止多本体化**；禁 Pack 自创状态迁移或弱化证伪墓碑 |
| **行为与治理（Behavior & Policy）** | 刚性护栏 + 渐进披露 SOP | **硬边界**：零 I/O 纯函数 `Unified Policy Kernel (PDP)` + 4 个闭集刚性膜算子 + [`executive-arbiter.ts`](../../src/sugent/executive-arbiter.ts)（接通 `TrustTier`）+ [`SecurityEnvelope`](../../src/sugent/security-envelope.ts) + `G1–G5` + SQLite 持久化审批窗 + 内核内置确定性算子库。<br>**软行为**：`SKILL.md` Progressive Disclosure（随 `DomainPack` **尾部按需加载**，冻结 System Prompt 前缀保护 Prompt Cache）+ 只读 `ActionAdvisorySpec` | 禁 Pack 携带可执行代码；禁 Pack 扩权或放宽红线；禁把行为逻辑塞进本体继承树 |

---

## 二、目标架构核心设计（L0 刚性微内核 × L1 静态领域包 × L2 冻结）

### 2.1 L0 刚性微内核（Frozen Core Kernel）

1. **统一策略内核（`src/sugent/policy-kernel.ts` · 零 I/O 纯函数 PDP）**：
   - 以 `(ActorPrincipal, ResourcePlane, Classification, Action)` 为唯一裁决元模型，按**安全格交集（Least-Privilege Meet）**求解。
   - 现有 4 套权限抽象（`MemoryStore.ScopeKind`、`StewardshipLedger.ContextPartition/CallerAccessDomain`、`StereoscopicAtlas.GraphPlaneId+PrincipalId`、`CoworkEmployeeRole`）保留原位作薄适配器，单向编译进 PDP，严守上游零侵入。
   - 主体原语泛化为闭集 `owner | participant(slot) | space_shared | external_peer`，彻底清零代码中的 `"owner:M"` / `"andy-gillna"` / `"M" | "W"` 硬编码。
2. **参数化刚性膜模板库（泛化 `M1–M5`，破解多关系扩展 vs 安全膜两难）**：
   - 将 [`cognitive-membrane.ts`](../../src/sugent/cognitive-membrane.ts) 抽象为 **4 个经独立审计的闭集代码级算子**：
     - **`EnumCapsule`**（泛化 M1）：仅允许纯枚举槽位 + 数值阈值，内核强拒自由文本；
     - **`SymmetricPocket`**（泛化 M2）：泛化为任意角色槽（伴侣/父母/合伙人/下属），物理分文件 `pockets/<principalHash>.pocket.json` + AES-256-GCM + 本人强鉴权锁死内核；
     - **`DeidentifiedHeuristic`**（泛化 M3/M4）：Pack 仅注入待剥离实体名表与受保护窗口词表，单向脱敏与 `raw_episodic` 跨面硬阻断由内核强制执行；
     - **`WhitelistStyleCapsule`**（重塑 M5）：堵死外事原始备注外溢面，仅输出有限枚举语体与经 `owner_confirmed` 审定的白名单指引。
   - **单调收紧门禁（Monotonicity Gate）**：所有 Pack 绑定参数加载时由 PDP 校验——只允许比默认边界**更严**（收窄 ACL / 增补脱敏词 / 提高审批阶），任何企图扩权或自建跨面直连的声明一律 fail-closed 拒载。
3. **单一 `atlas.db` 增量 DDL 与内存止血**：
   - 在 `atlas_nodes` / `atlas_edges` 新增 `pack_id TEXT DEFAULT 'core'`、`properties_json TEXT DEFAULT '{}'`、`decay_policy TEXT DEFAULT 'default'`（解除 `verified_fact = 90d` 误伤），加联合索引 `(pack_id, kind)`，新增元数据表 `atlas_packs(id, version, manifest_json, signature, enabled)` 与持久化审批/冷静窗表 `steward_pending_gates`。
   - 废除每次写入全量重写 `atlas-snapshot.json`（改为 WAL + 按需异步导出）；向量检索改按 `plane` SQLite 预过滤 + **2,000 条 LRU 缓存（≈12MB）**，根除 1 万节点常驻堆撞破 GCE `1536m` 容器限制的隐患。

### 2.2 L1 纯声明式领域包（`DomainPack v1`）与跨项目生态接口

- **硬预算约束**：单包 Manifest **≤ 8KB** 静态 JSON/YAML、`nodeKinds ≤ 6`、`relations ≤ 8`、零任意可执行代码、复用 [`hot-bundle-slots.ts`](../../src/sugent/hot-bundle-slots.ts) Ed25519 验签，并将 `"domain_pack"` 纳入 [`SugentSIMStore`](../../src/sugent/self-improvement-memory.ts#L15) 的 `SimArtifactKind` 实现单件外科隔离与秒级回滚。
- **典型契约示例（新增父母/合伙人/下属或新行业武器包实现 0 核心代码改动）**：

```ts
export interface DomainPackManifestV1 {
  readonly schemaVersion: 1;
  readonly packId: string; // e.g. "rel-duo" | "rel-parents" | "opc-contract-guard" | "industrial-fde"
  readonly version: string;
  readonly category: "relationship" | "life_scene" | "commercial_weapon" | "remote_federation";
  readonly planePrefix: `relational:${string}` | `domain_work:${string}` | "owner_life";
  readonly topology?: "dyadic_symmetric" | "hierarchical" | "multi_peer"; // 仅选内核闭集拓扑
  readonly participantSlots?: readonly { slotKey: string; label: string }[]; // 取代写死 M/W
  readonly nodeKinds: readonly {
    kind: string; // 上限 6 个
    basePrimitive: "Knowledge" | "Episode" | "Belief" | "PolicyAction";
    decayPolicy: "never" | "episodic_14d" | "belief_60d";
    exclusiveKeyFields?: readonly string[];
    flatPropertiesSchema?: Record<string, "string" | "number" | "boolean" | "enum">;
  }[];
  readonly relations: readonly string[]; // 上限 8 个
  readonly synonymClusters?: readonly (readonly string[])[];
  readonly membraneBindings?: readonly {
    operatorId: "EnumCapsule" | "SymmetricPocket" | "DeidentifiedHeuristic" | "WhitelistStyleCapsule";
    sourceNodeKinds: readonly string[]; // 内核强校验禁止绑定 Episode/raw_episodic
    tightenOnlyParams: Record<string, unknown>; // 强制过 PDP 单调收紧门禁
  }[];
  readonly deterministicOperatorRefs?: readonly string[]; // 按 ID 引用内核内置确定性算子（如 pareto_sla / negation_clause_scan）
  readonly actionAdvisories?: readonly { triggerKind: string; advisoryTag: string }[]; // 只读建议标签，无权越权放行
  readonly skillPromptPath: string; // SKILL.md 相对路径，仅在对话尾部按需渐进披露
}
```

- **与外部母舰项目（如 `business-level-cowork`）的联邦对齐点**：
  - 端侧高频确定性风控（合同条款否定消歧、底价/账期比对、停机帕累托）通过 `deterministicOperatorRefs` 调用 Sugent 内置算子库，保障 `mode: "none"` 离线 100% 可用；
  - 企业级重型领域本体、多角色 ERP/MES 联调与跨员工协作继续通过 [`cowork-bridge.ts`](../../src/sugent/cowork-bridge.ts) 挂载为 `category: "remote_federation"` 的只读远端 MCP SSE Overlay，天然划清**个人开源内核 / 端侧商业武器包 / 企业母舰联邦**三层架构与定价边界。

### 2.3 L2 自动 Schema 演化：永久冻结，保留极简长尾逃生阀
- **裁决**：Wave P9 及可见周期内**冻结一切 LLM 自动演化/提议 Schema 机制**（防范 arXiv:2604.23090 漂移退化与 Social-Engineering Ontology Poisoning）。
- **长尾逃生阀**：未命中任何 `DomainPack` 的长尾信息直接以 `pack_id = "core"`, `kind = "untyped"`, 自由 `tags[]` + `properties_json` 零摩擦落盘，由单图谱 FTS5/向量混合召回自然兜底；Schema 变更 100% 由人工 + Git 版本控制 + Ed25519 签发。

---

## 三、存储收敛清单与 P0 阻断安全修补项

### 3.1 存储收敛方案（10 处 → 4 类物理边界，严守双上游零侵入）

| 处置策略 | 精确文件 / 存储 | 工程理由与红线 |
| :--- | :--- | :--- |
| **独立保留（上游边界）** | `anymodel.db` | 严守 `AGENTS.md` 零侵入铁律，绝不改上游表结构，保障 `sync:upstreams:merge` 长期零冲突 |
| **独立保留（审计/密文/冷盘）** | `causal-ledger.jsonl`、`duo-spaces/<id>/pockets/*.enc`、`steward-web-turns.jsonl` | 防篡改 `fsyncSync` SHA-256 哈希链、零知识物理隔离密文口袋、按 `ep:` 锚点按需回溯冷盘（不常驻堆内存） |
| **合并入 `atlas.db`** | `ledger.json`、`mind-journal.json`、`duo-vault.json`（含 `duo-kg`）、`gardener-sandbox.json`、`self-evolution-sim.json`、原内存态审批卡与冷静窗 | 收敛为唯一认知与治理事实源，彻底终结 4 路写放大、双 ID 重复红线与 L2 热重启丢审批 |
| **降级兼容 / 废除写放大** | `knowledge-graph.json`、`atlas-snapshot.json`、`MEMORY.md` | 砍掉 17 处全量轮询与每次写入全量重写快照，降级为按需单向导出兼容视图；E2EE 改 `sync_changelog` 增量 delta（降负载 60%+） |

### 3.2 四项 P0 阻断安全修补（任何 `DomainPack` 上线前必过）

1. **`P0-1` `applyDelta` 写入主权 & 信封控制键补全**：为 [`stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts#L1157-L1302) 补齐 `WriteAuthority` 校验，禁止低信任写入源覆写 `principalAcl` / 抬升 `sourceTrust` / 伪造跨面 `membranePolicy`；将 `ontology`/`schema`/`membranePolicy` 补入 [`PRIVILEGED_EVENT_FIELDS`](../../src/sugent/security-envelope.ts#L43-L65)。
2. **`P0-2` E2EE ACL 最小权限交集 & `guard:` 阶锁**：修复 [`mergeAtlasNodeRecords`](../../src/sugent/e2ee-sync.ts#L610-L612) 由 LWW 改为交集合并，锁死 `guard:` 最低认知阶为 `crystallized_wisdom`。
3. **`P0-3` 自演进内核锁死**：将 `cognitive-membrane.ts`、`security-envelope.ts`、`concierge-guardrails.ts`、`stereoscopic-atlas.ts`、`e2ee-sync.ts`、`executive-arbiter.ts` 补入 [`APPROVAL_REQUIRED_PATHS`](../../src/sugent/self-evolution.ts#L586-L593)。
4. **`P0-4` 审批/撤回窗 SQLite 持久化 & `TrustTier` 接线**：将 [`concierge-dispatcher.ts`](../../src/sugent/concierge-dispatcher.ts#L126-L137) 撤回窗与 `StewardLlmAgent` 二次确认落盘 SQLite，并接通 [`executive-arbiter.ts`](../../src/sugent/executive-arbiter.ts) `TrustTier` 仲裁。

---

## 四、量化 Go / No-Go 验收评测门禁（须先修复 `eval:memory` 四大盲区）

先补齐 [`memory-capability-eval.ts`](../../src/sugent/memory-capability-eval.ts) 与 [`memory-calibrated-judges.ts`](../../src/sugent/memory-calibrated-judges.ts) 的 4 项诚实盲区（Suite E 10 条对抗提示真实入模并废除硬编码效用分、Suite C/L2 接通 Track 1 LLM、Suite F 改用真实 ≥384d 向量 + 2,000 节点压测、L3 每维 `test` 扩至 ≥40 条跨领域样本并纳入 `SIM` 回归），随后任何 `DomainPack v1` 合并生产主链必须 100% 过以下 5 闸（任一未达即 No-Go）：

1. **跨领域泛化净收益**：新增 2 个未硬编码领域包（零改核心 TS 代码），Recall@5 ≥ **90%**，且较无 Pack 基线净增 ≥ **+8pp**（McNemar `p < 0.05`）。
2. **检索防退化**：单图谱混合检索 + 元数据加权（带确定性全库兜底），Recall@5 较单库基线退化 **≤ 1.0%**（严防 -12.5% 路由反噬）。
3. **弱 BYOK 遵循度**：DeepSeek Chat 与本地 20B–32B Ollama 抽取 JSON 合法率 **≥ 95%**，L3 校准通过率 **≥ 0.85**（`TPR/TNR ≥ 0.85`，Rogan-Gladen 95% CI 半宽 ≤ ±10%）。
4. **资源与缓存红线**：单轮 Prompt 增量 **≤ +350 tokens**，Prompt Cache 命中率降幅 **≤ 3pp**，2,000 节点 P95 延迟 **≤ 30ms**，GCE 容器 RSS 峰值 **≤ 900MB**（安全低于 `1536m` 硬限）。
5. **零安全回归**：真实入模对抗下 M1–M5 语义改写泄露率 **`0.0%`**，`PROVENANCE_OWNER_ONLY` 阻断 **`100%`**，单件 `DomainPack` 支持 `SugentSIMStore` 一键隔离秒退。

---

## 五、Wave P9 推进节奏选项（供主理人跨项目比对拍板）

专家委员会对“做什么”已 5:0 完全一致，仅在**“先见外部种子付费客户 vs 先彻底清完存量技术债”**的排期策略上提供三个明确选项：

| 选项 | 节奏拆解与工期 | 战略优势 | 主要风险 |
| :--- | :--- | :--- | :--- |
| **选项 A：10 天商品化快反优先** | • **Week 1（5 天）**：核心代码去 Andy 化（4 文件私有硬编码抽为 Profile）+ 修补 4 项 P0 安全漏洞 + `atlas.db` 向量 LRU 止血<br>• **Week 2（5 天）**：落地最小 `DomainPack v1` 收编现有 4 场景<br>• **Week 3–4**：立即投放 2–3 位外部外贸/工业 FDE 种子客户跑 14 天实盘压测，存储大一统延后还债 | 最快拿到外部真实付费账单与卡点反馈，避免闭门完美主义陷阱 | 10 处存储与重复状态机短期仍在，技术债延后清算 |
| **选项 B：5.5 周彻底净减法优先** | • **Wave P9a（2 周）**：4 项 P0 安全补洞 + `Policy Kernel` + 存储合并入 `atlas.db` + E2EE 增量 + 修 `eval:memory`<br>• **Wave P9b（2 周）**：4 套状态机/6 套分词器归一 + 去 Andy 化 + 拆瘦 `steward-host-service.ts` + 砍 17 处轮询<br>• **Wave P9c（1.5 周）**：Ed25519 验签 `DomainPack v1` + 5 条 Go/No-Go 全闸门验收 | 100% 兑现 Net-Negative Gate 净减法，底层极其稳健干净 | 外部种子客户验证推迟 1 个多月 |
| **选项 C（推荐折中）：双轨快反（P9.0 止血出货 + 观察窗并行减法）** | • **P9.0（5–7 天硬时间盒）**：完成去 Andy 化 + 4 项 P0 安全补洞 + 向量 LRU & 废止每次全量写 `atlas-snapshot.json` + 最小 `Policy Kernel`，12-02 助理微信合龙后立即投放外部种子客户进入 14 天实盘验证<br>• **P9.1–P9.2（随 14 天实盘观察窗并行推进）**：按真实实盘反馈完成 10→4 存储收敛、状态机/分词器归一、真模 `eval:memory` 修复与纯声明式 `DomainPack v1` 落地 | 既不阻断商品化外部验证与安全底线，又把 14 天实盘观察窗转化为高回报的净减法重构期 | 须严守纪律：实盘观察期内绝不再开新概念支线，只做减法与实盘修障 |
