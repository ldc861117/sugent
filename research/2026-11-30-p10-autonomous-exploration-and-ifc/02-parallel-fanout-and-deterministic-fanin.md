# 话题 2 深度研究：硅基多目标并行探索与确定性扇入合并（Parallel Fan-Out → Deterministic Fan-In）

> **研究日期**：2026-11-30（覆盖 2024–2026.11 持久化调度引擎、多智能体记忆图谱、SQLite 并发工程与防模型自噬文献）  
> **核心问题**：在 1.5–4 GB RAM 单节点主机（Node.js + `node:sqlite` WAL）上，如何把 [`autonomous-initiative-loop.ts`](../../src/sugent/autonomous-initiative-loop.ts) 的全局单槽循环升级为支持亚百毫秒实时抢占的多目标持久化调度器，如何让并发探索 Worker 的产出顺序无关地确定性合入 [`StereoscopicAtlas`](../../src/sugent/stereoscopic-atlas.ts)，以及在读写闭环中如何根除递归摘要漂移与回音室效应。

---

## 一、受限主机上的多目标持久化调度与实时抢占（Goal-Persistent Scheduling）

### 1.1 为什么淘汰重型外部持久化执行引擎？
- **Temporal 与 Restate 的资源越界**：Temporal 需多服务集群（[Durable Execution Patterns for AI Agents](https://zylos.ai/research/2026-02-17-durable-execution-ai-agents/)）；[Restate TypeScript SDK](https://github.com/restatedev/sdk-typescript) 虽对单二进制服务端编程友好，但 Restate 1.7 默认内存池配置约占 **4.75 GiB** 外加 RocksDB 开销（[getcolors/restate](https://github.com/getcolors/restate)），在 1.5–4 GB 主机（如 Sugent `airtoken-micro`）上极易引发 OOM。
- **DBOS TS 的数据库绑定**：尽管 Python 版支持 SQLite，但 [DBOS TypeScript SDK (`dbos-transact-ts`)](https://github.com/dbos-inc/dbos-transact-ts) 生产态强制依赖 Postgres，SQLite 支持仍处于未合入状态（[dbos-transact-ts issues](https://github.com/dbos-inc/dbos-transact-ts/issues)、[DBOS vs Resonate](https://docs.resonatehq.io/evaluate/coming-from/dbos)）。
- **Sugent Wave P10 选型**：吸收 [LangGraph Checkpointer](https://docs.langchain.com/oss/python/langgraph/persistence)（[2026 框架对比](https://www.speakeasy.com/blog/ai-agent-framework-comparison)）的超步落盘恢复机制，在 `atlas.db` 内直接实现**进程内 SQLite 步进日志（Step Journal）+ 租约心跳（Worker Lease）多目标调度器**，零额外守护进程内存开销。

### 1.2 有界并发与 `< 100ms` 实时对话抢占协议
1. **有界并发池（2–4 Async Workers）**：通过 [`@workit/core`](https://www.npmjs.com/package/@workit/core) 或轻量信号量将后台探索并发严格锁死在 `2–4` 个异步槽位，防止 V8 堆峰值与上游网关 429 抖动。
2. **全链路协作式 `AbortSignal`**：每个活跃 Worker 持有独立 `AbortController`；当微信 `iLink` 或 Web 工作台收到主理人实时消息时，宿主立刻触发 `controller.abort("interactive_preempt")`，瞬间切断在途 HTTP/SSE 模型流与重试定时器（[Concurrency, Retry, and Timeout Under One Owner](https://dev.to/admilsoncossa/concurrency-retry-and-timeout-under-one-owner-504c)）。
3. **Node 主线程同步阻塞红线**：由于 `AbortSignal` 无法抢占主线程同步循环（如大文件正则切分或同步向量内积），凡耗时 `> 5ms` 的文本切块/哈希计算一律下沉至可调用 `worker.terminate()` 的 `worker_threads` 或按块 `setImmediate` 让出事件循环。
4. **短租约自动回收**：Worker 获取目标时写入 `lease_expires_at = now + 15_000ms` 并每 `5s` 续租；若被抢占或进程崩溃，未提交中间态自动作废，目标从最近持久化的 `ExplorationCursor` 精确续跑。

---

## 二、扇出/扇入归并架构横向对比矩阵（1.5–4 GB RAM + SQLite WAL）

| 架构方案 | 一致性与冲突模型 | SQLite 并发特征 | 1.5–4 GB 主机内存与延迟 | 语义矛盾消解能力 | 核心信源 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **CRDT（`cr-sqlite` / LWW / OR-Set）** | 强最终一致（交换、结合、幂等格合并） | 支持多副本本地写，因果元数据与墓碑持续累积 | 低–中 | **无**（LWW 按时间戳静默覆盖并发提取的冲突事实） | [CRDTs for Multi-Agent AI](https://zylos.ai/research/2026-03-17-crdts-distributed-state-sync-multi-agent-systems/), [crdt.tech](https://crdt.tech/implementations) |
| **SQLite / Turso MVCC (`BEGIN CONCURRENT`)** | 乐观快照隔离，提交时冲突回滚 | 上游 SQLite 为 4 KB 页级伪冲突；Turso 为实验态行级锁 | **高**（Turso 维护内存全行版本索引，且暂不支持 `CREATE INDEX`） | **无**（仅检测物理行写冲突，无法识别语义排他） | [Turso Concurrent Writes](https://turso.tech/blog/beyond-the-single-writer-limitation-with-tursos-concurrent-writes), [Turso Explained](https://betterstack.com/community/guides/databases/turso-explained/) |
| **Zep / Graphiti** | 三层图谱（Episode/Entity/Community）+ 双时态边 ($T, T'$) | 强绑定 Neo4j 或 FalkorDB（不支持原生单文件 SQLite） | **重**（LOCOMO 单会话消耗 >600k Token，异步建图耗时长；CE 版已于 2025-04 停更） | **强**：新事实自动将旧边 `t_invalid` 置为新边 `t_valid` | [Zep Paper](https://arxiv.org/html/2501.13956v1), [Graphiti](https://github.com/getzep/graphiti), [Mem0 §4.5](https://arxiv.org/html/2504.19413v1), [Zep Status](https://agentscamp.com/tools/zep) |
| **Mem0 / Mem0g** | 向量 + 可选 Neo4j；LLM 分类器输出 `ADD/UPDATE/DELETE/NOOP` | 依赖外部向量库与图库 | 7k–14k Token/会话，p50 延迟 0.71–1.09s | LLM 直接覆写或删除旧事实，易丢失历史演变轨迹 | [Mem0 Paper](https://arxiv.org/html/2504.19413v1) |
| **Letta (Sleep-Time) & 2025–2026 嵌入式方案** | Letta 空闲重写核心块；[HippoRAG 2](https://arxiv.org/abs/2502.14802) PPR；[A-MEM](https://arxiv.org/abs/2502.12110) 卡片演化；[FlexA-Mem](https://arxiv.org/abs/2610.33274) 不可变日志 | 可内嵌（如 [Cognee](https://github.com/topoteretes/cognee) 本地实体提取、FlexA-Mem 追加写） | FlexA-Mem 渲染零 LLM（4k 预算下 AppWorld +11.5%）；[LangMem](https://github.com/langchain-ai/langmem) 搜索 p50 达 17.99s | FlexA-Mem 保留不可变事实时间线，Letta 离线去重归并 | [Letta Sleep-Time Compute](https://www.letta.com/blog/sleep-time-compute/), [FlexA-Mem](https://arxiv.org/abs/2610.33274) |
| **不可变 Staging + `BEGIN IMMEDIATE` 单写者双时态归并（Sugent P10 选型）** | Worker 只写不可变暂存表；单写者规范排序原子提交 | 单写者批处理（>10 万行/秒）+ 无限并发 WAL 读取 | **极低**（32 MB 页缓存 + 128 MB mmap，零外部数据库进程） | **确定性全序裁决 + Graphiti 式双时态边归档 + 冲突推消歧卡** | [SQLite Slow Queries](https://www.dbpro.app/blog/how-to-fix-slow-sqlite-queries), [SQLite Production Guide](https://daily.dev/blog/sqlite-production-guide-when-how-to-use-beyond-prototyping/) |

---

## 三、确定性归并状态机、规范化排序与 SQLite WAL 契约

### 3.1 四组核心状态机迁移
- **`GoalState`**：`PENDING` → `ACTIVE` ↔ `PREEMPTED`（实时聊天抢占挂起，保留水位线）→ `CONVERGED`（连续 $k$ 轮无新增量或达成北极星条件）| `BUDGET_EXCEEDED` | `FAILED`。
- **`WorkerLease`**：`FREE` → `LEASED(workerId, expiresAt)` → `STAGING_COMMITTED` → `RELEASED` | `EXPIRED`（超时被看门狗回收）。
- **`StagedDeltaBatch`**：`STAGED`（Worker 写入不可变候选包）→ `VALIDATING` → `APPLIED` | `NOOP_IDEMPOTENT` | `QUARANTINED_CONFLICT`。
- **`ReconcileOutcome`**：`INSERTED_NEW` | `MERGED_EVIDENCE`（交换结合并集）| `SUPERSEDED_BITEMPORAL`（旧边置 `t_invalid`）| `DISAMBIGUATION_CARD_EMITTED`。

### 3.2 消除并发乱序抖动的规范化归并算法（Order-Invariant Merge）
1. **严禁 Worker 直写主图谱**：所有并行探索 Worker 只向 `staged_delta_batches` 执行 `INSERT OR IGNORE`（以 `idempotency_key` 去重）。
2. **规范全序排空（Canonical Drain）**：单写者 Reconciler 在单个 `BEGIN IMMEDIATE` 事务（严禁使用 `BEGIN DEFERRED` 以免读锁升级写锁触发忽略 `busy_timeout` 的 `SQLITE_BUSY_SNAPSHOT` 死锁，见 [SQLite Concurrency](https://goodspace.ai/interview-questions/sqlite)）内读取所有 `STAGED` 批次，先在内存按确定性复合键全序重排：
   $$\text{SortKey} = (\texttt{source\_event\_ts}\uparrow,\ \texttt{source\_trust\_rank}\downarrow,\ \texttt{canonical\_subj\_id}\uparrow,\ \texttt{predicate}\uparrow,\ \texttt{delta\_sha256}\uparrow)$$
   因此无论 Worker A 与 Worker B 谁先返回 HTTP 响应，进入状态机的归并序列 **100% 逐位一致**。
3. **内容寻址 ID 与双时态排他消解**：
   - `node_id = plane + ":" + kind + ":" + sha256_16(normalize(canonical_name))`
   - `edge_id = sha256_24(from_id + "|" + relation + "|" + to_id + "|" + coalesce(t_valid, ""))`
   - 证据关联表 `atlas_edge_evidence(edge_id, episode_id)` 采用纯集合并集（满足交换律与结合律）。
   - 对排他谓词（`exclusive = true`，如当前底价、负责人、阶段状态），若新旧事实的 `[t_valid, t_invalid)` 区间重叠：高信任/新事件时间胜出并将旧边更新为 `t_invalid = winner.t_valid, superseded_at = commit_iso`；若同时间窗内两高信任源正面冲突，则双双保留为候选并向 `steward_pending_gates` 发出 3 行消歧卡。

### 3.3 SQLite Schema 增量与受限内存 PRAGMA 调优

```sql
-- 连接初始化必配 PRAGMA（适配 1.5-4 GB RAM 单节点）
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
PRAGMA cache_size = -32000;        -- 严格限制页缓存为 32 MB
PRAGMA mmap_size = 134217728;      -- 限制 mmap 上限为 128 MB
PRAGMA temp_store = MEMORY;
PRAGMA wal_autocheckpoint = 1000;  -- 约每 4 MB 自动触发检查点，防 -wal 暴涨

CREATE TABLE IF NOT EXISTS autonomous_goals (
  goal_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  compartment TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('PENDING','ACTIVE','PREEMPTED','CONVERGED','BUDGET_EXCEEDED','FAILED')),
  priority REAL NOT NULL DEFAULT 0.5,
  staleness_budget_sec INTEGER NOT NULL DEFAULT 86400,
  token_budget_remaining INTEGER NOT NULL DEFAULT 50000,
  usd_micros_remaining INTEGER NOT NULL DEFAULT 250000,
  empty_sweep_streak INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS autonomous_worker_leases (
  goal_id TEXT PRIMARY KEY REFERENCES autonomous_goals(goal_id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL,
  lease_expires_at_ms INTEGER NOT NULL,
  heartbeat_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS staged_delta_batches (
  batch_id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  source_event_ts_ms INTEGER NOT NULL,
  source_trust_rank INTEGER NOT NULL,
  delta_sha256 TEXT NOT NULL,
  provenance_json TEXT NOT NULL,
  delta_payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('STAGED','APPLIED','NOOP_IDEMPOTENT','QUARANTINED_CONFLICT')),
  created_at_ms INTEGER NOT NULL,
  applied_at_ms INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS idx_staged_deltas_status ON staged_delta_batches(status, source_event_ts_ms ASC);
```

*注*：避免任何长生命周期未关闭只读游标挂住 WAL 快照，否则会阻塞 `wal_autocheckpoint` 截断导致磁盘膨胀（[bun #48317](https://github.com/oven-sh/bun/issues/48317)；`node:sqlite` FTS5 兼容性背景见 [openclaw #62328](https://github.com/openclaw/openclaw/issues/62328)、[openclaw #20987](https://github.com/openclaw/openclaw/issues/20987)，Sugent 已在 `stereoscopic-atlas.ts` 内置自动探测与回退）。

---

## 四、防回音室与递归自放大阻断协议（Anti-Echo-Chamber Lineage）

### 4.1 2024–2026 推理期自噬实证
除了训练期的模型坍缩（[Shumailov et al., Nature 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11269175/)）与自噬失调（[MAD, Alemohammad et al.](https://www.researchgate.net/publication/372136378_Self-Consuming_Generative_Models_Go_MAD)），[Senapati et al. (GroundLM 2026)](https://aclanthology.org/2026.groundlm-1.45/) 首次证明 **RAG 在零参数更新的纯推理闭环中同样会发生坍缩**：即便上下文仍保留 50% 人类真实文档，迭代至第 9 轮时独特词汇量从 64.0 跌至 51.3，且模型以远超上下文占比的频率自我引用早期生成的摘要。而 [Model Collapse Is Avoidable Even as Real Data Vanishes (`arXiv:2611.00259`, 2026-10)](https://arxiv.org/html/2611.00259v1) 从理论上证明：**永远保留未污染原始人类样本的「累积工作流（Accumulate）」可将漂移严格束缚在有界常数内，而用摘要覆盖原文的「替换工作流（Replace）」必然无界退化**。

### 4.2 四重确定性防回音室防线
1. **纯人类字段内容哈希（剥离时间戳与派生列）**：
   $$\texttt{source\_content\_hash} = \text{SHA256}\big(\text{JCS\_Canonicalize}(\text{pickHumanFieldsOnly}(record))\big)$$
   **严禁**将 `updated_at`、`ai_summary`、`ai_tags`、`ai_crystallization` 纳入哈希！否则 Agent 回写 `ai_summary` 触发源站 `updated_at` 变更，会立刻引爆无限重抓死循环（Timestamp Churn）。
2. **确定性幂等短路键**：
   $$\texttt{idempotency\_key} = \text{SHA256}(\texttt{source\_id} \parallel \texttt{"|"} \parallel \texttt{record\_id} \parallel \texttt{"|"} \parallel \texttt{source\_content\_hash} \parallel \texttt{"|"} \parallel \texttt{extractor\_semver})$$
   只要人类未改原文，哪怕重抓 100 次，在进入模型提取前即以 `0 Token` 命中 `UNIQUE(idempotency_key)` 短路返回 `NOOP_IDEMPOTENT`。
3. **摄入管道硬过滤**：知识提取器强制执行 `WHERE author_kind = 'human_authored'`，并在拼装提取 Prompt 前物理剔除所有 `ai_*` 字段，确保哪怕人类局部修改了某篇带旧 AI 摘要的日记，重新提炼时也只读最新人类正文，绝不混入旧 AI 幻觉。
4. **转发/粘贴水印检测**：在 Agent 写回文本的元数据（或隐藏末尾签名标签 `<!-- sugent:derived:sha256=... -->`）保留生成谱系，防止用户或脚本复制 AI 摘要再粘贴回聊天窗口时发生跨渠道洗白。

---

## 五、参考信源列表
- [Zep: A Temporal Knowledge Graph Architecture for Agent Memory (`arXiv:2501.13956`)](https://arxiv.org/html/2501.13956v1) & [Graphiti GitHub](https://github.com/getzep/graphiti) & [Zep CE Transition](https://agentscamp.com/tools/zep)
- [Mem0: Scalable Long-Term Memory (`arXiv:2504.19413`)](https://arxiv.org/html/2504.19413v1)
- [Sleep-time Compute — Letta](https://www.letta.com/blog/sleep-time-compute/)
- [HippoRAG 2 (`arXiv:2502.14802`)](https://arxiv.org/abs/2502.14802), [A-MEM (`arXiv:2502.12110`)](https://arxiv.org/abs/2502.12110), [FlexA-Mem (`arXiv:2610.33274`)](https://arxiv.org/abs/2610.33274), [Cognee](https://github.com/topoteretes/cognee), [LangMem](https://github.com/langchain-ai/langmem)
- [Durable Execution Patterns for AI Agents — Zylos](https://zylos.ai/research/2026-02-17-durable-execution-ai-agents/)
- [Restate TypeScript SDK](https://github.com/restatedev/sdk-typescript) & [Restate Memory Footprint (`getcolors/restate`)](https://github.com/getcolors/restate)
- [DBOS TypeScript SDK (`dbos-transact-ts`)](https://github.com/dbos-inc/dbos-transact-ts), [Issues](https://github.com/dbos-inc/dbos-transact-ts/issues), [DBOS vs Resonate](https://docs.resonatehq.io/evaluate/coming-from/dbos)
- [LangGraph Persistence](https://docs.langchain.com/oss/python/langgraph/persistence) & [Agent Framework Comparison 2026](https://www.speakeasy.com/blog/ai-agent-framework-comparison)
- [`@workit/core` Bounded Concurrency](https://www.npmjs.com/package/@workit/core) & [Concurrency, Retry, and Timeout Under One Owner](https://dev.to/admilsoncossa/concurrency-retry-and-timeout-under-one-owner-504c)
- [CRDTs for Multi-Agent AI — Zylos](https://zylos.ai/research/2026-03-17-crdts-distributed-state-sync-multi-agent-systems/) & [CRDT Implementations](https://crdt.tech/implementations)
- [Turso Concurrent Writes MVCC](https://turso.tech/blog/beyond-the-single-writer-limitation-with-tursos-concurrent-writes) & [Turso Explained](https://betterstack.com/community/guides/databases/turso-explained/)
- [SQLite Concurrency & `BEGIN IMMEDIATE`](https://goodspace.ai/interview-questions/sqlite), [How to Fix Slow SQLite Queries](https://www.dbpro.app/blog/how-to-fix-slow-sqlite-queries), [SQLite Production Guide](https://daily.dev/blog/sqlite-production-guide-when-how-to-use-beyond-prototyping/)
- [`node:sqlite` FTS5 Issues (`openclaw #62328`)](https://github.com/openclaw/openclaw/issues/62328), [(`openclaw #20987`)](https://github.com/openclaw/openclaw/issues/20987), [WAL Checkpoint Lock (`bun #48317`)](https://github.com/oven-sh/bun/issues/48317)
- [Model Collapse (Shumailov et al., Nature 2024)](https://pmc.ncbi.nlm.nih.gov/articles/PMC11269175/) & [Self-Consuming Generative Models Go MAD](https://www.researchgate.net/publication/372136378_Self-Consuming_Generative_Models_Go_MAD)
- [Does RAG Collapse When It Retrieves AI-Generated Documents? (GroundLM 2026)](https://aclanthology.org/2026.groundlm-1.45/)
- [Model Collapse Is Avoidable Even as Real Data Vanishes (`arXiv:2611.00259`)](https://arxiv.org/html/2611.00259v1)
