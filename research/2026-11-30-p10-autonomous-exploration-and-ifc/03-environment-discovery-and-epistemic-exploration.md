# 话题 3 深度研究：环境自感知、统一 `SourceManifest` 与主动认识论探索协议

> **研究日期**：2026-11-30（覆盖 MCP `2026-07-28`、Airbyte `v0.19` / Singer、MS Graph Delta、HTTP 条件缓存规范及 2025–2026 主动推理与多模态索引文献）  
> **核心问题**：如何设计一套零重型 ETL 抽象、零空闲 Token 消耗的统一环境清单（`SourceManifest`）与增量游标协议，使 Sugent 能同时感知自研 Web 应用（`bigfive-duo`、`andylyu.com`）、MCP 服务、飞书/Notion 文档、Git 仓库与聊天归档，并在 1.5–4 GB RAM 约束下协调「冷热分层存量消化」与「认识论缺口主动探索」及多模态大字段处理。

---

## 一、标准化发现与增量拉取协议横向对比

### 1.1 三大协议族的工程解构
1. **Model Context Protocol（[MCP `2026-07-28` 最新规范](https://blog.modelcontextprotocol.io/posts/2026-07-28/)）**：
   - 无状态核心：取消了有状态 `initialize` 握手与 `Mcp-Session-Id`，改为每次请求附带 `_meta` 并提供可选 `server/discover` 能力发现；生态级元数据由 [MCP Registry](https://modelcontextprotocol.io/registry/about)（[2025-09 预览公告](https://blog.modelcontextprotocol.io/posts/2025-09-08-mcp-registry-preview/)）的 `server.json` 定义。
   - 资源与订阅：[MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources) 支持 `ttlMs` 与 `cacheScope`（`"public" | "private"`）缓存；长连接变更通知改走显式 `subscriptions/listen` POST SSE 流（[MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)）。
   - **关键局限**：[MCP Pagination](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/pagination) 中的 `cursor`/`nextCursor` 仅是单次列表快照的翻页偏移，**并非 `updated_since` 增量同步水位线**，跨会话持久化会导致漏数或 `-32602` 报错。
2. **Airbyte (`v0.19.0`) 与 Singer (`v0.3.0`) 数据连接器规范**：
   - [Airbyte Protocol](https://docs.airbyte.com/platform/understanding-airbyte/airbyte-protocol) 的精华在于 `AirbyteStream` 的 `STREAM` 级独立游标状态（允许单流独立并发与重置）、早期行数/字节预估（`AirbyteEstimateTraceMessage`）以及**「先目标库持久化提交，再推进 State 水位线」**的崩溃安全铁律；[Singer Spec](https://hub.meltano.com/singer/spec/) 则以极简 JSONL `SCHEMA / RECORD / STATE` 三元组表达书签。但二者均为纯批处理拉取，缺乏推送唤醒与细粒度 RBAC 语义。
3. **Microsoft Graph Delta Query + RFC 9110 零 Token 条件探针**：
   - [MS Graph Delta Query](https://learn.microsoft.com/en-us/graph/delta-query-overview) 使用不透明 `$deltatoken` 追踪增量，以 `"@removed": {"reason": "deleted"}` 显式表达删除墓碑，并在增量窗口过期时返回 `410 Gone` 触发受控重置，配合 [Webhook 变更通知](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks) 消除盲轮询。
   - 结合 [RFC 9110 HTTP Semantics](https://httpwg.org/specs/rfc9110.html)（`ETag` / `If-None-Match`）与 [RFC 9111 HTTP Caching](https://httpwg.org/specs/rfc9111.html)，Sugent 空闲心跳只需发一次条件头，无变化即收 `304 Not Modified`（0 字节响应体、0 LLM Token）。

### 1.2 协议能力对比矩阵

| 对比维度 | MCP Resources & Subscriptions (`2026-07-28`) | Airbyte (`v0.19.0`) / Singer (`v0.3.0`) | Delta-Token + `ETag` 零 Token 清单协议（P10 选型） | 信源 |
| :--- | :--- | :--- | :--- | :--- |
| **空闲探测 Token 成本** | `resources/list` 为 0 Token（带 `ttlMs` 缓存） | 0 Token，但容器/子进程冷启动重 | **0 Token + 0 字节响应体**（`If-None-Match` → `304`） | [MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources), [RFC 9110](https://httpwg.org/specs/rfc9110.html) |
| **推拉协同模式** | 拉取 + `subscriptions/listen` SSE 推送 | 仅批量拉取，无原生推送 | **混合**：轻量条件拉取 + 可选 Webhook / 本地 fs 事件唤醒 | [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [MS Graph Webhooks](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks) |
| **断点续传与增量语义** | **弱**（`nextCursor` 仅翻页，已移除 SSE `Last-Event-ID`） | **强**（每流独立 `STATE` 书签，提交后推进） | **最强**（高水位游标 + 显式删除墓碑 + `410 Gone` 重置状态机） | [MCP Pagination](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/pagination), [Airbyte Protocol](https://docs.airbyte.com/platform/understanding-airbyte/airbyte-protocol), [MS Graph Delta](https://learn.microsoft.com/en-us/graph/delta-query-overview) |
| **RBAC 与作用域感知** | 强（OAuth 2.1 + RFC 9728 + `403 insufficient_scope`） | 无（仅连通性 `check()`） | **清单原生内嵌** `compartment`、允许操作与派生回写策略 | [MCP Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) |
| **多模态重字段友好度** | 二进制走 Base64 `blob`，大文件易撑爆内存 | 支持 `file+metadata` 与 Socket Protobuf | **内容寻址 `blob_ref`（SHA-256 + 字节数 + 按需流式拉取）** | [MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources), [Node.js Streams](https://nodejs.org/api/stream.html) |

---

## 二、最小统一 `SourceManifest` 与 `ExplorationCursor` 规范

无论是直连一等 Web 应用（原生暴露 `/api/agent/v1/manifest` 与 `/changes`），还是通过薄适配器包装本地 Git 仓、飞书/Notion 或 MCP Server，在 Sugent 内部统一收敛为以下两个核心数据结构：

```typescript
import type { ExecutionCompartment, ProvenanceAuthorKind } from "./policy-and-preflight-kernel.js";

export type SyncMode = "delta_token" | "incremental_watermark" | "full_snapshot" | "watch_push";
export type WriteBackMode = "none" | "derived_columns_only" | "draft_queue_only";
export type CollectionModality = "text" | "markdown" | "code" | "chat" | "image" | "audio" | "pdf" | "structured";

export interface CollectionDescriptor {
  collectionId: string;                 // 如 "diaries" | "posts" | "commits" | "group_chats"
  title: string;
  modalities: CollectionModality[];
  syncMode: SyncMode;
  cursorField?: string;                 // 如 "logical_seq" | "commit_sha"（严禁用会被 AI 回写污染的 updated_at）
  highWatermark: string | null;         // 源端最新游标值
  approxTotalCount?: number;
  approxUnreadCount: number;            // 大于本地 ExplorationCursor 的未读条数（0 表示已追平）
  supportsTombstones: boolean;
  estimatedAvgTokens: number;           // 供认识论路由器估算单次查询成本 c(a)
}

export interface SourceManifest {
  schemaVersion: "1.0";
  sourceId: string;                     // 如 "app:bigfive-duo" | "app:andylyu" | "mcp:notion" | "git:sugent"
  sourceKind: "first_party_web" | "mcp_adapter" | "saas_api" | "git_repo" | "local_fs" | "chat_archive";
  manifestEtag: string;                 // 强 ETag，支持 GET /manifest + If-None-Match -> 304 Not Modified
  generatedAtIso: string;
  ttlMs: number;
  capabilities: {
    supportsChangesCursor: boolean;
    supportsWebhookOrSsePush: boolean;
    supportsRangeBlobFetch: boolean;
  };
  rbac: {
    delegatorSub: `owner:${string}`;
    compartment: ExecutionCompartment;
    grantedScopes: string[];
    writeBack: WriteBackMode;
    requiresThirdPartyPiiScrub: boolean;
  };
  collections: CollectionDescriptor[];
}

export interface ChangeRecordItem {
  recordId: string;
  op: "upsert" | "delete";
  eventTimestampMs: number;
  authorKind: ProvenanceAuthorKind;
  sourceContentHash: string;            // 纯人类原文字段 SHA-256
  inlineText?: string;                  // <= 16 KB 轻量文本直接内联
  blobRefs?: Array<{
    sha256: string;
    mimeType: string;
    byteSize: number;
    fetchUri: string;
    exifOrMeta?: Record<string, string | number>;
  }>;
}

export interface ExplorationCursor {
  sourceId: string;
  collectionId: string;
  syncMode: SyncMode;
  cursorToken: string | null;           // 铁律：仅在 Cold-Index 事务 COMMIT 后原子更新！
  lastRecordTieBreakerId?: string;
  status: "idle" | "backfilling" | "caught_up" | "reset_required_410" | "error";
  processedCount: number;
  oldestBackfillWatermark?: string;     // 支持“由近及远”倒序历史回填，优先喂饱近期上下文
  lastProbedAtIso: string;
  lastSyncedAtIso: string | null;
  consecutiveErrors: number;
}
```

---

## 三、双模自治探索：冷热分层存量消化 vs. 认识论缺口主动探索

### 3.1 模式 A：存量回填与增量消化（Cold-Index 零 LLM 落盘 → Hot-Graph 显著性晋升）
2026 年多项记忆架构研究（[Mem++, 2026-10](https://arxiv.org/abs/2610.02002)、[Spatial Metaphors for LLM Memory, 2026-04](https://arxiv.org/html/2604.21284v1)、[KnowledgeClaw, 2026-11](https://arxiv.org/html/2611.24294v1)）一致指出：**在写入时对全量历史档案立即运行 LLM 提取是灾难性的反模式**——不仅烧毁巨额 Token，还会因早期缺乏全局目标视角而把关键事实当作噪音丢弃。
- **Cold-Index（零 LLM 写路径）**：所有 `/changes` 拉回的 `human_authored` 记录按语义段落确定性切块，原样存入 `atlas.db` 的 `source_episodes` 表并同步建立 [SQLite FTS5](https://sqlite.org/fts5.html)（`bm25()` + 双语分词）倒排索引。写成本为 **0 LLM Token**，吞吐可达数千条/秒，且支持**由近及远（Reverse-Chronological）**分段回填。
- **Hot-Graph（双通道按需晋升）**：
  1. *写时显著性晋升*：经 [`salience-gate.ts`](../../src/sugent/salience-gate.ts) 0-Token 规则筛出含明确承诺、截止日期、金额红线或状态反转的分片，投递给多目标调度器提炼入 `StereoscopicAtlas` 热图谱；
  2. *读时懒晋升*：当主理人提问或模式 B 路由器从 Cold-Index FTS5 捞出高相关历史冷分片时，顺带异步将其提炼升格为双时态图谱节点。

### 3.2 模式 B：认识论缺口驱动的主动探索（Epistemic Gap Router）
- **理论与算法基础**：
  - [Active Inference as Context Acquisition for AI Agents (`arXiv:2608.19202`, 2026-06)](https://arxiv.org/html/2608.19202v1) 将智能体的工具检索与环境探测建模为单步期望自由能最小化，导出精确停止准则：**当且仅当期望信息增益超过单位预算成本 $I_{q_t}(x; o \mid a) > \lambda c(a)$ 时执行探索动作 $a$**。
  - [InfoReasoner (ICML 2026, `arXiv:2602.00845`)](https://arxiv.org/html/2602.00845v3) 用信念状态的语义熵减度量信息增益，并证明了信道单调性与可加性，使多跳探索在 **2 轮内达到峰值准确率**（相比 [Search-R1](https://arxiv.org/abs/2503.09516) 的 4–6 轮减少 `50%–66.7%` 检索调用），有效规避 [AutoSearch (`arXiv:2604.17337`)](https://arxiv.org/html/2604.17337v1) 与 [arXiv:2611.14149](https://arxiv.org/html/2611.14149v1) 揭示的过度搜索幻觉税。
- **Sugent 四步路由算子**：
  1. **缺口识别**：针对活跃 `Goal`（或待齐套的 72h 临期承诺），检查 `StereoscopicAtlas` 是否存在缺失前提槽位或未决冲突边；
  2. **零 Token 候选剪枝**：读取内存缓存的各环境 `SourceManifest`，按当前目标允许的 `compartment`（严禁私域目标外溢公网或跨入禁读舱）与模态过滤候选集合；
  3. **本地冷索引优先**：先查本地 `source_episodes_fts` 与 `transcript_turns_fts`（成本 $c \approx 0$）；
  4. **成本归一化远程拉取**：若本地仍存缺口，按 $\text{Score}(a) = \frac{\widehat{\text{EIG}}(a \mid G)}{\text{estimatedAvgTokens}(a) + \alpha \cdot \text{latencyMs}(a)}$ 排序，仅拉取超过停止阈值 $\tau_{\text{stop}}$ 的 Top-1 远端集合增量。

---

## 四、多模态与大文档防爆内存/预算策略（`<= 1.5–4 GB RAM`）

1. **流式背压解析与 SHA-256 内容寻址指针**：严禁对大体积 Markdown/JSONL/ZIP 使用 `fs.readFileSync` 全量进堆；统一采用 [Node.js `stream/promises` `pipeline`](https://nodejs.org/api/stream.html) 受控 `highWaterMark` 流式处理（延续 Wave P9.1 `streamMigrateWebTurnsJsonlToSqlite` 成功经验）。图片、语音与 PDF 仅存 `blob_ref`（`sha256`、`byteSize`、`mimeType`、`fetchUri`），绝不将 Base64 写入 SQLite。
2. **EXIF + 64 位感知哈希（`dHash`/`pHash`）零 Token 预去重**：对相册/截图/贴图流先提取 EXIF 时间戳并毫秒级计算 64 位感知哈希，汉明距离 $\le 5$ 的重复截图/连拍直接折叠去重（[Wiki-JA-Pair 去重实践](https://huggingface.co/datasets/llm-jp/Wiki-JA-Pair/blob/main/README.md)、[Huuhka 生产文档管线](https://www.huuhka.net/a-simple-document-processing-pipeline-that-worked/)）。
3. **两阶段懒多模态解析（Two-Pass Lazy Indexing）**：
   - *Pass 1（盘点期，0 Token）*：仅提取文件名、上下文邻近消息、PDF 原生文本层与音频时长写入 Cold-Index FTS5；
   - *Pass 2（目标命中期）*：仅当认识论路由器明确选中某 `blob_ref` 需要深读时，才按预算调用多模态 VLM 摘要、ASR 转写或视觉页级延迟交互检索（参考 [ColPali / ColQwen2, ICLR 2025](https://arxiv.org/abs/2407.01449)）。
4. **5 万字以上长文档分块**：需要稠密向量时采用 [Late Chunking (`arXiv:2409.04701`)](https://arxiv.org/abs/2409.04701)（先过长上下文编码器再按片段池化，零 LLM 成本保留跨段代词指代）；仅对晋升入核心热图谱的重点架构/合同长文按需异步构建 [RAPTOR (`arXiv:2401.18059`)](https://arxiv.org/abs/2401.18059) 树状层级摘要。

---

## 五、三阶段渐进落地路线与反模式避坑

- **Phase 1（第 1 周）**：在 `atlas.db` 落地 `source_manifests`、`exploration_cursors` 与 `source_episodes_fts` 冷表；率先为 `bigfive-duo-site`、`andylyu.com` 与本地 Git 仓库接通 `GET /manifest`（`ETag` → `304`）+ `GET /changes` 增量拉取。
- **Phase 2（第 2 周）**：用薄适配器收编本地及远程 [MCP `2026-07-28`](https://modelcontextprotocol.io/specification/2026-07-28/server/resources) 服务（`notebooklm`、`notion-mcp-server`）与飞书在线文档增量游标，清理 [`policy-and-preflight-kernel.ts`](../../src/sugent/policy-and-preflight-kernel.ts) 中的平台硬编码字段。
- **Phase 3（第 3 周）**：启用成本归一化 EIG 认识论缺口路由器与多模态 `blob_ref` Pass-2 懒加载。
- **四大反模式禁令**：① 严禁回填期每条记录必调 LLM；② 严禁将 MCP 翻页 `nextCursor` 当作跨会话增量水位线持久化；③ 严禁在 SQLite 事务提交前提前更新 `ExplorationCursor`；④ 严禁把二进制媒体转成 Base64 存入图谱节点属性或 JSON 状态表。

---

## 六、参考信源列表
- [MCP 2026-07-28 Release Notes](https://blog.modelcontextprotocol.io/posts/2026-07-28/), [Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources), [Pagination](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/pagination), [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [MCP Registry About](https://modelcontextprotocol.io/registry/about) & [Registry Preview Announcement](https://blog.modelcontextprotocol.io/posts/2025-09-08-mcp-registry-preview/)
- [Airbyte Protocol (`v0.19.0`)](https://docs.airbyte.com/platform/understanding-airbyte/airbyte-protocol) & [Singer Specification (`v0.3.0`)](https://hub.meltano.com/singer/spec/)
- [Microsoft Graph Delta Query Overview](https://learn.microsoft.com/en-us/graph/delta-query-overview) & [Change Notifications Webhooks](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks)
- [RFC 9110: HTTP Semantics (`ETag` / `If-None-Match`)](https://httpwg.org/specs/rfc9110.html) & [RFC 9111: HTTP Caching](https://httpwg.org/specs/rfc9111.html)
- [SQLite FTS5 Extension (`bm25()`, `snippet()`)](https://sqlite.org/fts5.html)
- [Mem++: Non-Destructive Agent Memory (`arXiv:2610.02002`)](https://arxiv.org/abs/2610.02002)
- [Spatial Metaphors for LLM Memory (`arXiv:2604.21284`)](https://arxiv.org/html/2604.21284v1) & [KnowledgeClaw (`arXiv:2611.24294`)](https://arxiv.org/html/2611.24294v1)
- [Active Inference as Context Acquisition for AI Agents (`arXiv:2608.19202`, June 2026)](https://arxiv.org/html/2608.19202v1)
- [InfoReasoner (ICML 2026, `arXiv:2602.00845`)](https://arxiv.org/html/2602.00845v3), [Search-R1 (`arXiv:2503.09516`)](https://arxiv.org/abs/2503.09516), [AutoSearch (`arXiv:2604.17337`)](https://arxiv.org/html/2604.17337v1), [Information-Seeking Post-Training (`arXiv:2611.14149`)](https://arxiv.org/html/2611.14149v1)
- [Node.js Streams API (`pipeline`)](https://nodejs.org/api/stream.html), [Wiki-JA-Pair Perceptual Dedup](https://huggingface.co/datasets/llm-jp/Wiki-JA-Pair/blob/main/README.md), [Simple Document Pipeline That Worked (Huuhka, 2026)](https://www.huuhka.net/a-simple-document-processing-pipeline-that-worked/)
- [ColPali / ColQwen2 (`arXiv:2407.01449`)](https://arxiv.org/abs/2407.01449), [Late Chunking (`arXiv:2409.04701`)](https://arxiv.org/abs/2409.04701), [RAPTOR (`arXiv:2401.18059`)](https://arxiv.org/abs/2401.18059)
