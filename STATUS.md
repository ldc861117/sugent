---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-02T09:40:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

完成助理微信号 GCE 边车实盘扫码绑定（P3.7），并收口 Avatar 与离座对讲闭环

## 最近完成

- 对齐 `thisnick/agent-wechat-native` 实盘 `/v1` 账户路由、QR 登录、严格 `{ threadId, text }` 发送载荷、`NativeMessage` 字段与主号 `/send` 零 Token 拦截（`wechat-envoy-sidecar.ts`、`concierge-channel-bridge.ts`、`compose.wechat-envoy.yml`）。
- 修复 Avatar 跨平台 JPEG/16-bit PNG 解码挂死与 `custom-openai` 路由盲等，打通 DSH `steward_fleet(action='avatar_studio')` 与 `StewardLlmAgent` 对话新建/导入/换装、`workspace/media` 交付、主助手设置双向同步及 `avatarStudioRev` 全表面实时刷新闭环（方案见 `docs/plans/2026-12-01-avatar-e2e-closure-and-image-decode.md`）。
- 完成 Wave P11 精选合入（PR #11）：下线 `manage_vibe_coding`、新增 macOS `ioreg` 离席检测与文本末尾提问识别、`Needs you` 完工待验收直批 `STATUS.md` + 入账 `[我]` 待办、关闭默认后台自动改码（`enableFleetAutoCoding=false`）、开启 `SUGENT_LAZY_DSH=1` 并保留 `1536m` 内存安全红线。

## 在途

- [AI] 提 PR 合入 Avatar 闭环与微信边车 `/v1` 补丁并在 GCE（`airtoken-micro`）拉起 `agent-wechat-native` 出码（关联 P3.6 / P3.7）

## 下一步

1. [我·2026-12-02] 拿备用手机扫描本次生成的助理微信号登录二维码确认登录（关联 P3.7）
2. [我] 在线上 Web 控制台或对话中实测一句话新建/导入 Avatar、`Chat +` 并行多对话、`Needs you` 完工验收签批及本机离席自动微信对讲闭环

## 卡点

- 无
