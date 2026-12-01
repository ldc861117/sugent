# Wave P11 实施方案：回归私人幕僚本位、离座微信对讲闭环与 Needs you 验收合一

- **定标日期**：2026-12-01
- **分支**：`feat/away-walkie-talkie-and-steward-diet`
- **触发背景**：主理人全分支审视并确认研发编排减法与真离席对讲闭环，并将 Web 端完工待验收签批统一收口至 `Needs you`（`SugentDecisionHub`），同时在 GCE 启用 `SUGENT_LAZY_DSH=1` 懒加载并保留 `mem_limit: 1536m` 内存安全红线（实测 Live `atlas.db` 269 MB、常驻 ~704 MiB RSS）。

---

## 0. 新特性「商业策略自省四问」门禁（遵循 `AGENTS.md` §3.3）

| 自省维度 | 核心拷问 | Wave P11 守线与裁决 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 属于开源引流基座还是商业付费增值？护城河在哪？ | **开源基座**：透明的本地五维台账、红线删除与单机对话入口。<br>**商业增值**：跨端随身幕僚长能力——“离开书桌 3 分钟即自动把 Antigravity 卡点与完工验收推到微信与 `Needs you`，回复 `1` 或点击按钮直接完成仓库 `STATUS.md` 签批与 `[我]` 承诺入账”。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否过 macOS 公证/Windows 签名与企业审计？ | 纯 macOS 标准 `ioreg` 键鼠空闲/锁屏探测与官方 `agy` / `iLink` 通道，零辅助功能弹窗、零内存注入、零非官方协议二进制。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后是否完整自洽？ | 本地 `StewardshipLedger`、`STATUS.md` 本地写回、`Needs you` 决策中枢与本地 Antigravity 桥接在无云端账号时 100% 独立闭环。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否符合“无状态边缘服务 + 端侧重逻辑”与 GCE 4GB 约束？ | 云端中枢跳过开机 DSH 子进程预热（`SUGENT_LAZY_DSH=1`），保留 `mem_limit: 1536m` 以护航 269 MB `atlas.db`，配合宿主机 2G Swap 与同机 AirToken/微信边车安全共存。 |

---

## 一、核心收敛准绳与代码落位

1. **退出研发编排重叠（`steward-llm-agent.ts` · `director-synergy-orchestrator.ts`）**：
   - 从 `STEWARD_CAPABILITY_DESCRIPTORS` 与 `STEWARD_LLM_TOOLS` 下线 `manage_vibe_coding`，聚焦唯一外部研发对讲通道 `dispatch_edge_antigravity`。
   - `planAntigravityDelegation` 仅注入北极星目标、硬红线、证伪墓碑与已校准经验；废除 `evaluateCompletionReleaseGate` 死代码；`processAmbientProjectSessions` 默认 `allowAutoProxy = false`。
2. **修通真离席微信对讲与 `Needs you` 1 键验收（`antigravity-artifacts.ts` · `edge-tentacle-hub.ts` · `steward-host-service.ts` · `decision-hub.ts`）**：
   - `extractTrailingPlainTextQuestion` + `hasUnansweredPlannerTurn`：在 `!isRunning && !hasError` 时识别文本末尾反问句与 `[SUGENT_ASK_OWNER]:`。
   - `probeLocalHostPresence`：macOS `ioreg` 检查 `HIDIdleTime >= 3 分钟` 或 `CGSSessionScreenIsLocked`；真离席时忽略 `viewedInWindow` 假已读。
   - 所有停顿与跑完待验收统一进入微信 3 行卡 + Web `Needs you`（`steward:ag-completion:<reviewId>`）；确认后写回 `STATUS.md` (`review_state: confirmed`)、入账 `[我]`/`[等外部]`/`[观察窗]` 并同步 `/ops`；打回修改则直接续传原 `conversationId`。
3. **纯在线态确定性路由与巡检减脂（`director-synergy-orchestrator.ts` · `autonomous-initiative-loop.ts` · `app.ts`）**：
   - 砍掉出门语义与 35 分钟日程猜谜；`enableFleetAutoCoding` 默认 `false`；新增 `/ops` 连续 3 次同步失败 6 小时防刷屏告警。
4. **GCE 懒加载降峰保稳（`app.ts` · `deploy/gce-hub/compose.yml`）**：
   - 新增 `SUGENT_LAZY_DSH=1` 跳过开机 DSH 预热子进程，保留 `mem_limit: 1536m` 与侧栏 `Atlas`/`Avatar Studio` 既有导航。

---

## 二、验收门禁

1. `npm run typecheck`、`npm run test:sugent` 与 `npm run verify:sugent`（含第 51 节）全绿。
