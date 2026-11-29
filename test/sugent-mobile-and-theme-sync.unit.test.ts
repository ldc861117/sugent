import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig, normalizeAppearance, parseThemePref } from "../src/config.js";

const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");

function createTestApp(existingDataDir?: string) {
  const dataDir = existingDataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "sugent-mobile-theme-"));
  const cfg = loadConfig({
    dataDir,
    env: {
      AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
      AMB_UI_PORT: "0",
      AMB_AGENT: "off",
      AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
    },
  });
  const app = new App(cfg, { printQrToTerminal: false, fileLog: false });
  app.runtime.listModels = async () => ["gpt-4.1-mini"];
  return { app, dataDir };
}

describe("Sugent Mobile Responsive Drawer & Cross-Device Theme Sync", () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()!();
  });

  it("validates theme/appearance config normalization and persists across /settings reloads", async () => {
    expect(parseThemePref("dark")).toBe("dark");
    expect(parseThemePref("invalid")).toBeNull();
    expect(normalizeAppearance({ text: "lg", fontName: 'Inter";<script>', glass: "off" })).toMatchObject({
      text: "lg",
      fontName: "Interscript",
      glass: "off",
    });

    const { app, dataDir } = createTestApp();
    await app.start();
    cleanups.push(async () => { await app.stop(); });

    const initial = await app.web!.inject("/amb/api/settings");
    expect(initial.status).toBe(200);
    expect(JSON.parse(initial.text)).toMatchObject({
      theme: "system",
      themeExplicit: false,
      appearanceExplicit: false,
    });

    const bad = await app.web!.inject("/amb/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ theme: "neon" }),
    });
    expect(bad.status).toBe(400);

    const saved = await app.web!.inject("/amb/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ theme: "dark", appearance: { text: "lg", codeWrap: true, glass: "off" } }),
    });
    expect(saved.status).toBe(200);
    expect(JSON.parse(saved.text)).toMatchObject({
      theme: "dark",
      themeExplicit: true,
      appearanceExplicit: true,
      appearance: { text: "lg", codeWrap: true, glass: "off" },
    });

    const reloaded = loadConfig({ dataDir, env: {} });
    expect(reloaded.ui.theme).toBe("dark");
    expect(reloaded.ui.themeExplicit).toBe(true);
    expect(reloaded.ui.appearance).toMatchObject({ text: "lg", codeWrap: true, glass: "off" });
  });
});

describe("Mobile Responsive UI & Color-Scheme Contracts", () => {
  it("enforces viewport-fit, color-scheme meta, 760px mobile drawer, and 16px input guard", () => {
    const root = process.cwd();
    const indexHtml = fs.readFileSync(path.join(root, "ui/index.html"), "utf8");
    const shellCss = fs.readFileSync(path.join(root, "ui/css/shell.css"), "utf8");
    const chatCss = fs.readFileSync(path.join(root, "ui/css/chat.css"), "utf8");
    const mainJs = fs.readFileSync(path.join(root, "ui/main.js"), "utf8");

    expect(indexHtml).toContain('viewport-fit=cover');
    expect(indexHtml).toContain('<meta name="color-scheme" content="light dark" />');
    expect(shellCss).toContain("@media (max-width: 760px)");
    expect(shellCss).toContain(".app.mobile-nav-open > .side");
    expect(shellCss).toContain("height: 100dvh");
    expect(chatCss).toContain("font-size: var(--fs-mobile-input)");
    expect(mainJs).toContain("adoptServerTheme");
    expect(mainJs).toContain("adoptServerAppearance");
    expect(mainJs).toContain("mainRef.current.inert");
  });
});
