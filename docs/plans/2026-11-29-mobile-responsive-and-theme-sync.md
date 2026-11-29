# 移动端响应式抽屉适配与跨端主题同步方案 (Mobile Responsive & Theme Sync)

> **日期**：2026-11-29 · **目标**：解决手机访问 `sugent.metamirror.club` 时左侧栏锁死挤压主区、视口/键盘体验缺失及跨设备明暗主题不一致问题。

## 0. 商业策略自省四问（AGENTS.md §3.3 强制门禁）

| 自省维度 | 本方案收敛与守线决策 |
| :--- | :--- |
| **1. 付费锚点（Why Pay & Moat）** | **开源基座体验加固**：让自托管与云端常驻工作台在手机浏览器与微信内置 WebView 开箱即用，与微信移动审批形成零折损随身工作闭环。 |
| **2. 合规与分发（Distribution & ToS Risk）** | 纯标准 HTML/CSS/ESM 与现有 `/settings` 配置扩展，零外部 CDN 依赖、零硬编码凭证，不影响 macOS/Windows 签名壳。 |
| **3. 离线退路（Sovereignty Fallback）** | `mode: "none"` 本地单机与离线浏览器完全自洽：首帧仍读 `localStorage` 防闪烁（FOUC），服务端不可达时优雅退回本地缓存。 |
| **4. 一人公司运维杠杆（OPC Ops Leverage）** | 复用既有 `/settings`（`config.json`）持久化与 CSS Token 体系，不引入新存储表、打包步骤或独立移动端代码分支。 |

## 1. 变更文件与设计要点

1. **跨端主题与外观偏好服务端同步**
   - `src/config.ts`、`src/web/server.ts`：在 `AppConfig["ui"]` 与 `GET/PUT /settings` 中新增 `theme`（`"system" | "light" | "dark"`）、`themeExplicit`（标识 `config.json` 是否已显式落盘）与 `appearance`（字号、字体、宽度、代码换行、动效、毛玻璃）。
   - `ui/index.html`、`ui/companion.html`、`ui/lib/theme.js`、`ui/lib/prefs.js`、`ui/main.js`、`ui/companion.js`、`ui/screens/settings.js`：
     - 补充 `<meta name="color-scheme" content="light dark" />` 并随主题实时同步；
     - `changeThemeMode` / `setPrefs` 本地秒级生效并异步写回 `PUT /settings`；
     - 启动拉取 `GET /settings` 后执行 `adoptServerTheme` / `adoptServerAppearance`；若服务端尚未显式存过主题而当前桌面浏览器已有非 `system` 缓存，自动一次性回填至服务端。
2. **移动端抽屉导航与全视口适配（`<= 760px`）**
   - `ui/design/tokens/primitives.css`：新增 `--side-mobile-w: 288px` 与 `--fs-mobile-input: 16px`（消除 iOS 聚焦 `< 16px` 强制缩放），严守设计系统 Token 门禁。
   - `ui/components/ui.js`、`ui/locales/{zh-CN,en}/app.js`：新增 `menu` 图标及移动导航开关无障碍文案。
   - `ui/main.js`、`ui/screens/sidebar.js`、`ui/screens/settings.js`、`ui/screens/chat.js`：
     - 基于 `matchMedia("(max-width: 760px)")` 切换侧栏 `role="dialog"` + `aria-modal` 与 `<main inert>`，支持遮罩点击、`Escape` 与导航选中自动收起并归还焦点；
     - 对话页顶栏左起提供汉堡菜单钮，非对话视图（管家总览、星图、工坊、设置、需要你等）在窄屏渲染 `.mobile-top-bar`，确保任意页面均可唤出导航或一键返回对话。
   - `ui/css/shell.css`、`ui/css/chat.css`、`ui/css/settings.css`、`ui/css/sugent.css`、`ui/design/components/button.css`：
     - `.app` 窄屏切换单列全宽、`100dvh` 动态视口与 `safe-area-inset-*` 安全区避让；
     - 收拢 `.sg-drawer-trigger` 耳麦胶囊位置，单列化 `.sg-grid`/`.studio-hero`，允许 `.settings .row` 窄屏换行，并在 `pointer: coarse` 触屏扩展按钮热区。
3. **验证门禁**
   - 新增 `test/sugent-mobile-and-theme-sync.unit.test.ts` 验证 `/settings` 主题/外观读写校验、客户端同步逻辑与移动端样式/词典契约。
   - 全量通过 `npm run typecheck`、`npx vitest run test/design-system.unit.test.ts test/i18n.unit.test.ts`、`npm run test:sugent` 与 `npm run verify:sugent`。
