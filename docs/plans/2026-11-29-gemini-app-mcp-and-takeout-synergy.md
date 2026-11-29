# Wave P8 实施方案：Gemini App (`@Sugent` Connected MCP) 实时双向协同与 Takeout 历史回填

**Goal:** 打通 Google Gemini App（Web `gemini.google.com`、iOS/Android 移动客户端及 `Task` 模式）与 Sugent 唯一幕僚主脑之间的**官方标准跨端实时双向共享**，并配套零依赖的 **Google Takeout (`My Activity -> Gemini Apps`) 离线历史对话导入器**，使主理人在 Gemini App 产生的脑暴、调研、Canvas 文稿与历史对话无缝沉淀至五维立体图谱（`StereoscopicAtlas`）与全渠道对话记忆库（`ChatTranscriptRecallService`）。

---

## Pre-Plan Commercial Reflection Gate（AGENTS.md §3.3 强制商业策略自省四问）

| 自省维度 | 核验结论 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | **放大跨生态中立性与数字主权沉淀优势**。离线 Takeout 导入器归属开源引流基座；云端常驻中枢（`sugent-gce-hub`）承载的 `@Sugent` OAuth 2.1 + Streamable HTTP 远端 MCP 服务归属商业连续性增值——把用户在 Google 生态（Workspace 检索、Deep Research、移动端随手对话）产出的认知资产沉淀回主理人自有的跨模型立体图谱，供微信参谋、Claude Code 与 Antigravity 全局复用。 |
| **2. 合规与分发（Distribution & ToS Risk）** | **100% 遵循官方标准协议，零逆向抓包**。严格按照 Google `Connected Apps Platform` 规范实现单端点 Streamable HTTP MCP（`POST /mcp/gemini`、`GET -> 405`）与 OAuth 2.1 + PKCE（含 RFC 8414/9728 `.well-known` 发现、RFC 7591 动态客户端注册 DCR 与 RFC 7009 `/oauth/revoke` 吊销）；历史导入采用官方 Google Takeout 归档解析，绝不采用浏览器 Cookie 逆向轮询私密会话列表，零封号与公证签名风险。 |
| **3. 离线退路（Sovereignty Fallback）** | `mode: "none"` 免登录离线主权模式下，本地 `npm run sugent:import-gemini` CLI 与本地回环 MCP 端点 100% 单机闭环运行，零外部云服务强依赖。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | **零新增容器与零原生 C++ 依赖**。OAuth 2.1 授权与 Streamable HTTP MCP 直接内聚挂载于现有 `sugent-gce-hub` Node 22 进程（令牌以 SHA-256 哈希落盘 `0o600` JSON）；Takeout `.zip` 解包直接复用 Node 内置 `node:zlib`，日常运维成本为零。 |

---

## 一、核心架构与安全边界设计

### 1. 路线 A：`@Sugent` Connected Apps MCP 服务端（`src/sugent/gemini-connected-mcp.ts`）

针对 Google `gemini.google.com -> Settings -> Connected Apps -> Custom apps -> Add a custom app` 的协议要求，独立于本机编码专用的 `SugentStewardMcpServer`（保持既有 4 工具契约零破坏），新建面向主理人本人跨端身份的 `GeminiConnectedMcpServer` 与 `GeminiConnectedOAuthBroker`：

1. **OAuth 2.1 + PKCE + DCR + 即时吊销闭环**：
   - **元数据发现**：暴露 `GET /.well-known/oauth-protected-resource`（含 `/mcp/gemini` 子路径发现）、`GET /.well-known/oauth-authorization-server` 与 `GET /.well-known/openid-configuration`（含子路径发现别名）。
   - **动态客户端注册（`POST /oauth/register`）与手动 `Advanced settings` 双兼容**：自动校验 `redirect_uris`（仅允许 `https://` 正式回调或本机 `http://127.0.0.1` / `http://localhost` 调试回调），遵循 RFC 7591 §2 在未传 `token_endpoint_auth_method` 时默认签发机密客户端 `client_secret`；同时支持在 Gemini `Advanced settings` 手动填入 `Client ID: sugent-gemini-connected-app` + 主理人 `AMB_UI_TOKEN` 作为 `Client secret`。
   - **主理人授权确认（`GET/POST /oauth/authorize`）**：公开客户端强制校验 PKCE `code_challenge_method=S256`（机密客户端亦支持带校验密钥的标准服务端授权码流程）；仅已认证主理人（持有 `amb_token` 会话或输入主控口令）可签发单次 5 分钟有效期的授权码（重放即刻熔断）。
   - **令牌签发与滑窗刷新（`POST /oauth/token`）**：同时兼容 `application/x-www-form-urlencoded`、`application/json` 与 HTTP `Basic` 客户端鉴权；签发最小权限 `sgmcp_at_*` 访问令牌，并在 `refresh_token` 刷新时保持同一 `sgmcp_rt_*` 原样返回并顺延 180 天滑窗有效期（兼容 Google Gemini Connected Apps 不轮转存储 `refresh_token` 的真实行为），磁盘仅存 SHA-256 摘要（`0o600`）。
   - **断连吊销（`POST /oauth/revoke`）**：响应用户在 Gemini 设置中解绑应用时的通知，永久废止对应令牌族。
   - **严格路由隔离**：`sgmcp_at_*` 令牌**仅**允许调用 `/mcp/gemini`（及别名 `/amb/api/steward/gemini-mcp`），访问 `/amb/api/providers`、`/amb/api/steward/workbench` 等管理接口一律返回 `401`。

2. **Streamable HTTP 传输规范兼容**：
   - 单端点 `POST /mcp/gemini` 处理 `initialize`（协商 `2025-06-18` / `2025-03-26` / `2024-11-05`）、`notifications/*`（返回 `202 Accepted`）、`ping`、`tools/list` 与 `tools/call`；
   - `GET /mcp/gemini` 显式返回 `405 Method Not Allowed`（`Allow: POST, DELETE, OPTIONS`），符合 Google Connected Apps 无状态回退规范；未携带有效 Bearer 令牌时返回 `401` 与 `WWW-Authenticate` 资源发现头。

3. **主理人全量免脱敏召回 × 入站防污染隔离（五大模型友好工具）**：
   - 按主理人明确决策：**Sugent → Gemini 反向共享默认不做主理人自身数据脱敏**（`ownerRedaction: "none"`），完整开放 `owner:M` 权限下的五平面立体图谱（`self_core`、`owner_life`、`relational`、`domain_work`、`meta_evolution`）、`owner_private` 五维账本（含个人事项、商业底线与红线备注）、`Tier 0` 本地项目摘要、`duo-site` 主理人视角共创记忆及跨渠道对话检索；但**继续硬性锁死伴侣 `W` 的对称私密口袋（`pocket:W_private`）**（因调用主体为 `owner:M` 而非 `partner:W`）及原始 API 密钥字面量。
   - **Gemini → Sugent 入站隔离**：所有由 Gemini App 写入的对话摘要、调研结论或文稿强制先过 `sealExternalEvent`（`0o400` 只读安全信封，`privilegedFieldMode: "strip"`），同步记入 `ChatTranscriptRecallService`（`channel: "gemini_app"`），并以 `stratum: "digested_state"`（`S1`）+ `sourceTrust: "llm_inferred"` + `derived_from_episode` 溯源边写入 `StereoscopicAtlas`，严禁未经主理人确认直接覆盖 `S3` 核心准则。
   - 工具清单（5 项精简 `snake_case` 工具，预聚合限长防超窗）：
     1. `sugent_recall_memory`：检索全平面立体图谱、五维账本与包含 `gemini_app` 在内的跨渠道历史对话。
     2. `sugent_get_panoramic_brief`：拉取三阶敏锐知己侧写、活跃目标、待办承诺与多仓舰队进度总览。
     3. `sugent_save_conversation_insight`：将当前 Gemini 对话轮次、核心结论或 Canvas/Research Markdown 文稿归档入 Sugent 记忆图谱与个人档案库。
     4. `sugent_manage_commitment`：从 Gemini 对话或定时 `Task` 直接新建待办承诺或核销已完成事项。
     5. `sugent_dispatch_coding_task`：将 Gemini 规划定稿的研发任务直接交由 Sugent `Wave P7` 总导演编排器派发 Antigravity（保留深夜冲动劝阻闸门 `EARNEST_PUSHBACK_HOLD`）。

---

### 2. Google Takeout (`My Activity -> Gemini Apps`) 离线历史回填（`src/sugent/gemini-takeout-importer.ts`）

1. **多形态归档零依赖解析**：
   - 原生支持直接传入 Takeout `.zip` 压缩包（基于内置 `node:zlib` `inflateRawSync` 解析 ZIP Central Directory）、解压后的 `Takeout/` 目录、`MyActivity.json` 或默认未切格式的 `MyActivity.html`。
   - 兼容 Google Takeout 真实演进中的全部记录变体：
     - **Variant A（`details` 键值数组）**：`details: [{ name: "Request", value }, { name: "Response", value }]`；
     - **Variant B（`userInteractions` 序列化交互）**：`userInteractions[].userInteraction.{ request, response }`；
     - **Variant C/D（经典 `Prompted ...` + `safeHtmlItem`/`subtitles` 及结构化 `conversations[]`）**；
     - **HTML 兜底解析**：提取 `outer-cell` / 时间戳 / `/app/c/<id>` 链接与问答正文（保留代码块换行）。
2. **错选 `Gemini`（仅含 Gems）防呆诊断**：
   - 若检测到归档内仅有 `Takeout/Gemini/`（Gems 配置）而无 `My Activity/Gemini Apps/MyActivity.*`，立即返回明确错误码 `TAKEOUT_GEMS_ONLY_WRONG_SELECTION` 与重导指引。
3. **会话重组、幂等去重与显著性分层入账**：
   - 从 `titleUrl`（`gemini.google.com/app/c/<id>`）提取会话 ID 按时间升序拼合完整多轮上下文，自动由首条有效提问生成会话标题。
   - 以 SHA-256 交互指纹持久化于 `<stewardDir>/gemini-takeout-imported.json`（`0o600`），重复导入同一归档 `100%` 零重复入账。
   - **全量入检索、高显著性入图谱**：所有有效历史问答均以原始时间戳写入 `ChatTranscriptRecallService`（`channel: "gemini_app"`，支持微信/Web 随时按时间或关键词反查原话）；同时仅对通过显著性门槛（非单字寒暄/纯翻译琐事）的实质性讨论提炼 `S1`（`digested_state`, `sourceTrust: "llm_inferred"`）节点及 `derived_from_episode` 证据链写入 `StereoscopicAtlas`，防止琐碎噪音冲淡核心星图。
4. **双入口交付**：
   - CLI：`npm run sugent:import-gemini -- <zip-or-dir-or-file> [--dry-run] [--max-conversations N]`
   - Web API：`POST /amb/api/steward/gemini-takeout/import`

---

## 二、验收门禁（DoD）

1. OAuth 2.1 元数据发现、DCR 动态注册（拦截非法非 HTTPS 回调）、PKCE `S256` 授权换码、`application/x-www-form-urlencoded` 令牌刷新、`/oauth/revoke` 即时吊销及 `sgmcp_at_*` 最小权限路由隔离单测全绿。
2. `/mcp/gemini` 满足 `GET -> 405`、未授权 `POST -> 401 + WWW-Authenticate`、`notifications/initialized -> 202` 及 5 大 `@Sugent` 工具端到端闭环：主理人全量数据免脱敏召回无删减、伴侣 `W` 私密口袋零泄露、入站内容 `0o400` 密封且不篡改 `S3` 硬准则。
3. Takeout 导入器覆盖 `.zip` / `MyActivity.json`（Variant A & B） / `MyActivity.html`、错选 Gems 陷阱识别、重复导入幂等去重及跨渠道 `recall_chat_history(channel='gemini_app')` 检索命中。
4. `npm run typecheck`、`npm run test:sugent` 与 `npm run verify:sugent`（含新增第 36 节契约校验与 `docs:check`）100% 全绿。
