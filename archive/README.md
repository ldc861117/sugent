# Sugent Legacy & Prototype Archive (`archive/`)

本目录用于在架构重整期间（Wave R1–R4）安全暂存已退出生产构建、未被运行时接线或已被新架构替代的历史模块与原型，**不参与 `tsconfig.json` / `tsconfig.build.json` 编译与 Electron 打包**。

## 1. `archive/sugent-legacy/`（Wave R1 归档）

- **已由 Wave P7 Antigravity 总导演模式替代的自建编码流水线**：
  - `src/vibe-coding-pipeline.ts`、`src/acp-coding-harness.ts`、`src/handoff-file-bridge.ts`、`src/git-checkpoint-and-pr-feed.ts`
  - 对应单测：`test/sugent-vibe-pipeline.unit.test.ts`、`test/sugent-acp-coding-harness.unit.test.ts`、`test/sugent-git-checkpoint-and-pr-feed.unit.test.ts`
- **未接线的概念模块 / 演示存根**：
  - `src/cowork-bridge.ts`、`src/weapon-packages.ts`、`src/cold-start-onboarding.ts`
  - 对应单测：`test/sugent-cowork-bridge.unit.test.ts`、`test/sugent-weapon-packages.unit.test.ts`、`test/sugent-cold-start-onboarding.unit.test.ts`
- **已被单进程原生 `@deepseek-ai/dsh` 统一接管并退役的平行引擎（Wave R2 归档）**：
  - `src/steward-llm-agent.ts`（原 5 轮 HTTP 工具死循环；全渠道主理人对话已统一并入单进程原生 DSH 与 `BotRuntime`，零额外子进程且完整透传微信多模态图片与无限轮工具执行）
  - 对应单测：`test/sugent-steward-llm-agent.unit.test.ts`

## 2. `archive/dsh-superagent-prototype/`

- 原 `packages/dsh-superagent/` 下从不参与宿主编译的源码、测试、提示词与构建配置。
- 原位 `packages/dsh-superagent/docs/`、`LICENSE` 与 `README.md` 保持保留，以确保 `ARCHITECTURE.md`、`docs/PHILOSOPHY.md` 与 `npm run docs:check` 文档链接不断链。

## 恢复方式

如需恢复任意归档模块，直接将其移回原路径并恢复 `src/sugent/index.ts` 与 `package.json` 中的导出/测试条目即可（全部完整记录亦留存于 Git 历史）。
