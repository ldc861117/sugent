---
status_version: 1
project: sugent
review_state: pending_review
updated_by: agent@remote-devbox
updated_at: "2026-11-29T20:38:00+08:00"
confirmed_by: ""
confirmed_at: ""
---

## 阶段目标

Wave P9.1 含跨年原话合龙，待启 P9.2

## 最近完成

- 补齐 `Wave P9.1` 针对 11.7 万轮跨年 Takeout 原话层的 3 项关键死角并合龙：将 `steward-web-turns.jsonl` 以 `4 MB` 分块流式单事务幂等迁入 `atlas.db` 的 `transcript_turns` + `transcript_turns_fts` 双语倒排索引（彻底移除 `webTurnsCache` 常驻数组，释放 `200+ MB` Node 堆至 `0 MB`，原文件置 `.migrated.bak` `0o400` 留底 14 天）；在 [`chat-transcript-recall.ts`](./src/sugent/chat-transcript-recall.ts) 与 [`gemini-connected-mcp.ts`](./src/sugent/gemini-connected-mcp.ts) 解除关键词检索的 3 天默认窗与 365 天上限截断，并在 [`steward-llm-agent.ts`](./src/sugent/steward-llm-agent.ts) `recall_chat_history` 补入 `"gemini_app"` 渠道枚举；在 [`stereoscopic-atlas.ts`](./src/sugent/stereoscopic-atlas.ts) 落地幂等 `backfillNeverDecayNodes()` 自动回填早于 `P9.0c` 落盘的存量 `gemini:takeout:*` 节点 `decay_policy = 'never'`。
- 完成并合龙 `Wave P9.1` 微内核净减法收口与本地声明式领域包（`53d98da`，[`test/sugent-p9-1-microkernel-and-packs.unit.test.ts`](./test/sugent-p9-1-microkernel-and-packs.unit.test.ts) 与 `verify:sugent` 第 41 节全绿）：6 份活跃 JSON 单事务迁入 `atlas.db`、清零 17 处全量轮询与双写、增量 `atlas_sync_changelog` E2EE、零 I/O [`policy-and-preflight-kernel.ts`](./src/sugent/policy-and-preflight-kernel.ts)、防顺杆爬 `Promotable` 状态机、园丁受控睡眠提炼与 4 个 `<= 8KB` 本地声明式领域包。
- 完成并合龙 `Wave P9.0` 安全止血、云端直发续跑焊死与 `atlas.db` 衰减/内存急诊（`2d9c3ef`）。

## 在途

- [观察窗·2026-12-02] 备用机助理微信号 5–7 天移动流量日常养号静默期（关联 P3.6）

## 下一步

1. [我] 待 Watchtower 自动滚更 `sugent-gce-hub` 后，确认 GCE 存量 11.7 万轮 `steward-web-turns.jsonl` 已无感迁入 `atlas.db` FTS5 且存量 `gemini:takeout:*` 已自动回填 `decay_policy = 'never'`
2. [AI] 启动 `Wave P9.2`（在 `StewardLlmAgent` 挂载安全信封包裹的 `search_web_brief`，落地单槽 BDI `autonomous-initiative-loop.ts` `S/M/L` 三速内生自驱与 7 天 TTL 轻探引子制，以及遇阻/分叉 3 行微信单选卡闭环）
3. [我·2026-12-02] 养号满期当天拿备用手机扫一次二维码确认登录助理微信号（关联 P3.7，外事撤回窗已由 `steward_pending_gates` SQLite 守护）
4. [AI] 推进 `Wave P9.3`（升级 `eval:memory` 四大真实性盲区：Suite E 10 条对抗提示真实入模、Suite C/L2 Track 1 LLM、Suite F 真 `>= 384d` 向量 `2,000` 节点压测与 `#/steward` 只读 `EffectiveProactiveShare` 遥测验收）

## 卡点

- 无
