---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-07T10:03:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

微信小号防静默掉线已上线，推进连发拆包与记忆污染治理

## 最近完成

- **微信小号（Envoy）防静默掉线四层闭环合入上线（[`compose.wechat-envoy.yml`](deploy/gce-hub/compose.wechat-envoy.yml)、[`wechat-envoy-sidecar.ts`](src/sugent/wechat-envoy-sidecar.ts)、[`envoy-group-etiquette.ts`](src/sugent/envoy-group-etiquette.ts)、[`edge-tentacle-hub.ts`](src/sugent/edge-tentacle-hub.ts)）**：锁定 `agent-wechat-native:v4.0.0`、解析 `-13` / `logged_out` 事件与 `getStatus().connected`、新增有界免扫码自愈与 `v4.0.0` 二维码路由兼容，并打通 `/ops` 真实 `envoyConnected`、`DecisionHub` 登录卡、`local-mac` 桌面告警横幅与 `#/steward` 一键重登弹窗。
- **微信连发拆双包与 Takeout 记忆污染复盘**：定位 `wechat_envoy` 误读 `iLink` 零配额屏蔽快脑、`3s` 轮询与 `2s` 防抖错拍、`DecisionHub` 消歧卡动态 `nowFn()` 导致打招呼乱挂旧卡，以及 Google Takeout 误吞 `49,776` 条 YouTube/Search 历史并被日期正则误判数值互斥的根因。
- **Wave S1 全量落地与 S1.1 审查加固（[`silicon-partner-contracts.ts`](src/sugent/silicon-partner-contracts.ts)、[`steward-host-service.ts`](src/sugent/steward-host-service.ts)）**：完成快慢双脑、`/s/:token` 轻便签、`OpenLoopSupervisor` 督办与 4 维正交 SOTA 评测闭环。

## 在途

- [观察窗·14天] 结合 Bento 驾驶舱观测微信快慢双脑、`/s/:token` 轻便签与 Envoy 防静默掉线实盘指标。

## 下一步

1. [我] 审阅微信连发拆包与 Takeout 记忆污染复盘方案，确认执行代码修复与云端脏节点清理
2. [AI] 获批后修复 Envoy 防抖/旧消歧卡挂载/Takeout 导入过滤，并清理云端 49,776 条误导入节点

## 卡点

- 无
