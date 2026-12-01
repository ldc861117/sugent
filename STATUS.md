---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-01T12:47:30+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

优化参谋决策图谱检索耗时并实现新建对话秒开

## 最近完成

- 修复 `GET /agent`、`GET /steward/dialogs`、`GET /steward/decisions` 因 20 条待办逐条触发 `StereoscopicAtlas` 全图摘要与 384 维向量遍历（269 MB 图谱下耗时 17s–27s 阻塞事件循环并拖垮前端点击）的性能瓶颈：新增 FTS5 亚毫秒快查 `searchOwnerLexicalPreview`、`mapActiveThreadsByDecision` 单次映射、`toAttentionItems()` 2s 轻量缓存与单次 `getDecisionById()` 精准补全。
- 前端升级 `createDialog()` 乐观秒开与 `pollSide` / `pollWorking` / `NeedsYouScreen` 单飞防堆积守卫，后端 `POST /steward/dialogs` 幂等支持前端预生成 `threadId`，点击 `+ New dialog` 零延迟即时切入新议题窗口。
- 在隔离 Worktree 内补齐 1500 节点规模压测与 ACL 隔离断言，准备合入并滚动更新 GCE 实盘验证。

## 在途

- [观察窗·2026-12-02] 备用机助理微信号 5–7 天移动流量日常养号静默期（关联 P3.6）

## 下一步

1. [我] 硬刷新线上 Web 控制台后点击 `Chat +` 与 `Needs you` 实测秒开与响应延迟
2. [我·2026-12-02] 养号满期当天拿备用手机扫一次二维码确认登录助理微信号（关联 P3.7）

## 卡点

- 无
