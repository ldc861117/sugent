---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@local-mac
updated_at: "2026-12-03T19:49:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

收口单脑归核并推进Wave R3拆解

## 最近完成

- **Wave R2 真·一脑归核与架构债清零**：彻底退役 [`steward-llm-agent.ts`](archive/sugent-legacy/src/steward-llm-agent.ts) 归档入 `archive/sugent-legacy/`，并将 `weixin`/`wechat_envoy`/`feishu`/`web` 全渠道收口至单进程原生 `@deepseek-ai/dsh`（`OwnerChannelStewardRouter` 保留 `passThroughToUnifiedAgent: true` 仅拦截 0-Token 快捷指令，`BotRuntime` 与 `AgentManager` 共用 `upstream()` 及非 SSE `OpenAICompatClient`，并以 `!isGroup && isOwner` 严格隔离 `stewardContextBrief` 与 `ownerChatHooks`）；`src/sugent/*.ts` 收敛至 `89` 文件 / `76,759 LOC`。
- **SOTA 黑盒评测双架构债由红转绿**：运行 `npm run eval:sota -- --strict-target --write-report`（报告 [`2026-12-03-r2-unified-dsh-sota-eval-report.md`](research/2026-12-03-r2-unified-dsh-sota-eval-report.md)），`WECHAT_IMAGE_DROPPED_BY_INTERCEPT`（`S4`）与 `MAX_TOOL_ROUNDS_CAPPED_AT_4`（`S5`，经 `ELECTRON_RUN_AS_NODE=1` 真 DSH 跑满 6 轮 `steward_fleet`）全部转绿清零，`blocking_invariant` 保持 100% PASS，Tier B 二元校准 Judges `3/3` 达 `TPR=1.00 / TNR=1.00`。
- **全量回归与多维度门禁全绿**：净室 `rm -rf dist && npm run typecheck && npm run build`、`npm run test:sugent`（`102` 文件 `455` 用例全过）、`npm run eval:memory`、`npm run eval:p10` 与 `npm run verify:sugent` 全部通过，且均已本地锚点提交在分支 `refactor/core-consolidation`。

## 在途

- 无

## 下一步

1. [AI] 准备 Wave R3 拆解方案：按功能域拆解 `steward-host-service.ts`、合并冗余调度器并重构存储直连 `atlas.db`
2. [我] 审阅 Wave R1 / R2 提交锚点及 [`2026-12-03-r2-unified-dsh-sota-eval-report.md`](research/2026-12-03-r2-unified-dsh-sota-eval-report.md)，确认后下达推远或开启 Wave R3 指令

## 卡点

- 无
