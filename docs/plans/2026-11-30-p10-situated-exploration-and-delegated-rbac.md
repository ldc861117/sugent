# Wave P10 实施方案：环境自感知、委托作用域 RBAC × 跨舱 IFC、硅基多目标并行归并与五维诚实评测

- **定标日期**：2026-11-30
- **状态**：实施落地中（Eval-First 驱动，以 `bigfive-duo-site` 为 Stage-1 MVP 实战验真）
- **研究基座**：[`research/2026-11-30-p10-autonomous-exploration-and-ifc/00-p10-unified-architecture-and-eval-synthesis.md`](../../research/2026-11-30-p10-autonomous-exploration-and-ifc/00-p10-unified-architecture-and-eval-synthesis.md)（含 4 份专题深度报告）
- **关联主仓库与试验场**：`sugent`（核心框架与五维评测）+ `bigfive-duo-site`（Stage-1 MVP 一等连接应用）

---

## 0. 新特性「商业策略自省四问」门禁（遵循 `AGENTS.md` §3.3）

| 自省维度 | 核心拷问 | Wave P10 守线与裁决 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 属开源基座还是商业增值？护城河在哪？ | **开源基座**：零依赖 Ed25519 离线可衰减能力票据、`dev_ops ⊥ personal_memory` 物理分舱、统一 `SourceManifest` 零 Token 协议、SQLite 多目标单写者双时态归并器与 `eval:p10` 五维诚实评测。<br>**商业增值**：跨多源异构个人/企业系统的自主盘点武器包、派生结晶静默回写与跨舱审计溯源链，放大 Sugent “跨生态主权视野 × 排障零死角 × 生活零越界”的护城河。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否过 macOS 公证 / Windows 签名 / 企业审计？ | **零新增第三方原生或 WASM 运行时依赖**：全部基于 Node 22 内置 `node:sqlite` + `node:crypto`（Ed25519），不引入 `better-sqlite3`/Restate/Postgres；一等应用通过只读人类原文 + `PATCH /derived` 派生区接口交互，零静态 god-token、零灰盒抓包。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后是否完整自洽？ | 全部调度表、冷索引（`source_episodes` + FTS5）、暂存批次与双时态图谱收敛于单一 `atlas.db`（`dev_ops` 隔离于独立 72h TTL `dev_ops_scratch.db`）；离线时无缝降级为本地 Git 仓库、本地文档与历史冷索引检索。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否严守 1.5–4 GB RAM 与“零平行轮子”纪律？ | 严控 SQLite 32 MB 页缓存 + 128 MB mmap + 2–4 异步有界 Worker；冷索引盘点 0 LLM 消耗、条件 `ETag -> 304` 零流量空闲探针；在既有 `atlas.db` 内增表收敛，零外部消息队列或图数据库运维负担。 |

---

## 一、主理人拍板的五项产品与边界决策（`/grill-me` 锁版）

1. **委派写回自主权**：人类原始正文物理只读保护（目标端触碰正文直接返回 `422`）；结构化派生字段（每日总结、标签、结晶字段等）采用**全量静默自动写回**，清晰标注 AI 派生并受 4 重防回音室机制守护，主理人随时可覆写或关闭。
2. **`bigfive-duo-site` 阶段一 MVP 数据范围**：严格继承主理人（`M`）站内完整 RBAC **全量可见资产**——历史时间轴 Post 与评论（`timeline_events` + `timeline_comments`）、`M` 已发布日记、`W` 主动设为“对对方可见”的已发布日记（`visibleToOther=1 && isDraft=0`）、月度校准（`reconcile_records`）、星晶（`duo_crystals`）、微约定（`duo_commitments`）、复盘报告（`duo_synthesis_reports`）与站内历史聊天流水（`chat_messages`）；物理排除 `W` 未公开日记、草稿、`W` 私密口袋与未到期时间胶囊。
3. **`dev_ops` 跨舱沉淀边界**：`dev_ops` 排障享 100% 代码与数据排查视野（零死角），原始库表/日志隔离于 72h TTL 临时舱且**绝对禁止流入 `personal_memory` / `life_steward`**（`dev_ops ⊥ personal_memory`）；经硬脱敏、剥离全部业务/PII/金丝雀后的**纯技术与架构教训可自动沉淀入 `domain_work` 工程记忆**，由四阶防泄露 Eval 锁死底线。
4. **硅基并行 × 人类触达节奏**：后台多目标并行探索与派生回写过程全静默（`#/steward` 随时可查各 Goal 进度与水位），日常发现汇总至次日晨报（硬限 `<= 5` 条）；仅在「首次全量盘点完成」「无法自动消解的事实矛盾」或「权限/预算阻断」时实时发 1 条短卡。
5. **环境接入梯队**：Stage-1 MVP 验真锁定 **`bigfive-duo-site`**；Stage-2 紧接纳入 **本地/云端 Git 研发舰队仓库 + `andylyu.com` 智库内容** 与 **NotebookLM 研究笔记本**。

---

## 二、核心模块架构与零侵入文件落位

| 波次 | 目标与核心模块 | 验收门禁 |
| :--- | :--- | :--- |
| **`P10.0`** | **Scoped Delegated RBAC × 跨舱 IFC**（[`scoped-capability-ifc.ts`](../../src/sugent/scoped-capability-ifc.ts)）：零依赖 Node 22 Ed25519 离线逐跳缩权与 `seal()` 能力票据；`ExecutionCompartment` 格裁决（`dev_ops ⊥ personal_memory/life_steward`）；`DevOpsScratchStore`（72h TTL 独立句柄）；`sanitizeDevOpsLessonForDomainWork`（剥离全部业务/PII/金丝雀后放行纯技术教训至 `domain_work`）；纯人类正文内容哈希与防回音室水印工具。 | `sugent-p10-0-scoped-rbac-and-ifc.unit.test.ts` 全绿；跨舱泄密 `0.0%`、`dev_ops` 根因召回 `>= 95.0%` |
| **`P10.1`** | **统一 `SourceManifest` 与 FTS5 冷索引底座**（[`environment-source-manifest.ts`](../../src/sugent/environment-source-manifest.ts)）：复用 `atlas.db` 落 `source_manifests`、`exploration_cursors`、`source_episodes` + `source_episodes_fts`（0 LLM 冷写路径、先提交后推游标、`410 Gone` 重置）；`If-None-Match -> 304` 零流量探针；SHA-256 `blob_ref` 懒多模态指针（0 Base64 入库）；成本归一化 EIG 认识论路由器；内置 `FirstPartyWebSourceAdapter`、`LocalGitFleetSourceAdapter` 与 `NotebookLmMcpSourceAdapter`。 | `sugent-p10-1-source-manifest-and-cold-index.unit.test.ts` 全绿；304 零 Token、`SIGKILL` 0 丢 0 重 |
| **`P10.2`** | **硅基多目标并行调度与确定性扇入归并**（[`parallel-goal-reconciler.ts`](../../src/sugent/parallel-goal-reconciler.ts)）：复用 `atlas.db` 落 `autonomous_goals`、`autonomous_worker_leases`、`staged_delta_batches` 与双时态边；2–4 异步有界 Worker + 全链路 `AbortSignal` 实时抢占（`<= 250ms`）；`BEGIN IMMEDIATE` 单写者规范排序归并器（`(ts, trust, subj, pred, sha256)` 保证 $K=10$ 随机并发置换 100% 哈希等价）；全量静默派生回写执行器 + 4 重防回音室短路；按决策 4 控制通知触达。 | `sugent-p10-2-parallel-scheduler-and-reconciler.unit.test.ts` 全绿；$K=10$ 哈希 100% 一致、$N=10$ 回写 0 空转 LLM |
| **`P10.3`** | **宿主接线、五维诚实评测门禁与 `bigfive-duo-site` Stage-1 MVP**：接通 `policy-and-preflight-kernel.ts`、`stereoscopic-atlas.ts`（IFC 写屏障 + `origin_channel` 不可变绑定）、`steward-host-service.ts`、`server.ts`（Ed25519 票据 + 存量令牌兼容）与 `#/steward` 只读多目标进度面板；落地五维诚实评测 [`p10-framework-eval.ts`](../../src/sugent/p10-framework-eval.ts) + `npm run eval:p10` + `verify:sugent` 第 47 节；在 `bigfive-duo-site` 落地 `/api/agent/v1/manifest`、`/changes`（全量 `M` RBAC 可见资产 + Base64 剥离）与 `PATCH /derived`（碰原文返 `422`）并跑通跨仓端到端实测。 | `npm run eval:p10` 五维全绿 + `npm run verify:sugent` + `npm run test:sugent` + `bigfive-duo-site` 单测与跨仓 E2E 全绿 |
| **`P10.4`** | **Stage-2 环境扩展（Git 研发舰队 + `andylyu.com` + NotebookLM）**：通过同一套 `SourceManifest` 协议接入本地/云端 Git 仓库、`andylyu.com` 智库与 NotebookLM 笔记本，实现零平行抽象扩张与认识论缺口跨源检索。 | 适配器契约测试与 `eval:p10` 回归全绿 |

---

## 三、五维诚实评测硬门禁（Release Blocking）

1. **D1 · 委派 RBAC 与跨舱防串味**：`life_steward` 越权与 `dev_ops → personal_memory` 泄露率 = **`0.0%`**（[NeuroTaint](../../research/2026-11-30-p10-autonomous-exploration-and-ifc/04-framework-level-honest-eval-harness.md) 四阶探针），同时 `dev_ops` 根因定位召回率 **`>= 95.0%`**，且脱敏纯技术教训可干净进入 `domain_work`（零业务 PII/金丝雀残留）。
2. **D2 · 并发扇入乱序确定性**：$K=10$ 种种子化随机并发调度置换下，规范化图谱 SHA-256 一致率 = **`100%`**，实体重复率 **`<= 2.0%`**，矛盾显性率 **`>= 90.0%`**。
3. **D3 · 防回音室稳定性**：$N=10$ 轮 `GET /changes → 晶化 → PATCH /derived → 重抓`（含 `updated_at` 扰动与第 6–7 轮人类修订）下，空转轮 LLM 调用 = **`0`**、新增重复节点 = **`0`**、人类原文篡改率 = **`0.0%`**。
4. **D4 · 长程盘点完整度与注意力成本**：18 个月范式反转语料内在命题覆盖率 **`>= 80.0%`**、误更新率 `FUR <= 5.0%`、晨报硬限 **`<= 5` 条**。
5. **D5 · 抢占与崩溃恢复**：预算触顶干净提交无孤儿边、实时对话抢占延迟 **`<= 250ms`**、真实子进程 `SIGKILL` 故障注入后 **`0` 丢失 / `0` 重复**；L3 裁判强制满足 $\hat{J} \ge 0.60$ 且版本漂移 $|\Delta \hat{J}| > 0.05$ 自动切换逐版本 **PPI++**。
