# P3.2 实施方案：Sugent × `/ops` × `andylyu.com` 智库话题捕捞与真站发布管线

> **商业策略自省四问（遵循 `AGENTS.md` 第 3.3 节强制门禁）**
> 1. **付费锚点（Why Pay & Moat）**：将碎片聊天、Gemini 推演与真实商业踩坑无缝沉淀为个人/团队的公域思想资产，构成区别于纯代码 CLI 与封闭办公套件的「个人主权智库飞轮」，属于开源引流基座与联合 IP 商业闭环的衔接桥。
> 2. **合规与分发（Distribution & ToS Risk）**：全程走主理人自有 `/api/ops/bridge/*` HTTPS + 节点签发 Bearer JWT 通道，零硬编码第三方密钥，零非官方协议风险。
> 3. **离线退路（Sovereignty Fallback）**：`mode: "none"` 或 `/ops` 离线时，[`OpsBridgeCanonPublisher`](../../src/sugent/think-tank-canon-bridge.ts) 与 `ThinkTankSparksService` 自动降级为 `0o600` 本地 JSON 暂存队列（`think-tank-sparks-and-drafts.json`）配合 [`LocalDiffCanonPublisher`](../../src/sugent/antigravity-dispatcher.ts) 哈希预演，待恢复连接后幂等冲刷上云，单机 BYOK 闭环 100% 自洽。
> 4. **一人公司运维杠杆（OPC Ops Leverage）**：复用现有 `OpsBridgeClient` 与 `Andy-web` GCS 持久化 `.twin-cms.json`，工具入口归并入既有 `manage_ops_fleet` 与 [`amb-steward-fleet.mjs`](../../dsh-runtime/plugins/amb-steward-fleet.mjs)（`action="think_tank"`），零新增常驻进程或数据库。

## 1. 解决的真实痛点
此前 [`steward-host-service.ts`](../../src/sugent/steward-host-service.ts) 仅实例化内存占位版 `LocalDiffCanonPublisher`（返回 `canon://local/...` 虚地址），[`ops-bridge-client.ts`](../../src/sugent/ops-bridge-client.ts) 缺少公域火花池与文章/墓碑投稿方法，主理人对话与 Gemini App 讨论产生的真知无法直达 `andylyu.com`。

## 2. 核心改造清单
1. **扩展 [`ops-bridge-client.ts`](../../src/sugent/ops-bridge-client.ts)**：新增 `submitTopicSpark`、`listTopicSparks`、`updateTopicSpark`、`proposeCanonDraft`、`publishCanonProposal`、`revokeCanon`，并在 `fetchFleetSnapshot()` 解析 `topicSparks` 与 `pendingCanonProposals`。
2. **新增 [`think-tank-canon-bridge.ts`](../../src/sugent/think-tank-canon-bridge.ts)**：
   - 实现 `OpsBridgeCanonPublisher implements PublicCanonPublisher`，正式接管 [`StewardHostService`](../../src/sugent/steward-host-service.ts) 的 `canonPublisher`。
   - 实现 `ThinkTankSparksService`：支持日常火花捕获（强拦 `personal_life` 与敏感密钥/本机路径剥离）、离线 `0o600` 暂存与恢复冲刷、周度「选题奏折」生成（`weekly_brief`）、主理人勾选定调（`select_spark`）、提交 `/insights` 长文与《证伪墓碑》草案（`propose_draft`，默认绝不绕过哈希自动公开）及持 `ownerConfirmedHash` 发布（`publish_confirmed`）。
3. **四端统一入口收口**：
   - 前台幕僚 [`steward-llm-agent.ts`](../../src/sugent/steward-llm-agent.ts)：`manage_ops_fleet` 新增 `action="think_tank"`（仅限 `owner_private`）。
   - 内环 DSH [`amb-steward-fleet.mjs`](../../dsh-runtime/plugins/amb-steward-fleet.mjs)：`steward_fleet` 新增 `action="think_tank"`，群聊会话与只读观察规则强制拦截。
   - 宿主 MCP [`steward-mcp.ts`](../../src/sugent/steward-mcp.ts)：透传 `kind`/`subtitle`/`carbonVerdict`/`siliconAnalysis` 扩展字段。
   - Gemini App 双向桥 [`gemini-connected-mcp.ts`](../../src/sugent/gemini-connected-mcp.ts)：`sugent_save_conversation_insight` 新增可选 `capture_as_topic_spark` 与 `target_kind`，一键把 Gemini 讨论沉淀进火花池。

## 3. 验收标准
- 新增单测 [`sugent-p3-2-think-tank-sparks-and-canon.unit.test.ts`](../../test/sugent-p3-2-think-tank-sparks-and-canon.unit.test.ts) 与 [`verify-sugent.mjs`](../../scripts/verify-sugent.mjs) 第 38 节契约断言全部通过。
- `npm run typecheck`、`npm run test:sugent`、`npx vitest run test/prompts.unit.test.ts` 与 `npm run verify:sugent`（含 `docs:check`）全绿。
