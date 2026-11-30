# Wave P9.5：双人空间生产回流加固、幂等存量同步与桥接可观测方案

- **日期**：2026-11-29
- **状态**：实施落地与全链路门禁验证
- **关联模块**：[`src/sugent/duo-steward-crystallizer.ts`](../../src/sugent/duo-steward-crystallizer.ts) · [`src/sugent/steward-host-service.ts`](../../src/sugent/steward-host-service.ts) · [`src/sugent/policy-and-preflight-kernel.ts`](../../src/sugent/policy-and-preflight-kernel.ts) · [`src/sugent/cognitive-membrane.ts`](../../src/sugent/cognitive-membrane.ts) · [`src/sugent/stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts) · [`src/web/server.ts`](../../src/web/server.ts)

---

## 0. 新特性「商业策略自省四问」门禁（AGENTS.md §3.3 强制核验）

| 自省维度 | 核心拷问 | 本方案的守线与落位 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 属于开源引流基座还是商业付费增值？相比大厂办公套件优势在哪？ | **强化商业增值武器包 `duo-relationship-steward` 的确定性闭环**：在严守伴侣 `W` 私密口袋与单方日记物理隔离的前提下，消除联邦回流中的金丝雀误伤、SSE 挂死、中文隐喻误杀与存量同步盲区，放大 Sugent “跨生态隐私主权 + 不翻旧账关系记忆沉淀”的长期留存护城河。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否通过 macOS 公证 / Windows 签名 / 企业审计？有无硬编码密钥或封号隐患？ | 100% 纯 TypeScript 标准库与现有 `atlas.db` 存储，无新增原生依赖、无硬编码密钥；桥接诊断遥测严格脱敏，永不输出任何 `SUGENT_DUO_BRIDGE_TOKEN` 明文或被密钥过滤器拦截的原文内容。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后，核心闭环是否完整自洽？ | 新增的 `POST /amb/api/steward/duo/sync` 为 100% 零 LLM 消耗、纯本地幂等写库接口，单机 `mode: "none"` 离线模式下可独立完成历史档案导入、图谱投影与主权隔离。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否符合“无状态边缘服务 + 端侧重逻辑”，趋近零运维负担？ | 零新增后台进程或新数据表；在 `steward_fleet(action='panoramic_portrait')` 与 `#/steward` 工作台直接暴露 `duoBridge` 诊断态，把“静默降级黑盒”变成 1 秒可判定的确定性排障视图。 |

---

## 1. 生产回流排查发现的 5 项 `sugent` 侧缺陷与修复

1. **P9.1 回归：`partnerLabels` 误触发 `MEMBRANE_CANARY_LEAK` 崩溃与 SSE 连接挂死**
   - `collectConfidentialCanaryTokens` 在 P9.1 切至声明式领域包默认标签（`"主理人"` / `"伴侣"`）后，未豁免调用方传入的 `partnerLabels.M` / `partnerLabels.W`；一旦主理人账本存在指向自己昵称的待办，`/amb/api/steward/duo/converse` 在渲染天气胶囊时自触发 `MEMBRANE_CANARY_LEAK`。
   - 同时 `src/web/server.ts` 在 SSE 模式下先发 `res.writeHead(200, ...)` 再调用 `streamConverseDuoWithMembrane`，出错后既无报错帧也不调 `res.end()` 导致长连接挂死。
   - **修复**：`collectConfidentialCanaryTokens(partnerLabels)` 显式豁免调用方 `partnerLabels`（保留真实商业/项目金丝雀 100% 拦截）；SSE 延迟至首个 `delta` 或 `done` 帧才发送响应头，并在顶层 `api().catch` 兜底 `res.end()`。
2. **`Authorization` 头遮蔽 `X-Sugent-Duo-Token`**
   - 旧实现 `const candidate = bearer || duoHdr` 在网关/反代附带任意 `Authorization` 头（如 `Basic` 或外部 JWT）时直接跳过 `X-Sugent-Duo-Token`。
   - **修复**：独立提取 `X-Sugent-Duo-Token` 与 `Authorization: Bearer ...` 并逐一做恒定时间哈希比对；若仍返回 `401`，记录脱敏拒绝原因（`bridge_token_not_configured` / `auth_token_mismatch` / `auth_token_missing`）。
3. **中文情感隐喻触发 `looksSecret` 静默丢弃**
   - `PASSWORD_GIVEN` 会把“情绪密码：先给安心信号”“相处密码是留白”“安心口令：……”误判为密钥并静默丢弃整段 `synastrySummary` / `ownerReflections`。
   - **修复**：在 [`policy-and-preflight-kernel.ts`](../../src/sugent/policy-and-preflight-kernel.ts) 新增 `looksDuoSecret`（仅豁免明确中文情感隐喻短语后二次校验 `containsHighCoverageSecret`，对所有真 API Key、JWT、ASCII 密码、数字口令与“登录/WiFi/银行卡密码”仍保持 100% 硬拦截），统一贯通 `DuoStewardCrystallizer`、`CognitiveMembrane`、`PanoramicConfidant` 与 `StereoscopicAtlas`，并对真实拦截写入脱敏计数。
4. **`W` 发言丢弃共享合盘底色 + 缺少轻量幂等 `POST /amb/api/steward/duo/sync` 存量回填接口**
   - 过去 `prepareDuoConverseTurn` 把整个 `ingestOwnerPanoramicArtifacts` 锁在 `speaker === "M"` 内，导致 `W` 对话携带的双方共享 `baselineContext` / `synastrySummary` 无法沉淀；且缺少零 LLM 消耗的存量同步接口。
   - **修复**：共享 `synastrySummary`/`baselineContext` 不论 `M` 或 `W` 发言均可入库，`chat_note` 仍严格仅限 `M` 发言；新增 `POST /amb/api/steward/duo/sync`（`syncBackfillSnapshot`），支持幂等同步合盘、仅 `author === "M"` 日笺（硬隔离 `W` 单方日记）、月度校准、星晶（重复同步绝不递增 `reinforcements` 强行转正，仅双人共鸣 `["M","W"]` 方可 `crystallized`）、微约定与历史复盘报告；并通过 `onVaultUpdated` 回调把后台防抖候选星晶、M 侧明文口袋与群切片统一同步至 `StereoscopicAtlas`。
5. **补齐 Duo 桥接健康诊断态（`DuoBridgeDiagnostics`）**
   - 在 `getWorkbench("owner_private").duoSummary.bridge` 与 `steward_fleet(action='panoramic_portrait').duoBridge` 暴露 `bridgeTokenConfigured`、`configuredTokenCount`、`storedSpaceIds`、`primarySpaceId`、`totalRequestsAccepted`、`totalRequestsRejected`、`totalSecretFilteredDrops`、`lastInboundAt`、`lastInboundRoute`、`lastSyncCounts` 与 `lastErrorReason`，彻底消除黑盒静默。

---

## 2. 验证门禁

- 新增 [`test/sugent-p9-5-duo-backflow-hardening.unit.test.ts`](../../test/sugent-p9-5-duo-backflow-hardening.unit.test.ts)（5 组端到端单测覆盖全部 5 项修复与隐私/主权红线）。
- 新增 [`scripts/verify-sugent.mjs`](../../scripts/verify-sugent.mjs) 第 46 节契约断言。
- 全量执行 `npm run typecheck`、`npm run test:sugent`、`npm run verify:sugent` 与 `npm run docs:check` 全部通过。
