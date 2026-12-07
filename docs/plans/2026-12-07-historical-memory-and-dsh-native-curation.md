# Google 历史记忆与微信并发回复精细化治理方案（DSH 原生能力复用版）

## 0. 「商业策略自省四问」（AGENTS.md §3.3 强制门禁）

1. **付费锚点（Why Pay & Moat）**：属「开源核心连续性底座 × 防噪声体验护城河」。用 DSH 原生三层记忆（`MEMORY.md` + `topics/*.md`）与冷/温分离检索替代粗糙正则堆砌，显著降低单人主理人被伪告警打扰的注意力税。
2. **合规与分发（Distribution & ToS Risk）**：零新增第三方二进制或逆向抓取依赖；仅解析用户主权导出的 Google Takeout 归档与自持云端库，100% 通过公证与企业审计。
3. **离线退路（Sovereignty Fallback）**：冷索引查询（SQLite FTS5）与 Takeout 目录守门 100% 确定性本地运行；`mode: "none"` 无外网模型时，已有 `MEMORY.md` / `topics/*.md` 与冷归档检索依然完整可用。
4. **一人公司运维杠杆（OPC Ops Leverage）**：遵循 `000-philosophy.md`（「每增一物必砍一物」），不另起新数据库与提示词体系，复用现有 `EnvironmentSourceStore`（P10 冷索引）+ DSH `MemoryStore` + `REVIEW_SYSTEM`/`parseReview` + 单个 `SKILL.md`。

---

## 1. 云端 `atlas.db` 与 DSH 记忆现状实查盘点

- **云端图谱臃肿根因**：`/data/sugent-stewardship/atlas/atlas.db` 存量 `108,218` 个节点中，`53,827` 条为 `takeout_gem_html`、`51,441` 条为 `ep_youtube_search`、`682` 条为 4 字前缀拼出来的 `syn:*` 假结晶——**真正有效的 `takeout_gem_real`（612 个）与工作/关系事实仅占约 0.7%**。
- **转写流水混杂**：`transcript_turns` 共 `105,592` 轮，其中 `100,981` 轮（`57,361` 会话）是误吞的 `gem_html_*` 观看/搜索记录，真正多轮 Gemini 对话仅 `4,611` 轮（`613` 会话）。
- **DSH 黄金记忆已就绪**：`/data/memory/bots/default/MEMORY.md`（16 条核心人格/经历锚点）及 `topics/{健康与生活,兴趣与审美,环境,私域与关系,项目}.md` 已形成高信噪比结构化侧写，但尚未按游标异步消化这 `613` 段真 Gemini 对话与历史浏览足迹。

---

## 2. 「双轨分流 × 原生消化 × 按需召回」架构

| 层级 | 存储载体（零新增表/框架） | 收纳数据 | 召回与消费方式 |
| :--- | :--- | :--- | :--- |
| **冷层 A：真历史对话档案** | `transcript_turns` + `transcript_turns_fts` | 微信（含 `wechat_envoy`）、飞书、Web、`gemini_app` 真会话（`gem_<id>`） | `steward_fleet(action="recall_chat_history", channel="all"\|"gemini_app"\|"weixin")` |
| **冷层 B：浏览与搜索足迹** | `EnvironmentSourceStore`（`source_episodes` + `source_episodes_fts`） | YouTube `Watched`/`Liked`/`Subscribed`、Search `Searched for` | `steward_fleet(action="recall_chat_history", channel="footprint")` 及全景召回按需触发 |
| **温/热层：DSH 理解与侧写** | DSH 原生 `MemoryStore`（`MEMORY.md` + 5 主题文件）+ 精炼 `Atlas` 节点 | 仅跨时间稳定的价值观、项目偏好、审美旨趣与长期目标 | 复用 `REVIEW_SYSTEM` + `parseReview` 异步游标微批消化，配合 `SKILL.md` 与 `recall` 首轮缓存命中 |

### 退场/简化清单（「每增一物必砍一物」）
1. **砍掉 4 字汉字前缀机械聚类**（`memory-gardener.ts` `extractNameEntityPrefix` 分桶兜底）。
2. **砍掉原始情节流水的状态互斥扫描**（`raw_episodic`、`episode`、`gemini:takeout:*` 永不进入 `detectPairwiseMemoryConflict`）。
3. **砍掉伪天数日期正则误报**（`20091216天上人間`、`2017年10月27日` 不再触发数值互斥）。
4. **修复 `wechat_envoy` 误读已关闭官方 `iLink` `0` 配额、3s 轮询 vs 2s 防抖撕裂，以及 `DecisionHub` `createdAt: nowFn()` 导致打招呼乱挂旧消歧卡。**

---

## 3. 验证与线上清洗验收标准
1. 本地 `npm run typecheck`、`npm run test:sugent` 与 `npm run verify:sugent` 100% 通过。
2. 云端 `atlas.db` 先做 `0o400` 备份后清洗：`atlas_nodes` 从 `108,218` 收敛至 `< 800`；`transcript_turns` 保留纯真 Gemini 对话 `~4,611` 轮；被动足迹全部迁入 `source_episodes`（零占用图谱堆内存）；`pendingDisambiguationCards = 0`。
3. 触发两批 `curateHistoricalPortraitBatch`，验证真实写入 DSH `topics/*.md` 且不打扰微信主理人。
