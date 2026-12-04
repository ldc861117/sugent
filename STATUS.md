---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-04T11:22:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

交付 Bento 驾驶舱、文件夹沙盒与 /ops 联动

## 最近完成

- **Bento `6+1` 全景运行驾驶舱（[`jarvis-workbench.js`](ui/components/jarvis-workbench.js) + `GET /amb/api/steward/runtime-board`）**：移除冗余 `Vibe Coding` 与顶栏重复输入框，新增 L0 节点/Mac/红线脉冲条、毛玻璃双人气候胶囊弹窗、在途回合实时 `Stop`、Envoy 与信任阶梯、`R1–R4` 红线记分牌（含 R4 拦截持久化审计）与 14 天 Dogfood 徽章。
- **Connected Folders 沙盒与休眠待醒队列（[`connected-folders.ts`](src/sugent/connected-folders.ts) + `EdgeTentacleRunner`）**：实现 `~/Projects` / `Lean-Digital` 父目录白名单扫描、仅文档直写带快照 1 键撤销、Git 代码修改自动转交 Antigravity，以及 `local-mac` 离线入队唤醒执行闭环。
- **`/ops` 生命体征条与 60s 单次 SSO 跳板（[`ops-sso-ticket.ts`](src/sugent/ops-sso-ticket.ts) + `Andy-web`）**：`/ops` 顶栏新增实时体征徽标与一键跳转 `#/steward`，Sugent 公网首页新增暗黑玻璃 Auth Gate 与 `ops_ticket` 单次交换 Cookie。

## 在途

- [观察窗·14天] 结合线上 Bento 驾驶舱观测日常微信/Envoy/Antigravity 运行与 14 天 Dogfooding 指标。
- [AI] 等待主理人确认后将 `feat/bento-cockpit-and-connected-folders` 推送发版、同步上线 `Andy-web` 与 `sugent` GCE 中枢。

## 下一步

1. [我] 审阅本地分支 `feat/bento-cockpit-and-connected-folders` 及 `Andy-web` 改动，确认后指令推送 PR 与部署上线
2. [AI] 推送合并 PR 并部署新版镜像至 `gce-hub` 与 `Andy-web` Cloud Run / VPS，完成端到端线上体验验收

## 卡点

- 无
