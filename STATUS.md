---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-02T13:15:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

双微信号前店后厂实盘验收与离座对讲/Avatar日常打磨

## 最近完成

- 完成 Wave P3（`P3.1`–`P3.7`）全量合龙：在 GCE（`airtoken-micro`）拉起 `agent-wechat-native`（`3.8.0`）无头边车并完成小号微信号（`account-16926281773176805037` / `wxid_t6jxn0m3hwdo22`）真机扫码绑定，`native_push` 在线、`dmPolicy=open`、`groupPolicy=allowlist`。
- 对齐 `thisnick/agent-wechat-native` 实盘 `/v1` 账户路由、QR 登录、严格 `{ threadId, text }` 发送载荷、`NativeMessage` 字段与主号 `/send` 零 Token 拦截（`wechat-envoy-sidecar.ts`、`concierge-channel-bridge.ts`、`compose.wechat-envoy.yml`）。
- 修复 Avatar 跨平台 JPEG/16-bit PNG 解码挂死与 `custom-openai` 路由盲等，打通 DSH `steward_fleet(action='avatar_studio')` 与 `StewardLlmAgent` 对话新建/导入/换装闭环并合入 `main`（PR #12）。

## 在途

- 无

## 下一步

1. [我] 用外部微信号或主号向小号发一条测试私聊（或拉入项目群添加群白名单），实测主号耳麦请示卡与 `/send` 代回闭环
2. [我] 在线上 Web 控制台或对话中实测一句话新建/导入 Avatar、`Needs you` 完工验收签批及本机离席自动微信对讲闭环

## 卡点

- 无
