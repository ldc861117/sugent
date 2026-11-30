---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@remote-devbox
updated_at: "2026-11-30T08:20:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

Wave P9.4 止血收口，静候线上验收与扫码

## 最近完成

- 完成并合龙 [`Wave P9.4`](./docs/plans/2026-11-29-p9-4-live-friction-and-web-image-paste.md) 实盘体验止血与网页贴图收口（[`test/sugent-p9-4-live-friction-and-web-image-paste.unit.test.ts`](./test/sugent-p9-4-live-friction-and-web-image-paste.unit.test.ts)、`npm run test:sugent` `94/94` 文件 `374/374` 用例与 `verify:sugent` 第 45 节全绿）：
  - **A1 性能与 Web 原话贯通**：[`stereoscopic-atlas.ts`](./src/sugent/stereoscopic-atlas.ts) 新增 FTS5 候选直取、空查询有界 Top-K、`listRecentNodes`、4 路展开 `dotProductFloat32`、时间信任懒算及 `atlas_embeddings` LRU 缺失 `<=256` 走 `WHERE node_id IN (...)` 点查（2,002 节点 × 384d P95 从 `49.75ms` 降至 `14.93ms`）；[`steward-host-service.ts`](./src/sugent/steward-host-service.ts) 与 [`amb-steward-fleet.mjs`](./dsh-runtime/plugins/amb-steward-fleet.mjs) 打通 Web DSH 10.5 万轮跨年原话召回（`recall_memory` + `recall_chat_history`）并消除冗余画像构造；[`host.ts`](./src/agent/host.ts) `summarizeCall` 补齐 `steward_fleet` 动作标签。
  - **A2 派单诊断、免打扰不丢回执与云端兜底**：[`antigravity-dispatcher.ts`](./src/sugent/antigravity-dispatcher.ts) 透传 `agentapi` `stderr/stdout` 与 spawn 报错；[`handleEdgeCommandAck`](./src/sugent/steward-host-service.ts) 与 [`server.ts`](./src/web/server.ts) 落地干净仓库本机失败自动切 `antigravity_remote_sandbox` 兜底（保护本机脏改动不误覆盖）及免打扰/推送失败通知落盘 `morningDigestQueue` 次日汇总。
  - **A3 网页对话框粘贴图片闭环**：新增 [`web-chat-images.ts`](./src/sugent/web-chat-images.ts)（MIME 白名单 + PNG/JPEG/GIF/WebP 魔数校验 + 4 张 / 10 MB 限额）与 [`chat-images.js`](./ui/lib/chat-images.js)，在 [`ui/screens/chat.js`](./ui/screens/chat.js) 支持 `Cmd/Ctrl+V` 贴图、拖拽、选图预览发送与刷新回显。
  - **A4 代理首包超时与自然表达净化**：[`bridge.ts`](./src/agent/bridge.ts) 增加可配置上游首包超时 `SUGENT_LLM_HEADERS_TIMEOUT_MS`（默认 120s）；净化 `buildOwnerAgentBrief` 禁止裸露内部字段名/指令编号与私人话题串台调 `overview`。
- 完成并合龙 `Wave P9.3` 诚实评测门禁修复（`ca6a183`）、[`P3.2`](./docs/plans/2026-11-29-p3-2-topic-sparks-and-canon-pipeline.md) 智库火花真站签发（`508cb0c`）以及 `Wave P9.2` / `P9.1` 11.7 万轮跨年原话 FTS5 零堆迁库。

## 在途

- [观察窗·2026-12-02] 备用机助理微信号 5–7 天移动流量日常养号静默期（关联 P3.6）

## 下一步

1. [我] 确认推送 `Wave P9.4` 至 `origin/main` 并待 Watchtower 自动滚更 `sugent-gce-hub` 后，验收网页贴图、跨年原话秒查、`#/steward` 只读 `EffectiveProactiveShare` 遥测，并审阅确认本阶段 `STATUS.md`
2. [我] 核对 GCE `.env` 与 `bigfive-duo-site` 生产环境的 `SUGENT_DUO_HUB_URL` / `SUGENT_DUO_BRIDGE_TOKEN` 配置以接通双人空间回流（解决线上 `hasDuoMemory: false`）
3. [我·2026-12-02] 养号满期当天拿备用手机扫一次二维码确认登录助理微信号（关联 P3.7，外事撤回窗已由 `steward_pending_gates` SQLite 守护）

## 卡点

- 无
