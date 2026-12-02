# Avatar 端到端闭环打通与跨平台零挂死图像解码方案

> **日期**：2026-12-01  
> **状态**：实施中（依据 `AGENTS.md` 第 3.3 节门禁与 Wave P11 精简纪律设计）

---

## 0. 商业策略自省四问（AGENTS.md 第 3.3 节强制门禁）

| 自省维度 | 核心拷问 | 本方案的收敛与守线决策 |
| :--- | :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | 它属于开源引流基座还是商业付费增值？是否放大 Sugent 的差异化优势？ | 属于**开源引流基座与第一印象体感引擎**：让“在微信/网页对话中一句话生成或导入全身 3×3 雕塑伴侣并即时接管桌面/Web 舞台”零卡顿跑通，直接拉开与纯命令行/表单工具的体验代差。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 能否通过 macOS 公证 / Windows 签名 / 企业审计？是否引入新二进制或封号隐患？ | **100% 合规零新增依赖**：复用随应用已分发的 `dsh-runtime/node_modules/sharp` 与 Electron 原生 `nativeImage`，macOS 优先 `/usr/bin/sips`（避免未装 Xcode CLT 时触发 `python3` 系统弹窗），Dockerfile 补齐 `python3-pil`，不改 `package.json`，零非官方逆向接口。 |
| **3. 离线退路（Sovereignty Fallback）** | 剥离云端账号进入 `mode: "none"` 后，核心闭环是否依然完整自洽？ | 本地图片离线导入（PNG / JPEG / WebP / GIF）+ 纯 TS/Node 3×3 姿态切分、背景剔除、眼神点标定与本地保存 100% 单机闭环运行，零云端依赖。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 是否符合“零新增冗余概念、复用既有底座”原则？ | **不新增顶层 DSH/Steward 工具名**：复用 `steward_fleet(action='avatar_studio')`、`manage_briefing_and_prefs(action='avatar_studio')` 与 `custom-openai-media.ts` 统一生图路由，并将修订号并入既有 `GET /amb/api/agent` 脉冲。 |

---

## 1. 根因定位

1. **图像解码跨平台挂死/崩溃（`src/sugent/avatar-rig.ts`）**：
   - Gemini 生图模型默认常返回 `image/jpeg`。`decodeImageBufferToRgba` 同步先调 `python3 PIL`，在 GCE Docker（缺 `python3-pil`）直接报错，在未装 Xcode CLT 的 macOS 触发弹窗阻塞，且回退 `sips` 使用无后缀 `input.bin` 易触发 `Error 13`；`decodePngToRgba` 不支持 16-bit / 1-2-4-bit PNG；未传 `layout` 时还会重复解码两次。
2. **对话侧缺失 Avatar 工具导致在沙盒里盲目转格式卡死**：
   - DSH（`amb-steward-fleet.mjs`）与 `StewardLlmAgent` 均无 Avatar Studio 接口，对话要求新建 Avatar 时代理会调 `generate_image` 得到 JPEG 后在沙盒 bash 里跑 `convert`/`sips`/`PIL` 转 PNG 而卡死，且无法写入 `/data/avatars` 装配激活。
3. **生图网关路由未接入 `custom-openai-media.ts`**：
   - `SugentAvatarStudio` 未接入 `customProviders`，且对 OpenAI 兼容反代网关先盲发 `/v1beta/...:generateContent` 造成 90s 超时等待。
4. **前后端与多表面实时同步断链**：
   - `GET /amb/api/agent` 无修订号，对话内换装后网页端不会自动刷新；`BotSettingsScreen` 与 `AvatarStudioScreen` 状态各自为政，且 `AvatarPicker` 未列出 `custom:*` 形象。

---

## 2. 端到端闭环架构

1. **跨平台零挂死图像解码（`avatar-rig.ts` / `avatar-pose-rig.ts` / `Dockerfile`）**：
   - 魔数校验（`detectAvatarImageFormat`）拦截非图片与错误页；PNG 兼容 1/2/4/8/16-bit。
   - 异步主路径 `decodeImageBufferToRgbaAsync`：`sharp`（复用 `dsh-runtime/node_modules/sharp`）→ Electron `nativeImage` → 异步 `execFile` 兜底（macOS 优先 `/usr/bin/sips` 配真实扩展名 + `stdio: ["ignore", "pipe", "pipe"]`，再回退 `python3` PIL）。
   - `importFromImageAsync` 单次解码后复用 `DecodedRgbaImage` 完成布局推断与姿态切分。
2. **统一生图发现与路由（`avatar-studio.ts`）**：
   - 接入 `customProviders` 与 `defaultImageModel`；支持附加参考图 `referenceImages?: Buffer[]`。
   - OpenAI 兼容网关优先走 `generateCustomOpenAIImage`，仅在 404/405/501 时回退 `:generateContent`。
3. **双脑对话工具合龙**：
   - DSH：`steward_fleet(action='avatar_studio', ...)` 复用既有参数并在 `bridge.ts` 走 `longCall` 保活；生成/导入后将特写复制到工作区 `media/avatar-<id>-portrait.png` 供 `present` 交付，并写入 `buildOwnerAgentBrief` 禁止绕路 bash 转格式。
   - 微信/飞书/`/steward/converse`：扩展 `manage_briefing_and_prefs(action='avatar_studio')`。
4. **全表面实时同步**：
   - `GET /amb/api/agent` 携带 `avatarStudioRev`，`ui/main.js` 检测到变化即刷新 `loadAvatarStudio(true)`；`BotSettings` 与 `AvatarStudio` 双向同步，`AvatarPicker` 展示自定义包。

## 3. 验收标准

- `npm run typecheck`、`npm run test:sugent`、`npm run verify:sugent` 全绿。
- `test/agent.integration.test.ts` 中 `SURFACE_BUDGET <= 37_400` 通过。
- `test/sugent-avatar-studio.unit.test.ts` 实测覆盖 JPEG / 16-bit PNG 解码、`custom-openai` 路由、`steward_fleet(action='avatar_studio')` 对话端到端闭环与越界路径拦截、`avatarStudioRev` 同步。
