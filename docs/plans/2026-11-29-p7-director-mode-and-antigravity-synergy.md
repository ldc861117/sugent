# Wave P7 实施方案：总导演研发闭环与 Antigravity 原生编排协同（P7.1–P7.4）

**Goal:** 在保证交付质量第一的前提下，建立「主理人总导演 ↔ Sugent 驻场甲方幕僚长 ↔ Antigravity 原生强编排（`Plan` / `Teamwork` / `Swarm` / `Remote Cloud Sandbox`）× `agy-fleet-config` 工单监理」四段式协同闭环，让主理人脱离桌面窗口即可完成派活、跨仓联调、中途代拍/传话、分级上线与行程预判云端施工。

---

## Pre-Plan Commercial Reflection Gate（AGENTS.md §3.3 强制商业策略自省四问）

| 自省维度 | 核验结论 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | **核心商业付费壁垒（全天候碳硅幕僚总控 + 移动审稿与行程预判云端接力）**。单机任务派发与透明协议归属开源基座；而“结合主理人行程预判合盖直接切 Antigravity Remote 云端沙盒 + 凭认知消化经验替主理人过滤琐碎工程分叉 + 核心/公开变更分级守门”放大跨端连续性与防事故确定性。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 100% 走官方 `agy` / `agentapi` CLI、Git 原生命令与已授权边缘通道，零非官方逆向接口、零硬编码密钥；严禁 `--dangerously-skip-permissions`；跨端摘要继续受 `ProjectPrivacyRegistry` Tier `0/1/2` 脱敏保护。 |
| **3. 离线退路（Sovereignty Fallback）** | `mode: "none"` 免登录单机模式下，本机 Sugent 进程与本机项目目录、Antigravity 状态库及本地编码智能体 100% 闭环直连，不依赖云端中枢即可独立派单、看稿与收尾核验。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 严格遵循“Sugent 做轻量驻场甲方幕僚，重度规划与多智能体施工借力 Antigravity 原生 `Plan` / `Teamwork` / `Swarm` / `--remote-agent`”，不占用 GCE 实盘机器内存做重编译，保持零额外常驻容器负担。 |

---

## 一、三方角色边界（消灭双头指挥）

```
主理人（总导演）
  ↕ 微信 / Sugent Web：定目标、拍大方向分叉、对核心/公开上线点头
Sugent（驻场甲方代表 / 幕僚长）
  ↕ 选派活模式 + 喂验收标准与红线 + 经验筛分叉 + 收尾逐仓点验 + 行程预判路由
Antigravity 原生模式 × agy-fleet-config（总工程师 + 施工兵团 + 工地监理）
```

1. **P7.1 四档委托模式路由（`planAntigravityDelegation`）**：
   - `fast_fix`（`--mode accept-edits`）：单仓明确小改、修样式/文案/单点缺陷。
   - `native_plan`（`--mode plan`）：单仓复杂开发或重构，要求先出 `implementation_plan.md` 待批，获批后再并行施工。
   - `multi_repo_joint`（`--add-dir` 多仓联合挂载）：涉事 `>= 2` 仓紧耦合联调，**严禁外层盲拆**，同屏读取两边源码对齐契约后分派子工蜂施工。
   - `tasks_queue_teamwork`：多阶段战役或含 `[我]` 现实待办的混合需求，拆出真人待办入账，AI 项生成 `TASKS.md`（`[PN.M] #slug + AC:`）并交由原生工蜂队列推进。

## 二、P7.2 多仓双向挂靠与防漏收尾

1. **同桌施工、分户记账**：`scanLocalProjectsForEdge` 扫描会话全部 `workspaceUris`（剔除 `/worktrees/` 与 `/subagents/`），将联合会话双向挂靠至每个涉事单仓的 `runningSessions`（附 `jointRepoPeers`）与 `inflight`，**严禁生造拼盘项目卡**。
2. **开工前冲突巡检（`inspectMultiRepoPreflight`）**：逐仓排查其他在途会话、`behindCount > 0` 与未合入远端分支。
3. **完工防漏点验（`auditMultiRepoCloseout`）**：逐仓校验测试门禁、未提交改动（`dirtyCount > 0`）与 `STATUS.md` 同步；任一关联仓漏提交或未过门禁即返回 `bounce_back_to_fix` 打回补齐。

## 三、P7.3 中途「举手传话 + 经验动态代拍」与完工分级上线

1. **中途停顿感知**：`antigravity-artifacts.ts` 解析 `transcript.jsonl` 最新未回复的 `ask_question`（含问题与选项）及未获批的 `implementation_plan.md`、脑目录截图预览路径。
2. **经验动态代拍（`evaluateMidFlightPause` + `EpistemicDigestionLoop`）**：
   - 凡触及被纠偏收紧主题（`tightenedTopics`）、`contradictions > 0`、公开展示/核心安全/资金/破坏性操作，或无已结晶先例（`crystallized`）的分叉，一律生成三行大白话卡 `ask_owner` 推至主理人。
   - 命中已结晶工程先例或硬准则的纯工程细节，自动代拍续跑（`auto_proxy_resume`），并将决策轨迹记录至 `proxyDecisionTrailByConv` 于完工卡底部留痕；一旦主理人回复纠偏（`recordOwnerProxyCorrection`），立即证伪并永久收紧回 `ask_owner`。
3. **完工两级上线门禁（`evaluateCompletionReleaseGate`）**：
   - 常规内部维护（全绿且不碰核心/公开面）：`auto_ship_and_brief`；
   - 公开门面（官网/双人站/`ui/` 页面）或核心底座（实盘/管家内核/全局钩子）：`hold_for_owner_signoff`，停在推送前等待主理人拍板。

## 四、P7.4 行程预判与 Antigravity Remote 云端沙盒无缝接力

1. **严格隔离 GCE 实盘主机**：云端施工统一调度 **Antigravity Remote Cloud Sandbox**（`agy --remote-agent --project <repo>`），零占用 GCE 内存。
2. **提前预判 + 断连兜底（`decideExecutionEnvironment`）**：
   - 在桌前且无外出前兆 → `local_antigravity`；
   - 检测到即将外出/合盖语义、35 分钟内到期日程待办或双人护窗 → 提前切入 `antigravity_remote_sandbox`；
   - 本机已离线但目标仓最后脉冲存在未提交/未推送改动 → `defer_dirty_local_protection` 保护现场防冲突；纯本地未挂载仓 → `defer_until_local_online`。

## 五、P7.5 自发会话伴随感知、静默入账与「仅需决策时沟通」

1. **全量最近会话随脉冲同步**：`antigravity-artifacts.ts` 暴露 `inspectSessionPauseAndSummary`，`scanLocalProjectsForEdge` 为每个 Tier 2 项目附带最近 5 条活跃/48h 内交互式会话（含 `runState`、`viewedInWindow`、`taskProgressText`、`latestSummarySnippet` 与 `pendingQuestion`），并在 DSH `steward_fleet(overview)` 暴露 `recentSessions`。
2. **仅需决策时才通信（零打扰铁律）**：
   - `idle_completed`（正常跑完）与 `running`：**绝不弹微信打扰**，由 `processAmbientProjectSessions` 静默沉淀至项目认知图谱（`ingestDomainWorkNode`）；
   - `paused_needs_decision` / `error_blocked`：若主理人已在 Antigravity 桌面看过了（`viewedInWindow === true`）或停顿不足 60 秒（`unviewedGraceMs`），暂不打扰；仅当离席未读超过 60 秒（或远端沙盒直报 `POST /amb/api/steward/edge/session-stop`）且经验池无法代拍时，推送 3 行大白话请示卡，主理人在微信直接回 `1/2/3` 或 `/pse ...` 即刻拍回原会话续跑。
