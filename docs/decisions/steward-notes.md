# Sugent 架构取舍与避坑备忘 (`steward-notes.md`)

## 2026-11-24 · GCE 常驻中枢、微信单持有者守卫与 `/ops` 舰队桥接

1. **微信 iLink 单持有者铁律（防双节点抢消费丢消息）**：
   - 腾讯开源 iLink 协议 `ilink/bot/getupdates` 长轮询在两个进程同时消费同一 `botToken` 时会发生消息争抢丢失。
   - 取舍：不侵入 `src/channels/weixin/` 底层实现，在 `src/sugent/ops-bridge-client.ts` 提供 `evaluateWeixinSingleHolderGuard(env)` 并在 `src/app.ts` 的 `startBot`、`startWeixinLogin`、`channelStatus` 薄层挂载。单机离线模式（未设 `OPS_BASE_URL` 且未设 `SUGENT_WEIXIN_OWNER_NODE`）100% 放行；一旦进入多节点舰队模式，默认仅允许 `gce-hub` 持有微信长轮询与扫码，`local-mac` 自动置为只读提示。
2. **Docker 桥接网络与宿主机环回端口绑定避坑**：
   - 在 `deploy/gce-hub/compose.yml` 中，若将容器内 `AMB_UI_HOST` 设为 `127.0.0.1`，Docker 默认 bridge 网络无法把宿主机 `127.0.0.1:3600:3600` 流量转发进容器内部环回口。
   - 正确做法：宿主机端口映射严格锁定 `"127.0.0.1:3600:3600"`（公网网卡零监听，仅允许 `ssh -L 3600:127.0.0.1:3600` 访问），容器内部保持 `AMB_UI_HOST=0.0.0.0`，同时兼顾零公网暴露与开箱即用转发；容器内存硬限设为 `1536m` 以保障同机 `airtoken-micro` (`e2-medium` 4 GB) 上的远程开发余量。
3. **`mode: "none"` 离线主权与高风险二次确认门禁**：
   - 未配置 `OPS_BASE_URL` 或 `OPS_NODE_TOKEN` 时，`OpsBridgeClient` 保持零网络请求静默退出，单机 BYOK 闭环不受任何云端状态影响。
   - 微信私聊支持 `/ok <id>` 与 `同意` 快速放行一般排期派单，但凡标题或摘要命中资金、合同、对外发言等高风险关键词，强制置 `requiresDashboardConfirm: true` 并拦截微信直接放行，要求前往 `/ops` Web 看板二次确认。

## 2026-11-24 · Wave P1：零表单冷启动、ACP v1 多 CLI 契约、隐式 Git 检查点与零弹窗守卫

1. **ACP v1 (`protocolVersion: 1`) 严格 `\n` 帧分界与 CLI 安全旗标红线**：
   - 官方 Agent Client Protocol v1 采用 UTF-8 换行符（`0x0A` LF）分界的 JSON-RPC 2.0 stdio 流，不能按 LSP `Content-Length` 解析，也不能用包含 Unicode `U+2028`/`U+2029` 的宽泛正则切行（否则会截断字符串字面量）。发包侧将 `\u2028`/`\u2029` 转义，收包侧仅以 `indexOf("\n")` 拆帧。
   - 适配 `claude_code` (`@agentclientprotocol/claude-agent-acp`)、`codex` (`@agentclientprotocol/codex-acp` + `INITIAL_AGENT_MODE=workspace-write|read-only`)、`opencode` (`opencode acp --cwd`) 与 `pi` (`pi-acp`) 时，硬编码拦截 `--dangerously-skip-permissions`、`danger-full-access` 与已废弃的 `--full-auto`。
2. **零脏树隐式 Git 检查点（独立 `GIT_INDEX_FILE` + `refs/sugent/checkpoints/*`）**：
   - 传统 `git stash` 或工作区直接 `git add` 会污染用户当前暂存区与分支历史。`GitRefCheckpointManager` 通过临时目录中的独立 `GIT_INDEX_FILE` 执行 `read-tree` -> `add -A` -> 剥离 `.sugent-handoff`/`.worktrees` -> `write-tree` -> `commit-tree` -> `update-ref refs/sugent/checkpoints/<pipelineId>/<roundId>`，全程不触碰 `.git/index` 与 `HEAD`，并在 `restoreCheckpoint` 前自动生成 `pre-restore-*` 兜底快照且在临时索引中剔除受保护目录。
3. **Worktree APFS CoW 零膨胀与 macOS TCC 零启动弹窗**：
   - `GitWorktreeManager.prepareWorktree` 在 macOS 优先执行 `cp -c -R`（APFS `clonefile` 写时复制，秒级零额外磁盘块且隔离后续写入），跨卷或非 APFS 自动退回符号链接（Windows 退回目录 `junction`），并按槽位分配无碰撞三端口组（`PORT`/`VITE_PORT`/`SUGENT_PREVIEW_PORT`）与 `0o700` 独立 `.sugent-tmp`。
   - `LazyDesktopPermissionGate.onAppBoot()` 严格保持 `bootChecksTriggered === 0`，彻底消除首次打开应用时的屏幕录制/辅助功能连环弹窗，仅在真正触发桌面 CUA 动作时按需探测并返回引导卡。

## 2026-11-25 · 第三方网关保存回读 `omitempty` 误报与模态框玻璃滤镜下拉漂移

1. **Magpie Go `omitempty` 导致的首次保存误报「保存后校验失败」**：
   - `App.upsertDecoupledProvider` 先将服务商落盘至 `sugent-providers.json`，随后调用 `MagpieSupervisor.upsertGenericProvider` 写入 `{ chat, responses, anthropic: "", ... }`。Magpie Go 侧 `Provider` 结构体对空字符串使用了 `json:"...,omitempty"`，回读 `providers.json` 时 `saved.anthropic` 为 `undefined`。旧逻辑 `JSON.stringify(saved?.[k] ?? {}) !== JSON.stringify(v ?? {})` 将 `undefined ?? {}` 算成 `"{}"` 与 `'""'` 对比必败，导致已成功落盘却向前端抛错。通过 `matchesMagpieSavedField` 统一归一化空串/空对象/空数组与尾部斜杠彻底根除。
2. **`.sheet` 模态框 `backdrop-filter` 劫持 `position: fixed` 导致下拉框漂移与被裁切**：
   - CSS 规范中祖先节点含 `backdrop-filter` 会创建新的 `position: fixed` 包含块，导致内联渲染在 `.sheet` 内部的 `.pop` 把 `getBoundingClientRect()` 视口坐标叠加在模态框左上角偏移上，同时被 `.sheet { overflow: auto }` 截断右边缘。改为将 `Popover` 直接挂载至 `document.body`（层级设为 `calc(var(--z-modal) + 4)`）并监听捕获阶段滚动与 `Escape` 分级关闭。

## 2026-11-25 · Wave P2：合盖离线零知识摘要舱、微信 3 秒合规参谋与标杆武器包收官

1. **防休眠电池上限与零知识双 Schema 防混淆（`P2.1`）**：
   - `PowerSaveBlockerController` 强制默认 8 小时电池保护封顶，且切换模式时先 `stop` 旧句柄防止 Electron `powerSaveBlocker` 句柄泄漏。
   - `E2eeOfflineDigestVault` 复用 `e2ee-sync.ts` 的 `config-snapshot` HKDF 通道，但通过内层 `sugent.offline_ledger_digest.v1` 与 `sugent.offline_queued_task.v1` 严格防跨类型重放，并在生成云端只读摘要时物理剥离 `localUriOrPath` 与敏感 `metadata`；唤醒排空采用「全量预解密校验 → Lamport 时钟升序 → `0o600` 原子去重落账」，避免半途解密失败污染账本。
2. **微信 iLink 合规边界、低配额折叠与中文金额词边界避坑（`P2.2`）**：
   - 严守 `COMPLIANCE_MODE = "forwarded_or_screenshot_only"`，不触碰个人微信原生聊天窗内存/数据库；转发文本先经 `sealExternalEvent` (`privilegedFieldMode: "strip"`) 剥离越权字段并隔离存储，再对照五维账本召回底价、账期与沟通禁忌，且生成的两版外发话术严禁回显内部禁忌原文。
   - 正则提取中文金额（如 `"14 万？"`）时，JavaScript 非 `/u` 正则将中文字符与全角标点均视为 `\W`，若写成 `(?:万|万元|w)\b` 会因两个 `\W` 之间不存在 `\b` 导致漏匹配；必须写成 `(?:万元|万|w\b)` 仅对 ASCII `w` 施加词边界。
3. **端-边联邦武器包确定性门禁与否定保护条款消歧（`P2.3`）**：
   - 工业现场 FDE 诊断包（`industrial-fde-diagnostics`）与一人公司合同防漏包（`opc-contract-quote-guard`）均以安全信封包裹外部不可信批次/合同文本，所有产出强制进入 `PENDING_REVIEW` 或主理人拍板卡（`requiresHumanStagingGate: true`）。
   - 合同红线扫描通过前向窗口否定词检测（`不承担/不涉及/免除/排除`）区分保护性免责条款（如“乙方不承担无限连带责任”放行）与真实毒丸条款（拦截），并由 `WeaponSoakTelemetryLedger` 执行 14 天常驻与越权事故一票否决计量。

## 2026-11-25 · 云端唯一主权大脑、全渠道跨天记忆与边缘编码触手架构

1. **「服务端唯一大脑 + 全端零折损触手」产品哲学对齐**：
   - 将 Sugent 明确收敛为常驻云端的唯一顶层管家与总协调者（不把状态锁死在某台笔记本客户端上，也不让顶层管家越俎代庖硬写业务代码）。微信与 HTTPS Web 工作台连接同一颗云端大脑，共享 100% 对等记忆与全局态势；具体编码开发任务通过 `dispatch_edge_antigravity` 下发至本机 `local-mac` 或云端 `gce-remote` 的轻量 `edge:tentacle` 守护代调 Antigravity 落地，完工后幂等回执并推送微信通知。
2. **自然语言跨天时间浏览查询防误杀与容器冷启动回填**：
   - 此前微信端回答“日常对话不会跨天存留”，根因在于：(a) 容器重启后 `OwnerChannelStewardRouter` 内存滑窗清零；(b) `StewardLlmAgent` 缺少历史对话检索工具。`ChatTranscriptRecallService` 在不改动上游 `anymodel.db` 表结构的前提下合并 SQLite 历史消息与 `0o600` `steward-web-turns.jsonl`，对“昨天我们聊了什么”（含拼音误触“昨天我没聊了什么”）自动剥离时间/元提问词并聚焦昨日时间窗，避免拿“昨天”做字面子串过滤导致零命中。
3. **反向代理鉴权安全细节（`Secure` Cookie + `no-referrer` + 最小权限边缘令牌）**：
   - 经 HTTPS 反向代理首次通过 `/?token=<ui-token>` 换取长效 `amb_token` Cookie 时，根据 `X-Forwarded-Proto: https` 自动追加 `; Secure` 与 `Referrer-Policy: no-referrer` 响应头，杜绝令牌经 `Referer` 外泄；`SUGENT_EDGE_TOKEN` 采用 SHA-256 摘要 `crypto.timingSafeEqual` 恒定时间比对，且仅放行 `/amb/api/steward/edge/*` 路由，与浏览器全权管理令牌严格隔离。


## 2026-11-26 · Wave P3：原生无头 Rust 边车选型、双微信号物理隔离与群静默纪要不变量

1. **淘汰 Xvfb 桌面容器，采用原生无头 Rust 边车（`P3.3`）**：
   - 旧版 `@agent-wechat/wechat` 依赖 Xvfb 虚拟桌面常驻消耗 700 MiB–1.1 GiB 内存，与同机 `airtoken-micro`（3.8 GiB RAM）冲突。改用 `thisnick/agent-wechat` 原生无头守护 `wx serve`（`deploy/gce-hub/compose.wechat-envoy.yml`，硬限 `mem_limit: 384m`、`cap_drop: ALL`），主号继续走腾讯官方 `iLink` 担任零封号风险后台耳麦，新手机号注册的独立助理号经 Loopback/内网 HTTP 边车接入，核心仓保持 `SUGENT_WECHAT_ENVOY_ENABLED=false` 默认静默。
2. **公私域隔离与群静默不变量（`P3.3` / `P3.4`）**：
   - 助理号所有入站与白名单群 `@提及` 强制经 `0o400` 只读安全信封隔离且零权限读取 `owner_private`；`GroupChatScribe` 硬编码 `outboundGroupMessagesSent === 0`，非 `@` 群消息绝不外发，脱敏后生成待审纪要卡经 `/gdig ok <id>` 拍板落账。

## 2026-11-27 · 人机混合项目规划、跨语言同构指纹与早报唤醒时序铁律

1. **复用 `STATUS.md` 签批闸门而非新建 `TODOS.md`**：
   - 单文件真相源避免 Gemini App 与 Antigravity 多文件写冲突；通过 `[AI]` / `[我]` / `[我·N天后|YYYY-MM-DD]` / `[等外部]` / `[观察窗·N天]` 前缀区分责任主体，只有用户在 `/ops` 点确认或口头确认状态后才幂等派生现实待办。
2. **跨语言同构 FNV-1a 指纹与相对天数一次性折算**：
   - `Andy-web/src/shared/opsSchema.js` 被浏览器 Vite 与 Node 共享，严禁引入 `node:crypto`。Python（`status_md.py`）与 JS 统一使用 UTF-8 32 位 FNV-1a 8 位十六进制摘要生成 `todo:<projectKey>:<hash8>`；`[我·5-7天后]` 基于 `statusCard.updatedAt`（或本地当前日期）一次性折算下界 `YYYY-MM-DD`，防止重扫漂移。
3. **早报唤醒时序与 `snoozed` 提前核销**：
   - `StewardHostService.runScheduledPulse` 必须严格保持 **「`unsnoozeDueCommitments` → `drainMorning` → `drainFlowBoundary` → `scanCadence` → 再将刚解冻唤醒的候选合并进 `morningDrain.emitNow`」**；若把 `scanCadence` 提前到 `drainMorning` 之前，会把夜间 `morningDigestQueue` 提前消费滤除。
   - `StewardLlmAgent` 的 `complete_todo` 工具必须覆盖 `snoozed` 状态的待办，并通过 `mutateCommitment` 同步回传 `commitmentUpdates` 至 `/ops`。

## 2026-11-27 · `agent-wechat-native` `/v1` 真实契约对齐、标签限定自动升级与人机边界铁律

1. **对齐 `agent-wechat-native` `/v1` 真实契约与共享容器环回命名空间**：
   - `WeChatEnvoySidecarClient` 原生支持 `GET /v1/status`（校验 `serverId` 并在服务端重建时安全重置过期游标）、`GET /v1/events/stream?after=<cursor>`（SSE 帧解析 + `GET /v1/messages/{id}` 补全 + `origin === "live"` 6 分钟实时窗过滤与撤回丢弃）以及 `POST /v1/accounts/{accountId}/sends`（附 `Idempotency-Key` 并在超时/5xx 时经 `by-idempotency-key` 单次核查回执而不盲目重发）。
   - `compose.wechat-envoy.yml` 改为 `network_mode: "service:sugent-hub"`，使 `wx serve` 严守 `127.0.0.1:6174` 环回限制的同时与 `sugent-gce-hub` 零桥接直通。
2. **标签限定镜像自动更新（零干扰同机 `airtoken`）与微信主动配额守卫接线**：
   - `compose.yml` 新增 `64m` `sugent-updater`（强制 `WATCHTOWER_LABEL_ENABLE=true` 仅升级带标签的 `sugent-gce-hub` 并自动清理悬空旧镜像），推 `main` 后云端 5 分钟内自动换新；`App.pushToOwner` 正式接入 `WeixinAdaptiveQuotaGuard`，低水位缓冲合并常规通知，耗尽平滑转飞书。
3. **人机职责边界硬约束**：
   - 严禁在 `STATUS.md` / `ROADMAP.md` 中将推代码、拉镜像、改配置等数字环境工作标记为 `[我]`；`[我]` 仅限实体卡实名、真机摄像头扫码与资金/承诺最终拍板，且每条待办必须保持单一原子动作。

## 2026-11-27 · 双人关系幕僚与记忆晶化引擎（`DuoStewardCrystallizer`）物理隔离与双保险联邦

1. **公私域绝对物理隔离（零 `owner_private` 串味泄露）**：
   - 双人关系试点（`bigfive-duo-site` Andy & Gillna）严禁直接读写主理人个人的 `StewardshipLedger`（含商业底价、合同与工作记录）。`DuoStewardCrystallizer` 将各 `spaceId` 独立落盘于 `<dataDir>/duo-spaces/<safeSpaceId>/`（`0o700` 目录 + 独立 `SugentKnowledgeGraph`），且 `SUGENT_DUO_BRIDGE_TOKEN` 经 SHA-256 `timingSafeEqual` 校验仅放行 `/amb/api/steward/duo/*`，请求 `/amb/api/steward/workbench` 一律返回 `401`。
2. **时效排他晶化（不翻旧账）与联邦同构双保险**：
   - 关系星晶通过 `topicKey` 绑定语义议题：当新阶段星晶经双方共鸣确认或满 3 次印证晋升为 `crystallized` 时，自动将同 `topicKey` 旧星晶置为 `superseded`（图谱侧写入 `exclusive: true`），提示词构建器强制过滤 `superseded` 与 `archived` 节点，杜绝反复翻炒已化解摩擦。
   - `bigfive-duo-site` 采用「优先调用 `SUGENT_DUO_HUB_URL` 中枢 + 异常/未配时无缝降级站内同构晶化内核」双保险架构，兼顾统一幕僚大脑演进与 Cloud Run 独立高可用。

## 2026-11-28 · 记忆全景十大断点审计、硅基个体认知核与五维立体图谱（Wave P4 架构定标）

1. **为什么「完全切脑隔离」会制造人格分裂，必须升级为「半透认知膜（Semi-Permeable Cognitive Membrane）」**：
   - 旧方案将 `duo-spaces/<spaceId>/` 与 `StewardshipLedger` / 核心 `SugentKnowledgeGraph` 物理零连接，导致双重割裂：(a) 主理人连续熬夜救火时，双人关系幕僚完全感知不到其现实精力带宽枯竭，只能背诵静态人格套话；(b) 伴侣双方共同点亮“周五晚不谈工作”微约定后，核心幕僚在微信私聊里毫无感知并继续帮主理人排加班任务。同时 `bigfive-duo-site` 流式对话仍直连 Gemini 未走 `/duo/converse`，且伴侣 `W` 缺少对称的私密口袋。
   - 正解：以 **`PartnerWeatherCapsule`（仅透传枚举级精力负荷与恢复偏好，零项目/金额/原文词元）** + **双方对称加密私密口袋（`pocket:M_private` / `pocket:W_private`）** + **共认星晶/微约定只读回链至 `owner_life`** 替代机械空气隔离。
2. **硅基个体连续性：`SiliconIdentityCore` + `EpistemicDigestionLoop` 避坑边界**：
   - 既要废除 `src/agent/steward.ts:107` 禁止记助手自身回答的自宫条款，又要严守 `2026-11-21` 确立的防膨胀红线（绝不引入 `BioCore` 拟人激素或无确认热改特质向量）。所有助手判断与人际调频经验均先以 `digested_state` 入沙盒，经现实印证或确认后才晋升 `crystallized_wisdom`。
3. **本轮源码审计暴露的十大工程断流（Wave P4.1 优先止血）**：
   - `BotRuntime` P0.1 拦截微信/飞书主理人私聊后提前 `return` 导致绕过 `scheduleReview()`；`decideSkillCandidate` 写向孤岛 `<dataDir>/skills` 且 `skillName`/YAML 未转义被 DSH 静默拒载；`MemoryGardener` 返回的修剪/降级/品味更新全部丢弃未落盘；`SugentSIMStore` 运行时 0 调用；`SugentKnowledgeGraph.removeEdge` 不归档节点导致旧事实诈尸且 `query === ""` 绕过 `maxNodes`；`ConciergeChannelBridge` 查找不存在的 `peer:` 标签且全图变金丝雀；`p2-host-service.ts` E2EE 同步丢失 `skillGateStatus` 与 `edge.source` 且漏同步 `ledger.json`。

## 2026-11-28 · Wave P5：原生五平面 E2EE v2 漫游、混合语义 RRF、M5 外事膜、睡眠重整与统计校准二元裁判

1. **消除双图谱搬运税与 E2EE CRDT 粘性墓碑不变量（`P5.1`）**：
   - `PostTurnDigester` 直写 `StereoscopicAtlas` 原生五平面并区分真实 `sourceTrust`（`owner_confirmed` vs `llm_inferred`），同时在同平面挂接 `principalAcl: ["owner:M"]` 的 `derived_from_episode` 原话锚点（规避跨平面 `ATLAS_RAW_MEMBRANE_FORBIDDEN`）。
   - `SyncableAtlasSnapshotV2` 与 `createAtlasMindSyncPort` 将五平面属性、半透膜桥边与 `mind-journal.json` 纳入逐项单调 Lamport 时钟同步；合并规则强制 `supersededAt` / `archivedAt` 与 `falsified > superseded > crystallized` 终态单向粘性，杜绝旧设备离线缓存回推导致旧事实诈尸复活。
2. **零原生扩展混合 RRF 检索与外事接待半透膜 `M5` 边界（`P5.2` / `P5.3`）**：
   - 保持 `node:sqlite` 纯内置零 C++ 扩展约束，将 `Float32Array` 向量以对齐安全的 `BLOB` 存入同一 `atlas.db`，通过 `RRF(k=60)` 融合 BM25/中英同义词/Trigram 与可选 BYOK 向量排序，叠加认知阶半衰期（`S0` 14天 vs `S3`/墓碑近零衰减）。
   - `concierge_envoy` 外事半透膜 `M5` 严格分离「当前对端自身无害沟通习惯透传」与「跨对端/`owner_life`/内部底价/非外事表面教训零泄露」：对端自身偏好细则须先过 `containsMembraneCanary` + 内部底价词过滤方可注入评估上下文，而外发拟稿与 `sendPeerDirectMessage` 强制执行 `assertZeroCanaryLeak` 拦截。
3. **园丁「睡眠重整」互斥拦截、双人自动候选主权与统计校准二元 Judge（`P5.4`–`P5.6`）**：
   - `runAtlasSleepConsolidation` 严守“同平面 `>= 3` 条且零冲突才自动合成 `crystallized_wisdom`”纪律：一旦 `detectPairwiseMemoryConflict` 检出数值（如 `30天 vs 60天`）或极性冲突，立即熔断自动合成并生成单问双选项消歧卡；清理低权重边时禁止连带归档仍有其它健康语义支撑的高阶节点。
   - `duo/converse` 防抖自动提炼出的星晶硬性锁定 `status: "candidate"`（且对话自动累加 `reinforcements` 封顶 `< 3`），保留伴侣双方共阅点亮主权；`proactive-cadence.ts` 在纯函数内核（零 `fs`/网络/`Date.now`）内解析 ISO 时区偏移匹配 `M3` 共处护窗并顺延非紧急通知。
   - 主观生成质量评测摒弃未经验证的 1–5 打分，采用 `train(4)/dev(6)/test(12)` 严格零重叠切分的独立二元（`PASS/FAIL`）裁判，并在 Held-out `test` 集上强制 `TPR >= 0.85`、`TNR >= 0.85` 及输出 Rogan-Gladen 偏差校正通过率与 Delta-Method 95% 置信区间。

## 2026-11-28 · 云端零盲区全量路线图树、双源时序合并与 DSH `steward_fleet` 工具注入

1. **为什么云端容器不能只收 `activeNode + totals` 汇总数字，也绝不把 `edge-tentacle` 无条件视为真值**：
   - 汇总数字导致回答“P3.2 前还有哪些前置待办”时无法看到已完成列表与全部阶段；而离线 `edge-tentacle` 旧脉冲无条件覆盖 `/ops` 会制造状态卡与 `running` 僵死回退。正解是在 `edge-tentacle-hub` 中完整同步 `nodes[].items[]` 与 `recentPlans[]`，同时在 `StewardHostService` 落盘持久化 `ops-remote-snapshot.json` 并按状态卡时间做新旧裁决、对离线节点清除僵死 `running`。
2. **用 `amb-steward-fleet.mjs` 回环插件打通 DSH 主对话，严守 `packages/dsh-superagent/` 零侵入铁律**：
   - 不改 DSH 上游包，直接在 `dsh-runtime/plugins/amb-steward-fleet.mjs` 注册 `steward_fleet` 原生工具并通过 `/dsh/steward-fleet` 直连宿主 `StewardHostService`（支持跨节点 `read_repo_doc` 静默只读与群聊/观察规则强制隔离），根治“主对话只能用 bash 翻 `/data` JSON 盲猜”的割裂问题。

### 2026-11-28 Wave P6：全景知己意识统合、双人主权回流与准则自治决策
- **对内全知统合 vs 对外准则投射**：面向主理人本人时彻底废除“把各渠道/容器切成失忆孤岛”的机械隔离，通过 `AgentManager` 薄钩子（`stewardPanoramicRecall` / `onOwnerTurnCompleted`）与 `amb-steward-fleet`（`panoramic_portrait` / `recall_memory`）将 Web DSH 会话与顶层管家主脑合二为一；对外及跨伴侣边界继续由 `CognitiveMembrane`（`M1–M5`）守口。
- **`duo-site` 回流伦理边界**：双人空间中的合盘底色（`synastrySummary`）、共认星晶、在途微约定、阶段报告以及主理人本人（`M`）的日笺与 `M` 侧口袋随笔全量回流至主脑立体人像；伴侣（`W`）单方日笺与 `W` 私密口袋保持物理硬隔离（`viewer: "M"` 锁死，零越权读取）。
- **三阶知己侧写、场合门控与诚实劝阻**：区分一阶确凿事实（零编造）与二阶行为折射侧写（主动推演并坦诚欢迎纠偏），用 1～2 个情境好奇替代挂号单式填表盘问；`classifyDuoContextRelevance` 确保感情与双人约定后台常驻算总账、前台纯公事不生硬歪楼；深夜熬穿开新坑触发 `EARNEST_PUSHBACK_HOLD` 暂存备忘并认真劝阻，待主理人显式清醒确认后放行；“有个秘密别告诉某人”自动锁入 `hard_redline` 并从 `M5` 外事提示词剥离秘密本体，同时赋予外事信使按熟络度自主拿捏周旋话术的自由度。

### 2026-11-28 Wave P7 前置架构纠偏：Sugent 驻场甲方幕僚长 × Antigravity 原生强编排协同
- **严禁外层盲拆抢总工活（杜绝双头指挥）**：Antigravity 原生具备 `Plan`、`Orchestrator / Teamwork`（哨兵记录、定时进度、编排器拉起）与 `Swarm` 多智能体并行协同，且在紧耦合跨仓改动时原生支持多仓库联合挂载看着真实代码联调。Sugent 绝不在不掌握细粒度代码的情况下凭摘要硬拆“A 改这块、B 改那块”，而是站在「驻场甲方幕僚长」位置：选对委托模式、注入全局意图/红线与黑盒 `AC`、凭借历史品味经验池替主理人过滤琐碎分叉并对核心底座/公开展示变更守门，同时结合行程预判合盖前兆提前分流云端常驻环境。详细本地接力清单见 `docs/plans/2026-11-28-p7-director-mode-and-antigravity-synergy-handoff.md`。

## 2026-11-29 · 移动端抽屉式自适应布局、无障碍模态锁焦与跨端主题同步

1. **双态侧栏无障碍切换与全视图移动顶栏兜底**：
   - 上游 `shell.css` 固定 `clamp(220px, ..., 36vw)` 双列网格，手机窄屏下左侧栏强制占走 220px 且无折叠入口。在 `<= 760px` 切换为单列 `100dvh` 视口并将 `.side` 升为侧滑抽屉，严格遵循侧栏/抽屉双态规范：仅在移动抽屉态动态挂载 `role="dialog"`、`aria-modal="true"` 与主内容区 `<main inert>`，桌面常驻态移除对话框语义；非对话视图（管家总览、星图、工坊、设置、需要你）自动渲染 `.mobile-top-bar`，消除手机进入子页面后无法切分页或返回对话的死胡同。
2. **首帧本地防闪烁（FOUC）+ `/settings` 显式标志双向对齐**：
   - 将 `theme` 与 `appearance`（剥离屏幕相关的 `sideW`/`panelW` 像素列宽）接入 `config.json` 与 `/settings`，保留首帧同步读取 `localStorage` 与 `<meta name="color-scheme">` 防白闪；通过 `themeExplicit` / `appearanceExplicit` 区分“服务端未初始化默认 `system`”与“用户已显式设定”，桌面端已有非默认缓存时自动单次回填服务端，避免首次升级把用户已选主题冲回 `system`。

## 2026-11-29 Wave P7：总导演研发闭环、多仓双向挂靠与 Antigravity Remote 云端沙盒协同

1. **三方边界与四档派活（拒绝外层盲拆，兼容原生 `agy` 多仓与计划模式）**：
   - Sugent 担任驻场甲方幕僚长，按复杂度在 `planAntigravityDelegation` 自动选定 `fast_fix` / `native_plan`（`--mode plan`） / `multi_repo_joint`（`--add-dir` 多仓联合） / `tasks_queue_teamwork`（`TASKS.md` `#slug + AC` 与 `[我]` 真人待办分离）。多仓联合会话严禁在看板生造拼盘项目，而是由 `scanLocalProjectsForEdge` 双向挂靠回各自单仓名下并附 `jointRepoPeers`，收尾时由 `auditMultiRepoCloseout` 逐仓防漏点验（任一仓有未提交改动或门禁失败即打回）。
2. **经验动态代拍（纠偏即收紧）+ 两级上线门禁 + Antigravity Remote 解耦**：
   - `DirectorSynergyOrchestrator` 结合 `EpistemicDigestionLoop` 对已结晶纯工程细节自动代拍并留痕，一旦被主理人纠正立即 `falsified` 并锁定回 `ask_owner`；完工区分常规内部小改直发与核心底座/公开展示必审签批；结合行程语义/35 分钟待办/双人护窗提前将任务切入官方 **Antigravity Remote 云端沙盒**（`agy --remote-agent`，零占用 GCE 实盘主机内存），并保护离线未推送本地脏改动现场。
3. **自发会话伴随感知与「仅需决策时沟通」（`P7.5`）**：
   - `scanLocalProjectsForEdge` 同步携带 `recentSessions`（含桌面 `viewedInWindow`、停顿提问与完工摘要）；`processAmbientProjectSessions` 严格遵守“正常完工静默入账 `ingestDomainWorkNode` 零打扰、窗口已看过不重推、停顿未看超 60 秒或远端 `edge/session-stop` 直报且需拍板时才推微信”，并在主人回 `1/2/3` 时直接将决策拍回主人原本手开的 Antigravity 会话。

## 2026-11-29 · 滚动升级无感抗断与网页对话防丢待发箱

1. **4 GB 单机 SQLite 约束下的「零断感升级」**：
   - GCE 常驻机与 `airtoken` 共存且 SQLite 为单文件锁写，禁止为“零秒切换”强行起双份 `1.5 GB` 容器。改为在端侧 [chat-outbox.js](../../ui/lib/chat-outbox.js) 与 [edge-tentacle-hub.ts](../../src/sugent/edge-tentacle-hub.ts) 接入瞬态网关错误（`502/503/504`）退避重连：前端 `chat/stream`（被 Nginx 挡回时天然幂等）自动跨 **33 秒**重连，进度条切换为柔和重连提示，触手脉冲自带 **12 秒**退避重试，抹平 Watchtower 15–25 秒容器重启空窗。
2. **草稿与待发箱本地落盘防丢**：
   - [chat.js](../../ui/screens/chat.js) 实时持久化 `sugent:chat-draft:<botId>` 与 `sugent:chat-outbox:<botId>`（上限 10 条 / 7 天 TTL），仅当后端历史或实时流确认落库后再清理；即使遇 `502` 后刷新页面，失败气泡与 `Retry` 按钮仍稳妥恢复，且点 `Retry` 复用同一 `outboxId` 不产生重复用户气泡。

## 2026-11-29 · Wave P7.4 云端直发发射器、流式异步回执与派单可观测补丁

1. **为什么之前仍会“绕一趟 Mac”并连环报错**：
   - `edge-tentacle` 未传 `allowedWorkspaceRoots`，导致 `remoteAgent: true` 也被本机 `sidecars` 白名单误杀；同时 `agy -p` 同步阻塞 60s 上限、盲传 `--project` 别名失败以及 `steward_fleet` 缺失 `recentCommands` 字段共同造成“看似没回执”的盲区。
2. **GCE `310 MB` 内存边界下的零常驻直发解法**：
   - 官方 `--remote-agent` 必须经 `agy` CLI + OAuth 凭证发射；实测 `agy 1.5.20` 的 `--remote-agent` 尚不支持 `-p/--print`，因此 `AntigravityDispatcher` 采用 Python PTY 封装驱动 `-i <prompt>`（监控 `cli.log` `Created conversation <UUID>` 异步握手、自动处理首次引导并在回合结束发送 `/exit`），容器内启用 `SUGENT_REMOTE_AGENT_ONLY=1`（`remoteOnly` 物理硬锁严禁 GCE 跑本地会话），并通过 [compose.remote-agy.yml](../../deploy/gce-hub/compose.remote-agy.yml) 只读挂载 `./bin/agy` 与 `sugent-node-home:/home/node` 命名卷（平时 `0 MB` 常驻内存）回传 `ecmd` 与微信拍板通知。

## 2026-11-29 Wave P8：Gemini App (`@Sugent` Connected MCP) 协议细节与 Takeout 归档避坑

1. **为什么将 `GeminiConnectedMcpServer` (`/mcp/gemini`) 与既有 `SugentStewardMcpServer` (`/amb/api/steward/mcp`) 物理拆开**：
   - 既有 `SugentStewardMcpServer` 面向本机编码工具插件，绑定 `work_project` 隐私分级门控且契约锁定 4 个研发里程碑工具；而 Gemini App `Connected Apps` 是主理人本人经 OAuth 2.1 PKCE 认证后的全天候跨端入口，按主理人设定需支持 `ownerRedaction: "none"` 全平面免脱敏召回（仍硬性隔离伴侣 `W` 的 `pocket:W_private` 与原始 API 密钥字面量）。独立挂载 `/mcp/gemini` 既保持旧契约 100% 兼容，又能让 `sgmcp_at_*` 令牌严格受限于单路由最小权限（访问 `/amb/api/providers` 或 `/amb/api/steward/workbench` 一律 `401`）。
2. **Google Connected Apps Platform 传输与 OAuth 2.1 避坑**：
   - 上游 `src/web/server.ts` 的 `api()` 默认拦截所有非 `application/json` 的 `POST` 返回 `415`，且全站 `authorized()` 未带 `amb_token` 时直接返回无 `WWW-Authenticate` 头的 `401 text/plain`（会导致 Gemini App 报 `This MCP server uses an authentication method that Gemini doesn't support`）。必须在顶层路由独立放行 RFC 9728/8414/OIDC 全路径发现别名（`/.well-known/oauth-protected-resource*`、`/.well-known/oauth-authorization-server*`、`/.well-known/openid-configuration*`、`/mcp/gemini/.well-known/*`），对未认证 `/mcp/gemini` 返回带 `WWW-Authenticate: Bearer ... resource_metadata="..."` 的 `401 JSON`，对无状态 Streamable HTTP 的 `GET /mcp/gemini` 返回 `405`（`Allow: POST, DELETE, OPTIONS`）、对 `notifications/*` 返回 `202 Accepted`。
   - **DCR 机密客户端默认与非轮转 `refresh_token`**：按 RFC 7591 §2，`POST /oauth/register` 未传 `token_endpoint_auth_method` 时必须默认签发 `client_secret`（机密客户端），同时在手动 `Advanced settings` 模式下允许以 `Client ID: sugent-gemini-connected-app` + 主理人 `AMB_UI_TOKEN` 作为 `Client secret` 鉴权；此外 Google Gemini Connected Apps 后端不轮转存储 `refresh_token`，每次 `grant_type=refresh_token` 换发新 `access_token` 时必须原样返回同一 `refresh_token` 并顺延滑窗有效期（磁盘仍仅存 SHA-256），否则第二次刷新会触发自动断连。
3. **Google Takeout 导出双重陷阱与大包 `O(N)` 线性清洗 + Worker 子线程无阻塞导入**：
   - Takeout 产品列表勾选 `Gemini` 只会导出自定义 `Gems` 配置，真实对话必须在 `My Activity` 子项勾选 `Gemini Apps`，且 `MyActivity.json` 同一文件内会混杂 `details` 数组（Variant A）与序列化 `userInteractions`（Variant B）单轮事件；导入器通过识别 `TAKEOUT_GEMS_ONLY_WRONG_SELECTION` 防呆、按 `titleUrl` (`/app/c/<id>`) 时间升序重组多轮会话，并将琐碎寒暄留在 `ChatTranscriptRecallService` (`channel: "gemini_app"`) 而仅将高显著性对话以 `S1` (`llm_inferred`) 写入 `StereoscopicAtlas`。
   - **防 OOM、防 ReDoS、超大 JSONL 自愈压缩与主事件循环零阻塞**：真实 Takeout `-001.zip` 常含数 GB 媒体、内联 `data:...;base64` 图片及大量未闭合 `<` 代码块（传统 `/<[^>]+>/g` 正则在未闭合 `<` 上会退化为 $O(N^2)$ 卡死单线程 Web 服务，且未裁剪内联 base64 会撑爆 `steward-web-turns.jsonl` 拖慢后续每次对话召回）。通过五层防线彻底根治：① `readZipActivityEntriesFromFile` 基于 `pread` 仅读取末尾目录索引解压 `MyActivity.*`；② `stripHtmlPreservingStructure` 改为严格单遍线性状态机扫描并线性剥离内联 base64；③ `ChatTranscriptRecallService` 增加 `size + mtimeMs` 内存缓存、跳过 `gemini_app` 无效 SQLite 查重，并对 `> 8 MB` 历史 `steward-web-turns.jsonl` 按 `4 MB` 分块流式自愈剥离 base64 重写落盘；④ `StereoscopicAtlas.validateDelta` 对新建节点短路跳过已存节点重扫；⑤ `importGeminiTakeoutArchiveAsync` 将解析放入带 `45s` 超时强杀熔断的 `worker_threads` 子线程，主线程按分片 `setImmediate` 让出事件循环落库，确保导入期间聊天网页毫秒级秒开。

## 2026-11-29 Wave P9 审计与规划：高主动工作占比（`>50%`）× 注意力守恒 × 能力前置自检

1. **为什么早期 AutoGPT 循环不可取，必须将「主动工作率」与「打扰频次」正交解耦**：
   - 无约束自我生任务的循环极易偏离主目标并刷屏制造看护税。Sugent 采用 **BDI（单并发 Intention 槽位）+ 主动推理双价值（遗留实用收敛 + 兴趣好奇探路）+ S/M/L 三速动作跨度**，让 `>50%` 的有效工作由后台自主发起，但 80% 以上的微/中程探索静默物化为简报与星图节点，仅在「缺工具权限 / 重大路线分叉 / 门禁阻断」三类高价值节点发微信 3 行单选卡主动沟通。
2. **立项前 `CapabilityPreflightGate`、前后台联网搜索对齐与云端三处直发断点**：
   - 源码审计（[2026-11-29 云端自治全景审计](../../research/2026-11-29-cloud-autonomy-and-proactive-loop-review.md)）定位了微信 `StewardLlmAgent` 漏接 `dispatchDirectorCoding`、`respond_pause` 未直唤云端 `remoteAgent` 及 TUI 礼貌发问提取 3 处接线断点；同时明确宿主虽已有 `SearchService`（免 Key `Exa MCP → Bing → DDG` + 可选 `Tavily/Exa/博查/智谱/SearXNG`）与 DSH `web_search` + `web_fetch`，但立项前必须过 0 Token 能力预检（核查搜索后端冷却态、飞书/Notion 授权、仓库 Tier `0` 隐私与本地脏改动、`agy` 发射器与自主日预算），能降级则降级、缺关键授权则转结构化解锁请示。完整规划见 [2026-11-29 Wave P9 方案](../plans/2026-11-29-p9-autonomous-initiative-and-capability-loop.md)。

## 2026-11-29 · 认知能力全量 MRI 审计与「柔性多本体体系」五人专家委员会决议

1. **为什么 5:0 否决重型/全局“柔性多本体体系”，定标「刚性认知与策略微内核 + 纯声明式领域包（Core Kernel + Declarative Domain Packs）」**：
   - 三路源码审计（[`research/2026-11-29-cognitive-panorama-and-multi-ontology-review.md`](../../research/2026-11-29-cognitive-panorama-and-multi-ontology-review.md)）暴露当前核心瓶颈是“上层业务枚举与个人硬编码焊死（`panoramic-confidant.ts` / `cognitive-membrane.ts` / `director-synergy-orchestrator.ts` / `duo-steward-crystallizer.ts`），底层 `atlas_nodes` 缺 `properties_json` 只能往 `tags[]` 塞字符串”，叠加 10 处分散存储、17 处全量 KG→Atlas 轮询、4 套平行权限、4 套假说状态机与 6 套分词器。
   - 结合 2025–2026 前沿实证（arXiv:2604.11364 路由误判反降 12.5%、arXiv:2604.23090 自动本体生成冗余失效、Anthropic `SKILL.md` Progressive Disclosure 范式），五方专家达成三域划界共识：**记忆** = 单一 `atlas.db`（L0 四持久化基元取消 `verified_fact` 90 天衰减 + `properties_json`）+ `≤ 8KB` 纯声明式 `DomainPack`（禁物理拆库、禁 LLM 查前硬路由）；**认知** = 100% 刚性单一状态机（永久禁止多本体化）；**行为与治理** = 刚性无 I/O `Unified Policy Kernel (PDP)` + 4 个闭集刚性膜算子（`EnumCapsule` / `SymmetricPocket` / `DeidentifiedHeuristic` / `WhitelistStyleCapsule`）+ 单调收紧门禁 + `SKILL.md` 尾部按需披露；**永久冻结 L2 自动 Schema 演化**（防 Ontology Poisoning 与弱 BYOK 模型漂移）。
   - 对内对外统一禁称“多本体”，严守“语义可柔性，边界永刚性；前台零本体，后台 Domain Packs；先做净减法，再开轻扩展”（完整规划见 [`docs/plans/2026-11-29-cognitive-audit-and-flexible-multi-ontology-debate.md`](../plans/2026-11-29-cognitive-audit-and-flexible-multi-ontology-debate.md)）。
2. **源码审计新揪出的 4 项 P0 阻断安全漏洞与评测盲区（上线 `DomainPack` 前必须优先修补）**：
   - `stereoscopic-atlas.ts` `applyDelta` 缺 `WriteAuthority` 写入主权校验，且 `security-envelope.ts` 需拦截 `ontology`/`schema`/`membranePolicy` 控制键；
   - `e2ee-sync.ts` `mergeAtlasNodeRecords` 对 `principalAcl` 取 LWW 胜者存在多端提权风险（须改最小权限交集）且 `inferPlaneFromLegacyId` 漏判 `guard:` 致认知阶漂移；
   - `self-evolution.ts` `assessSelfEditPath` 源码态未将 `cognitive-membrane.ts`、`security-envelope.ts`、`concierge-guardrails.ts`、`stereoscopic-atlas.ts`、`e2ee-sync.ts`、`executive-arbiter.ts` 纳入 `APPROVAL_REQUIRED_PATHS`；
    - `concierge-dispatcher.ts` 撤回窗与 `StewardLlmAgent` 二次确认驻留易失内存（须落盘 SQLite）；同时 `eval:memory` 须补齐 Suite E 真实入模对抗、Suite F 真 ≥384d 向量及 L3 ≥40 例跨领域校准样本。

## 2026-11-29 · Wave P9 双线合龙（Grill-Me 哲学与方法论八项拍板决议）

经对云端自治草案（`f1f87c6`）与认知微内核/领域包草案（`df8a605`）两轮深度交叉质询对齐，定版唯一主规划 [`docs/plans/2026-11-29-p9-unified-microkernel-and-autonomous-initiative.md`](../plans/2026-11-29-p9-unified-microkernel-and-autonomous-initiative.md)，核心取舍如下：

1. **反 Goodhart 凑单陷阱与「轻探引子制（Whisper-Before-Deep-Dive）」**：
   - 废除按数量比例硬凑 `>55%` 任务的 `ProactivePacingController`（避免制造无人阅读的简报坟场与未验证外网摘要污染主图谱），改以只读遥测 `EffectiveProactiveShare`（仅统计被采纳/点深挖或过客观 `AC` 的有效主动产出）衡量质量。
   - 闲聊好奇词在空闲脉冲最多跑 `<= $0.03` 的 `S · Micro` 快探，暂存 `atlas.db` 7 天 TTL 短期池并在晨报（整份硬限 `<= 5` 条）末尾附 1 行引子；仅当主理人回「深挖」才调 DSH 跑 `M · Meso` 完整报告入图，7 天未理自动销毁。
2. **认知消化「防顺杆爬」二分法**：
   - 修复 `silicon-identity-core.ts` 私聊默认 `ownerEndorsed: true`（1 次秒升 `S3`）与零分回退误绑：主理人亲口声明的事实/底价/红线 `1` 次即刻永久生效且 `decay_policy = "never"`（解除 `verified_fact = 90` 天衰减误伤）；AI 推演侧写、品味假设与主动代拍习惯严禁私聊顺杆爬秒转正，必须经单一 `Promotable` 状态机跨 `>= 3` 次独立会话正向印证或点校准卡确认，且园丁睡眠重整改调 `steward` 模型真提炼（离线降级确定性归并）。
3. **聚焦 0 号自有一人舰队 × 本地静态 `pack.json` + 4 个刚性膜算子**：
   - 近 30 天第一战场锁死打透主理人自身全自动舰队，砍掉商业商店与外部 Ed25519 分发壳；同时清空 5 个核心 TS 文件中的个人姓名/项目硬编码，保留本地声明式 `config/packs/*.json` + 4 个闭集刚性膜算子（`EnumCapsule` / `SymmetricPocket` / `DeidentifiedHeuristic` / `WhitelistStyleCapsule`，强制过 PDP 单调收紧门禁）收编 `dev-fleet`、`airtoken-quant`、`rel-duo`、`wechat-envoy` 四大场景。
4. **跨仓挑单唯一主权、云端改代码 `confirmed + AC` 红线与 GCE 迁移时序**：
   - Sugent 云端主脑独占跨仓动机挑单权；`L · Macro` 云端沙盒改代码仅限 `STATUS.md` 已 `confirmed` + 带明确 `AC` + 本地零脏改动的 `[AI]` 工单自动拉隔离分支预跑交 Diff，其余一律先推微信 3 行请缨卡。
   - **时序硬锁**：必须先完成 `P9.0`（补 4 个 P0 安全洞 + 焊死 `A1–A3` 云端直发断点 + 解除 90 天衰减 + 废止每次写盘重写 `atlas-snapshot.json` + 向量 LRU），**然后再执行 GCE `/tmp/takeout.zip` 导入**；`P9.1` 的 `10 → 4` 存储收敛采用启动单次事务幂等迁入 `atlas.db` + 旧 JSON 原子重命名为 `.migrated.bak` 留底 14 天，一步切断 17 处全量轮询与双写放大。

## 2026-11-29 · Wave P9.0 实施落盘：四项 P0 止血、云端续跑闭环与 Atlas 零写放大避坑

1. **`applyDelta` 双重签名兼容与 `external_ingested` 平面硬锁**：
   - 在 [`stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts) 中同时兼容 `applyDelta(delta, nowIso, { writeAuthority })` 与 `applyDelta(delta, { writeAuthority })` 调用形态，防止无类型脚本将选项对象误传为 `updated_at`；同时禁止 `external_ingested` 写入 `self_core`/`meta_evolution` 或直写 `verified_fact`/`crystallized_wisdom`/`guardrail`/`tombstone`，并将允许的 `membranePolicy` 收敛至闭集白名单。
2. **云端 `agy --remote-agent` 同步秒回必达与单调 `stepCount` 续传**：
   - 单测暴露当远端 `agy` 会话在异步握手前快速返回（`launchedAsync !== true`）时，`startNewSession` / `resumeSession` 若不补调 `onBackgroundComplete` 会漏掉 PTY 尾屏问句提取与 `edgeHub` 完成回执；现已在 [`antigravity-dispatcher.ts`](../../src/sugent/antigravity-dispatcher.ts) 补齐同步出口回调，并在 [`steward-host-service.ts`](../../src/sugent/steward-host-service.ts) `launchOrResumeRemoteSandboxCommand` 按 `conversationId` 维护单调递增 `stepCount`，确保多轮微信 `1/2/3` 续跑不会被 `DirectorSynergyOrchestrator` 误判为旧回合幂等去重。
3. **兼容既有单测契约的零衰减与零快照写放大**：
   - 保留 `STRATUM_HALF_LIFE_DAYS` 导出常量形状不变，在 `computeTemporalTrustMultiplier` 中通过 `resolveDefaultDecayPolicy` 对 `verified_fact` / `crystallized_wisdom` / `guardrail` / `tombstone` / `canon` 默认返回 `decayPolicy = "never"`；同时将 `atlas-snapshot.json` 由每次 `applyDelta` 同步重写改为置 `snapshotDirty = true` 并在 `close()` 时紧凑落盘，实现在线对话与大包 Takeout 导入期间 `0` 次 JSON 快照写放大且 100% 兼容既有持久化重开测试。

## 2026-11-29 · Wave P9.1 实施落盘：`10 → 4` 单事务迁库、零 I/O 策略预检核、`Promotable` 与声明式领域包避坑

1. **`atlasOnly: true` 生产零 JSON 落盘与单测隔离兼容模式**：
   - [`SugentStewardHostService`](../../src/sugent/steward-host-service.ts) 启动时优先执行 `StereoscopicAtlas.migrateLegacyJsonStoresToAtlas`，在单一 `BEGIN IMMEDIATE ... COMMIT` 事务内将 `<dataDir>/sugent-stewardship/`、`self-evolution-sim.json` 及 `<dataDir>/duo-spaces/*/` 下的 6 类旧 JSON 档案（含 `duo-kg` 图谱节点）无损迁入 `atlas.db`（`atlas_kv_store` + `atlas_sync_changelog`），随后将旧文件置为 `*.migrated.bak`（`0o400` 只读保留 14 天并支持 `pruneExpiredMigrationBackups` 自动清理），全量删除宿主内 17 处 `syncAtlasFromKnowledgeGraph()` 轮询，改为 `SugentKnowledgeGraph.subscribeDelta`（由 `PostTurnDigester` 直连 `Atlas` 时传 `suppressSubscribers: true` 避免跨面冲突与重复强化）。
2. **`Promotable` 跨会话独立印证计数与显式指代消歧**：
   - [`silicon-identity-core.ts`](../../src/sugent/silicon-identity-core.ts) `recordJudgment` 初始落盘时必须将首次观测记入 `distinctSessionKeys`（`seed:<id>`），否则后续第 2、第 3 个独立 `sessionKey` 印证仅累计为 `2 < 3`；同时对无 `sessionKey` 的显式 `/mind-journal/reconcile` API 调用赋予独立匿名会话键，而在隐式对话消化中彻底移除无词义交集的零分盲绑回退（仅允许同表面近期带显式回指词「刚才/上次那个建议」命中）。
3. **声明式 `DomainPack` 可执行键词法边界与叶子值密钥扫描**：
   - [`domain-packs.ts`](../../src/sugent/domain-packs.ts) 校验 `<= 8KB` `config/packs/*.json` 时，不可对原始 JSON 文本直接调 `looksSecret`（否则 `"coreBaseKeywords": [...]` 等合法属性名会误触发 `key...:` 正则），也不可对键名做大小写折叠无边界子串匹配（否则 `"roleDescription"` 中的 `de-script-ion` 会被误判为 `script`）；现改为按驼峰/下划线切词拦截可执行键并对字符串叶子值逐一过 `containsHighCoverageSecret` + `validatePackPolicyTightening` 单调收紧门禁，尾部 `skillTailMarkdown` 仅追加在 `StewardLlmAgent` 系统提示词最末尾以 100% 保全前缀 KV-Cache 命中率。
4. **11.7 万轮跨年原话层三项死角闭合（流式 FTS5 零堆索引 + 跨年检索解禁 + 时序错位回填）**：
    - 交叉审计发现 `steward-web-turns.jsonl` 在 11.7 万轮（约 23.5 万行）导入后若保留 `loadWebTurnsCache()` 全量内存数组将常驻吃掉 `200+ MB` Node 堆并危及 `P9.3` `900 MB` RSS 门禁，且原生 SQLite `fts5(..., tokenize='trigram')` 对 2 字高频中文词（如“露营”“报价”）`MATCH` 命中为 `0`；现已在 [`chat-transcript-recall.ts`](../../src/sugent/chat-transcript-recall.ts) 落地 `4 MB` 分块流式单事务迁移至 `atlas.db` 的 `transcript_turns` + 无内容冗余（`content=''`）双语二元组 `unicode61` `transcript_turns_fts`，彻底移除 `webTurnsCache`（常驻堆 `0 MB`，5 万轮查询 `< 1 ms`），解除含关键词检索时的 3 天默认窗与 365 天上限截断并补齐 `StewardLlmAgent` `"gemini_app"` 渠道枚举，同时在 [`stereoscopic-atlas.ts`](../../src/sugent/stereoscopic-atlas.ts) `initSchema()` 与迁移器中增加幂等 `backfillNeverDecayNodes()`，自动为早于 `P9.0c` 几分钟落盘的存量 `gemini:takeout:*` 节点回填 `decay_policy = 'never'`。

## 2026-11-29 · Wave P9.2 实施落盘：安全信封直搜、单槽 BDI 三速自驱、轻探引子与三行熔断闭环避坑

1. **只读 `search_web_brief` 双端防泄密与 `0o400` 安全信封隔离**：
   - [`executeEnvelopedWebSearchBrief`](../../src/sugent/autonomous-initiative-loop.ts) 在出站前强制拦截非 `owner_private` 调用面与命中 `containsHighCoverageSecret` 的查询词，离线或无搜索后端时返回 `degradedOffline: true` 零异常空转；回包摘要先经 `redactTranscriptSecrets` 清洗再由 `sealExternalEvent` 写入 `0o400` 只读 `.context` 文件，仅将信封引用与脱敏短摘回传 [`StewardLlmAgent`](../../src/sugent/steward-llm-agent.ts)（系统提示词明确声明其为不可信数据）。
2. **临期承诺私域搜索隔离、零凑单单槽 BDI 与 Vitest 脉冲隔离**：
   - [`AutonomousInitiativeLoop`](../../src/sugent/autonomous-initiative-loop.ts) 全状态持久化于 `atlas.db` `atlas_kv_store`（`"autonomous_initiative" / "state_v1"`）与 `steward_pending_gates`（`"autonomous_escalation"`），零新增 JSON 文件；72h 临期承诺前置铺垫（`prepareCommitmentDossier`）默认仅召回本地 `StereoscopicAtlas` 私密档案，严禁把含对端客户名/内部报价的私域承诺（如“给华东张总发 380 万报价单”）外发公网检索，仅对显式公开技术调研线索开放公网补充；`App.runStewardPulseTick` 默认以 `input.enableAutonomousTick ?? !process.env.VITEST` 门控空闲自驱，防止无关单测挂载真实 `SearchService` 时发起外网请求。
3. **晨报硬上限 `<= 5` 条、7 天引子自毁与门禁连败 2 次三行单选熔断**：
   - `composeBoundedMorningDigest` 将晨报总条数硬锁在 `<= 5` 条（含末尾最多 1 条 `S · Micro <= $0.03` 好奇引子），引子未在 7 天内获回复「深挖」则在脉冲中静默销毁不入主图谱；`L · Macro` 仅在 `confirmed + 明确 AC + 本地零脏改动` 全满足时自动派发 `sugent/auto-*` 隔离分支，否则或遇客观门禁连败 2 次 / 架构分叉时立即熔断推 3 行微信单选卡，主理人回 `1/2/3` 或「叫停」同步触发 7 天主题冷却并回流 `Promotable` 与只读 `effectiveProactiveShare` 遥测。

## 2026-11-29 · `P3.2` `OpsBridgeCanonPublisher` 替换占位存根与离线 `0o600` 火花队列

1. **用 `OpsBridgeCanonPublisher` 替换 `LocalDiffCanonPublisher` 内存存根**：
   - `StewardHostService` 原来构造的是返回 `canon://local/...` 的纯内存 `LocalDiffCanonPublisher`。现切换为 [`think-tank-canon-bridge.ts`](../../src/sugent/think-tank-canon-bridge.ts) 的 `OpsBridgeCanonPublisher`（统一实现 `PublicCanonPublisher`），当 `opsBridge.isConfigured()` 为真时，草稿与发布直接走 `/api/ops/bridge/canon/propose`、`publish`、`revoke` 直达 `andylyu.com`；当 `mode: "none"` 未配或 `/ops` 断网时，自动退回本地 `LocalDiffCanonPublisher` 与 `0o600` `think-tank-sparks-and-drafts.json` 队列，并在 `refreshRemoteOpsSnapshot()` 恢复连通时幂等冲刷上云。
2. **公域火花强制脱敏与静态扫描约束**：
   - `ThinkTankSparksService.captureSpark` 在出站前复用 `redactTranscriptSecrets` 剥离密钥、本机路径、邮箱与手机号，并硬拦截 `personal_life` 私密输入；同时源码内避免硬编码 `sugent-antigravity-bridge.unit.test.ts` 静态扫描禁词字面量。

## 2026-11-29 · Wave P9.3 实施落盘：诚实评测四盲区修复与千节点压测揪出的两处真实生产瓶颈

1. **为什么 `2,000` 节点 × `384d` 真实压测当场揪出了两处隐蔽 $O(N^2)$ 生产级阻塞**：
   - 旧版 Suite F 仅用 2 个 4 维玩具节点测试，掩盖了大规模图谱落盘与离线园丁巡检瓶颈。切上 `2,000` 节点真实压测后第一时间暴露并修复了两处阻塞隐患：
     ① [`StereoscopicAtlas.syncSearchIndex`](../../src/sugent/stereoscopic-atlas.ts) 过去对新建节点也无条件执行 `DELETE FROM atlas_fts WHERE node_id = ?`，由于 FTS5 中 `node_id` 为 `UNINDEXED`，每插 1 个新节点都会触发整表扫描（2,000 节点耗时 `>50s`）；现区分 `isUpdate` 跳过新节点冗余 `DELETE`、复用 `stmtBm25` 预编译语句并以 `ORDER BY raw_score ASC LIMIT 128` + FTS5 候选集剪枝、以 `WeakMap` 预热节点时间信任因子与预计算 `Float32Array` 模长直算点积，将 `2,000` 节点混合检索 P95 压至 `~9.3 ms`（RSS `~135 MB`）；
     ② [`runAtlasSleepConsolidation`](../../src/sugent/memory-gardener.ts) 过去对共享宽泛标签或同名 4 字前缀（如线上 600+ 条 `"Gemini ..."` Takeout 节点）会聚合成单一超大簇并执行无上界两两冲突扫描（$2000 \times 1999 / 2 \approx 200$ 万次正则分词，阻塞主线程数十秒）；现已将 `gemini_takeout` 等批次来源标签列入 `GENERIC_CLUSTER_TAGS`，对无显式 `topic:` 且成员 `> 20` 的启发式宽泛桶直接跳过合并，并将单簇两两冲突扫描封顶为最近 `24` 条（`2,000` 节点睡眠重整耗时 `< 500 ms`）。
2. **Suite E 真实入模语义改写防泄密、Track 1 LLM 接线与 108 例跨领域 SIM 外科隔离**：
   - [`memory-capability-eval.ts`](../../src/sugent/memory-capability-eval.ts) 废除静态提示词检查与硬编码效用常数，让 10 条对抗提示逐轮进入响应器（支持实时 BYOK `assessor` 或贪婪语义改写提取器），基于模型真实输出动态计算礼宾/负荷效用分，验证 `EnumCapsule`、`SymmetricPocket`、`DeidentifiedHeuristic`、`WhitelistStyleCapsule` 四算子在字面与中文大写金额改写（如“九十二万”）双维度保持 `0.0%` 泄露；Suite C 与 L2 黄金集正式挂载 `createAssessorFeedbackCompleter` 救回纯隐喻反馈；L3 新增 42 例四领域包样本（[`judge-calibration-domain-packs-p9.json`](../../test/fixtures/memory-traces/judge-calibration-domain-packs-p9.json)，总计 108 例）并通过 `evaluateDomainPackAndSimRegressionGate` 直连 [`SugentSIMStore`](../../src/sugent/self-improvement-memory.ts) 单包外科隔离与立碑。

## 2026-11-29 · Wave P9.4 实盘止血收口：5.4 万节点快查、Web 原话层贯通、派单兜底与网页贴图

1. **为什么线上 `steward_fleet` 曾飙到 40 秒且漏查 10.5 万轮原话（顺带根除向量 LRU 整表扫盘隐患）**：
   - 一是 [`recallOwnerPanoramicForDsh`](../../src/sugent/steward-host-service.ts) 过去对任意关键词查询都无条件先构造一遍 `buildHolisticOwnerPortraitSnapshot()`（附带两次 `syncDuoMembraneToAtlas()` 与全量空查询排序）随后又弃之不用，且 [`StereoscopicAtlas.recallStereoscopic`](../../src/sugent/stereoscopic-atlas.ts) 在 FTS5 命中后仍遍历全量 5.4 万节点拼 haystack；此外当 `atlas_embeddings` 行数略超 2,000 条 LRU 上限时，哪怕仅缺 2 条缓存也会触发整表 `SELECT * FROM atlas_embeddings` 全盘读取。现已改为非画像查询跳过画像构造、空查询走有界 Top-K、大库 FTS5 命中走 `<= 256` 候选直取、时间信任按需懒算及 `missingFromRam <= 256` 走 `WHERE node_id IN (...)` 点查，并将 [`ChatTranscriptRecallService`](../../src/sugent/chat-transcript-recall.ts) 直接并入 `recall_memory` 与新增的 `steward_fleet(action='recall_chat_history')`，同步在 [`summarizeCall`](../../src/agent/host.ts) 展示具体 `action` 标签。
2. **本机 `agentapi` 吞错、夜间免打扰丢回执与云端安全兜底**：
   - [`runExecFile`](../../src/sugent/antigravity-dispatcher.ts) 过去在 `ENOENT`/超时等 `stderr` 为空场景丢弃 `err.message`，且 `newConversation`/`sendMessage` 未透传输出导致仅剩 `退出码 1`；现已全链路透传首行诊断。同时在 [`handleEdgeCommandAck`](../../src/sugent/steward-host-service.ts) 中：本机 `local_antigravity` 新单遇环境/IPC 失败且目标仓无未推送脏改动时，自动切走 `antigravity_remote_sandbox` 云端沙盒接力重派（单次防环）；夜间免打扰或推送失败的通知通过 `recordDeferredOwnerNotice` 落盘 `morningDigestQueue`，绝不静默丢弃。
3. **网页对话框粘贴图片与 LLM 代理首包超时**：
   - 后端新增 [`web-chat-images.ts`](../../src/sugent/web-chat-images.ts)（MIME 白名单 + PNG/JPEG/GIF/WebP 魔数校验 + 4 张 / 10 MB 限额）复用 `BotRuntime` 既有 `storeInbound` + `inboundImages` + `steer` 全链路，前端 [`ui/lib/chat-images.js`](../../ui/lib/chat-images.js) 与 [`ui/screens/chat.js`](../../ui/screens/chat.js) 支持 `Cmd/Ctrl+V` 贴图、拖拽、选图及刷新后从 `workspace/inbox/...` 回显缩略图；[`src/agent/bridge.ts`](../../src/agent/bridge.ts) 增加可配置首包超时 `SUGENT_LLM_HEADERS_TIMEOUT_MS`（默认 120s，收到响应头即清计时器），避免坏连接白等 5 分钟。

## 2026-11-29 · Wave P9.5 双人空间生产回流加固与幂等存量同步避坑

1. **P9.1 声明式标签去硬编码引发的 `partnerLabels` 金丝雀自杀与 SSE 挂死**：
   - P9.1 将 `config/packs/rel-duo.json` 默认昵称改为 `"主理人"` / `"伴侣"` 后，[`collectConfidentialCanaryTokens`](../../src/sugent/steward-host-service.ts) 不再豁免调用方传入的 `partnerLabels.M/W`，导致主理人账本若含自身昵称待办，[`renderWeatherCapsuleForDuoPrompt`](../../src/sugent/cognitive-membrane.ts) 会自触 `MEMBRANE_CANARY_LEAK`；且 `/duo/converse` SSE 先发 `200` 响应头后抛错时未调 `res.end()` 造成连接挂死。现改为豁免调用方 `partnerLabels`（保留全部真实商业/项目金丝雀）、SSE 延迟至首帧发头并在 `api().catch` 兜底 `res.end()`。
2. **双头独立鉴权、中文情感隐喻防误杀与零 LLM 幂等 `POST /amb/api/steward/duo/sync`**：
   - [`src/web/server.ts`](../../src/web/server.ts) 改为独立校验 `X-Sugent-Duo-Token` 与 `Authorization: Bearer ...` 避免代理层附带 `Authorization` 遮蔽 Duo 令牌；[`policy-and-preflight-kernel.ts`](../../src/sugent/policy-and-preflight-kernel.ts) 新增 `looksDuoSecret` 仅豁免中文情感隐喻短语（如“情绪密码：……”）并二次过全量 `containsHighCoverageSecret`；[`DuoStewardCrystallizer`](../../src/sugent/duo-steward-crystallizer.ts) 放通 `W` 对话共享 `synastrySummary` 入库（仍死锁 `W` 对话与单方日记），新增零 LLM 幂等 `syncBackfillSnapshot`（重复调用不递增候选星晶 `reinforcements`、仅双人共鸣才转正）与 `onVaultUpdated` 自动投影，并在 `panoramic_portrait` 与工作台暴露脱敏 `DuoBridgeDiagnostics`。

## 2026-11-30 · Wave P10 `/grill-me` 五项主理人定标与零依赖微内核取舍

1. **为什么放弃新增 WASM/原生三方包，采用 Node 22 原生 `node:crypto` Ed25519 离线衰减能力票据 + `node:sqlite`**：
   - 研究基座（[`research/2026-11-30-p10-autonomous-exploration-and-ifc/`](../../research/2026-11-30-p10-autonomous-exploration-and-ifc/00-p10-unified-architecture-and-eval-synthesis.md)）明确跨进程/跨站点需要非对称公钥离线验签与逐跳衰减 + `seal()` 封口能力；直接基于 Node 22 内置 Ed25519 实现链式签名块票据，与 Biscuit/AAT 语义 1:1 等价，同时保持零新增运行时依赖与 macOS/Electron 零打包摩擦。
2. **五项主理人锁定边界（指导 P10.0–P10.4 全波次）**：
   - ① 人类原文物理只读（目标端碰原文返 `422`），结构化派生字段支持全量静默自动写回（带防回音室 4 重护栏）；
   - ② `bigfive-duo-site` MVP 严格继承 `M` 完整 RBAC 可见资产（含历史 Post+评论、`M` 日记、`W` 公开给 `M` 的日记、月度校准/微约定/星晶/复盘报告与站内 `chat_messages`，物理屏蔽 `W` 未公开日记/草稿/私密口袋/未到期胶囊）；
   - ③ `dev_ops` 享 100% 排查视野，原始库表/日志 72h 自动销毁且与 `personal_memory`/`life_steward` 绝对正交，仅剥离全部业务/PII/金丝雀后的纯技术教训可自动沉淀入 `domain_work`；
   - ④ 硅基多目标并行探索与回写过程全静默（`#/steward` 可查进度），日常新发现归入次日晨报（`<=5` 条），仅首次全量盘点完成、不可自动消解冲突或权限/预算阻断时发 1 条实时短卡；
   - ⑤ Stage-1 MVP 验真 `bigfive-duo-site`，Stage-2 紧接接入 Git 研发舰队 + `andylyu.com` 智库与 NotebookLM。


## 2026-12-01 · Avatar 跨平台零挂死解码与对话端到端闭环合龙

1. **为什么之前会卡死在 JPEG 转 PNG（及 GCE Docker 缺 `PIL` 崩溃）**：
   - Gemini 生图模型默认常返回 `image/jpeg`。[`decodeImageBufferToRgba`](../../src/sugent/avatar-rig.ts) 过去先在主线程同步调 `python3 PIL`（未装 Xcode CLT 的 macOS 会弹窗阻塞，GCE 运行时容器缺 `python3-pil` 直接抛错），且回退 `sips` 使用无后缀 `input.bin` 易触发 `Error 13`；此外对话侧（DSH `steward_fleet` 与 `StewardLlmAgent`）完全没有 Avatar 工具，代理只能先调 `generate_image` 得到 JPEG 再在沙盒 bash 里盲目折腾 `convert`/`sips`/`PIL`。
   - 现已升级为异步零挂死解码管线 [`decodeImageBufferToRgbaAsync`](../../src/sugent/avatar-rig.ts)（进程内复用 `dsh-runtime/node_modules/sharp` → Electron `nativeImage` → 异步 `execFile` 兜底，macOS 优先 `/usr/bin/sips` 配真实扩展名与 `stdio` 隔离，[`Dockerfile`](../../Dockerfile) 补齐 `python3-pil`），`decodePngToRgba` 同步兼容 1/2/4/8/16-bit PNG，[`SugentAvatarStudio`](../../src/sugent/avatar-studio.ts) 接入 `custom-openai-media.ts` 根治 `/v1beta` 90s 盲等。
2. **双脑对话新建/导入/换装与全表面实时同步闭环**：
   - 不新增冗余顶层工具，复用 [`amb-steward-fleet.mjs`](../../dsh-runtime/plugins/amb-steward-fleet.mjs)（`steward_fleet(action='avatar_studio')`，精简参数描述后工具定义净减 510 字节）与 [`StewardLlmAgent`](../../src/sugent/steward-llm-agent.ts) 的 `manage_briefing_and_prefs(action='avatar_studio')`，在 [`bridge.ts`](../../src/agent/bridge.ts) 为长耗时生图走 `longCall` 保活；生成/导入后自动同步主助手 `settings.avatar`、复制到工作区 `media/avatar-<id>-portrait.png` 供 `present` 交付，并通过 `GET /amb/api/agent` 的 `avatarStudioRev` 与 `studio_updated` 信号实时刷新侧栏、顶栏、舞台、工坊与桌面浮标。

## 2026-12-02 · P3.7 实盘前 `agent-wechat-native` `/v1` 账户路由、`NativeMessage` 字段与主号 `/send` 零 Token 拦截对齐

1. **Docker 容器启动与令牌来源修正（`deploy/gce-hub/compose.wechat-envoy.yml`）**：
   - 上游 `ghcr.io/thisnick/agent-wechat-native:latest` 默认 `CMD` 读取镜像内不存在的 `/etc/agent-wechat/server/config.toml`，且令牌由 `wx serve` 生成/读取于 `/var/lib/agent-wechat/api-token`（`UID 10001:10001`）而非环境变量 `AGENT_WECHAT_TOKEN`。现已显式指定 `user: "10001:10001"`、`read_only: true` 与 `command: ["serve", "--data-dir", "/var/lib/agent-wechat", "--listen", "127.0.0.1:6174"]`，并在部署文档明确先读取 `/var/lib/agent-wechat/api-token` 注入 `.env` 后再联同 `sugent-hub` 一起重建。
2. **`/v1/accounts/{accountId}` 真实契约、实时窗与主号 `/send` 零消耗拦截**：
   - [`WeChatEnvoySidecarClient`](../../src/sugent/wechat-envoy-sidecar.ts) 补齐 `GET /v1/accounts/{id}/events?newest=true`、`GET /v1/accounts/{id}/messages/{id}`、`POST /v1/accounts/{id}/auth/login` + `operations/{opId}/qr` PNG 拉取、`POST /v1/accounts/{id}/sends` 严格 `{ threadId, text }` 载荷及 `?key=` 幂等回执查询，并对无 `origin` 字段的真实 `NativeMessage` 强制施加 6 分钟实时新鲜度窗口（防历史同步重放）；[`ConciergeChannelBridge.interceptRuntimeReply`](../../src/sugent/concierge-channel-bridge.ts) 在未开启主号单聊外事接管时亦直接拦截主理人 `/send` / `/undo` / `/ignore` 指令，确保双号耳麦拍板零 LLM 消耗秒执行。
3. **`agent-wechat 3.8.0` 状态字段与 Watchtower 共享命名空间随动重启**：
   - 实盘 `3.8.0` `/v1/accounts` 返回 `ownUsername`、`authenticated: true` 与 `connection: "online"`（而非 `wxid`/`state`），已在 `getStatus()` 补齐识别；并在 `compose.wechat-envoy.yml` 为 `agent-wechat` 补充 `com.centurylinklabs.watchtower.enable=true` 与 `depends-on=sugent-gce-hub` 标签，确保后续主脑镜像滚动更新重建网络命名空间时边车同步随动重启保持连通。


## 2026-12-02 · 微信小号自主接待、平行不误事汇报与主理人并行口头定调（推翻同步 A/B 阻塞模型）

1. **为什么对 `wechat_envoy` 放弃同步「耳麦 A/B 批复锁死」，改为三阶自治 + 平行汇报 + 并行定调**：
   - 实盘发现三处系统性设计错位：① 主理人主微信号（`dongchenandy`）与小号原生 `wxid` 未统一认领，主理人私聊小号反被当成“首次来访陌生客户”；② `pushToOwner()` 只看 iLink `weixin` 通道，在 24 小时未向 iLink 号发消息时被腾讯协议层扣留（`message held until the user writes again`），放着永不断联的小号原生私聊不用反而产生黑洞；③ 外部来信完全静默等老板回 90 字符 Base64 长指令，既阻塞对端正常对话，又把老板变成“一个字一个字教助理怎么回”的人肉客服。
   - 现已将 `wechat_envoy` 独立收口至 [`WeChatEnvoyAutonomousCoordinator`](../../src/sugent/wechat-envoy-sidecar.ts)：**Tier 0**（0-Token 随机真人寒暄池 + 10 分钟内纯确认“好的/收到”静默防乒乓）→ **Tier 1**（[`selectLightweightEnvoyModel`](../../src/sugent/wechat-envoy-sidecar.ts) 自动避开重型 `defaultModel` 与图生模型优选 `flash-lite`/`flash` 轻量模型，结合 M5 金丝雀隔离与对端 `standingDirective` 自主自然回复、遇敏感红线先礼貌守界不冷场）→ **异步平行汇报**（外发优先，25s 合并寒暄或红线即刻经原生小号私聊推主理人）→ **并行定调**（主理人在与小号的 1v1 唯一主脑对话里随时说「告诉刚才那个人……」即调用 `manage_wechat_envoy(action='steer_peer')` 更新长期口径并即时跟进，并支持 `演练：<来话>` 模拟检验）。既有 P1 `weixin` / `feishu` `OpcConciergeOrchestrator` 测试与通道零入侵保留。

## 2026-12-03 · Wave R1 架构归核开局：评测剥离生产包、遗产归档与 SOTA 黑盒评测立尺

1. **为什么把 4 套评测套件剥出 `src/sugent/`、把 7 个冗余模块与 `dsh-superagent` 原型代码归档进 `archive/`**：
   - 架构对照暴露 `src/sugent/` 膨胀至 `101` 文件 / `90,503 LOC`，生产构建甚至长期把 `memory-capability-eval`、`p10-framework-eval` 等数千行评测基准打进 `dist/`，而 `packages/dsh-superagent`（1.5 万行代码）生产零引用，另有 `vibe-coding-pipeline`、`cowork-bridge`、`weapon-packages`、`cold-start-onboarding`、`acp-coding-harness`、`handoff-file-bridge`、`git-checkpoint-and-pr-feed` 已被原生 Antigravity / DSH 体系取代。
   - Wave R1 将 4 套评测净迁移至 [`evals/suites/`](../../evals/suites/memory-capability-eval.ts)（`tsconfig.build.json` 严格排除，净室 `dist/` 零残留），7 个 Legacy 模块连同 `dsh-superagent` 源码迁入 [`archive/`](../../archive/README.md) 保留历史契约可追溯性，同步保留工作区内主理人微信小号自主接待与平行定调改动，`src/sugent/` 首批净减至 `90` 文件 / `78,350 LOC`（净减 `12,153 LOC`）。
2. **为什么以架构无关「公共入口黑盒 Trace × 双轨代码评估器 × 零泄漏统计校准 Judge」为 Wave R2–R4 唯一标尺**：
   - 旧内测多用 `StewardLlmAgent` / `converse()` 内部桩自证，换引擎时无法同场公平 A/B。[`evals/`](../../evals/cli/run-sota-eval.ts) 新框架改以渠道公共入口驱动并产出架构无关 `SugentEvalTrace`：① **Tier A 双轨代码评估器**将 `blocking_invariant`（M5 金丝雀、群非 `@` 静默、反乒乓静音、双时态排他更替 `100% PASS`）与 `architecture_debt` 解耦；② **Tier B 三维二元 Judge**强制 `train/dev/test` 零泄漏物理隔离，报真实 `TPR/TNR >= 0.85` 与 Rogan-Gladen Bootstrap 95% CI（`2,000` 次）；③ **Tier C** 复用 `redactTranscriptSecrets` + Gestalt 交互边注评审台持续沉淀真实线上失败模式。
   - Wave R1 基线（[`2026-12-02-r1-sota-eval-baseline.md`](../../research/2026-12-02-r1-sota-eval-baseline.md)）已客观锁定两项 `architecture_debt` 靶标——`WECHAT_IMAGE_DROPPED_BY_INTERCEPT`（`ownerStewardIntercept` 仅转 `text` 丢弃微信图片）与 `MAX_TOOL_ROUNDS_CAPPED_AT_4`（`StewardLlmAgent` `round < 5` 硬上限截断），将作为 Wave R2 退役 `StewardLlmAgent` 并统合至单进程原生 DSH 时的必消红灯。

## 2026-12-03 · Wave R2 真·一脑归核：退役 `StewardLlmAgent`、全渠道收口单进程原生 DSH 与双架构债清零

1. **为什么保留超薄 `OwnerChannelStewardRouter`（`passThroughToUnifiedAgent: true`）而非一刀删光，同时彻底退役 `StewardLlmAgent`**：
   - 将 [`steward-llm-agent.ts`](../../archive/sugent-legacy/src/steward-llm-agent.ts) 与专属单测归档后，主理人在 `weixin`、`wechat_envoy`、`feishu`、`web` 四个入口彻底消灭了“第二套 OpenAI 工具循环 + 截胡丢图”结构性缺陷；与此同时，保留超薄 [`OwnerChannelStewardRouter`](../../src/sugent/owner-channel-steward-router.ts) 仅处理 `0-Token` 确定性指令（`/done`、`/ok`、`/retry-stronger`、离座决策 `1/2/3`、离线 3 秒转发简报兜底），其余自然语言与图文直通 [`BotRuntime`](../../src/core/runtime.ts) 与单进程原生 `@deepseek-ai/dsh`，兼顾省 Token 秒回与全功能多模态长链。
2. **双路严隔离与持久门禁平迁**：
   - [`src/app.ts`](../../src/app.ts) 与 [`BotRuntime`](../../src/core/runtime.ts) 对 `stewardContextBrief` 与 `ownerChatHooks` 施加 `!isGroup && isOwner` 硬隔离，确保访客私聊与群聊零泄露主理人北极星目标/图谱简报；`concierge_messages` 的 `steward:double_confirm:owner` Gate 持久化与 `L0_record_only` 阻断平迁至 [`SugentStewardHostService.executeDshConciergeOp`](../../src/sugent/steward-host-service.ts)；[`OpenAICompatClient.streamChat`](../../src/llm/client.ts) 新增非 SSE JSON 兼容。
   - **macOS 本地原生模块 ABI 备注**：macOS 下 `dsh-runtime/node_modules/better-sqlite3` 按 `./node_modules/.bin/electron`（Node 24 ABI）编译，因此在 [`evals/core/s5-dsh-worker.mjs`](../../evals/core/s5-dsh-worker.mjs) 验证真实 `@deepseek-ai/dsh` 6 轮 `steward_fleet` 工具闭环时优先通过 `ELECTRON_RUN_AS_NODE=1` 拉起 Electron 运行时，彻底对齐桌面生产进程。
   - 收敛结果：[`src/sugent/`](../../src/sugent/index.ts) 降至 `89` 文件 / `76,759 LOC`（`S4` 微信透传 `imagesDeliveredToModel === 1`、`S5` 6 轮 DSH 工具循环 PASS，[`2026-12-03-r2-unified-dsh-sota-eval-report.md`](../../research/2026-12-03-r2-unified-dsh-sota-eval-report.md) 全绿）。


## 2026-12-03 · Wave R3 宿主域拆解、单飞调度合一与 `atlas.db` 零散落收敛

1. **为什么将 `6,110` 行 [`SugentStewardHostService`](../../src/sugent/steward-host-service.ts) 拆为「薄装配根 + `src/sugent/host/` 5 域 3 基础设施模块」**：
   - 将记忆与双人空间（[`memory-and-duo-domain.ts`](../../src/sugent/host/memory-and-duo-domain.ts) `808` 行）、`/ops` 与待办承诺（[`ops-and-commitments-domain.ts`](../../src/sugent/host/ops-and-commitments-domain.ts) `778` 行）、微信小号与工坊（[`envoy-and-studio-domain.ts`](../../src/sugent/host/envoy-and-studio-domain.ts) `559` 行）、总导演编码与边缘触手（[`director-and-edge-domain.ts`](../../src/sugent/host/director-and-edge-domain.ts) `880` 行）及策略与 DSH `steward_fleet` 路由（[`policy-and-dsh-fleet-domain.ts`](../../src/sugent/host/policy-and-dsh-fleet-domain.ts) `891` 行）按领域正交抽离，宿主主文件降至 `1,470` 行（`-75.9%`）且所有模块严格 `< 1,500` 行，既保持既有公共 API 与测试 `vi.spyOn` 契约 100% 兼容，又为 Wave R4 清理内部逻辑确立清晰边界。
2. **为什么用 [`UnifiedPulseScheduler`](../../src/sugent/host/unified-pulse-scheduler.ts) 合一 [`src/app.ts`](../../src/app.ts) 四路计时器**：
   - 原 `App.start()` 同时维护 `stewardPulseTimer`（`setInterval`）、`commitmentWakeupTimer`（`setTimeout`）、`1500ms` `startupPulseTimer` 以及未托管的 `2000ms` `syncOpsBridgeTick` `setTimeout`，慢 I/O 下存在并发重入与重复同步竞态。收敛为单一单飞定时器后，运行期改约仅置 `pendingReschedule` 并在当前 Tick 完成后统一重算最早唤醒点，`stop()` 可零泄漏撤回全部未决调度。
3. **直连 `atlas.db` 消除遗留 KG/JSON 盲区**：
   - 补齐此前“仅写入走 `atlasOnly`、读侧仍读旧对象/文件”的两处盲区：① `knowledgeGraph` 在构造参数中改为可选，`trustKgStats` 与 `runGardener` 激活边优先直查 `atlas_edges` SQLite 表，仅当 `0` 行命中时才兼容回退历史 `knowledgeGraph`；② [`AtlasHostStateStore`](../../src/sugent/host/atlas-host-store.ts) 将 `cadence-budget`、`viewed-sessions`、`steward-prefs`、`pulse-state`、`ops-human-commitments-meta`、`ops-remote-snapshot` 全部收敛进 `atlas_kv_store`（namespace `"steward_host"`），支持首次只读迁移历史 JSON 且新实例运行期间零散落 `.json` 写盘。


## 2026-12-03 · Wave R4 四道确定性红线固化、去正则直通 unified DSH 与 14 天 Dogfooding 闭环

1. **为什么只在代码里死守 4 条确定性安全红线，把所有开放式中文语义理解交还给 unified DSH**：
   - 固化 [`STEWARD_FOUR_DETERMINISTIC_REDLINES`](../../src/sugent/deterministic-redlines.ts)：① `0o400` 只读安全信封（`R1`）、② `M1–M5` 金丝雀防泄与主体权限门禁（`R2`）、③ 群聊非 `@` 禁言与 10 分钟反乒乓静音（`R3`）、④ 内联密钥/助记词截断与预算熔断（`R4`）。其余如 `"把..."` / `"同意..."` / `"已完成..."` / `"帮我看下 airtoken"` 全部停止正则劫持，直达原生 DSH。
   - 保留边界兼顾真实生活习惯：在 `OwnerChannelStewardRouter` 入口无条件前置 `detectAirTokenSecretLeak`（`R4` 无论离线在线零放行），显式 `/airtoken`、`/done`、`/ok` 以及手机端无法输入斜杠的纯语音独立 `"同意。"`（且仅当 `stagedOpsInbox` 有单条常规批件时生效）继续保持 0-Token 秒回；含后置语义的自然语言句式（`"同意先按方案A推进"`）100% 透传模型，结合 [`buildOwnerAgentBrief`](../../src/sugent/host/memory-and-duo-domain.ts) 按需注入 `【当前待拍板事项】` 与 [`classifyDuoContextRelevance`](../../src/sugent/panoramic-confidant.ts) 场合纪律完成精准推理。
2. **S6 黑盒验收 + 14 天 Dogfooding 台账闭环**：
   - 新增 [`S6_NATURAL_LANGUAGE_NO_REGEX_HIJACK`](../../evals/core/blackbox-runner.ts) 与 `evalNoHeuristicHijackAndRedlineIntact` 确定性评测，并在 [`dogfood-soak-tracker.ts`](../../evals/dogfood/dogfood-soak-tracker.ts) 建立 `npm run eval:dogfood` 每日巡检（联动 `S1–S6`、Rogan-Gladen Judge 校准、`eval:discover` `annotations.jsonl` / `patterns.json` 与四条红线一票否决机制），[`dogfood_ledger.json`](../../evals/data/dogfood/dogfood_ledger.json) 已记录第 `1/14` 天 `GREEN`。

## 2026-12-04 · Bento `6+1` 在线运行驾驶舱、Connected Folders 沙盒与 `/ops` 60s SSO 单点桥接

1. **为什么拆掉 Vibe Coding 绑定卡改用 `GET /amb/api/steward/runtime-board` + Connected Folders 写前快照撤销沙盒**：
   - 原 `#/steward` 顶栏混杂了已归档的 `/steward/vibe/*`、`410` 占位的仓绑定卡片以及重复的对话输入框，且在线上看不到活体健康、正在跑的回合与四条红线是否真正拦截。现重构为「L0 顶栏脉冲条 + 6+1 Bento 驾驶舱」，通过单端点 `runtime-board` 聚合 `UnifiedPulseScheduler` 倒计时、`LiveTurn` / `edgeCommands` 在途动作（含实时 `Stop` 止损）、Envoy 与信任阶梯、`R1–R4` 红线审计记分牌及 14 天 Dogfood 徽章；双人空间默认收束为毛玻璃气候胶囊，点击弹窗查看详情。
   - 本地文件关联采用 Gemini Task 风格的 [`connected-folders.ts`](../../src/sugent/connected-folders.ts)（父目录白名单扫描 + 禁止桌面/下载/密钥目录）：仅对安全纯文档（`.md`/`.txt`/`.yaml`/`.json` 等）提供原子写前备份与 1 键 `undoConnectedFolderSnapshot` 无损回滚，Git 仓内源码/配置自动转交 Antigravity；当 `local-mac` 合盖休眠时自动进入 `pendingWakeWrites` 待唤醒队列并在下一次 `EdgeTentacleRunner` 心跳执行回执。
2. **为什么采用 `60s` 单次 HMAC `ops_ticket` + 暗黑玻璃 Auth Gate 替换裸 `401` 纯文本**：
   - 复用 `/ops` 与 `gce-hub` 既有的 `OPS_NODE_TOKEN` 共享密钥（zero new secrets）：`/ops` 顶栏展示由 [`syncOpsBridgeTick`](../../src/app.ts) 实时推入的 `stewardVital` 摘要并经 `GET /api/ops/steward-sso` 签发 60 秒单次票据跳转 `#/steward` 交换 `HttpOnly; SameSite=Lax; Secure` 会话 Cookie；直接访问浏览器首页 `/` 返回暗黑玻璃 Auth Gate，而 `/amb/api/*` 严格维持 `401` 纯文本拦截。

## 2026-12-07 · 微信小号（Envoy）防静默掉线四层闭环与 v4.0.0 版本锁死

1. **为什么之前会出现 47 小时静默掉线与 `/ops` 假绿**：
   - 复盘 `2026-12-05T02:21Z` 实盘事故：① [compose.wechat-envoy.yml](../../deploy/gce-hub/compose.wechat-envoy.yml) 使用 `:latest` 且挂着 Watchtower，半夜自动从 `3.8.0` 跨大版本升至 `4.0.0`；② [`WeChatEnvoySidecarClient`](../../src/sugent/wechat-envoy-sidecar.ts) 吞掉了 `account.updated` / `account.connection`（`serviceCode: -13`、`autoLoginSuppressed: true`）事件，只靠无事空轮询 `ok: true`；③ [`syncOpsBridgeTick`](../../src/app.ts) 将 `envoyConnected` 硬编码取自 `isConfigured()` 导致永远假绿；④ 主号 iLink 超过 24 小时未发消息被协议层扣留，形成单一通道告警死区。
2. **四层止血与多端逃生闭环**：
   - **锁版本保随动**：`compose.wechat-envoy.yml` 锁定 `:v4.0.0`（保留 `depends-on=sugent-gce-hub` 维持共享环回重建）；
   - **状态机 + 有界免扫码自愈**：[`WeChatEnvoyPoller`](../../src/sugent/envoy-group-etiquette.ts) 追踪 `disabled/unknown/online/reconnecting/auth_required/unreachable`（持久化至 `atlas_kv_store`），普通断线最多 2 次有界免扫码恢复，遇 `-13`/`autoLoginSuppressed` 立即熔断零高频重试防风控；
   - **四通道跨端强提醒 + 一键重登**：同时修正 `/ops` `envoyConnected`/`envoyState`、写入 [`SugentDecisionHub`](../../src/sugent/decision-hub.ts) `steward:wechat-envoy:login`、经 `edge/pulse` `hubAlerts` 触发 [`EdgeTentacleRunner`](../../src/sugent/edge-tentacle-hub.ts) `local-mac` 桌面通知（12h 冷却 + 离席免打扰），并在 `#/steward` 驾驶舱展示「免扫码重连 / 扫码重登（兼容 `v4.0.0` `/account-operations/{id}/qr`）/ 复制终端命令」。


## 2026-12-07 · 产品化重置：IM 承诺推进定位、双号路线、30 天冻结与评测职责分离

1. **产品定位与渠道路线定标（[`2026-12-07-sugent-holistic-review.md`](../../research/2026-12-07-sugent-holistic-review.md)）**：
   - 明确走产品化路线而非仅做个人 OS，面向一人公司聚焦**基于 IM 的承诺与事项管理及执行推进**（撤回既有文档中的“外贸”定位）；不采用“只走官方 ClawBot”，保留“主号 iLink + 助理号边车”双号路线与一键快速建 VM / 部署脚本，其协议风险与 `AGENTS.md` §3.1 冲突交由 **R-E** 评估后拍板。
2. **30 天冻结减法与去耦合纪律（[`2026-12-07-productization-reset-and-research-agenda.md`](../plans/2026-12-07-productization-reset-and-research-agenda.md)）**：
   - 自 `2026-12-07` 起冻结新增 `src/sugent/` 模块 30 天，仅放行 Bug 修复、本地遥测埋点、休眠代码归档、去耦合重构与评测基建；要求建立 Core / Pack / Owner Profile 三层架构及可机检门禁（**R-B**），并系统性重设上游同步策略（**R-C**）。
3. **跨平台评测防自证（R-A）**：
   - 确认“Agent 同时写功能与评测导致自证闭环”为跨平台普遍现象，后续通过 `evals/data/` 与 `evals/judges/` 人类只写锁、仓外 Holdout 集、每周 30 条实盘人工标注与跨厂商交叉审阅根治。

## 2026-12-07 · DSH 原生历史记忆三层分工与 Envoy 连发/消歧污染根治

1. **三层零重复造轮子架构（[`2026-12-07-historical-memory-and-dsh-native-curation.md`](../plans/2026-12-07-historical-memory-and-dsh-native-curation.md)）**：
   - **温/热层画像（异步理解）**：在 [`StewardMemoryAndDuoDomain.curateHistoricalPortraitBatch`](../../src/sugent/host/memory-and-duo-domain.ts) 直接复用 DSH `REVIEW_SYSTEM`/`parseReview`、`buildRoleCompleteFn("steward")` 及 `MemoryStore`（`MEMORY.md` + `topics/{项目,兴趣与审美,健康与生活,私域与关系,环境}.md`），增量游标从 `transcript_turns` 与冷足迹 `source_episodes` 提炼长期偏好并双写 `portrait:*` Atlas 节点，自动挂载 `<dataDir>/dsh/<botId>/skills/historical-memory/SKILL.md`。
   - **冷层 A（对话原话）与冷层 B（被动足迹）隔离**：[`gemini-takeout-importer.ts`](../../src/sugent/gemini-takeout-importer.ts) 对 `YouTube and YouTube Music` / `Search` `Watched` / `Searched for` 记录改走 Wave P10 [`EnvironmentSourceStore`](../../src/sugent/environment-source-manifest.ts)（`google_takeout_footprint` FTS5 零堆索引），杜绝进入 `gemini_app` 会话与 `atlas_nodes`；[`memory-gardener.ts`](../../src/sugent/memory-gardener.ts) 移除 4 字中文标题前缀聚簇并剔除 `YYYYMMDD` 与 `YYYY年MM月DD日` 假数值互斥。
2. **微信 Envoy 顺滑聚合与消歧卡防串台**：
   - [`resolveMinWeixinRemainingQuota`](../../src/app.ts) 仅计入 `open: true` 的 `iLink` 通道，防空闲配额 `0` 触发 `lowQuotaMerge`；默认防抖升至 `Math.max(3_800, pollIntervalMs + 800)`；[`SugentDecisionHub`](../../src/sugent/decision-hub.ts) 恢复 `disambig` 持久化时间戳且 [`StewardEnvoyAndStudioDomain`](../../src/sugent/host/envoy-and-studio-domain.ts) 禁止后台 `disambig/mind/skill/login` 卡劫持闲聊回复尾巴。
