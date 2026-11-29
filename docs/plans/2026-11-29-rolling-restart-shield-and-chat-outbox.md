# 滚动升级无感抗断与网页对话防丢待发箱（Rolling-Restart Shield & Chat Outbox）

> 创建时间：2026-11-29
> 状态：已完成并全绿验收

## 商业策略自省四问（Pre-Plan Commercial Reflection Gate）

1. **付费锚点（Why Pay & Moat）**：属于“开源引流基座与主理人连续性体验底座”。相比依赖大集群双活的重量级云服务，Sugent 在 4 GB 单机轻量常驻中枢上即可靠端侧持久化与确定性重连盾提供不断线体验，直接保护高净值对话上下文不丢失。
2. **合规与分发（Distribution & ToS Risk）**：纯标准 Web `localStorage` 与 `fetch` 瞬态网关状态码（`502/503/504`）退避重试，零第三方私密 API 依赖、零硬编码密钥、不影响桌面端公证或企业安全审计。
3. **离线退路（Sovereignty Fallback）**：完全端侧浏览器存储，不依赖云端 Auth Broker 或额外服务端队列；单机离线或 BYOK 场景下草稿与待发消息依然 100% 本地可恢复。
4. **一人公司运维杠杆（OPC Ops Leverage）**：零新增容器、零双机 SQLite 锁库风险、零 GCE 内存增耗，Watchtower 滚动升级期间仅靠端侧 33 秒退避重连盾与触手 12 秒重连即可抹平 15–25 秒重启切换缝隙。

## 根因分析与设计方案

1. **刷新丢消息根因**：[chat.js](../../ui/screens/chat.js) 发送前即清空输入框且失败项 `retry` 仅存于内存；`HTTP 502` 被反代拦截未入库时，刷新后直接蒸发。
2. **重启空窗根因**：单容器 + SQLite 在 4 GB GCE 停旧拉新期间存在 15–25 秒断口；`chat/stream`（未触达后端，天然幂等）、`GET` 拉历史及 `EdgeTentacleRunner` 脉冲未对 `502/503/504` 做瞬态退避重试。
3. **四项核心改动**：
   - 新增 [ui/lib/chat-outbox.js](../../ui/lib/chat-outbox.js) 与 `.d.ts`：草稿持久化、Outbox 队列（最多 10 条 / 7 天 TTL）、历史对账防重复、`502/503/504` 与断网重试。
   - 更新 [ui/locales/zh-CN/chat.js](../../ui/locales/zh-CN/chat.js) 与 [ui/locales/en/chat.js](../../ui/locales/en/chat.js) 双语文案。
   - 接入 [ui/lib/api.js](../../ui/lib/api.js) 与 [ui/screens/chat.js](../../ui/screens/chat.js)。
   - 增强 [src/sugent/edge-tentacle-hub.ts](../../src/sugent/edge-tentacle-hub.ts) 瞬态网关重试。

## 验收门禁

- `npm run typecheck`、`npx vitest run test/i18n.unit.test.ts test/sugent-rolling-restart-and-chat-outbox.unit.test.ts`、`npm run test:sugent` 与 `npm run verify:sugent`（含第 37 节）全部通过。
