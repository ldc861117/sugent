# Sugent 演进蓝图 (Product & Architecture Roadmap v2.1)

> **定位锚点（2026-11 批判校准版）**：Sugent (`ldc861117/sugent`) 不与 T3 Code (`pingdotgg/t3code`)、Paseo (`getpaseo/paseo`)、Paradev (`ParadevAI/Paradev`) 在「L2 纯代码仓多 CLI 并发面板」红海同维内卷，而是守住正上方的 **「L3 个人主权幕僚 OS × 端-边治理总线」** 生态位——向上承接微信、飞书与桌面的全天候碎片意图，中间靠五维生命账本、显著性仲裁与防社死护栏消解“多 Agent 看护税”，向下按需调遣自适应模型网关、原生桌面 GUI（CUA `trycua/cua`）与 ACP (`agentclientprotocol/agent-client-protocol`) 编码特种兵团，向外通过 `1 × Cowork Hub (:28080) + N × Sugent Edge` 联邦切入小微团队与工业现场交付。完整竞品对标与自我批判审计见 [`research/2026-11-23-t3code-landscape-and-sugent-critical-review.md`](../research/2026-11-23-t3code-landscape-and-sugent-critical-review.md)。

---

## 0. 路线图迭代「商业策略自省四问」（AGENTS.md 强制门禁）

遵循 [`AGENTS.md`](../AGENTS.md) 第 3.3 节铁律，本轮路线图收敛与升级前逐项核验如下：

| 自省维度 | 核心拷问 | 本版路线图的收敛与守线决策 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 哪些属开源引流基座，哪些构成商业溢价？对比 T3 Code 与大厂办公套件优势在哪？ | **开源引流基座**：本地唯一幕僚内核、BYOK 自适应路由、五维生命账本、ACP 多 CLI 协同、隐藏 Git 快照与安全信封 100% 开源透明。**商业付费增值**：`Sugent Auth Broker` 驱动的外出手机 E2EE 离线摘要舱与秒级「批奏折」中继、跨设备加密记忆/SIM 漫游，以及 `Cowork Hub + Sugent Edge` 垂直行业武器包（工业 FDE 诊断、合同报价防漏）。相比 T3 Code 仅服务程序员盯终端，Sugent 交付跨模型不失忆的业务防错资产与非代码桌面/现实事务闭环。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否顺利通过 macOS 公证、Windows 签名与企业审计？有无平台封号隐患？ | 严守只读签名外壳（[`hot-bundle-slots.ts`](../src/sugent/hot-bundle-slots.ts) 外置 Ed25519 签名热更槽不改 `app.asar` 一字节）；CUA 屏幕录制与辅助功能改为**首次触发按需懒授权**以消除安装恐慌；主力个人微信严守官方 `Tencent/openclaw-weixin` iLink 边界（零封号风险）；对外独立助理微信号统一通过**外置 HTTP 边车协议（`127.0.0.1` Loopback Sidecar，默认静默关闭）**隔离承载，绝不在 Sugent 核心开源仓或商业发行安装包中内置非官方协议二进制与内存注入代码。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后，核心闭环是否依然完整自洽？ | 在 `mode: "none"` 免登录离线主权模式下，本地 BYOK / Ollama 对话、CLIProxyAPI 模型池缓存、五维账本、安全信封、Worktree 隐藏快照、客观门禁验证与 L0–L3 热重载 100% 单机闭环运行，零遥测、零云端强依赖。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否符合“无状态边缘服务 + 端侧重逻辑”，防止单人维护半径过载？ | **先做减法再推进**：冻结横向新概念扩张，优先合龙既有核心模块与 [`src/app.ts`](../src/app.ts) 主循环，隐藏上游遗留多 Bot / Modelflare 冗余包袱，通过标准 ACP 协议与轻量边车 HTTP 协议复用外部成熟组件，云端仅保留常驻主脑与受限容器边车。 |

---

## 一、已落地核心基座盘点（截至 `v0.1.15` 已验证资产）

Sugent 按「外环私人幕僚（[`docs/PHILOSOPHY.md`](./PHILOSOPHY.md)）× 内环确定性自治底座（[`ARCHITECTURE.md`](../ARCHITECTURE.md)）」演进，在技术源头上融合了 `modelflare-ai/AnyModelBot`、`deepseek-ai/dsh-superagent-prototype` 与 `KKKKhazix/agent-autoloop`。目前已在 [`src/sugent/`](../src/sugent) 落地并通过 `npm run verify:sugent` 契约门禁的六大基座如下：

| 架构域 | 状态 | 已落地核心模块 | 已验证工程能力 |
| :--- | :---: | :--- | :--- |
| **算力解耦与经验自适应路由** | ✅ | [`gateway.ts`](../src/sugent/gateway.ts)、[`provider-registry.ts`](../src/sugent/provider-registry.ts)、[`model-pool-sync.ts`](../src/sugent/model-pool-sync.ts)、[`adaptive-router.ts`](../src/sugent/adaptive-router.ts)、[`routing-experience-store.ts`](../src/sugent/routing-experience-store.ts) | BYOK / CLIProxyAPI `/v1/models` 全量自动同步、非对话模型过滤、429 指数熔断平级秒切、6 类任务原型贝叶斯时间衰减选模、Gemini 4 `thought_signature` 回合粘性锁定（[`2026-11-23 路由方案`](./plans/2026-11-23-adaptive-model-routing-and-cliproxyapi-sync.md)） |
| **五维生命账本与防社死双轨交互** | ✅ | [`stewardship-ledger.ts`](../src/sugent/stewardship-ledger.ts)、[`universal-dropzone.ts`](../src/sugent/universal-dropzone.ts)、[`concierge-guardrails.ts`](../src/sugent/concierge-guardrails.ts)、[`concierge-channel-bridge.ts`](../src/sugent/concierge-channel-bridge.ts) | 关系（`L0–L3` 信任阶梯）· 目标（并发上限 3 条）· 价值（含证伪墓碑）· 事项 · 资源五维活账；四档投递分流与无 API 琐事 `HumanPrepBundle`；群聊禁言与高危外发挂起护栏（[`2026-11-20 幕僚规划`](./plans/2026-11-20-jarvis-personal-os-and-antigravity-bridge.md)、[`P1 方案`](./plans/2026-11-12-p1-opc-wechat-concierge.md)） |
| **注意力漏斗、安全信封与因果溯源** | ✅ | [`kernel.ts`](../src/sugent/kernel.ts)、[`salience-gate.ts`](../src/sugent/salience-gate.ts)、[`executive-arbiter.ts`](../src/sugent/executive-arbiter.ts)、[`security-envelope.ts`](../src/sugent/security-envelope.ts)、[`receipt-protocol.ts`](../src/sugent/receipt-protocol.ts)、[`causal-ledger.ts`](../src/sugent/causal-ledger.ts) | 0 Token 探针 + 四维显著性打分、美元余量与工具 EMA 可靠度仲裁（`POLICY` 拦截不误扣健康分）、只读资料文件防注入、挂起零驻留进程、8 跳级联熔断与 `sugent why` 因果链反查 |
| **双环演进记忆与离线园丁** | ✅ | [`knowledge-graph.ts`](../src/sugent/knowledge-graph.ts)、[`self-improvement-memory.ts`](../src/sugent/self-improvement-memory.ts)、[`memory-gardener.ts`](../src/sugent/memory-gardener.ts)、[`proactive-cadence.ts`](../src/sugent/proactive-cadence.ts) | 统一图谱时效排他边（`exclusive: true`）、跨 BYOK 换模可移植性分级与单点外科隔离回滚（`SugentSIMStore`）、心流边界队列与三档成本封顶离线园丁（[`2026-11-21 演化方案`](./plans/2026-11-21-autonomous-evolution-and-sim-architecture.md)） |
| **Vibe Coding 闭环与 L0–L3 极速热更** | ✅ | [`repo-binding.ts`](../src/sugent/repo-binding.ts)、[`handoff-file-bridge.ts`](../src/sugent/handoff-file-bridge.ts)、[`vibe-coding-pipeline.ts`](../src/sugent/vibe-coding-pipeline.ts)、[`antigravity-bridge.ts`](../src/sugent/antigravity-bridge.ts)、[`hot-core-supervisor.ts`](../src/sugent/hot-core-supervisor.ts)、[`hot-bundle-slots.ts`](../src/sugent/hot-bundle-slots.ts) | Antigravity 三表面只读观测与双向派单、隔离 Worktree + `.sugent-handoff/` 信箱 + `IndependentGateRunner` 客观门禁、薄壳 1–3s Core 热切与 Ed25519 签名 A/B 槽秒级回滚（[`Vibe 方案`](./plans/2026-11-21-vibe-coding-pipeline-and-file-handoff.md)、[`热更方案`](./plans/2026-11-23-hot-start-and-layered-hot-update.md)） |
| **身份聚合、E2EE 同步与团队联邦桥** | ✅ | [`auth-provider.ts`](../src/sugent/auth-provider.ts)、[`e2ee-sync.ts`](../src/sugent/e2ee-sync.ts)、[`byok-diagnostics.ts`](../src/sugent/byok-diagnostics.ts)、[`cowork-bridge.ts`](../src/sugent/cowork-bridge.ts) | `Sugent Auth Broker` OIDC+PKCE 契约（[`P0 方案`](./plans/2026-11-12-p0-sugent-auth-broker.md)）、端侧 AES-256-GCM 记忆/图谱加密同步（[`P2 方案`](./plans/2026-11-12-p2-byok-diagnostics-and-e2ee-sync.md)）、远程 `business-level-cowork` 本体热插拔与移动 HITL 审批桥 |

---

## 二、五大核心演进战役（收敛堵点 · 削平门槛 · 商业打样 · 前店后厂 · 硅基心智）

针对实盘代码批判审计（[`2026-11-23 批判报告`](../research/2026-11-23-t3code-landscape-and-sugent-critical-review.md)）及记忆全景与硅基个体审计（[`2026-11-28 记忆全景审计`](../research/2026-11-28-memory-panorama-and-silicon-individuality-audit.md)）识别出的工程堵点与架构演进诉求，严格按 **Wave P0 → Wave P1 → Wave P2 → Wave P3 → Wave P4** 顺序收敛推进：

### Wave P0（第 1–2 周）：内核止血、双脑归一与主循环合龙（零新概念）

**战役目标**：消除 `BotRuntime/DSH` 与 `StewardLlmAgent` 双大脑平行宇宙，把已单测通过的安全与伴行原语 100% 接通进 [`src/app.ts`](../src/app.ts) 真实守护循环，清理破坏“One Jarvis”心智的历史冗余入口。逐任务 TDD 拆解与验收矩阵见 [`docs/plans/2026-11-23-p0-runtime-unification-and-loop-closure.md`](./plans/2026-11-23-p0-runtime-unification-and-loop-closure.md)。

- [x] **P0.1 唯一幕僚大脑跨渠道合龙（消除 Dual-Runtime 撕裂）**
  - 打通微信（`WeixinChannel`）、飞书（`FeishuChannel`）已认证 `owner` 私聊会话直连 [`steward-host-service.ts`](../src/sugent/steward-host-service.ts) 与 [`steward-llm-agent.ts`](../src/sugent/steward-llm-agent.ts)，使手机端对话原生享有五维账本召回、[`adaptive-router.ts`](../src/sugent/adaptive-router.ts) 6 类任务选模、“换更强模型重试”与 Vibe Coding 派单。
  - 明确前后台分工：`StewardLlmAgent` 担任唯一前台参谋与调度中枢；涉及本地终端、大文件编辑、CUA 桌面操控或代码仓修改时，统一作为受控子任务下发至 DSH 工作区或隔离 Worktree 执行，彻底终结“桌面管家与微信 Bot 记忆不通、工具割裂”的体验断层。
- [x] **P0.2 宿主安全信封、主动伴行脉搏与因果账本全量接线**
  - 在 [`src/app.ts`](../src/app.ts) 中使用 [`security-envelope.ts`](../src/sugent/security-envelope.ts) 的 `createEnvelopedRuleEventSink` 正式包裹 `RuleEvents`，杜绝外部规则事件原始 JSON 裸拼入提示词。
  - 在 `App.start()` 中挂载受免打扰与零 Token 探针约束的轻量节律定时器（并在 `App.stop()` 干净销毁），自动驱动早间对齐简报（`drainMorning`）、心流边界队列投递与周度 [`memory-gardener.ts`](../src/sugent/memory-gardener.ts) 巡检。
  - 统一 [`causal-ledger.ts`](../src/sugent/causal-ledger.ts) 存储路径，补齐 [`vibe-coding-pipeline.ts`](../src/sugent/vibe-coding-pipeline.ts) 各阶段事实写入，确保 `npm run sugent:why` 可一键反查任意编码与规则任务全链路。
- [x] **P0.3 历史包袱收敛与技能结晶防污染门禁**
  - 默认收起 UI 中上游遗留的 `Modelflare` 充值线路与“新建多头像 Bot”入口，前台彻底聚焦单一私人幕僚体验；清理闲置静态依赖以降低双上游合并摩擦。
  - 收紧技能结晶门禁：将 [`knowledge-graph.ts`](../src/sugent/knowledge-graph.ts) 满 3 次自动激活 `SKILL.md` 改为先进入 `DreamSandbox` 候选池，经主人单卡确认或客观门禁复核后才挂载进系统提示词，并限制单实例激活技能上限以保护 Prompt Cache 命中率。

**Wave P0 验收门禁（DoD）**：微信/飞书主理人私聊与桌面贾维斯共享同一五维账本与自适应路由决策；`RuleEvents` 100% 经安全信封落盘；`npm run typecheck`、`npm run test:sugent` 与 `npm run verify:sugent` 全绿。

---

### Wave P1（第 3–4 周）：3 分钟零填表冷启动、ACP 异构编码军团与工程防呆

**战役目标**：把新用户首次惊艳时间（Time-to-First-Aha）压缩至 3 分钟以内，同时精准吸收 T3 Code、Paseo、Paradev 与 Pane 已验证的高 ROI 工程机制。

- [x] **P1.1 首日「零填表 3 分钟惊艳」冷启动重塑（破解空心账本劝退）**
  - 首次打开绝不弹出五维账本、信任阶梯或四角色模型配置表单：自动探测本机可用网关/CLI，仅引导用户完成 1 个极简动作——**“拖入 1 个常用项目/合同文件夹，或转发 1 段待办消息”**。
  - 60 秒内自动生成首张本地档案索引卡、提炼首条 `CommitmentItem` 待办承诺，并联动升级版 `sugent try` 演示一次“后台执行 → 挂起零消耗推拍板卡 → 点选完成”的完整闭环，让五维账本在日常使用中无感自生长。
- [x] **P1.2 基于 ACP 标准协议的统一外部智能体适配器（补齐 `CodingHarnessRegistry`）**
  - 放弃为各家 CLI 单独维护脆弱终端解析器的旧方案，新增 `src/sugent/acp-coding-harness.ts` 实现标准 ACP 客户端与参数数组安全调用，注册进 [`repo-binding.ts`](../src/sugent/repo-binding.ts) 的 `CodingHarnessRegistry`。
  - 一次性免改造接入本机 Claude Code、Codex、OpenCode 与 Pi，在 [`vibe-coding-pipeline.ts`](../src/sugent/vibe-coding-pipeline.ts) 中跑通“A 智能体编码 + `IndependentGateRunner` 客观门禁 + B 智能体交叉 Review”，并将预算拆分为**「API 精确美元账本 + 订阅制频次/冷却配额账本」**双轨计量。
- [x] **P1.3 Worktree 隐藏 Git Refs 快照、零膨胀克隆与 PR 行级评论回灌**
  - **隐藏状态快照（借鉴 T3 Code）**：在 Vibe Coding 每轮阶段切换与验证前后，通过 `git write-tree` 与 `git update-ref refs/sugent/checkpoints/<pipelineId>/<round>` 静默打快照——零污染业务分支 `git log`，支持在微信拍板卡与桌面端一键秒退任意轮次，并与 [`self-improvement-memory.ts`](../src/sugent/self-improvement-memory.ts) 的 `attemptId` 绑定。
  - **多 Worktree 磁盘与端口隔离**：初始化隔离 Worktree 时优先采用 macOS APFS `cp -c`（写时复制）或 `pnpm` 硬链接秒级复用 `node_modules`，并自动注入随机空闲端口与独立临时目录环境变量，根治并发脏写与磁盘暴涨。
  - **PR / CI 审查回灌与轻量元素点选（借鉴 Paradev）**：结合 [`delivery.ts`](../src/sugent/delivery.ts) 与 [`handoff-file-bridge.ts`](../src/sugent/handoff-file-bridge.ts)，将 GitHub PR 的 CI 失败日志与 Diff 行级评论经安全信封隔离后自动生成增量补丁投递进 `.sugent-handoff/inbox/`；在桌面本地 Web 预览窗提供轻量 DOM 点选拾取器，一键附带选择器与截图派单改 UI。
- [x] **P1.4 系统权限按需懒加载与 Windows / WSL2 跨文件系统加固（借鉴 Pane）**
  - **系统权限懒授权**：安装包首次启动绝不触发 macOS「屏幕录制 / 辅助功能」系统弹窗，仅在用户首次下达 CUA 桌面操控指令时按需引导授权，降低非技术主理人安装流失率。
  - **Windows + WSL2 专项稳健性**：针对国内政企与工业现场常见的 Windows 宿主机 + WSL2 混合环境，专项验证并修复 `GitWorktreeManager`、`anymodel.lock` 与 [`scripts/safe-relaunch.mjs`](../scripts/safe-relaunch.mjs) 的跨文件系统路径与进程回收逻辑。

---

### Wave P2（第 5–8 周）：合盖离线韧性、微信合规交互流与标杆行业武器包变现

**战役目标**：正面攻克“笔记本合盖断连”与“微信 iLink 协议边界”两大物理堵点，并以 1–2 个高确定性垂直武器包跑通真实商业回款。

- [x] **P2.1 破解「笔记本合盖休眠 vs. 随身微信幕僚」物理悖论**
  - **端侧常驻分级**：在 Electron 托盘提供一键「幕僚值守防休眠（`powerSaveBlocker`）」开关（[`offline-digest-and-power-guard.ts`](../src/sugent/offline-digest-and-power-guard.ts)，含 8 小时电池防榨干硬上限与零句柄泄漏切换），并配套 Mac mini / NAS / GCE 轻量常驻中枢部署套件（[`deploy/gce-hub/`](../deploy/gce-hub)）。
  - **云端 E2EE 离线只读摘要舱与待办暂存队列**：依托无状态 `Sugent Auth Broker` 与 [`e2ee-sync.ts`](../src/sugent/e2ee-sync.ts)，宿主机在线时同步端侧零知识加密的轻量五维账本只读快照（自动剥离本地绝对路径与敏感元数据）；当笔记本合盖离线时，主理人在外出手机端依然能**秒查加密档案摘要、接收临期提醒并将新交办事项压入加密队列**，宿主机开盖瞬间按 Lamport 时钟事务性排空续跑（`0o600` 幂等防重放）。
- [x] **P2.2 微信 iLink 配额自适应保护与「3 秒转发参谋」合规工作流**
  - **严守合规边界**：明确不读取个人微信原生聊天窗口（[`weixin-quota-and-briefing.ts`](../src/sugent/weixin-quota-and-briefing.ts) `COMPLIANCE_MODE = "forwarded_or_screenshot_only"`）；针对客户沟通场景，跑通**「微信合并转发聊天记录 / 聊天截图发给 Sugent → 安全信封物理隔离 → 毫秒级召回客户历史底价与禁忌雷区 → 返回刚性守线 + 范围置换双版本可复制话术」**高频动作。
  - **主动配额水位管理**：实时监测 `WeixinChannel` 主动消息剩余配额（`WeixinAdaptiveQuotaGuard`），低水位（`<= 3`）时自动将多条非紧急通知折叠为单张汇总卡，紧急告警直通附临界提示，配额耗尽或会话过期时平滑降级至飞书备用通道告警。
- [x] **P2.3 打造首个高客单价「端-边联邦标杆武器包（Weapon Package）」**
  - 聚焦高付费意愿、强结果导向的真实场景，基于 [`cowork-bridge.ts`](../src/sugent/cowork-bridge.ts)（`1 × Cowork Hub :28080 + N × Sugent Edge`）在 [`weapon-packages.ts`](../src/sugent/weapon-packages.ts) 完整交付两大标杆武器包与实盘商业证明账本（详细实施方案见 [`2026-11-25 Wave P2 方案`](./plans/2026-11-25-p2-offline-resilience-weixin-briefing-and-weapon-pack.md)）：
    1. **工业现场 FDE 异常诊断与精益数智交付包（`industrial-fde-diagnostics`）**：端侧安全信封密封 MES/ERP 导表批次 + 确定性停机帕累托、SLA 超期与重复热点工位校验 + `CoworkPendingDraftPayload` 待审本体三元组与手机 Staging 审批卡。
    2. **一人公司 / 外贸工作室合同与报价防漏审校包（`opc-contract-quote-guard`）**：对照本地私密历史报价子图与证伪墓碑核验底价、账期及否定式保护条款消歧，生成红线差异卡推送主理人拍板。
  - 配套 `WeaponSoakTelemetryLedger` 持久化追踪连续 14 天常驻实盘压测指标（活跃天数、节省看护工时、模型路由省钱比例、拦截红线数与零越权一票否决门禁）。

---

### Wave P3（第 9–10 周 · 当前活跃阶段）：云端唯一主脑 × 双微信号「前店后厂」社交幕僚网络

**战役目标**：完成从“单机客户端”向**「云端常驻唯一大脑 + 多端零折损触手 + 双微信号前店后厂社交代理」**的架构跃迁——主理人私人微信经官方 `iLink` 零风险担任后台指挥室与耳麦，独立手机号绑定的助理微信号经外置 Rust 原生 `agent-wechat`（`wx serve`）边车担任前台接待与项目群纪要员，实现对外沟通、群聊纪要、公域访客与跨节点研发派单的全闭环协同。详细实施方案见 [`docs/plans/2026-11-26-p3-dual-wechat-concierge-and-envoy-network.md`](./plans/2026-11-26-p3-dual-wechat-concierge-and-envoy-network.md)。

- [x] **P3.1 云端唯一主脑、跨天全渠道记忆召回与多节点边缘触手舰队合龙**
  - 落地 [`edge-tentacle-hub.ts`](../src/sugent/edge-tentacle-hub.ts)、[`chat-transcript-recall.ts`](../src/sugent/chat-transcript-recall.ts) 与 `sugent.metamirror.club` HTTPS 反代常驻中枢，打通跨天对话记忆召回（`recall_chat_history`）、边缘 Antigravity 派单（`dispatch_edge_antigravity`），并与 `agy-fleet-config` `/ops` 看板 2.0 纳管白名单、双语法路线图及六态分栏实现 1:1 对齐。
- [x] **P3.2 主号私域「合并转发聊天秒参谋」入账与公域访客（Public Envoy）直推拍板**
  - 扩展微信 `iLink` 入站解析器支持展开合并转发聊天记录与多层引用消息，将 [`weixin-quota-and-briefing.ts`](../src/sugent/weixin-quota-and-briefing.ts) 正式挂载为 `StewardLlmAgent` 原生工具 `analyze_forwarded_chat`，实现转发即密封、核验底价/账期/禁忌红线、生成双版本回复话术并可选落账双向承诺与人脉备注。
  - 在 [`ops-bridge-client.ts`](../src/sugent/ops-bridge-client.ts) 与宿主脉冲中打通 `andylyu.com` 公域数字分身 `publicConciergeQueue` 拉取与 `conciergeDecisions` 回传，公域高意向访客实时直推主号微信拍板回复。
- [x] **P3.3 外置 `agent-wechat` 独立助理微信号边车桥接器与「双号耳麦协同」**
  - 新增外置 Loopback HTTP 边车适配器（[`src/sugent/wechat-envoy-sidecar.ts`](../src/sugent/wechat-envoy-sidecar.ts)，默认静默关闭，核心仓零非官方协议二进制），对接 GCE 独立受限容器（`mem_limit: 384m`，`127.0.0.1:6174`）运行的原生 Rust 版 `agent-wechat`（`wx serve`）。
  - 严格执行公私域物理隔离：助理微信号收到的外部私聊与白名单群 `@提及` 消息强制经 [`security-envelope.ts`](../src/sugent/security-envelope.ts) 密封为 `0o400` 只读上下文，零权限访问 `owner_private` 私密账本，自动防自发回环（`selfWxid` 过滤）与单会话限频；经 [`concierge-channel-bridge.ts`](../src/sugent/concierge-channel-bridge.ts) 向主理人主号微信推送耳麦请示卡（含稳健 A / 积极 B 拟稿），主理人拍板后经 15 秒反悔冷静期与金额二次确认由助理微信号原路代回。
- [x] **P3.4 白名单项目群静默纪要员（`GroupChatScribe`）与五维人脉账本沉淀**
  - 新增 [`src/sugent/group-chat-scribe.ts`](../src/sugent/group-chat-scribe.ts)：助理微信号在授权白名单项目群中默认遵守“非 `@` 绝对禁言、静默旁听记录”铁律，滚动脱敏缓存群聊上下文，自动提炼**「对方承诺（`waiting_for`）/ 我方待办（`i_owe`）/ 干系人沟通偏好与忌讳」**生成待确认纪要卡推送主理人主号，经一键确认后正式写入五维生命账本。
- [x] **P3.5 [我] 备用手机新卡实名注册助理微信号**：主理人已完成备用机新手机号注册并开启移动流量日常养号。
- [ ] **P3.6 [观察窗·2026-12-02] 助理微信号 5–7 天日常养号静默期**：期间云端 `sugent-gce-hub` 由镜像守护自动滚动升级，主号先行承接合并转发参谋与公域访客拍板。
- [ ] **P3.7 [我·2026-12-02] 养号满期拿备用手机扫二维码确认登录助理微信号**：无头边车容器与项目群白名单由 AI 及编排脚本自动就绪，仅需主理人真机扫码一次完成合龙。

**Wave P3 验收门禁（Exit / Profit Gate）**：主号微信转发记录 3 秒出红线参谋与双拟稿；公域访客与助理微信号入站 100% 经 `0o400` 安全信封物理隔离且零 `owner_private` 泄露；群聊非 `@` 消息 100% 零误发外溢；`npm run typecheck`、全量 Vitest 单测与 `npm run verify:sugent`（第 1–29 节 + `docs:check`）全绿。

---

### Wave P4（第 11–14 周 · ✅ 全量合龙）：硅基个体心智、五维立体关联图谱与全链路记忆合龙

**战役目标**：彻底打通审计识别的记忆十大断点，把 Sugent 从“多套无状态提示词 + 单平面扁平图谱 + 机械切脑隔离”升维为**拥有统一自我宪章、认知消化闭环与五平面立体关联图谱的硅基个体**，并完成前端立体星图可视化与多平面无损 E2EE 漫游合龙。完整审计与设计方案见 [`2026-11-28 记忆全景审计`](../research/2026-11-28-memory-panorama-and-silicon-individuality-audit.md) 与 [`2026-11-28 立体图谱与硅基个体方案`](./plans/2026-11-28-stereoscopic-memory-and-silicon-individuality.md)。

- [x] **P4.1 [AI] 记忆底座止血与全渠道回合后回路合龙**
  - 新增 `PostTurnDigester`：打通微信/飞书 `OwnerChannelStewardRouter`、桌宠 `/steward/converse`（补齐多轮上下文回填）与 `BotRuntime`/DSH 的双向记忆互通与回合后统一异步消化。
  - 修复 `MemoryGardener` 真正落盘执行 `removeEdge`、规则退回 `observe`、`LanguageProfiler` 软品味写入、假说沙盒持久化与校准卡推送；激活 `SugentSIMStore` 记录 `VibeCoding`/技能演化与 BYOK 切模型重验及单件外科隔离。
  - 统一 `SKILL.md` 结晶写入路径至 DSH 真实加载目录（`<dataDir>/dsh/<botId>/skills` 与 `.dsh/skills`）并修复非法 `skillName` 与 YAML 引号转义；补齐 `GroupChatScribe` 自动提炼脉搏与外部耳麦 `peer:` 标签对齐及实时 LLM 评估器接线。
- [x] **P4.2 [AI] `Sugent Atlas v2` 五维立体关联图谱引擎**
  - 实现 `self_core`、`owner_life`、`relational`、`domain_work`、`meta_evolution` 五平面 × 四认知阶（`S0–S3`）× `principalAcl` 多主体权限模型，支持节点与边同步归档（`supersededAt`/`archivedAt` 根除旧事实诈尸）。
  - 接入 Node 22 内置 `node:sqlite` FTS5 混合相关性召回，修复空查询绕过 `maxNodes` 缺陷，向模型与工作台返回完整关联边结构；同步沉淀 Vibe Coding / Antigravity / 武器包工程决策回 `domain_work` 平面。
- [x] **P4.3 [AI] `SiliconIdentityCore` 硅基个体宪章与认知消化闭环**
  - 废除 `src/agent/steward.ts:107` 禁止记助手自身回答的硬限制，建立 `SiliconCharter` 统一内核（贯穿 Web、微信、编码与双人空间）及 `EpistemicDigestionLoop`（判断假设 → 现实印证/证伪 → 沙盒 3 次转正 / 证伪立碑）。
  - 赋予 `StewardLlmAgent` 与外部通道“忠诚但不盲从”的目标/承诺镜像提醒能力，避免在不同入口呈现割裂人格。
- [x] **P4.4 [AI] 双人及多方关系半透认知膜、对称隐私口袋与流式联邦合龙**
  - 落地 `CognitiveMembrane` 四条有界映射：`M1`（`owner_life`/`domain_work` → 去名词 `PartnerWeatherCapsule` 传入 `duo`）、`M2`（`pocket:M_private`/`pocket:W_private` 对称加密口袋 → 共鸣转正进共享池）、`M3`（共认星晶与微约定只读回链 `owner_life` 保护留白窗）、`M4`（去敏经验回流 `self_core`）。
  - 打通 `bigfive-duo-site` 流式对话经由 `POST /amb/api/steward/duo/converse` 接入 Sugent 中枢（保留离线同构降级），并增加跨平面 Canary 金丝雀泄漏回归测试。
- [x] **P4.5 [AI] 立体记忆星图可视化画布、全维度工作台与多平面无损 E2EE 同步**
  - 在前端新增零第三方重依赖的交互式「立体记忆星图」视图（`#/atlas`：五平面切换、认知阶层级环、实线活跃边与虚线 `superseded` 更替链、半透膜跨平面连线、点击审视证据链与一键废止/立碑）。
  - 补齐 `#/steward` 缺失的人脉/红线墓碑/群纪要/双人星晶卡片与内联对话投递栏，挂载 `concierge-drawer.js`，并增加「Sugent 心智日志」抽屉；修复 `p2-host-service.ts` + `e2ee-sync.ts` 保留 `skillGateStatus`/`edge.source`、修正单调 Lamport 时钟并纳入 `StewardshipLedger` 全量加密同步。

**Wave P4 验收门禁（DoD）**：十大审计断点 100% 清零；微信/桌宠/Web/双人四端共享统一硅基自我认知且任意渠道均能沉淀立体图谱；半透膜 `PartnerWeatherCapsule` 经 Canary 压测 `0` 原文/项目/金额泄露；`SugentSIMStore` 与 `MemoryGardener` 真实闭环运行；前端 `#/atlas` 与 `#/steward` 可视化完整交互；`npm run typecheck`、全量 Vitest 与 `npm run verify:sugent` 全绿。

---

### Wave P5（第 15–16 周 · ✅ 全量合龙）：立体记忆原生归一、全表面参谋倍增与校准评测飞轮

**战役目标**：消灭 Wave P4+ 遗留的双图谱搬运税与 E2EE 同步失真，把语义/同义词混合重排、原话证据反查、园丁「睡眠重整」、微信 3s/Dropzone 全表面参谋与 `M5` 外事隔离全部闭环，并以 `TPR/TNR` 校准的二元 LLM Judge 建成可信持续评测飞轮。完整实施方案见 [`2026-11-28 Wave P5 方案`](./plans/2026-11-28-p5-holistic-memory-elevation-and-calibrated-evals.md)。

- [x] **P5.1 [AI] 原生单一图谱收口与全平面无损 E2EE 漫游**：`PostTurnDigester` 直写 `StereoscopicAtlas` 原生平面；升级 `e2ee-sync.ts` / `p2-host-service.ts` 支持 `SyncableAtlasSnapshot v2`（含五平面属性、`principalAcl`、桥边与 `mind-journal.json`）。
- [x] **P5.2 [AI] 混合语义-词法重排（RRF）与 `S0 -> S3` 原话溯源**：内置中英领域同义词扩召 + `atlas.db` 可选 BYOK 向量 RRF 融合 + 认知阶差异化时间半衰期；打通 `ChatTranscriptRecall` `derived_from_episode` 原话证据反查边。
- [x] **P5.3 [AI] 全表面参谋联动与 `M5` 外事接待半透膜**：打通 `Dropzone.handleAdvise` 与微信 3 秒转发参谋直读 `domain_work`/`self_core`；落地 `concierge_envoy` 外事脱敏品味注入与全金丝雀隔离门禁。
- [x] **P5.4 [AI] 双轨隐式认知消化与园丁「睡眠重整」引擎**：基于 `assessor` 角色增量捕获委婉/隐式反馈印证与证伪；升级 `MemoryGardener` 直连 `Atlas` 执行同主题自动结晶、互斥消歧卡推送与过期清理。
- [x] **P5.5 [AI] 双人自动晶化、`M3` 护窗与跨仓真实联调**：`duo/converse` 防抖自动提炼待点亮星晶；`proactive-cadence.ts` 在 `M3` 共处留白窗自动延后工作推送；补齐 `bigfive-duo-site` 联调契约校验。
- [x] **P5.6 [AI] 三层评测飞轮（65+ 场景 + Trace + 校准二元 Judge）**：扩充 `eval:memory` 至 72 场景并沉淀 4 组多日脱敏 Trace 黄金集；针对记忆忠实度、忠诚异议与双人中立度落地 `train/dev/test` 切分的二元 Judge（`TPR/TNR >= 0.85` + Rogan-Gladen 校正）。

---

### Wave P6（第 17 周 · ✅ 全量合龙）：全景知己意识统合、双人主权回流与准则自治升级

**战役目标**：消灭 Web DSH 沙盒工蜂与顶层管家主脑之间的双脑裂痕，打通 `duo-site` 属于主理人（`M`）与双人共创域的全景记忆回流（物理死锁伴侣 `W` 私密口袋），将机械化清单汇报升维为敏锐知己三阶立体侧写、情境场合门控、冲动认真劝阻与外事守密自主周旋。完整实施方案见 [`2026-11-28 Wave P6 方案`](./plans/2026-11-28-p6-panoramic-confidant-and-charter-autonomy.md)。

- [x] **P6.1 [AI] 全域主脑归一与 `duo-site` 主权回流（严锁 `W` 私密口袋）**：持久化 `duo` 合盘底色与 `M` 侧日笺/复盘，通过 `getOwnerDuoPanoramicView` 与 `projectDuoOwnerPanoramicToAtlas` 回流主脑；打通 DSH `recall`、回合后消化与 `steward_fleet(action='panoramic_portrait' | 'recall_memory')`，消除容器沙盒记忆盲区。
- [x] **P6.2 [AI] 敏锐知己三阶立体侧写与自然好奇补盲（`panoramic-confidant.ts`）**：融合一阶确凿脉络、二阶行为折射人像（标注推演属性欢迎纠偏）与三阶当下状态及 1～2 个具体小好奇，彻底淘汰挂号单式填表问卷。
- [x] **P6.3 [AI] 后台算总账 × 前台看场合门控（`classifyDuoContextRelevance`）**：感情状态与双人约定常驻后台全局权衡；前台在纯公事无冲突场景严禁生搬硬套感情话题歪楼。
- [x] **P6.4 [AI] 冲动/偏航认真劝阻与清醒确认闸门（`EARNEST_PUSHBACK_HOLD`）**：针对深夜熬穿开新坑、违背双人留白窗或核心红线的冲动请求，先拦一道算清全局代价并暂存备忘冰盒，待主理人显式回复清醒确认后再放行执行。
- [x] **P6.5 [AI] 人际秘密锁死与外事自主周旋（`M5` 升级）**：自动捕获“有个秘密别告诉某人”锁入 `hard_redline` 并从外事提示词剥离秘密字眼；赋予外事信使按对端熟络度自主决定寒暄绕开或得体挡驾的自由度，保持金丝雀 `0.0%` 泄露。

---

### Wave P7（第 18 周 · ✅ 全量合龙）：总导演研发闭环与 Antigravity 原生编排协同

**战役目标**：让主理人在不牺牲交付质量的前提下脱离频繁直开 Antigravity 桌面窗口，确立「Sugent 驻场甲方幕僚长 × Antigravity 原生强编排（`Plan` / `Orchestrator` / `Teamwork` / `Swarm` / `Remote`）× `agy-fleet-config` 工单治理」协同架构，打通多仓防漏、中途经验代拍/传话、完工分级上线与行程预判 Antigravity Remote 云端无缝施工。前置研讨见 [`2026-11-28 Wave P7 本地交接纪要`](./plans/2026-11-28-p7-director-mode-and-antigravity-synergy-handoff.md)，正式实施方案见 [`2026-11-29 Wave P7 实施方案`](./plans/2026-11-29-p7-director-mode-and-antigravity-synergy.md)。

- [x] **P7.1 [AI] 本机综合 `agy-fleet-config` 与会话 `2f654472` 定稿协同契约**：对齐 `TASKS.md`（`#slug + AC`）、哨兵/边车及 Antigravity 原生 `Plan / Orchestrator / Teamwork / Swarm` 分工边界，落地四档委托模式路由与 `agy` CLI（`--mode plan` / `--add-dir` / `--remote-agent`）安全调度。
- [x] **P7.2 [AI] 多仓库联合会话双向挂靠与收尾防漏点验**：升级 `scanLocalProjectsForEdge` 识别 `workspace_uris` 全量涉事仓库并双向映射回独立单项目名下（附 `jointRepoPeers`，不生造拼盘项目），落地 `inspectMultiRepoPreflight` 冲突巡检与 `auditMultiRepoCloseout` 逐仓防漏点验打回。
- [x] **P7.3 [AI] 施工中途「举手传话 + 经验动态代拍板」与完工分级上线**：解析 `transcript.jsonl` 未回复 `ask_question` 与待批 `implementation_plan.md`，依托 `EpistemicDigestionLoop` 动态代拍并支持纠偏即时收紧回 `ask_owner`；落地常规小改自检直发、核心底座与公开展示变更必审交卷闭环。
- [x] **P7.4 [AI] 行程预判与 Antigravity Remote 云端沙盒直发无缝接力**：结合主理人外出/合盖语义、35 分钟内待办与双人护窗，在云端中枢具备 `agy` 发射器时绕开 Mac 直发 `agy --remote-agent --output-format stream-json` 异步握手并回传 `recentCommands` / 微信决策提醒（叠加 [`compose.remote-agy.yml`](../deploy/gce-hub/compose.remote-agy.yml) 零常驻内存挂载 + `remoteOnly` 硬锁）；同时保护离线未推送本地改动现场。
- [x] **P7.5 [AI] 自发会话伴随感知、静默入账与「仅需决策时沟通」离席接管**：脉冲补传 `recentSessions` 停顿/完成态与桌面已读时间戳，并新增 `/amb/api/steward/edge/session-stop`；正常跑完静默写入项目脉络零打扰，仅在卡住需主理人决策且离席超 60 秒（或远端直报）时推 3 行请示卡，微信回 `1/2/3` 直接塞回原自发会话续跑。

---

### Wave P8（第 19 周 · ✅ 全量合龙）：Gemini App (`@Sugent` Connected MCP) 实时双向协同与 Takeout 历史回填

**战役目标**：在不触碰非官方网页逆向抓包红线的前提下，通过 Google 官方 `Connected Apps Platform`（单端点 Streamable HTTP MCP + OAuth 2.1 PKCE）打通 Gemini Web / iOS / Android / `Task` 与 Sugent 唯一主脑的实时双向共享，并配套零依赖 Google Takeout 离线历史归档导入器，将散落在 Google 生态的对话与研究产物全量沉淀回主理人主权星图。完整实施方案见 [`2026-11-29 Wave P8 实施方案`](./plans/2026-11-29-gemini-app-mcp-and-takeout-synergy.md)。

- [x] **P8.1 [AI] OAuth 2.1 + PKCE (`S256`) + DCR + 即时吊销与最小权限路由隔离**：落地 [`gemini-connected-mcp.ts`](../src/sugent/gemini-connected-mcp.ts) 中的 `GeminiConnectedOAuthBroker`，暴露 `/.well-known/oauth-protected-resource`、`/.well-known/oauth-authorization-server`、`/oauth/register`、`/oauth/authorize`、`/oauth/token`（兼容 `application/x-www-form-urlencoded`）与 `/oauth/revoke`，磁盘 `0o600` 仅存令牌 SHA-256 哈希，且 `sgmcp_at_*` 严格限定于 `/mcp/gemini` 端点。
- [x] **P8.2 [AI] `@Sugent` Streamable HTTP MCP 服务端与主理人全量免脱敏双向共享**：支持 `GET /mcp/gemini -> 405`、`notifications/* -> 202` 与 5 大工具（`sugent_recall_memory`、`sugent_get_panoramic_brief`、`sugent_save_conversation_insight`、`sugent_manage_commitment`、`sugent_dispatch_coding_task`）；反向召回按主理人设定保持自身全平面免脱敏（`ownerRedaction: "none"`）同时死锁伴侣 `W` 私密口袋，入站内容经 `0o400` 安全信封密封并以 `S1` 候选态落入 `StereoscopicAtlas` 与 `gemini_app` 对话检索通道。
- [x] **P8.3 [AI] Google Takeout (`My Activity -> Gemini Apps`) 离线历史回填引擎与 CLI**：落地 [`gemini-takeout-importer.ts`](../src/sugent/gemini-takeout-importer.ts) 与 `npm run sugent:import-gemini`（[`import-gemini-takeout.ts`](../src/cli/import-gemini-takeout.ts)），零原生依赖解析 `.zip` / `MyActivity.json`（PAM Variant A `details` & Variant B `userInteractions`） / `MyActivity.html`，自动识别错选 `Gemini` 仅含 Gems 的常见陷阱，按 `titleUrl` 重组多轮会话并执行 SHA-256 幂等去重与显著性过滤入图。

---

### Wave P9（第 20–21 周 · ✅ 全量合龙）：刚性认知微内核 × 本地声明式领域包 × 注意力守恒三速自驱闭环

**战役目标**：以「先修底盘再装涡轮、每增一物必砍一物」工程纪律合龙双线规划——聚焦打透 0 号自有一人全自动舰队，先焊死 4 项 P0 安全漏洞、3 处云端直发断点与 `atlas.db` 衰减/内存隐患，再完成 `10 → 4` 单库收敛、统一零 I/O 策略/预检微内核与本地静态 `pack.json` + 4 个刚性膜算子，最终在微内核之上生长反凑单、守注意力的 `S/M/L` 三速内生自驱与轻探引子闭环。唯一权威执行蓝图见 [`2026-11-29 Wave P9 统一主规划`](./plans/2026-11-29-p9-unified-microkernel-and-autonomous-initiative.md)。

- [x] **P9.0 [AI] 安全止血、云端直发焊死与 `atlas.db` 衰减/内存急诊（卡在 GCE Takeout 导入与 12-02 扫码前）**：修补 `applyDelta` `WriteAuthority`、E2EE ACL 最小权限交集、`self-evolution.ts` 审批路径锁与 `steward_pending_gates` SQLite 持久化 4 项 P0 洞；修复 `StewardLlmAgent` 漏接 `dispatchDirectorCoding`、微信回 `1/2/3` 唤醒云端沙盒与 PTY 问句识别 3 处断点；解除 `verified_fact` 90 天衰减误伤、废止每次写盘重写 `atlas-snapshot.json` 并落地 `2,000` 条向量 LRU。
- [x] **P9.1 [AI] 单次幂等存储收口（含 11.7 万轮跨年原话 FTS5 零堆迁库）、统一策略/预检微内核、防顺杆爬 `Promotable` 与本地静态 `pack.json`**：将 6 份活跃 JSON 单事务幂等迁入 `atlas.db` 并以 `4 MB` 分块流式将 `steward-web-turns.jsonl` 迁入 `transcript_turns` + `transcript_turns_fts`（砍掉 `200+ MB` 常驻堆缓存，旧文件冻结为 `.migrated.bak` `0o400` 留底 14 天），幂等回填存量 `gemini:takeout:*` 节点 `decay_policy = 'never'`，清零 17 处全量轮询与双写；合一构建 [`policy-and-preflight-kernel.ts`](../src/sugent/policy-and-preflight-kernel.ts) 正式接通 [`salience-gate.ts`](../src/sugent/salience-gate.ts) 与 [`executive-arbiter.ts`](../src/sugent/executive-arbiter.ts)；区分主理人显式声明 `1x` 永久生效与 AI 推演/习惯跨会话 `>= 3` 次印证，解除跨年原话检索 3 天/365 天截断并补齐 `gemini_app` 渠道枚举，升级园丁受控睡眠提炼与真 7 天周度门控；清空核心 TS 个人硬编码，落地 4 个闭集刚性膜算子与 [`config/packs/`](../config/packs) 4 个 `<= 8KB` 本地声明式领域包（支持 `SugentSIMStore` 一键隔离回滚）。
- [x] **P9.2 [AI] 生长在微内核上的三速内生自驱与「轻探引子制」主动参谋**：在 [`steward-llm-agent.ts`](../src/sugent/steward-llm-agent.ts) 挂载 `0o400` 安全信封包裹的只读 `search_web_brief`；落地单槽 BDI [`autonomous-initiative-loop.ts`](../src/sugent/autonomous-initiative-loop.ts)（禁用比例凑单器，状态落 `atlas.db` 零新增 JSON）：72h 临期承诺受私域防泄密守卫静默齐套前 80% 资料，满足 `confirmed + 明确 AC + 本地零脏改动` 允许云端 `sugent/auto-*` 隔离分支预跑交 Diff（否则先推 3 行微信请缨卡），闲聊好奇词仅做 `<= $0.03` 微探并在晨报（硬限 `<= 5` 条）附 1 行引子（回「深挖」升格 `M · Meso` 入图，7 天未点自动销毁），门禁连败 2 次触发 3 行单选卡熔断并将采纳/叫停反馈回流 `Promotable`。
- [x] **P9.3 [AI] 修复 `eval:memory` 四大真实性盲区与全链路门禁验收**：升级 [`memory-capability-eval.ts`](../src/sugent/memory-capability-eval.ts) 与 [`memory-calibrated-judges.ts`](../src/sugent/memory-calibrated-judges.ts) 补齐 Suite E 10 条对抗真实入模与响应动态计分（4 刚性膜算子字面与语义改写 `0.0%` 泄露）、Suite C/L2 Track 1 `assessor` 隐喻反馈救回、Suite F 真实 `384d × 2,000` 节点压测（P95 `~9.3ms <= 30ms`、RSS `~135MB <= 900 MB`，顺带根除新建节点冗余 FTS5 扫描与园丁巨桶 $O(N^2)$ 卡顿）以及 108 例跨领域包校准集 `SugentSIMStore` 回归外科隔离；在 `#/steward`（[`jarvis-workbench.js`](../ui/components/jarvis-workbench.js)）暴露只读 `EffectiveProactiveShare` 与待翻牌引子/前置简报/3 行卡入口。
- [x] **P9.4 [AI] 实盘体感止血收口（54k 快查 × Web 原话贯通 × 派单兜底 × 网页贴图 × 代理超时）**：[`stereoscopic-atlas.ts`](../src/sugent/stereoscopic-atlas.ts) 新增 FTS5 候选直取、空查询有界 Top-K 与 `listRecentNodes` 消除大库扫描；[`steward-host-service.ts`](../src/sugent/steward-host-service.ts) 与 [`amb-steward-fleet.mjs`](../dsh-runtime/plugins/amb-steward-fleet.mjs) 打通 Web DSH 10.5 万轮跨年原话检索（`recall_memory` + `recall_chat_history`）、去掉冗余画像重构、净化回复自然度与防公私串台并在 [`host.ts`](../src/agent/host.ts) 清晰标注工具动作；[`antigravity-dispatcher.ts`](../src/sugent/antigravity-dispatcher.ts) 透传 `agentapi` 真实 `stderr` 诊断，[`handleEdgeCommandAck`](../src/sugent/steward-host-service.ts) 落地免打扰期不丢回执（落晨报队列）与干净仓库本机失败自动切云端沙盒兜底；新增 [`web-chat-images.ts`](../src/sugent/web-chat-images.ts) 与 [`chat-images.js`](../ui/lib/chat-images.js) 在 [`ui/screens/chat.js`](../ui/screens/chat.js) 支持 `Cmd/Ctrl+V` 贴图、拖拽与选图多模态发送；[`bridge.ts`](../src/agent/bridge.ts) 增加可配置上游首包超时 `SUGENT_LLM_HEADERS_TIMEOUT_MS`（[`2026-11-29 Wave P9.4 方案`](./plans/2026-11-29-p9-4-live-friction-and-web-image-paste.md)）。
- [x] **P9.5 [AI] 双人空间生产回流加固、零 LLM 幂等同步与桥接诊断遥测**：修复 P9.1 切换声明式默认标签后 `partnerLabels` 误触 `MEMBRANE_CANARY_LEAK` 崩溃与 SSE 先发头出错挂死问题；独立校验 `X-Sugent-Duo-Token` 与 `Authorization: Bearer` 防止代理鉴权头遮蔽；新增 [`looksDuoSecret`](../src/sugent/policy-and-preflight-kernel.ts) 豁免中文情感隐喻（如“情绪密码：……”）同时保持真密钥 100% 硬拦截；放通 `W` 对话共享 `synastrySummary` 入库（严守 `W` 对话与单方日记物理隔离），新增零 LLM 幂等 `POST /amb/api/steward/duo/sync` 存量回填接口与 `onVaultUpdated` 后台星晶同步，并在 `steward_fleet(action='panoramic_portrait')` 与工作台 `duoSummary.bridge` 暴露脱敏 [`DuoBridgeDiagnostics`](../src/sugent/duo-steward-crystallizer.ts)（[`2026-11-29 Wave P9.5 方案`](./plans/2026-11-29-p9-5-duo-backflow-hardening-and-sync.md)）。

---

### Wave P10（第 22 周 · ✅ 核心框架与 Stage-1 MVP 合龙）：环境自感知、委托作用域 RBAC × 跨舱 IFC、硅基多目标并行归并与五维诚实评测

**战役目标**：将 Sugent 从“单槽被动等喂管家”升维为“有环境疆域感、支持委托作用域 RBAC 与硅基多目标并行探索/确定性扇入归并的主权生命体”，以五维框架级诚实评测（`eval:p10`）先立标尺，以 `bigfive-duo-site` 全量 RBAC 历史盘点 + 每日派生结晶静默回写为 Stage-1 MVP 验真，并顺延接入 Git 研发舰队、`andylyu.com` 智库与 NotebookLM。完整实施方案见 [`2026-11-30 Wave P10 实施方案`](./plans/2026-11-30-p10-situated-exploration-and-delegated-rbac.md)。

- [x] **P10.0 [AI] 委派作用域能力票据（Ed25519 离线缩权 + `seal()`）与 `dev_ops ⊥ personal_memory` 物理分舱 IFC**：落地 [`scoped-capability-ifc.ts`](../src/sugent/scoped-capability-ifc.ts)、72h TTL `DevOpsScratchStore`、`dev_ops → domain_work` 硬脱敏纯技术教训通道与纯人类正文哈希/防回音室水印工具。
- [x] **P10.1 [AI] 统一 `SourceManifest` 零 Token 环境感知协议与 FTS5 冷索引底座**：落地 [`environment-source-manifest.ts`](../src/sugent/environment-source-manifest.ts)（`ETag -> 304`、先提交后推游标、`410 Gone` 重置、`blob_ref` 懒多模态指针、成本归一化 EIG 路由器及一等 Web / Git 舰队 / NotebookLM 适配器）。
- [x] **P10.2 [AI] 硅基多目标持久化租约调度器与单写者确定性双时态扇入归并**：落地 [`parallel-goal-reconciler.ts`](../src/sugent/parallel-goal-reconciler.ts)（2–4 异步有界 Worker + `<250ms` `AbortSignal` 实时抢占、`BEGIN IMMEDIATE` 规范全序归并器、全量静默派生回写与 4 重防回音室短路、按里程碑/冲突分级触达）。
- [x] **P10.3 [AI] 宿主全链路接线、五维框架级诚实评测（`eval:p10`）与 `bigfive-duo-site` Stage-1 MVP 实弹验收**：接通 `policy-and-preflight-kernel`、`stereoscopic-atlas`、`steward-host-service`、`server.ts` 与 `#/steward` 进度面板；落地 `p10-framework-eval.ts` 五维门禁（含 $K=10$ 置换、$N=10$ 回写、NeuroTaint 四阶探针、真实子进程 `SIGKILL` 与 PPI++ 自切换）；在 `bigfive-duo-site` 落地 `/api/agent/v1/manifest`、`/changes` 与 `PATCH /derived` 并跑通跨仓端到端验收。
- [x] **P10.4 [AI] Stage-2 环境扩展适配器底座（Git 研发舰队 + `andylyu.com` + NotebookLM）**：复用统一 `SourceManifest` 接入 `LocalGitFleetSourceAdapter`、`FirstPartyWebSourceAdapter` 与 `NotebookLmMcpSourceAdapter`，激活跨源认识论缺口主动探索并纳入 `eval:p10` E2E 验收。

---

## 三、长期架构纪律（Permanent Guardrails）

1. **不做低毛利算力二道贩子**：永久保留 `mode: "none"` 免登录离线主权模式与零门槛 BYOK 接入，商业化只向「跨端加密连续性、外出移动中继与高确定性垂直领域武器包」要溢价。
2. **安全门禁永不妥协**：外部不可信输入必须过只读文件信封隔离；任何底层 CLI 调度严禁默认绕过权限围栏；任何自演化插件与规则出现回归时优先执行 `SugentSIMStore` 单件外科隔离并立碑存证。
3. **每增一物必砍一物**：在未完成当前阶段宿主闭环与真实用户体感验证前，严禁向 [`src/sugent/`](../src/sugent) 新增纯概念性模块，确保单人架构师 + Coding Agent 研发团队始终保持极高迭代锐度。
