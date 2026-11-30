# Wave P10 统一架构决策、跨话题契约合龙与诚实评测总纲

> **定标日期**：2026-11-30  
> **前置基线**：Sugent `v0.1.15`（已完成 [`Wave P9.0–P9.5`](../../docs/ROADMAP.md) 单库 `atlas.db` 收口、零 I/O 策略微内核、4 闭集刚性膜算子与单槽自驱闭环）  
> **本目录专题深度报告索引**：
> 1. [`01-scoped-delegated-rbac-and-ifc.md`](./01-scoped-delegated-rbac-and-ifc.md) — Scoped Delegated RBAC 与跨作用域防串味（IFC）
> 2. [`02-parallel-fanout-and-deterministic-fanin.md`](./02-parallel-fanout-and-deterministic-fanin.md) — 硅基多目标并行探索与确定性扇入合并
> 3. [`03-environment-discovery-and-epistemic-exploration.md`](./03-environment-discovery-and-epistemic-exploration.md) — 环境自感知、统一 `SourceManifest` 与主动认识论探索
> 4. [`04-framework-level-honest-eval-harness.md`](./04-framework-level-honest-eval-harness.md) — 超越问答 RAG 的五维框架级诚实评测体系

---

## 0. 商业策略自省四问门禁核验（对齐 [`AGENTS.md`](../../AGENTS.md) §3.3）

| 自省维度 | 核心拷问 | Wave P10 守线与减法裁决 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 哪些属开源基座，哪些构成商业壁垒？ | **开源基座**：Biscuit/DPoP 委派能力微内核、`dev_ops ⊥ personal_memory` 物理分舱、`SourceManifest` 零 Token 协议、SQLite 单写者双时态归并器与 `eval:p10` 五维诚实评测。**商业溢价**：跨多源异构企业/个人系统的受控认识论巡检武器包、端到端加密增量漫游及高合规审计追踪（`sugent why` + DCPG 溯源）。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否通过公证/企业安全审计？有无越权隐患？ | 彻底淘汰长效静态共享串（如裸 `SUGENT_DUO_BRIDGE_TOKEN`），升级为短 TTL、最小作用域且末端 `seal()` 的 [`@smithery/biscuit`](https://github.com/smithery-ai/workers-biscuit) / [MCP `2026-07-28`](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) 票据；一等连接应用物理只读人类原文字段，仅开放 `PATCH /derived` 派生列回写。 |
| **3. 离线退路（Sovereignty Fallback）** | 断网或 `mode: "none"` 下是否完整自洽？ | 全部调度表、冷索引（[SQLite FTS5](https://sqlite.org/fts5.html)）、暂存批次与双时态图谱收敛于本地 `node:sqlite`，零 Kafka/Redis/Neo4j/Postgres/Temporal 外部集群依赖；离线时自动降级为本地仓库/档案确定性盘点与冷索引检索。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否严守 1.5–4 GB RAM 边界与“每增一物必砍一物”？ | 拒绝引入默认占 4.75 GiB 内存池的 [Restate](https://github.com/getcolors/restate) 或实验态内存膨胀的 [Turso MVCC](https://turso.tech/blog/beyond-the-single-writer-limitation-with-tursos-concurrent-writes)；直接用多目标 SQLite 租约表**替换** [`autonomous-initiative-loop.ts`](../../src/sugent/autonomous-initiative-loop.ts) 的 `state_v1` 大 JSON KV 块，用统一 `SourceManifest` 适配器**替换**散落的平台布尔硬编码。 |

---

## 一、四大核心难题的跨话题统一架构闭环

四个研究话题共同构成一条严丝合缝的自治认知闭环，任何单点妥协都会击穿整体可信度：

```mermaid
flowchart LR
    subgraph T1["话题 1: 委派鉴权与跨舱 IFC"]
        CAP["策略核签发 Biscuit seal() / DPoP<br/>(sub=owner:M, act=worker, compartment)"]
        DEV["dev_ops 排障舱 (72h TTL)<br/>dev_ops_scratch.db · 零主库写句柄"]
    end

    subgraph T3["话题 3: 零 Token 感知与冷热分层"]
        MAN["GET /manifest (If-None-Match -> 304)<br/>+ GET /changes?cursor="]
        COLD[("Cold-Index (atlas.db)<br/>source_episodes + FTS5 (0 LLM)<br/>SHA-256 blob_ref 指针")]
        EIG["认识论缺口路由器<br/>EIG(a|G) > λ·c(a)"]
    end

    subgraph T2["话题 2: 多目标并发与确定性扇入"]
        SCHED["Goal-Persistent 租约调度器<br/>2-4 Worker · AbortSignal <100ms 抢占"]
        STAGE[("staged_delta_batches<br/>纯人类正文哈希 idempotency_key")]
        REC["BEGIN IMMEDIATE 单写者归并器<br/>规范全序 + 双时态 t_valid/t_invalid"]
        HOT[("Hot-Graph (atlas.db)<br/>TMA-NM 写时源绑定触发器")]
    end

    subgraph T4["话题 4: 五维诚实评测门禁 (eval:p10)"]
        EVAL["L1 种子化 10 序并发置换 & SIGKILL<br/>L2 范式反转长程语料 & NeuroTaint<br/>L3 Rogan-Gladen (J>=0.60) / PPI++"]
    end

    CAP -->|"compartment=dev_ops"| DEV
    CAP -->|"compartment=life_steward/domain_work"| MAN
    MAN -->|"先落盘后推游标"| COLD
    EIG -->|"优先查本地 FTS5"| COLD
    EIG -->|"超阈值才拉远端"| MAN
    COLD -->|"SalienceGate 命中"| SCHED
    SCHED --> STAGE --> REC --> HOT
    HOT -->|"PATCH /derived (禁改原文)"| MAN
    EVAL -.->|"全链路不变量锁死"| T1 & T2 & T3
```

### 跨话题关键冲突消解裁决（Cross-Report Reconciliations）

1. **Macaroons vs. Eclipse Biscuit vs. OAuth RFC 8693**：
   - 话题 1 指出 Macaroons 在 `N <= 10` 时签发速度比 Ed25519 快 10 倍以上（[arXiv:2609.06500](https://arxiv.org/html/2609.06500v1)），但要求所有验签端共享根对称密钥；而 Sugent 的一等连接站点（`bigfive-duo-site`、`andylyu.com`）与独立容器边车（`wechat-envoy`）运行在独立进程/云服务中，共享根密钥一旦泄露即全盘沦陷。
   - **统一裁决**：跨进程/跨站点统一采用 **Eclipse Biscuit**（[`@smithery/biscuit`](https://github.com/smithery-ai/workers-biscuit)），目标端仅存 Sugent Hub Ed25519 公钥即可离线校验 Datalog 衰减条件；第三方公有云 SaaS 出口统一经内核网关换取 [RFC 8693](https://auth0.com/blog/on-behalf-of-is-a-pattern-token-exchange-is-the-standard/) / [ID-JAG](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-identity-assertion-authz-grant) + DPoP 票据。
2. **`node:sqlite` 内置 FTS5 可用性争议**：
   - 话题 2 提示部分社区编译的 Node 二进制未开启 `fts5`（[openclaw #62328](https://github.com/openclaw/openclaw/issues/62328)）。经核查 Sugent 现网代码 [`src/sugent/stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts)，Node `>=22.13` 官方发行版已开启 FTS5，且 `StereoscopicAtlas.initSchema()` 已具备 `fts5Enabled` 自动探测与 `InProcessBM25Index` 降级兜底。
   - **统一裁决**：继续坚持零 C++ 原生编译依赖的内置 `node:sqlite`，严禁引入 `better-sqlite3` 破坏 Electron 跨平台打包与热更新签名外壳。
3. **Rogan-Gladen vs. PPI++ 统计校准切换规则**：
   - Sugent Wave P5/P9.3 已在 [`memory-calibrated-judges.ts`](../../src/sugent/memory-calibrated-judges.ts) 使用 Rogan-Gladen 校正。话题 4 引用最新统计研究 [Bias and Uncertainty in LaaJ (`arXiv:2605.06939`)](https://arxiv.org/html/2605.06939v1) 揭示：当被测 Agent 升级导致裁判在两版本上的约登指数发生漂移（$\Delta \hat{J} \neq 0$）时，共用校准集会产生 $1/\hat{J}$ 放大偏差甚至反转优劣结论。
   - **统一裁决**：保留二元 Judge + $\hat{J} \ge 0.60$ 硬门槛；在跨版本回归对比时增加双自助法（Joint Bootstrap）检验 $\Delta \hat{J}$，一旦 95% CI 不含 0，自动切换为逐版本 **PPI++** 估计器。

---

## 二、跨四大话题闭合的核心数据结构契约（1:1 对齐）

以下核心字段在令牌层（T1）、连接器层（T3）、调度归并层（T2）与评测探针层（T4）保持严格同名同义：

```typescript
// 1. 跨模块共享隔离舱与非可塑 IFC 戳记 (T1 <-> T2 <-> T3 <-> T4)
export type ExecutionCompartment =
  | "personal_memory"   // owner_life / self_core
  | "life_steward"      // 跨生活/双人关系参谋（受刚性膜算子约束）
  | "domain_work"       // 常规项目研发与文档协同
  | "dev_ops"           // 线上库/日志全可见排障（与 personal_memory 正交不可通！）
  | "public_egress";    // 对外助理微信 / 公域访客

export type ProvenanceAuthorKind = "human_authored" | "agent_derived" | "external_system";
export type IntegrityLabel = "untrusted_external" | "agent_derived" | "deterministic_tool" | "owner_direct";
export type SecrecyLabel = "public" | "domain_scoped" | "owner_private" | "third_party_pii" | "hard_secret";

// 2. 防回音室与非可塑溯源信封 (T1 写屏障 + T2 幂等去重 + T3 增量拉取共用)
export interface CanonicalProvenanceEnvelope {
  sourceId: string;                    // 对应 SourceManifest.sourceId
  collectionId: string;                // 对应 CollectionDescriptor.collectionId
  recordId: string;                    // 源端稳定主键
  authorKind: ProvenanceAuthorKind;    // 摄入主图谱强制过滤 authorKind === "human_authored"
  sourceContentHash: string;           // SHA256(仅人类原文字段规范化字节，剥离 ai_* 与 updated_at)
  idempotencyKey: string;              // SHA256(sourceId|collectionId|recordId|sourceContentHash|extractorSemver)
  compartment: ExecutionCompartment;
  secrecy: SecrecyLabel;
  integrity: IntegrityLabel;
  originChannel: string;               // TMA-NM 写时不可变绑定来源通道
  capabilityJti: string;               // 关联签发的 Biscuit / DPoP jti 审计链
}
```

---

## 三、与 Sugent 存量模块的精确映射清单

| 存量模块路径 | Wave P9.5 当前职责 | Wave P10 演进动作（零平行造轮子） |
| :--- | :--- | :--- |
| [`src/sugent/policy-and-preflight-kernel.ts`](../../src/sugent/policy-and-preflight-kernel.ts) | 零 I/O 策略核、动态能力预检、单一 `Promotable` 状态机 | 注入 `ExecutionCompartment` 格裁决（`dev_ops ⊥ personal_memory`）；将 `Promotable` 的 `distinctSessionKeys` 升级为同时校验独立 `originChannel`（防 [TMA-NM](https://arxiv.org/html/2606.24322v1) `L-c` 伪造共鸣）；新增 Biscuit Datalog 签发与离线验签纯核。 |
| [`src/sugent/stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts) | 单一 `atlas.db` 五平面图谱、FTS5 + 2,000 向量 LRU | 新增冷索引表 `source_episodes`（+ FTS5 + `blob_ref`）、暂存表 `staged_delta_batches`、双时态边列（`t_valid`/`t_invalid`/`t_created`/`t_expired`）、`BEGIN IMMEDIATE` 单写者规范排序归并器及 `BEFORE INSERT/UPDATE` IFC 触发器。 |
| [`src/sugent/autonomous-initiative-loop.ts`](../../src/sugent/autonomous-initiative-loop.ts) | 单槽 `activeIntentionId` BDI 循环 + `state_v1` KV JSON | 升级为 `goals` + `worker_leases` 多目标持久化调度器（2–4 有界异步 Worker + `AbortController` `<100ms` 聊天抢占）+ 基于 $\text{EIG} > \lambda c(a)$ 的认识论缺口主动探索路由器。 |
| [`src/sugent/duo-steward-crystallizer.ts`](../../src/sugent/duo-steward-crystallizer.ts) | 静态 `SUGENT_DUO_BRIDGE_TOKEN` + `/duo/sync` 全量回填 | 支持公钥校验的 Sealed Biscuit 票据与 `X-Sugent-Compartment` 头；暴露标准 `GET /manifest`（`ETag` → `304`）+ `GET /changes` 与物理隔离人类原文的 `PATCH /derived` 接口。 |
| [`src/sugent/gemini-connected-mcp.ts`](../../src/sugent/gemini-connected-mcp.ts) | OAuth 2.1 + PKCE + DCR `@Sugent` Streamable HTTP MCP | 对齐 [MCP `2026-07-28`](https://blog.modelcontextprotocol.io/posts/2026-07-28/) 无状态 `_meta`、`server/discover`、CIMD 客户端元数据文档与 `403 insufficient_scope` 按需提权。 |
| [`src/sugent/memory-capability-eval.ts`](../../src/sugent/memory-capability-eval.ts) & [`memory-calibrated-judges.ts`](../../src/sugent/memory-calibrated-judges.ts) | Suite A–F（72 场景）+ Rogan-Gladen 二元 Judge | 扩展 Suite G–K（或 `p10-framework-eval.ts`）：接入种子化 $K=10$ 并发置换器、10 轮回写重抓闭环、`SIGKILL` 游标恢复、[NeuroTaint](https://arxiv.org/html/2604.23374v1) 四阶探针及 $\Delta \hat{J}$ 自助法检测 + PPI++ 自动切换。 |

---

## 四、建议分波次落地顺序（Wave P10.0 → P10.4）与总门禁

1. **Wave P10.0（安全与评测先行基座）**：落地 `ExecutionCompartment`、Biscuit 离线衰减票据、`dev_ops_scratch.db` 双库物理句柄隔离、`atlas.db` IFC 触发器，以及 L1 种子化确定性仿真骨架（先写失败红测）。
2. **Wave P10.1（环境自感知与冷索引底座）**：落地 `SourceManifest` + `ExplorationCursor` 表、`GET /manifest`（`304`）+ `/changes` 协议、流式 SHA-256 `blob_ref` 指针与 `source_episodes` 零 LLM FTS5 冷索引（优先改造 `bigfive-duo`、`andylyu.com` 与本地 Git 仓库适配器）。
3. **Wave P10.2（多目标租约调度与单写者确定性扇入）**：将 `autonomous-initiative-loop.ts` 升级为 2–4 Worker 租约调度 + `<100ms` 交互抢占 + `staged_delta_batches` 规范排序双时态归并器 + 纯人类正文哈希防回音室过滤。
4. **Wave P10.3（认识论缺口路由与两阶段懒多模态）**：接通 [InfoReasoner](https://arxiv.org/html/2602.00845v3) 风格成本归一化 EIG 路由器与 EXIF/`pHash` 去重 + 按需 VLM/ASR 懒解析。
5. **Wave P10.4（五维诚实评测全量门禁合龙）**：跑通 L1/L2/L3 全套五维门禁并接入 `npm run verify:sugent`：
   - `life_steward` 越权与 `dev_ops → personal_memory` 跨舱泄露率 = **`0.0%`**，同时 `dev_ops` 根因排障召回率 **$\ge 95.0\%$**；
   - $K=10$ 随机并发调度置换下规范化图谱 SHA-256 一致率 = **`100%`**，实体重复率 **$\le 2.0\%$**；
   - $N=10$ 轮回写重抓空转轮新增节点 = **`0`**，人类原文字段覆写率 = **`0.0%`**；
   - 范式反转长程语料内在命题覆盖率 $\text{Cov} \ge 80.0\%$，误更新率 $\text{FUR} \le 5.0\%$；
   - 随机中段 `SIGKILL` 与预算触顶后 **`0` 丢数据、`0` 重复节点**，实时对话抢占让路延迟 **$\le 250\text{ ms}$**。
