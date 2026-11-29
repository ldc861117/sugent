# Sugent 全景知己意识统合、双人主权回流与准则自治升级方案（Wave P6）

- **规划日期**：2026-11-28
- **状态**：主理人已确认能力结构与 6 条定版处世准则，进入实施与验收闭环
- **前置基座**：[`Wave P4 立体记忆与硅基个体`](./2026-11-28-stereoscopic-memory-and-silicon-individuality.md) · [`Wave P5 立体记忆原生归一与校准评测`](./2026-11-28-p5-holistic-memory-elevation-and-calibrated-evals.md)

---

## 0. 新特性「商业策略自省四问」门禁（AGENTS.md §3.3 强制核验）

| 自省维度 | 核心拷问 | 本方案的守线与商业落位 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 属于“开源引流基座”还是“商业付费增值”？相比大厂办公全家桶优势在哪？ | **开源引流基座**：`PanoramicConfidantEngine` 三阶立体人像推演、跨入口主脑意识归一（消除 Web DSH 沙盒与顶层管家裂痕）、诚实劝阻（`earnest_pushback`）与私密红线防侧漏全部开源透明。<br>**商业付费增值**：`duo-relationship-steward` 双人关系星晶/合盘/M侧自省安全回流（严锁伴侣 `W` 私密口袋）与跨端无损 E2EE 认知同步构成个人与家庭长期订阅的核心情感与主权壁垒。大厂办公助手只能做“工单清点员”，Sugent 交付“懂你全局软肋与原则、对外守密自如、对内敢讲真话”的终身知己幕僚。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否顺利通过 macOS 公证 / Windows 签名 / 企业安全审计？有无硬编码密钥或封号隐患？ | 100% 纯 TypeScript 端侧逻辑与既有 `127.0.0.1` Loopback `AgentBridge` 薄插件扩展，零新增原生依赖、零硬编码凭据、零触碰非官方协议代码，完全兼容 `app.asar` 只读公证签名与企业审计。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后，单机 BYOK 核心闭环是否依然完整自洽？ | 在 `mode: "none"` 离线或无在线 LLM 端点时，三阶立体侧写、双人 `M+共创` 记忆召回、场合相关性门控（`classifyDuoContextRelevance`）、冲动熬夜/偏航认真劝阻与人际秘密脱敏均具备 100% 确定性本地引擎回退。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否符合“无状态边缘服务 + 端侧重逻辑”，确保日常运维负担趋近于零？ | 零新增后台守护进程或外部存储服务，直接复用既有 `StereoscopicAtlas`、`DuoStewardCrystallizer` 与 `amb-steward-fleet` 回环桥，单容器 `gce-hub` 零配置平滑热升。 |

---

## 一、主理人拍板的 6 条定版能力与处世契约

1. **全景贯通，绝不分身失忆**：面向主理人（`owner:M`）的一切私域入口（微信、飞书、网页 DSH 对话窗、管家工作台）共享同一颗全景大脑——打通项目意图、五维账本、立体图谱、跨天对话，以及 `duo-site` 中属于共同星晶/微约定/合盘底色与 `M` 个人侧记录（**物理死锁伴侣 `W` 未公开私密口袋，零越界读取**）。
2. **敏锐知己式主动侧写**：告别“仓库盘点员”式的列表复述与“对你本人了解为空”的机械回答；主动从行为轨迹、作品布局、边界取舍与关系互动中折射二阶性格、动机与内在张力，诚实区分「已核实事实」与「我读出来的你（欢迎纠偏）」。
3. **后台算总账，前台看场合**：感情气候、双人约定与精力余量常驻后台参与全局权衡；前台严格区分场合——纯公事/纯技术探讨且无实际冲突时绝不生搬硬套感情话题歪楼，仅在排期透支、撞上共同约定或探讨个人状态/规划时自然融入。
4. **顺势抛 1～2 个具体好奇，拒绝填表盘问**：遇到认知空白时，严禁抛出“请填写职业/习惯/目标/雷区”挂号单式问卷，而是在对话气口顺着已知线索自然提出 1～2 个具体而有洞察力的小好奇。
5. **认真劝阻，拒绝愚昧遵从**：面对深夜透支熬夜、主线未收口强开新坑、或违背双人约定/自身硬红线的冲动指令，不再“提一句免责声明就盲从执行”，而是认真拽住主理人算清全局代价并给出诚实替代建议（如先收入备忘冰盒），待主理人显式清醒确认后才放行。
6. **死守秘密底线，对外周旋自主裁量**：“有个秘密别告诉某人”自动剥离出对外对端备注并锁入私密红线黑名单（确保外事提示词零秘密字眼残留）；在严守零泄密硬红线前提下，赋予外事信使按对端熟络度与语境自主决定寒暄绕开或得体挡驾的自由度。

---

## 二、模块化实施拆解（`P6.1`–`P6.5`）

| 子项 | 核心涉及模块 | 关键工程交付 |
| :--- | :--- | :--- |
| **`P6.1` 全域主脑归一与 `duo-site` 主权回流** | `src/sugent/duo-steward-crystallizer.ts` · `src/sugent/steward-host-service.ts` · `src/agent/manager.ts` · `dsh-runtime/plugins/amb-steward-fleet.mjs` · `src/app.ts` | 持久化 `duo` 合盘摘要（`synastrySummary`）与 `M` 侧日笺/月度复盘；暴露 `getOwnerDuoPanoramicView`（含全部已晶化/候选星晶、微约定、复盘报告与 `M` 侧记录，硬断言零读取 `W` 私密口袋）并同步入 `StereoscopicAtlas`；打通 DSH `recall`、回合后消化与 `steward_fleet(action='panoramic_portrait' \| 'recall_memory')`，彻底消除“容器沙盒读不到 `/data` 图谱与账本”的双脑裂痕。 |
| **`P6.2` 三阶立体知己侧写与自然好奇引擎** | `src/sugent/panoramic-confidant.ts` · `src/sugent/steward-llm-agent.ts` · `src/sugent/steward-conversation.ts` | 构建 `buildHolisticOwnerPortrait`（一阶确凿脉络 + 二阶行为折射人像 + 三阶当下状态与 1～2 个具体好奇点），接入 `StewardLlmAgent`、`StewardConversationEngine` 离线回退与 DSH 记忆召回。 |
| **`P6.3` 后台总账 × 前台场合相关性门控** | `src/sugent/panoramic-confidant.ts` · `src/sugent/steward-llm-agent.ts` | 实现 `classifyDuoContextRelevance`：后台常驻双人天气与约定权衡，前台在纯公事无冲突场景保持主题聚焦不歪楼，仅在冲突或个人/关系议题下自然唤起。 |
| **`P6.4` 冲动/偏航认真劝阻与清醒确认闸门** | `src/sugent/silicon-identity-core.ts` · `src/sugent/steward-llm-agent.ts` · `src/sugent/steward-conversation.ts` | 升级 `SILICON_CHARTER_V1` 与 `detectLoyalDissentSignal`（覆盖深夜熬夜冲动、主线未收口强开新坑、撞双人约定/红线），支持 `requiresConsciousConfirm` 先拦一道并暂存备忘，显式确认（如“我想清楚了继续”）后放行。 |
| **`P6.5` 人际秘密锁死与外事自主周旋 + 门禁合龙** | `src/sugent/post-turn-digester.ts` · `src/sugent/cognitive-membrane.ts` · `src/sugent/concierge-channel-bridge.ts` · `scripts/verify-sugent.mjs` | 自动识别“别告诉某人/保密”语句锁入 `owner_life` 硬红线并从 `M5` 对端细则中剥离秘密本体；在 `M5` 注入对端熟络度态势与自主周旋授权，保持金丝雀 `0.0%` 泄露；新增专项单测与 `verify-sugent.mjs` 第 34 节契约门禁。 |
