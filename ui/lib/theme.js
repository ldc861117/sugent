// 外观：跟随系统 / 浅色 / 深色。<html data-theme> 总是解析后的值，CSS 只需定义一份深色变量。
import { api } from "./api.js";
import { createStore } from "./store.js";

const KEY = "amb-theme";
const mq = window.matchMedia("(prefers-color-scheme: dark)");
// Windows 桌面版：右上角的最小化 / 最大化 / 关闭是系统画在界面上的，符号颜色要跟着主题换（electron/main.ts 的 titleBarOverlay）
const winApp = document.documentElement.classList.contains("win-app");
let sentDark;
function syncTitleBar(dark) {
  if (!winApp || dark === sentDark) return;
  sentDark = dark;
  api("/desktop/title-bar", { method: "POST", body: { dark } }).catch(() => {
    sentDark = undefined; // 下次切主题再试
  });
}

function normalizeMode(m) {
  return m === "light" || m === "dark" ? m : "system";
}

function readMode() {
  try {
    return normalizeMode(localStorage.getItem(KEY));
  } catch {
    return "system";
  }
}

export const themeMode = createStore(readMode());

function apply(mode) {
  const m = normalizeMode(mode);
  const resolved = m === "system" ? (mq.matches ? "dark" : "light") : m;
  const meta = document.querySelector?.('meta[name="color-scheme"]');
  if (meta) meta.content = m === "system" ? "light dark" : m;
  document.documentElement.setAttribute("data-theme", resolved);
  syncTitleBar(resolved === "dark");
}

export function setThemeMode(mode, opts = {}) {
  const next = normalizeMode(mode);
  try {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    /* 隐私模式等：只在本次生效 */
  }
  themeMode.set(next);
  apply(next);
  if (opts.sync !== false) {
    api("/settings", { method: "PUT", body: { theme: next } }).catch(() => {});
  }
}

let backfilledTheme = false;
export function adoptServerTheme(serverMode, opts = {}) {
  if (serverMode === undefined || serverMode === null) return;
  const normalized = normalizeMode(serverMode);
  if (opts.explicit) {
    if (normalized !== themeMode.get()) setThemeMode(normalized, { sync: false });
    else apply(normalized);
    return;
  }
  if (!backfilledTheme && themeMode.get() !== "system") {
    backfilledTheme = true;
    api("/settings", { method: "PUT", body: { theme: themeMode.get() } }).catch(() => {});
  }
}

mq.addEventListener?.("change", () => apply(themeMode.get()));
window.addEventListener?.("storage", (e) => {
  if (e.key !== KEY && e.key !== null) return;
  const next = readMode();
  themeMode.set(next);
  apply(next);
});
apply(themeMode.get());
