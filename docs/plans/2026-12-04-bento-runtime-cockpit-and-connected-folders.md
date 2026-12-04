# Sugent Bento 运行驾驶舱、Connected Folders 与 `/ops` 免密联动方案（V1–V3）

> **规划日期**：2026-12-04  
> **核心目标**：零重复造轮子原位升级 `#/steward` 为 **Bento 6+1 全景运行驾驶舱**，清理归档死代码（410 Gone Vibe Coding / 本地绑定仓库），打通 `local-mac` 沙盒 **Connected Folders（直改白名单文档 + 快照一键 Undo + 合盖排队）**，并打通 `andylyu.com/ops` → `sugent.metamirror.club` 60 秒单次签名免密直跳。

---

## 一、商业策略自省四问（AGENTS.md 强制门禁）

| 自省维度 | 本方案守线与演进判断 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 把双微信号外联护栏、四道防社死红线、云边 Connected Folders 写前快照 Undo 与自适应选模预算账可视化为一眼可证的确定性资产，消除 24×7 自治黑盒焦虑。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 不引新第三方监控服务、不开放额外公网裸端口；Connected Folders 严格锁定 `SUGENT_PROJECTS_DIRS` 母目录沙盒，硬隔离 `~/Desktop`、`~/Downloads`、`.env` 与 `.ssh`。 |
| **3. 离线退路（Sovereignty Fallback）** | 本机 `127.0.0.1` 免登录离线模式打开同一套 `#/steward` Bento 驾驶舱 100% 独立闭环，脱离云端与 `/ops` 依然完整可用。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 复用 Preact + `htm` 零构建前端、[server.ts](../../src/web/server.ts) 与 `edge-tentacle` 通道，不增构建负担与 `gce-hub` 常驻内存开销。 |

---

## 二、`/grill-me` 锁定的 7 项设计决策

1. **主次协同线上架构**：`sugent.metamirror.club/#/steward` 承担全量实时 Bento 驾驶舱与操控真身；`andylyu.com/ops` 顶部嵌入轻量「Sugent 中枢生命体征条 + 60s 免密直跳」。
2. **Connected Folders 分级直改**：母目录白名单内文档（`.md`/`.txt`/`.json`/`.yaml`/`.csv` 等，排除构建锁文件）由本机触手原子直改并写前快照（一键 Undo）；Git 代码/配置文件转交 Antigravity 跑门禁；Mac 合盖时自动入 `pending_wake` 队列，开盖 15 秒内执行并微信回执。
3. **Bento 全景驾驶舱网格**：L0 顶栏（态势、悔棋、拍板、双人毛玻璃防窥天气胶囊） + 6+1 常驻 Bento 舱位同屏总览，手机端自动响应式单列叠排。
4. **跨站 60s 单次签名门禁**：复用共享 `OPS_NODE_TOKEN` 签发 `?ops_ticket=`，60 秒单次防重放种入 `HttpOnly; Secure` Cookie；直连裸访问展示深色玻璃门禁页，支持经 `/ops` Google 一键回跳或输入 `ui-token`。
5. **个人与隐私防窥边界**：6 大运行舱 + 1 块「承诺与北极星」常驻展示；Duo 双人空间默认折叠于顶栏毛玻璃胶囊，点击弹出原生 `<dialog closedby="any">`。
6. **母目录沙盒在线勾选**：触手仅上报 `SUGENT_PROJECTS_DIRS` 内候选目录，线上网页安全开关激活，严禁越权触及桌面/下载/相册。
7. **纯对话改文件 + 看板只读预览与回滚**：看板内专注勾选激活、浏览文件只读预览与修改快照一键 Undo，写作/修改指令统一从微信或 `#/chat` 交代 DSH 执行。

---

## 三、分阶段工程契约（Phase V1–V3）

| 阶段 | 核心契约与文件范围 | 验收标准 |
| :--- | :--- | :--- |
| **Phase V1** | [`unified-pulse-scheduler.ts`](../../src/sugent/host/unified-pulse-scheduler.ts) 暴露 `getStatusSnapshot()`；[`deterministic-redlines.ts`](../../src/sugent/deterministic-redlines.ts) 增持久化审计记分牌；[`ops-sso-ticket.ts`](../../src/sugent/ops-sso-ticket.ts) 与 [`server.ts`](../../src/web/server.ts) 落地 `/amb/api/steward/runtime-board`、60s 单次票据校验与优雅 HTML 门禁页；[`jarvis-workbench.js`](../../ui/components/jarvis-workbench.js) 原位重构 Bento 6+1 驾驶舱（清理 410 Gone 与本地绑定仓）。 | 单接口返回全部 6+1 实时运行态；`ops_ticket` 单次防重放种 Cookie；`cjkLines` 严格为 `[]`。 |
| **Phase V2** | [`connected-folders.ts`](../../src/sugent/connected-folders.ts)（母目录沙盒、分级直改、写前快照与一键回滚、合盖队列）；打通 [`edge-tentacle-hub.ts`](../../src/sugent/edge-tentacle-hub.ts) / [`edge-tentacle.ts`](../../src/cli/edge-tentacle.ts) 与 `steward_fleet(action='connected_folders')`；开放 `/steward/connected-folders/{toggle,preview,undo}`。 | `~/Desktop`/`.env` 阻断；`.md` 写入留快照并可 Undo 复原；Git 源码自动转 Antigravity；Mac 离线自动入 `pending_wake`。 |
| **Phase V3** | `sugent` `steward-sync` 上报 `stewardVital`；`Andy-web`（[`opsRouter.js`](../../../Andy-web/src/server/opsRouter.js)、[`opsStore.js`](../../../Andy-web/src/server/opsStore.js)、[`OpsShellHeader.tsx`](../../../Andy-web/src/components/ops/OpsShellHeader.tsx)）渲染顶栏生命体征条并提供 `/api/ops/steward-sso` 60s 免密跳转。 | `/ops` 顶栏显示实时体征条，一键免密 302 跳转 `sugent.metamirror.club/#/steward`。 |
