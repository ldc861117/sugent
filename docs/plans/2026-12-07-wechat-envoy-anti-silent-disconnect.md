# 2026-12-07 微信小号（Envoy）防静默掉线四层闭环与自愈方案

## 一、商业策略自省四问（Pre-Plan Commercial Reflection Gate）

1. **付费锚点（Why Pay & Moat）**：
   - 本次优化将微信小号从「静默掉线 47 小时无感知、日志假绿」升级为**四层防静默掉线闭环**（版本锁死 + 事件流状态机 + 免扫码自愈尝试 + 多表面跨端逃生告警与 Web/CLI 一键重登），直接守护 Sugent 7×24h 随身外事分身与主理人主渠道触达确定性。
2. **合规与分发（Distribution & ToS Risk）**：
   - 严守外置 Loopback 边车隔离（`127.0.0.1:6174`）与白名单防风控铁律：遇 `-13`（`auth_required`）或 `autoLoginSuppressed: true` 时立即熔断并零高频重连，避免反复登录探测触发微信风控；核心 `src/` 与 `ui/` 严禁硬编码任何个人主机名或私人微信号。
3. **离线退路（Sovereignty Fallback）**：
   - `mode: "none"` 及未启用 `SUGENT_WECHAT_ENVOY_ENABLED` 时保持 100% 静默零网络请求，状态恒为 `disabled`；纯单机/局域网场景下 Web `#/steward` 扫码模态框与终端 `wx auth login` 独立完整可用，无云端强依赖。
4. **一人公司运维杠杆（OPC Ops Leverage）**：
   - 零新增独立守护进程、零新增冗余设置开关：复用既有 `WeChatEnvoyPoller`、`edge/pulse`、`SugentDecisionHub` 与 Bento 驾驶舱，并锁死 `ghcr.io/thisnick/agent-wechat-native:v4.0.0` 杜绝夜间无人值守跨大版本自动升级。

## 二、四层防静默掉线架构

1. **版本锁死与协同随动（`deploy/gce-hub/`）**：将 `compose.wechat-envoy.yml` 从 `:latest` 锁定至 `:v4.0.0`，保留 Watchtower `depends-on=sugent-gce-hub` 共享网络命名空间随动重建能力，并在 `.env.example` 与 `README.md` 固化一键重登命令与版本升级规程。
2. **Sidecar 客户端信号感知与免扫码恢复（[`wechat-envoy-sidecar.ts`](../../src/sugent/wechat-envoy-sidecar.ts)）**：解析 `account.connection` / `account.updated` 事件流（含 `serviceCode: -13`、`autoLoginSuppressed`、`logged_out`），修正 `getStatus().connected` 语义（必须 `loggedIn && online`），兼容 `v4.0.0` `/account-operations/{id}/qr` 路由，并新增 `reconnectSavedSession()`（优先 `POST /connect`，回退 `strategy: "saved-device"`）。
3. **Poller 活体状态机与有界自愈（[`envoy-group-etiquette.ts`](../../src/sugent/envoy-group-etiquette.ts)）**：维护 `disabled / unknown / online / reconnecting / auth_required / unreachable` 状态机（持久化至 `atlas_kv_store`），瞬时网络抖动在 `disconnectAlertGraceMs` 内不误报，非强制重扫的普通断线最多有界自愈 2 次（120s 冷却），遇 `-13` / `autoLoginSuppressed` 立即单次触发 `onHealthTransition` 告警；恢复在线后主动私聊主理人确认已恢复。
4. **多通道逃生告警与一键重登（`App` / `/ops` / `DecisionHub` / `EdgeTentacle` / Bento 驾驶舱）**：
   - `App.syncOpsBridgeTick` 改传真实 `envoyHealth.connected` 与 `envoyState`，消灭 `/ops` 假绿；
   - `SugentDecisionHub` 暴露 `steward:wechat-envoy:login` 决策卡，支持「尝试免扫码重连」与「打开扫码重登」；
   - `POST /amb/api/steward/edge/pulse` 在 Envoy 掉线且非免打扰期附带 `hubAlerts`，由本机 `EdgeTentacleRunner` 经 macOS 通知中心弹框告警（含 12 小时冷却与离席防打扰）；
   - Web `#/steward` 顶栏在掉线时亮起醒目横幅，提供「免扫码重连」「扫码重登」弹窗与「复制终端命令」一键操作。

## 三、验收门禁

- `npm run typecheck`、`node scripts/i18n-check.mjs`、`npm run test:sugent` 与 `npm run verify:sugent` 100% 通过。
