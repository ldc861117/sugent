# Sugent 生图工具直连 `custom-openai` 模型路由方案

> 日期：2026-11-30  
> 分支：`feat/custom-openai-image-tool`  
> 目标：补齐 `media_models` / `media_docs` / `generate_image` 直连已配置 `custom-openai` 通道生图模型的能力（如 `gemini-3.1-flash-image`），解除无 Modelflare Key 时的「这把 Key 没有可用的图片模型」阻塞，让主对话模型（如 `gemini-4-neon`）无需切换即可出图并安全落盘 `media/`。

---

## 0. 商业策略自省四问（AGENTS.md §3.3 强制门禁）

1. **付费锚点（Why Pay & Moat）**：属于 **开源 BYOK 算力自由基座**。直接贯彻「BYOK First, Compliance Always」铁律，消除上游 Modelflare 算力渠道的隐性锁死，让用户自配任意 OpenAI 兼容网关/企业反代即可完成多模态闭环，放大 Sugent 跨生态中立性与本地隐私主权优势。
2. **合规与分发（Distribution & ToS Risk）**：100% 标准 HTTP OpenAI 兼容协议（`/chat/completions` 与 `/images/generations`、`/images/edits`），零硬编码密钥、零非官方网页逆向抓包、零新增原生二进制依赖；密钥仅保存在宿主进程，代理子进程与日志输出全程脱敏，完全兼容 macOS 公证、Windows 签名与企业安全审计。
3. **离线退路（Sovereignty Fallback）**：完全兼容 `mode: "none"` 免登录离线主权模式，无需连接 Modelflare 或任何云端账号即可对接局域网/本机 OpenAI 兼容网关（如 CLIProxyAPI、Ollama/vLLM/NewAPI 等）独立完成模型发现、文档查询与出图落盘。
4. **一人公司运维杠杆（OPC Ops Leverage）**：纯端侧薄适配（核心模块收口在 `src/sugent/custom-openai-media.ts`，宿主 `src/agent/media.ts` 仅增薄接入层），零云端运维负担、零新增冗余 UI 开关（遵循 *Few concepts. Few settings.*），长期保持与上游 `AnyModelBot` 同步零冲突。

---

## 1. 实现边界定位

经排查仓库源码，媒体工具全链路均位于本仓库内，采用 **方案 A（宿主内薄适配 + `src/sugent/` 自研核心模块）**：

- DSH 工具注册：`dsh-runtime/plugins/amb-media.mjs` 注册 `media_models`、`media_docs`、`generate_image`、`generate_video`，统一经 loopback bridge `/dsh/media` 转发至宿主。
- 宿主调度：`src/agent/manager.ts` (`AgentManager.mediaOp`) 调用 `MediaService` (`src/agent/media.ts`)。
- 根因定位：
  1. `src/app.ts` 原本仅在 `this.magpie` 存在时实例化 `MediaService`，且把 `primaryUpstreamBaseUrl()` / `botKey()` 混用于 Modelflare 协议（将 `custom-openai` 的地址与密钥误传给 Modelflare 专有的 `/models?scope=authorized&kind=image` 接口）。
  2. `custom-openai` 的 `/models` 响应不含 Modelflare 专属字段 `image_route`，导致 `MediaService.available()` 将全部模型过滤为空，触发「这把 Key 没有可用的图片模型」。
  3. `src/app.ts` 的 `mediaModels()` 强依赖 `this.isLegacyModelflareActive()`，非 Modelflare 场景直接返回空列表。

---

## 2. 核心设计

### 2.1 自研核心模块：`src/sugent/custom-openai-media.ts`

1. **配置与模型发现**：
   - 从 `ProviderRegistry` 读取已启用且 `preset === "custom-openai"` 且已配 `baseUrl` 的通道（复用 `baseUrl`、`apiKey`、`models`、`defaultModel`、以及可选的显式生图标记 `imageModels` / `modelCapabilities` / `imageProtocol`），并合并 `ModelPoolSyncer` 已同步模型与 `SugentModelCatalog` 覆写标记。
   - **生图能力判定**：显式能力标记（`imageModels`、`modelCapabilities[id].image`、目录 `imageGen`、远端 `/models` 能力元数据）优先；其次匹配常见生图模型 ID 规则（`gemini-*-image*`、`gpt-image-*`、`dall-e-*`、`flux*`、`imagen*` 等），并避免误判纯对话/视觉理解模型（如 `gemini-4-neon`、`gpt-4o`）。
   - 若通道未显式配置 `models`/`imageModels`，支持按需探测 `GET {baseUrl}/models`（短超时缓存，失败安全降级）。
   - 暴露到统一 `MediaModel` 列表时标注 `source: "custom-openai"`、`route: "custom-openai"` 与 `customProviderId`（**绝不将 `apiKey` 写入 `MediaModel` 或任何可序列化结构**）。

2. **本地文档适配（`media_docs`）**：
   - 当查询的模型属于 `custom-openai` 通道时，直接返回简洁准确的本地 Markdown 调用说明（包含纯文生图、参考图 `workspace:` / `workspace-base64:` 写法、Chat Completions 与 OpenAI Images API 两种协议格式及覆盖方式），不再请求 `docs.modelflare.dev`。

3. **双协议直连生图与安全回退（`generate_image`）**：
   - **协议路由**：支持按调用 `body.protocol` / `endpoint` / `messages`、模型级 `modelCapabilities[id].imageProtocol`、通道级 `imageProtocol` 显式指定（`chat_completions` | `images_api` | `auto`）。`auto` 模式下，Gemini 生图系列优先 `chat_completions`，其余 OpenAI/Flux/Imagen 系列优先 `images_api`；仅在命中端点不兼容（如 HTTP 404/405/501 或明确提示端点不支持的 400/422）时安全回退另一协议，绝不对鉴权失败（401/403）、限流（429）或内容拒答静默掩盖。
   - **Chat Completions 多模态协议**（`POST {baseUrl}/chat/completions`）：
     - 支持纯文本 prompt、标准 `messages`、以及 `reference_images`/`images`/`image` 或 Gemini `contents` 参考图输入（兼容 `workspace:<path>` 与 `workspace-base64:<path>`）。
     - 提取返回中所有常见图片载荷：`choices[].message.content` 数组中的 `image_url`/`image`/`output_image`/`inline_data`/`inlineData`/`b64_json`、`choices[].message.images`、Markdown `![...](data:image/...;base64,...)`、文本内嵌 `data:image/...;base64,...`、Markdown HTTPS 图片链接以及顶层 `images`/`data`/`candidates`，按 SHA-256 去重。
   - **OpenAI Images API 协议**（`POST {baseUrl}/images/generations` 与带参考图时 `/images/edits`）：
     - 支持 `b64_json` 解码及经安全校验的 `url` 下载；`/images/edits` 兼容 JSON 请求与 `415`/multipart 要求的 `multipart/form-data` 回退。

4. **安全校验、落盘与零密钥泄露**：
   - **URL 下载防 SSRF**：外部图片 URL 强制 `https://` 并拦截环回/私网/链路本地/元数据地址（仅豁免与已配置 `custom-openai` 通道同源的本地代理地址），重定向逐跳复核（最多 3 跳），且绝不向第三方下载地址发送 `Authorization` 头。
   - **文件头魔数校验**：所有解码或下载的图片在落盘前必须通过 PNG / JPEG / WebP / GIF 魔数校验，按真实魔数确定扩展名，拒绝 HTML/SVG/文本/畸形负载。
   - **标准落盘与返回**：写入会话工作区 `media/`，返回含 `media/...` 相对路径、MIME、体积与来源的清晰提示，可直接供 `present` 与 `read_image` 使用。
   - **零 `apiKey` 泄露**：所有错误文本、上游错误摘要与日志输出统一经 `sanitizeCustomOpenAIMediaText` + `redactText` 脱敏。

### 2.2 宿主薄适配

- `src/sugent/provider-registry.ts`：向 `ProviderRecord` / `UpsertProviderInput` / `PublicProviderItem` 增加可选字段 `imageModels`、`imageProtocol`、`modelCapabilities`（100% 向后兼容）。
- `src/sugent/model-catalog.ts`：为 `CatalogModelInfo` / `ModelOverridePatch` 增加可选 `imageGen?: boolean`，并补充 `flux` 到 `image_gen` 分类规则。
- `src/agent/media.ts`：在 `MediaOptions` 增加可选 `customProviders` 注入点，保持原有 Modelflare 路径 100% 兼容。
- `src/app.ts`：始终实例化 `MediaService`，清晰分离 Modelflare 凭据解析（`modelflareBotKey`）与 `custom-openai` 通道解析（`listCustomOpenAIMediaProviders`），并同步更新 `app.mediaModels()`。
- `src/web/server.ts`：在 `/providers` 新增/更新接口透传可选的 `imageModels`、`imageProtocol`、`modelCapabilities`。

---

## 3. 验收标准（AC）映射

- **AC-1**：无 Modelflare Key、仅配置 `custom-openai`（含 `gemini-3.1-flash-image`）时，`media_models(kind='image')` 正确列出、标注 `custom-openai` 并设为默认；`media_docs` 返回本地说明不访问 `docs.modelflare.dev`。
- **AC-2**：单测覆盖 `custom-openai` 走 Chat Completions 多模态出图（Markdown data URL、结构化 `image_url`/`inline_data`/`images` 块）及 `/images/generations`（`b64_json` 与安全 `url` 下载）落盘 `media/`，并验证异常/错误场景零 `apiKey` 泄露。
- **AC-3**：单测覆盖 `workspace:` / `workspace-base64:` 参考图输入（含越界拒绝）、非图片/HTML/伪造魔数/SSRF 地址/异常响应报错、以及 Modelflare 原有路径零回归。
- **AC-4**：`npm run typecheck`、新增单测、`npm run test:sugent`、`npm run verify:sugent`（含 `docs:check`）全部通过。
