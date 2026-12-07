---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-07T12:48:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

产品化重置：冻结新模块30天，去个人耦合与评测真实化

## 最近完成

- **Sugent 全景盘点与产品化重置规划（[`2026-12-07-sugent-holistic-review.md`](research/2026-12-07-sugent-holistic-review.md)、[`2026-12-07-productization-reset-and-research-agenda.md`](docs/plans/2026-12-07-productization-reset-and-research-agenda.md)）**：完成代码体量/接线/评测真实性/个人耦合系统审计，定标一人公司“IM 承诺与事项推进”定位与双号一键部署路线，设立 30 天新模块冻结规则并排定 R-A~R-F 补充研究议程。
- **Wave S1 全量落地与微信小号（Envoy）防静默掉线合入上线（[`wechat-envoy-sidecar.ts`](src/sugent/wechat-envoy-sidecar.ts)、[`envoy-group-etiquette.ts`](src/sugent/envoy-group-etiquette.ts)）**：完成快慢双脑、`/s/:token` 轻便签、`OpenLoopSupervisor`、锁定 `agent-wechat-native:v4.0.0` 及四通道掉线提醒与重登弹窗。
- **DSH 原生历史记忆三层闭环与微信连发/消歧卡修复（[`memory-and-duo-domain.ts`](src/sugent/host/memory-and-duo-domain.ts)、[`gemini-takeout-importer.ts`](src/sugent/gemini-takeout-importer.ts)、[`envoy-and-studio-domain.ts`](src/sugent/host/envoy-and-studio-domain.ts)）**：零新模块复用 DSH `MemoryStore`/`REVIEW_SYSTEM` 与冷足迹 `EnvironmentSourceStore`，移除 4 字前缀伪聚合与 `YYYYMMDD` 假互斥，修复 Envoy 误读离线 `iLink` 配额、`3.8s` 防抖与 `DecisionHub` 旧消歧卡污染。

## 在途

- [观察窗·14天] S1 与 Envoy 实盘指标
- [AI] 本轮历史记忆与 Envoy 修复已全量本地验证通过，正推进合入 `main` 与 GCE `atlas.db` 脏节点清理及实盘画像消化

## 下一步

1. [我] 拍板研究顺序、AGENTS §3.1 与 fork 倾向
2. [AI] 按拍板启动 R-A / R-B / R-F

## 卡点

- 无
