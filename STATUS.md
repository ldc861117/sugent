---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-03T07:22:58+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

核心架构归核重整与SOTA黑盒评测立尺

## 最近完成

- **Wave R1 生产瘦身与遗产归档**：保留微信小号自主接待与平行定调改动，将 4 套评测套件剥离出 `src/sugent/` 迁入 `evals/suites/`，并将 7 个已被取代模块及未用 `packages/dsh-superagent` 源码归档至 `archive/`（`src/sugent/*.ts` 由 `101` 文件 / `90,503 LOC` 降至 `90` 文件 / `78,350 LOC`）。
- **SOTA 黑盒评测框架与基线立尺**：落地架构无关的 `evals/`（Tier A 阻塞安全不变量 vs 架构债双轨代码评估器 + Tier B 零泄漏 `train/dev/test` 二元校准 Judge 与 Rogan-Gladen 95% CI + Tier C 脱敏 Error Discovery 评审台），产出 `research/2026-12-02-r1-sota-eval-baseline.md`；客观锁定 `WECHAT_IMAGE_DROPPED_BY_INTERCEPT` 与 `MAX_TOOL_ROUNDS_CAPPED_AT_4` 为 Wave R2 待消架构债红灯。
- **全量净室门禁绿灯**：`rm -rf dist && npm run typecheck && npm run build`、`npm run test:sugent`（`103` 文件 `458` 用例）、`npm run eval:sota`、`npm run eval:memory`、`npm run eval:p10` 与 `npm run verify:sugent` 全部通过。

## 在途

- 无

## 下一步

1. [AI] 启动 Wave R2：退役 `StewardLlmAgent`，将微信/飞书/Web 主理人对话统一接入单进程原生 `@deepseek-ai/dsh`，重跑 `npm run eval:sota -- --strict-target` 消除丢图与 4 轮工具截断红灯
2. [我] 审阅 Wave R1 SOTA 评测基线记分牌并确认启动 Wave R2（可顺带运行 `npm run eval:discover` 体验交互式 Trace 边注评审台）

## 卡点

- 无
