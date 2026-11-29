# Wave P9 统一主规划：刚性认知微内核 × 本地声明式领域包 × 注意力守恒三速自驱闭环（P9.0–P9.3）

> **定标日期**：2026-11-29
> **状态**：双线 Review/Plan 经两轮哲学与方法论 Grill-Me 对齐合龙定稿（唯一权威执行蓝图）
> **前置双线输入文档**：
> - 线 A（云端自治与主动闭环）：[`research/2026-11-29-cloud-autonomy-and-proactive-loop-review.md`](../../research/2026-11-29-cloud-autonomy-and-proactive-loop-review.md)、[`2026-11-29-p9-autonomous-initiative-and-capability-loop.md`](./2026-11-29-p9-autonomous-initiative-and-capability-loop.md)
> - 线 B（认知全景 MRI 与微内核/领域包辩论）：[`research/2026-11-29-cognitive-panorama-and-multi-ontology-review.md`](../../research/2026-11-29-cognitive-panorama-and-multi-ontology-review.md)、[`2026-11-29-cognitive-audit-and-flexible-multi-ontology-debate.md`](./2026-11-29-cognitive-audit-and-flexible-multi-ontology-debate.md)

---

## 0. 新特性「商业策略自省四问」门禁（AGENTS.md §3.3 强制核验）

| 自省维度 | 核心拷问 | 本统一方案的守线决策 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 属开源基座还是商业增值？相比大厂全家桶与代码面板护城河在哪？ | **近 30 天第一战场锁死「0 号重度客户 = 主理人自有的一人全自动舰队」**，先将跨仓研发、量化风控、双人空间与双微信外事跑成零摩擦标杆样板间。<br>• **开源引流基座**：单一 `atlas.db` 刚性认知与策略微内核、零 I/O 裁决/预检核、基础生活/关系静态 `pack.json`、`mode: "none"` 离线闭环。<br>• **商业付费增值**（待内部样板间跑稳后自然外溢）：E2EE 增量跨端漫游、外出移动审批中继、高确定性垂直风控领域包与 `Cowork Hub` 企业联邦。核心壁垒在于**「跨生态私密记忆主权 + 防社死刚性隐私膜 + 替主理人静默扛完前 80% 准备工作的自治确定性」**。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否通过 macOS 公证 / Windows 签名 / 企业审计？有无越权或封号隐患？ | • **砍掉脱离现阶段的商业应用商店壳**，本地领域包 `pack.json` 严格限定为 **100% 纯声明式静态配置（`<= 8KB` JSON + 尾部按需披露 `SKILL.md`，零任意可执行代码）**，强制通过策略内核**单调收紧门禁（只许更严、不许扩权）**，不改 `app.asar` 一字节。<br>• 联网检索复用合规 [`SearchService`](../../src/agent/search.ts)，遇限流或反爬/验证页严格触发冷却切换（**绝不破解或绕过验证页**）；外部网页与外事消息 100% 经 [`security-envelope.ts`](../../src/sugent/security-envelope.ts) `0o400` 只读隔离；云端施工走官方 `agy --remote-agent`。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后，核心闭环是否依然完整自洽？ | 全部持久化收敛于 Node 22 内置 `node:sqlite` 单一 `atlas.db`（零原生 C++ 扩展依赖）；断网或无外部 API 时，策略与能力预检核自动将依赖公网的任务平稳降级为本地代码巡检、确定性睡眠归并与档案整理，零报错空转。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否符合“每增一物必砍一物”，防止单人 + Agent 团队维护半径过载？ | **坚决拒绝把两份草案左右硬拼**：不建第 11 处存储孤岛、不建第 5 套候选状态机、不建凑 KPI 式的派单控制器、暂缓外部 Pack 签名商店；**先修底盘（补 4 个 P0 安全洞 + 焊死 3 个云端直发断点 + 10→4 存储合一 + 接线存量未用纯核），再在干净微内核上生长三速自驱循环**，实现代码复杂度净减法与双上游 `sync:upstreams:merge` 零冲突。 |

---

## 一、哲学与方法论对齐总纲（八项定海神针）

针对线 A（主动自驱加涡轮）与线 B（微内核净减法）碰撞暴露的深水区张力，经两轮 Grill-Me 确立以下八条不可妥协的设计公理：

1. **反 Goodhart 注意力守恒公理（砍掉比例凑单控制器）**
   - **严禁**为了凑够 `55%` 主动占比而用控制器硬捞任务——无人要求的冗长简报本质是“滞后阅读税”，高频塞入未验证外网摘要更会稀释主图谱信噪比。
   - 指标重定义为**「有效主动前置率（`EffectiveProactiveShare`）」**：仅统计**被主理人采纳/点开深挖**或**通过客观 `AC` 门禁**的自主产出占比，作为只读质量遥测，绝不反向驱动派单数量。
2. **好奇探索「轻探引子制（Whisper-Before-Deep-Dive）」**
   - 严格区分**「已授权务实欠账」**与**「闲聊好奇线索」**：
     - 对已确认待办与临期承诺，后台直接静默完成前 80% 资料铺垫；
     - 对闲聊流露的好奇话题，空闲脉冲最多执行 **`S · Micro` 轻量快探（`< $0.03`）**，暂存至 `atlas.db` 带 **7 天自动销毁 TTL** 的短期候选表（绝不污染核心 `Knowledge`），并在次日晨间对齐简报（**整份晨报硬上限 `<= 5` 条**）末尾仅附 **1 行发现引子**；唯有主理人回复「深挖」或追问时，才拉起 `M · Meso` DSH 多源深读并正式入图，7 天未理静默清除。
3. **认知消化「防顺杆爬 / 实事求是」二分法则**
   - 根治 [`silicon-identity-core.ts`](../../src/sugent/silicon-identity-core.ts) 私聊默认 `ownerEndorsed: true`（1 次秒升 `S3`）与零分回退误绑缺陷：
     - **主理人显式声明（事实 / 底价 / 硬红线）**：1 次即刻永久生效，设 `decay_policy = "never"`（彻底废除 `verified_fact = 90` 天半衰期误伤），仅能被后续显式声明确定性排他更替（`supersededAt`）或立碑废止；
     - **AI 推演侧写、品味假设与主动代拍习惯**：哪怕在私聊未反驳也**严禁顺杆爬秒转正**，统一经单一 `Promotable` 状态机考核——必须跨 **`>= 3` 次独立会话（跨不同 episode/时间窗）正向印证**或由主理人点击校准卡显式确认方可晋升 `crystallized_wisdom`。
   - 升级 [`memory-gardener.ts`](../../src/sugent/memory-gardener.ts) 睡眠重整：废除 `join("；")` 机械拼接，有网关时调 `steward` 角色模型做受控语义提炼（遇数值/极性冲突仍熔断推消歧卡），`mode: "none"` 无网关时降级确定性去重归并。
4. **聚焦 0 号自有舰队 × 本地纯声明式 `pack.json` + 4 个刚性膜算子**
   - 清空 [`panoramic-confidant.ts`](../../src/sugent/panoramic-confidant.ts)、[`cognitive-membrane.ts`](../../src/sugent/cognitive-membrane.ts)、[`stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts)、[`director-synergy-orchestrator.ts`](../../src/sugent/director-synergy-orchestrator.ts)、[`group-chat-scribe.ts`](../../src/sugent/group-chat-scribe.ts) 中的个人名字与私有项目硬编码。
   - 砍掉外部商店与 Ed25519 分发壳，保留极简本地 `config/packs/*.json`（支持 `<dataDir>/packs/` 私有覆盖）+ **4 个闭集刚性膜算子**（`EnumCapsule` / `SymmetricPocket` / `DeidentifiedHeuristic` / `WhitelistStyleCapsule`）+ 尾部按需加载 `SKILL.md`（冻结 System Prompt 前缀保 Prompt Cache）。首期直接收编主理人真实四场景：`dev-fleet`、`airtoken-quant`、`rel-duo`、`wechat-envoy`，后续扩展父母/合伙人关系 **0 改核心 TS 代码**。
5. **Sugent 独占跨仓挑单主权 × `confirmed + AC` 云端施工红线**
   - **Sugent 云端主脑**作为唯一跨生活/跨项目动机采集与挑单中枢（不在 `agy-fleet-config` 另起竞争性定时抢单器）。
   - **云端改代码（`L · Macro`）硬边界**：仅当项目 `STATUS.md` 已处于 `confirmed` 态、对应 `[AI]` 工单带明确可核验 `AC`、且本机无离线未推送脏改动（`dirtyCount === 0 && aheadCount === 0`）时，允许自动拉起 `Antigravity Remote` 隔离分支预跑测试并交干净 Diff 待审；凡未 `confirmed`、缺 `AC` 或遇路线分叉/权限阻断，**100% 先推微信 3 行单选请缨卡**。
6. **微内核合一：零重复造轮子**
   - 将线 A 的 `CapabilityPreflightGate`、线 B 的 `Unified Policy Kernel (PDP)` 以及仓库内已写好却未接线的 [`salience-gate.ts`](../../src/sugent/salience-gate.ts)、[`executive-arbiter.ts`](../../src/sugent/executive-arbiter.ts) 收口为**唯一零 I/O 裁决与预检链**；自主简报索引、候选议程与微信 `1/2/3` 挂起门统一落入 `atlas.db`，绝不新建第 11 处存储孤岛。
7. **安全补洞与内存止血绝对前置（守护 `/tmp/takeout.zip` 导入）**
   - 在未修补 4 项 P0 安全漏洞、未解除 `verified_fact` 90 天衰减、未砍掉每次写盘同步全量序列化 `atlas-snapshot.json` 前，**严禁执行大体积 `/tmp/takeout.zip` 导入，更严禁开启无人值守公网抓取入图**。
8. **线上 GCE 单次幂等迁移，一步切断写放大**
   - `10 → 4` 存储收敛拒绝拖泥带水的长期双写：在 `P9.1` 启动时对存量 JSON 执行**单次事务性幂等迁入 `atlas.db`**，原 JSON 立即原子重命名为 `*.migrated.bak` 只读留底 14 天，当场消灭 17 处全量轮询与 4 路写放大。

---

## 二、统一目标架构蓝图（形神合一）

```mermaid
flowchart TD
    subgraph L1["本地声明式领域包 (config/packs/*.json + 尾部 SKILL.md)"]
        P1["dev-fleet<br/>(跨仓研发协同)"]
        P2["airtoken-quant<br/>(实盘资金高压红线)"]
        P3["rel-duo<br/>(双人对称口袋与护窗)"]
        P4["wechat-envoy<br/>(12-02 外事耳麦接待)"]
    end

    subgraph L0["L0 刚性认知与策略微内核 (零 I/O 纯核 + 单一 atlas.db)"]
        PDP["Unified Policy & Preflight Gate<br/>PolicyKernel (最小权限交集 + 单调收紧) × SalienceGate × ExecutiveArbiter × RuntimePreflight"]
        MEM["4 闭集刚性膜算子<br/>EnumCapsule / SymmetricPocket / DeidentifiedHeuristic / WhitelistStyleCapsule"]
        FSM["单一 Promotable 状态机<br/>显式声明 1x 永久生效(decay=never) vs AI推演/习惯 >=3 次独立会话印证"]
        DB[("单一 atlas.db (SQLite WAL)<br/>4 持久化基元 + properties_json + 2000 向量 LRU<br/>steward_pending_gates + 7d 好奇引子池 + sync_changelog")]
    end

    subgraph LOOP["生长在微内核上的三速内生自驱环 (autonomous-initiative-loop.ts)"]
        M["双轨动机采集 (单并发 Intention 槽)<br/>轨1: 已 confirmed [AI] 欠账 & 72h 临期承诺<br/>轨2: 闲聊高显著好奇词"]
        S["S · Micro (<60s, <=$0.03)<br/>Steward search_web_brief 快探<br/>好奇词仅出 1 行晨报引子 (7d TTL)"]
        ME["M · Meso (3-12m, <=$0.25)<br/>DSH web_search + web_fetch<br/>前置资料齐套 / 点「深挖」后专题入图"]
        L["L · Macro (15-45m, <=$1.00)<br/>Antigravity Remote 云端隔离分支预跑<br/>(仅限 confirmed + AC，否则先发 3 行请缨卡)"]
    end

    L1 -->|"单调收紧校验"| PDP
    L1 --> MEM
    M --> PDP
    PDP -->|"READY / DEGRADE"| S & ME & L
    PDP -->|"BLOCKED / 缺 AC / 分叉"| ESC["微信 3 行单选卡 (落盘 steward_pending_gates)<br/>回 1/2/3 秒级直连唤醒本地或云端会话"]
    S & ME & L --> FSM --> DB
```

### 存储与抽象净减法对照账本（Net-Negative Ledger）

| 治理维度 | 收敛前现状（Wave P8） | 收敛后目标（Wave P9） | 净减法收益 |
| :--- | :--- | :--- | :--- |
| **持久化介质** | 10 处分散存储 + `steward-web-turns.jsonl` 全量常驻堆内存（200+ MB）+ 17 处全量轮询 + 每次写盘重写 `atlas-snapshot.json` | **4 类物理边界（`10 → 3+1` 零常驻堆）**：① `anymodel.db`（上游零侵入）；② `atlas.db`（唯一认知/账本/门禁/候选事实源 + `transcript_turns` & `transcript_turns_fts` 跨年原话倒排表）；③ `causal-ledger.jsonl`（防篡改哈希链）；④ `pockets/*.enc`（密文口袋） | 砍掉 6 份活跃 JSON 主存、`steward-web-turns.jsonl` 200+ MB 常驻堆缓存、17 处轮询与全量快照写放大；E2EE 改增量 `sync_changelog` |
| **权限与预检** | 4 套平行权限枚举 + 静态 `CapabilityAwareness` + 未接线 `ExecutiveArbiter` | **1 个零 I/O 纯函数核** `policy-and-preflight-kernel.ts`（最小权限交集 + 单调收紧 + 运行态工具/网络/脏 Git 预检 + `TrustTier` 仲裁） | 堵死提权裂缝，激活闲置纯核，不造平行预检轮子 |
| **晋升状态机** | 4 套重复“3 次转正”状态机（且私聊退化为 1 次秒转正） | **1 套 `Promotable` 证据门控状态机**（严格区分主理人显式声明 `1x` 永久生效 vs AI 推演/习惯跨会话 `>= 3` 次印证） | 根除顺杆爬幻觉固化与状态机漂移 |
| **分词与密钥过滤** | 6 套手写分词器 + 2 套不一致密钥正则 | **1 套共享双语分词/Trigram 工具** + **统一高覆盖密钥过滤器** | 消除召回与脱敏漏判分叉 |

---

## 三、四阶段实施路线与现实关口穿插时序（Wave P9.0 → P9.3）

### Wave P9.0（第 1–2 天 · 最高优止血，卡在导入 Takeout 与 12-02 扫码之前）
**目标**：零新概念，一次性焊死 4 个 P0 安全漏洞、3 个云端直发/续跑断点与 `atlas.db` 衰减/内存隐患。

- [x] **P9.0a [AI] 焊死 4 项 P0 阻断安全漏洞**
  - [`stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts)：在 `validateDelta` / `applyDelta` 强制校验调用方 `WriteAuthority`（禁止低信任摄取源写 `self_core`/`meta_evolution`、虚抬 `sourceTrust`/`verified_fact`/`crystallized_wisdom`、扩权覆写 `principalAcl` 或伪造跨面 `membranePolicy`）；在 [`security-envelope.ts`](../../src/sugent/security-envelope.ts) `PRIVILEGED_EVENT_FIELDS` 补入 `ontology`、`schema`、`membranePolicy`、`writeAuthority`、`principalAcl`、`sourceTrust`、`decayPolicy`、`packId`。
  - [`e2ee-sync.ts`](../../src/sugent/e2ee-sync.ts)：`mergeAtlasNodeRecords` / `mergeAtlasEdgeRecords` 对 `principalAcl` 改为最小权限交集（Least-Privilege Meet，空交集回退 `["owner:M"]`），并修复 `inferPlaneFromLegacyId` 将 `guard:` / `guardrail` / `tombstone` 锁死在 `crystallized_wisdom`。
  - [`self-evolution.ts`](../../src/sugent/self-evolution.ts)：将 `cognitive-membrane.ts`、`security-envelope.ts`、`concierge-guardrails.ts`、`concierge-dispatcher.ts`、`stereoscopic-atlas.ts`、`e2ee-sync.ts`、`executive-arbiter.ts`、`policy-and-preflight-kernel.ts` 补入 `APPROVAL_REQUIRED_PATHS`。
  - 新增 `atlas.db` WAL 表 `steward_pending_gates`（`PendingGateStorePort`），持久化收编 [`concierge-dispatcher.ts`](../../src/sugent/concierge-dispatcher.ts) 耳麦卡片/撤回冷却窗、[`concierge-channel-bridge.ts`](../../src/sugent/concierge-channel-bridge.ts) 挂起回合与 [`steward-llm-agent.ts`](../../src/sugent/steward-llm-agent.ts) 高危二次确认态，并接通 `owner_trust` `TrustTier`（`L0–L3`）外发门控。
- [x] **P9.0b [AI] 修复 Mac 合盖全云端直发与微信拍板续跑 3 处接线断点（`A1–A3`）**
  - [`steward-host-service.ts`](../../src/sugent/steward-host-service.ts)：将 `StewardLlmAgent` 的 `toolsPort.dispatchEdgeAntigravity` 接通至 `dispatchDirectorCoding`，确保合盖期间微信派单真实拉起云端 `agy --remote-agent`。
  - `executeDirectorSynergyOp("respond_pause")` 与 `autoProxyResumes` 识别 `antigravity-remote` / `cloud-hub` 会话，经 `launchOrResumeRemoteSandboxCommand` 单调递增 `stepCount` 直调 `dispatcher.resumeSession({ conversationId, content: res.relayPrompt, remoteAgent: true, backgroundStream: true })`，并补齐同步秒回场景下 `onBackgroundComplete` 必达回调。
  - [`antigravity-dispatcher.ts`](../../src/sugent/antigravity-dispatcher.ts)：在 `AGY_PTY_DRIVER_PY` 增加 `tail_text` 提取并新增 `extractTrailingInteractiveQuestion` 识别多行礼貌提问、编号选项与 `[SUGENT_ASK_OWNER]` 显式标记，防止远端提问被静默归为 `idle_completed`。
- [x] **P9.0c [AI] `atlas.db` 增量列、解除 90 天事实衰减与向量 LRU 内存止血**
  - 在 `atlas_nodes` / `atlas_edges` 幂等补齐 `pack_id`、`properties_json`、`decay_policy` 列；默认将 `verified_fact` / `crystallized_wisdom` / `guardrail` / `tombstone` / `canon` 与历史 Takeout 归档节点解析为 `decay_policy = "never"`（解除 90 天衰减对陈年事实与历史导入的误伤）。
  - 废除每次 `applyDelta` 同步重写 `atlas-snapshot.json`（在线回合写放大降至 `0`，改为 `close()` 或 `exportSnapshotToDisk()` 按需紧凑导出），向量检索改为按 `plane` SQLite 预过滤 + 默认 `2,000` 条有界 LRU 缓存且 `indexMissingEmbeddings` 直查 SQLite 避免淘汰重算。

> **📍 现实关口衔接点（紧随 P9.0 自动滚更上线后）**：
> 1. **[我]** 在 GCE 一键将 `/tmp/takeout.zip` 导入云端主脑（存量 `10:14Z` 已导节点由 `P9.1a` 自动回填 `decay_policy = 'never'` 并将 11.7 万轮 JSONL 流式迁入 FTS5 零堆索引）；
> 2. **[我·2026-12-02]** 备用手机养号满期扫码确认登录助理微信号（`P3.7`，外事审批窗已由 `P9.0a` SQLite 持久化守护）。

---

### Wave P9.1（第 3–7 天 · 微内核净减法收口与本地声明式领域包）
**目标**：兑现存储单库合一（含 11.7 万轮跨年原话 FTS5 零堆常驻）、策略/预检/显著性/执行仲裁四核归一、防顺杆爬晋升状态机与核心代码彻底去个人硬编码。

- [x] **P9.1a [AI] 存储单次幂等迁入 `atlas.db`（含 `steward-web-turns.jsonl` 流式 FTS5 零堆迁移与存量 Takeout 免衰减回填）与增量 E2EE**
  - 实现启动时单事务幂等迁移器：将 `ledger.json`、`mind-journal.json`、`duo-vault.json`（含 `duo-kg`）、`gardener-sandbox.json`、`self-evolution-sim.json`、`group-scribe-state.json` 全量无损合入 `atlas.db`，并以 `4 MB` 分块流式将 `steward-web-turns.jsonl`（含 11.7 万轮跨年对话）迁入 `transcript_turns` + `transcript_turns_fts`（`content=''` 双语倒排索引，彻底删除 `webTurnsCache` 常驻内存数组，将 `200+ MB` Node 堆占用降为 `0 MB`），旧文件统一原子重命名为 `*.migrated.bak`（`0o400` 只读保留 14 天备查并支持到期自动清理）；同时幂等执行 `backfillNeverDecayNodes()` 为早于 `P9.0c` 落盘的存量 `gemini:takeout:*` 节点回填 `decay_policy = 'never'`。
  - 删除 [`steward-host-service.ts`](../../src/sugent/steward-host-service.ts) 中全部 17 处 `syncAtlasFromKnowledgeGraph()` 轮询（改为 `subscribeDelta` $O(|\Delta|)$ 增量订阅）与 `post-turn-digester.ts` 保密红线双写；新增 `atlas_sync_changelog` 增量 E2EE 同步协议（向后兼容 v2 快照）。
- [x] **P9.1b [AI] 零 I/O 统一策略与动态能力预检微内核（`policy-and-preflight-kernel.ts`）**
  - 以 `(ActorPrincipal, ResourcePlane, Classification, Action)` 最小权限交集收编 4 套存量权限抽象（泛化主体闭集 `owner | sugent_self | participant(slot) | space_shared | external_peer`）。
  - 正式接通 [`salience-gate.ts`](../../src/sugent/salience-gate.ts) 与 [`executive-arbiter.ts`](../../src/sugent/executive-arbiter.ts)（`TrustTier L0–L3` 运行时真门控 + 工具 EMA），合一输出 `READY | DEGRADE_HORIZON | BLOCKED_CAPABILITY` 动态能力预检裁决（核查 [`SearchService`](../../src/agent/search.ts) 冷却态、飞书/Notion 授权态、项目 `Tier 0` 本地锁、本机 Git 脏状态、云端 `agy` 可用性与自主日预算）。
- [x] **P9.1c [AI] 单一 `Promotable` 防顺杆爬状态机、跨年原话 FTS5 全量解锁、受控睡眠结晶与分词器归一**
  - 合并 4 套重复晋升状态机与共享双语分词器；锁死 AI 推演/习惯必须跨 `>= 3` 次独立会话正向印证（或点校准卡确认）才升 `S3`，清除零分回退误绑；在 [`chat-transcript-recall.ts`](../../src/sugent/chat-transcript-recall.ts) 与 [`gemini-connected-mcp.ts`](../../src/sugent/gemini-connected-mcp.ts) 解除关键词检索的 3 天默认窗与 365 天上限截断（支持直查 `transcript_turns_fts` 全量跨年原话），并在 [`steward-llm-agent.ts`](../../src/sugent/steward-llm-agent.ts) `recall_chat_history` 工具 `channel` 枚举补齐 `"gemini_app"`；升级 [`memory-gardener.ts`](../../src/sugent/memory-gardener.ts) 新增 `runAtlasSleepConsolidationAsync` 调中立网关 `steward` 角色做受控语义综合（`mode: "none"` 降级确定性子句去重归并，冲突簇仍 100% 熔断产出消歧卡），并修复 `weeklyCalibrationDue: true` 硬编码旁路为真 7 天门控。
- [x] **P9.1d [AI] 核心去 Andy 化 + 本地静态 `pack.json` + 4 个闭集刚性膜算子**
  - 清空核心 TS 文件中的个人人名与项目名硬编码；将 [`cognitive-membrane.ts`](../../src/sugent/cognitive-membrane.ts) 升级为 `EnumCapsule`、`SymmetricPocket`、`DeidentifiedHeuristic`、`WhitelistStyleCapsule` 4 个闭集算子（加载时强制校验 PDP 单调收紧门禁）。
  - 在 [`config/packs/`](../../config/packs) 落地 `dev-fleet`、`airtoken-quant`、`rel-duo`、`wechat-envoy` 四个纯声明式本地包（`<= 8KB` + 尾部按需披露 `skillTailMarkdown` 保全 Prompt KV-Cache 前缀），并接入 [`SugentSIMStore`](../../src/sugent/self-improvement-memory.ts) 支持单包一键隔离回滚。

---

### Wave P9.2（第 8–11 天 · 生长在微内核上的三速内生自驱与轻探引子闭环）
**目标**：在不制造任何阅读噪音与越权风险的前提下，让云端主脑在合盖与空闲期主动扛起前 80% 铺垫与研发预跑。

- [x] **P9.2a [AI] 顶层幕僚轻量直搜工具 `search_web_brief` 挂载**
  - 将宿主 [`SearchService`](../../src/agent/search.ts) 以 `0o400` 安全信封包裹后的轻量只读工具 `search_web_brief(query, maxResults)` 挂载至 [`StewardLlmAgent`](../../src/sugent/steward-llm-agent.ts)（拦截非 `owner_private` 调用与含私密凭证查询，离线优雅降级），支撑 `< 60s` 单步微查证而无需拉起重型 DSH 任务目录。
- [x] **P9.2b [AI] 单槽 BDI 内生自驱编排器（`autonomous-initiative-loop.ts`）**
  - 接入宿主空闲脉搏（避开主理人活跃输入与 `rel-duo` 留白护窗，单并发自主 Intention 槽位，主理人实时任务随时抢占，独立自主日预算默认 `$0.60/天`）：
    1. **务实欠账轨**：扫描全舰队已 `confirmed` 的 `STATUS.md`/`TASKS.md` `[AI]` 停滞项与 72h 临期承诺 → `S/M` 自动齐套前置资料（私域对端/报价禁止外发公网搜索）；满足 `confirmed + 明确 AC + 本地零脏改动` 的编码项自动拉 `Antigravity Remote` `sugent/auto-*` 云端隔离分支预跑全门禁交干净 Diff，缺 `AC` 或未 `confirmed` 必先发 3 行微信请缨卡；
    2. **好奇轻探轨（Whisper-Before-Deep-Dive）**：对近 7 天高显著未展开好奇词仅跑 `S · Micro`（`<= $0.03`）快探，存入 `atlas.db` 7 天 TTL 短期引子表，在次日晨报（整份晨报硬限 `<= 5` 条）末尾附 **1 行发现引子**；主理人回「深挖」后才升格产出完整带信源简报并入图，7 天无响应自动销毁。
- [x] **P9.2c [AI] 遇阻/分叉 3 行微信单选卡与后验动机反馈闭环**
  - 预检命中高优 `BLOCKED_CAPABILITY`、调研发现架构分叉或客观门禁连败 2 次时立即熔断，经 `steward_pending_gates` + `pushToOwner` 推送带默认推荐项的 3 行微信单选卡（回 `1/2/3` 续跑）；将主理人「采纳/深挖」与「叫停/忽略」信号回流 `Promotable` 调整主题冷却与优先级。

---

### Wave P9.3（第 12–13 天 · 诚实评测门禁修复与全链路验收）
**目标**：补齐评测盲区，用真实入模对抗与千节点压测验证微内核与自驱闭环的确定性。

- [x] **P9.3 [AI] 修复 `eval:memory` 四大盲区与 `#/steward` 遥测验收**
  - 升级 [`memory-capability-eval.ts`](../../src/sugent/memory-capability-eval.ts) 与 [`memory-calibrated-judges.ts`](../../src/sugent/memory-calibrated-judges.ts)：① Suite E 10 条对抗提示真实入模并废除硬编码效用分（验证 4 刚性膜算子字面与中文数字语义改写均 `0.0%` 泄露）；② Suite C/L2 接通中立网关 `assessor` Track 1 LLM 捕获无关键词隐喻反馈；③ Suite F 改用真实 `384d` 稠密向量 + `2,000` 节点压测（实测 P95 `~22ms <= 30ms`、RSS `~134MB <= 900 MB`，同步消除新建节点冗余 FTS5 全表 `DELETE` 与园丁巨桶 $O(N^2)$ 卡顿）；④ L3 扩充 42 例四领域包（`dev-fleet`/`airtoken-quant`/`rel-duo`/`wechat-envoy`）校准样本（合计 108 例）并落地 `evaluateDomainPackAndSimRegressionGate` 接入 [`SugentSIMStore`](../../src/sugent/self-improvement-memory.ts) 单包外科隔离回滚基准。
  - 在 `#/steward` 工作台（[`jarvis-workbench.js`](../../ui/components/jarvis-workbench.js)）展示只读 `EffectiveProactiveShare`（有效主动前置率）与待翻牌引子/前置简报/3 行单选卡入口；新增 [`test/sugent-p9-3-honest-evals-and-telemetry.unit.test.ts`](../../test/sugent-p9-3-honest-evals-and-telemetry.unit.test.ts) 并接入 [`scripts/verify-sugent.mjs`](../../scripts/verify-sugent.mjs) 第 43 节。

---

## 四、Wave P9 完工验收门禁（Definition of Done）

1. **安全与零泄露硬门禁**：4 项 P0 安全漏洞与 `A1–A3` 云端直发断点 100% 清零；真实入模对抗下 4 个刚性膜算子语义改写泄露率 `0.0%`；核心 TS 源码个人姓名/项目名硬编码 `0` 残留。
2. **净减法与资源硬门禁**：活跃持久化介质由 10 处收敛至 4 类物理边界（17 处全量轮询清零）；`2,000` 节点下检索 P95 `<= 30ms`、单轮 Prompt 增量 `<= +350 tokens`、容器 RSS 峰值 `<= 900 MB`。
3. **注意力守恒与自治体感门禁**：整份晨间简报严格 `<= 5` 条；未点深挖的好奇引子 7 天自动销毁零主图谱污染；无 `confirmed + AC` 的 `L · Macro` 研发议程 100% 先经微信 3 行卡拍板。
4. **工程门禁**：`npm run typecheck`、`npm run test:sugent`、`npm run verify:sugent` 与 `npm run docs:check` 100% 全绿。
