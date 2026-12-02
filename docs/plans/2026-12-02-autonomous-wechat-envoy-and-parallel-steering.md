# 2026-12-02 微信小号自主接待、平行非阻塞汇报与并行口头定调方案

## 一、商业策略自省四问（Pre-Plan Commercial Reflection Gate）

1. **付费锚点（Why Pay & Moat）**：
   - 本次升级将微信小号从「事事停机请示的传声筒」重塑为**三层自治外事分身 + 平行不误事汇报 + 并行口头定调**，同时把原生微信小号打通为主理人 7×24h 零配额锁定的主力幕僚通道，直接放大 Sugent 的**防社死红线守门、真人口吻零客服味、低成本轻量模型路由与跨渠道连续记忆**商业溢价。
2. **合规与分发（Distribution & ToS Risk）**：
   - 严格沿用已验证的 `thisnick/agent-wechat-native`（`3.8.0`）本地环回边车与白名单/频率护栏，默认保持 `SUGENT_WECHAT_ENVOY_ENABLED=false` 与零硬编码密钥，不破坏 macOS 公证/离线签名边界，并通过反乒乓静音守卫与每分钟限流避免高频机械自动回复触发微信风控。
3. **离线退路（Sovereignty Fallback）**：
   - `mode: "none"` 完全离线或未配模型网关时，**Tier 0（0-Token 礼貌寒暄随机池 + 反连环确认静音）与确定性兜底自然话术依然 100% 独立可用**，外部来信仍由 `0o400` 只读信封安全隔离并独立落盘会话状态。
4. **一人公司运维杠杆（OPC Ops Leverage）**：
   - 遵循「每增一物必砍一物」原则：不新增概念性模块或复杂设置开关，全部自治引擎直接内聚于既有 [`src/sugent/wechat-envoy-sidecar.ts`](../../src/sugent/wechat-envoy-sidecar.ts)，复用既有 `StewardLlmAgent`、`OwnerChannelStewardRouter` 与 `M5` 金丝雀隔离，零额外常驻进程或运维负担。

## 二、核心架构与四项改造点

1. **主理人原生身份合一与无锁强触达（`SUGENT_WECHAT_ENVOY_OWNER_WXIDS`）**：
   - 将主理人个人微信号（`dongchenandy`）认领为 `wechat_envoy` 的 `owner`：在 `resolveWeChatEnvoyConfig` 与 `WeChatEnvoyPoller` 中支持 `ownerWxids` 白名单直通并标记 `isOwnerDm: true`；在 `App.resolveActorRole` 中为 `wechat_envoy` 返回 `"owner"`。
   - 在 `App.pushToOwner()` 中**优先通过原生小号私聊主理人主微信**（`notifyOwnerViaWeChatEnvoy`），彻底绕过腾讯官方 iLink「24 小时未互动扣留推送」死胡同，实现零配额焦虑、7×24h 实时强提醒；同时打通 `dongchenandy` 私聊小号直连 `OwnerChannelStewardRouter` -> `StewardLlmAgent` 唯一主脑。
2. **三阶非阻塞外部接待与轻量便宜模型路由（Tier 0 + Tier 1）**：
   - **Tier 0（0-Token 规则 + 随机真人化回应池 + 反乒乓静音）**：纯日常寒暄/打招呼（`在吗` / `你好` / `早` / `谢谢` 且无实质业务关键词）从去重随机池立即回真人短句；对方在助理刚回复后 10 分钟内发纯收尾确认（`好的` / `收到` / `ok` / `嗯`）时静默入账不回弹，根除机器互撩死循环。
   - **Tier 1（轻量低成本模型自主回复 + 守界兜底）**：修复 `selectLightweightEnvoyModel()`（当 `routing.assessor` 为空时从可用聊天模型中自动优选 `flash-lite` / `nano` / `mini` / `haiku` -> `flash` -> `deepseek-chat`，剔除图生/视频/语音模型，不再误走重型 `defaultModel`）。结合 M5 对端隔离摘要、近几轮上下文与主理人口头定调 `standingDirective`，以 1–3 句自然真人短句自主答复（严禁“感谢联系/业务咨询还是安排对接”客服腔）；遇未授权报价/承诺/红线问题时，依然礼貌守界先回（如“具体细节我先记下来跟东辰确认，有准信马上回你”），不让对端冷场，并在实况简报标记需主理人定夺。
3. **平行异步汇报（绝不阻塞外发，且做短合并窗口）**：
   - 对外回复一律先发；随后异步发 3–4 行实况简报到主理人微信。纯 Tier 0 寒暄默认合并等待 `25s`（若对方紧接着说出正事，只推 1 条合并且含完整来意的简报），实质来意或红线事项立即推送。
4. **并行口头定调与即时演练（`听汇报 + 并行下指示`）**：
   - 主理人听完简报后在微信直接用自然人话交代（如“告诉刚才那个人周五下午三点有空”或“以后张三问进度按标准版回”），`StewardLlmAgent` 调用扩展后的 `manage_wechat_envoy(action='list_threads' | 'steer_peer')` 更新该联系人 `standingDirective` 并在需要时立即自然补发；另支持 `演练：<来话>` / `/sim <来话>` 在主理人对话框直接试跑外部接待分诊与回复效果。
