---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-01T11:48:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

打通需要你参谋决策闭环与侧栏并行多对话

## 最近完成

- 将管家与宿主待办统一收口至 `Needs you`（`src/sugent/decision-hub.ts`、`ui/screens/needs-you.js`），补齐前因后果、上下文红线、参谋建议、后果预览与持久化回执 5 要素卡片，并打通「💬 先聊聊」绑定对话与 `steward_fleet(action="decision_hub")` 闭环，精简 `Steward Hub` 与浮窗重复决策入口。
- 落地左侧栏 `Chat` 下多议题并行对话列表（`src/sugent/dialog-threads.ts`、`ui/screens/sidebar.js`、`ui/screens/chat.js`），支持新建/切换/重命名/删除、独立队列与待发箱草稿隔离、`ops-cmd-*` 过滤及共享唯一记忆图谱。
- 通过 `npm run typecheck`、`npm run test:sugent`（105 文件 457 用例）与 `npm run verify:sugent`（含第 49 节契约与 `docs:check`）。

## 在途

- [观察窗·2026-12-02] 备用机助理微信号 5–7 天移动流量日常养号静默期（关联 P3.6）

## 下一步

1. [我] 在线上 Web 控制台实测 Needs you 五要素参谋卡片、「先聊聊」绑定线程决策与左侧栏并行多对话体验
2. [我·2026-12-02] 养号满期当天拿备用手机扫一次二维码确认登录助理微信号（关联 P3.7）

## 卡点

- 无
