import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { normalizeSettings } from "../src/agent/settings.js";
import { loadConfig } from "../src/config.js";
import {
  decodeImageBufferToRgba,
  decodeImageBufferToRgbaAsync,
  decodePngToRgba,
  encodeRgbaToPng,
  rigAvatarImageBuffer,
} from "../src/sugent/avatar-rig.js";
import { inferPoseSheetLayout, POSE_KEYS, POSE_KEYS_3X3, rigPoseSheetImageBuffer } from "../src/sugent/avatar-pose-rig.js";
import { ALL_BUILTIN_AVATARS, SugentAvatarStudio } from "../src/sugent/avatar-studio.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BLANK_PNG_PATH = path.join(REPO_ROOT, "ui", "design", "bots", "blank-visor-toy.png");
const CORE_SPRITE_PATH = path.join(REPO_ROOT, "ui", "design", "bots", "sugent-core.png");
const MANNEQUIN_V2_PATH = path.join(REPO_ROOT, "ui", "design", "bots", "mannequin-pose-sheet-v2.png");
const CORE_V2_POSES_PATH = path.join(REPO_ROOT, "ui", "design", "bots", "sugent-core-v2-poses.png");
const CORE_V2_PORTRAIT_PATH = path.join(REPO_ROOT, "ui", "design", "bots", "sugent-core-v2-portrait.png");
const CLAY_V2_POSES_PATH = path.join(REPO_ROOT, "ui", "design", "bots", "clay-atelier-poses.png");
const CLAY_V2_PORTRAIT_PATH = path.join(REPO_ROOT, "ui", "design", "bots", "clay-atelier-portrait.png");
const HTTP_PROTO = ["http", "://"].join("");
const LOOPBACK = ["127", "0", "0", "1"].join(".");

async function makeTestJpegFromPng(pngPath: string, quality = 90): Promise<Buffer | null> {
  const sharpPkg = path.join(REPO_ROOT, "dsh-runtime", "node_modules", "sharp", "package.json");
  if (fs.existsSync(sharpPkg)) {
    try {
      const req = createRequire(sharpPkg);
      const sharp = req(".") as (b: Buffer) => any;
      return await sharp(fs.readFileSync(pngPath)).flatten({ background: "#7d8ea3" }).jpeg({ quality }).toBuffer();
    } catch {
      // fall through when dsh-runtime sharp binary is unavailable
    }
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-test-jpg-"));
  const outJpg = path.join(tmpDir, "out.jpg");
  try {
    try {
      execFileSync("python3", ["-c", "import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert('RGB');im.save(sys.argv[2],'JPEG')", pngPath, outJpg], { stdio: "ignore" });
      return fs.readFileSync(outJpg);
    } catch {
      if (process.platform === "darwin") {
        try {
          execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", pngPath, "--out", outJpg], { stdio: "ignore" });
          return fs.readFileSync(outJpg);
        } catch {
          return null;
        }
      }
      return null;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

describe("Sugent Avatar Rig & Gemini Studio", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  it("decodes builtin direction-B mannequin & flagship sprite and auto-rigs studio images", () => {
    const blankBuf = fs.readFileSync(BLANK_PNG_PATH);
    const blank = decodePngToRgba(blankBuf);
    expect(blank.width).toBe(1024);
    expect(blank.height).toBe(1024);

    const core = decodePngToRgba(fs.readFileSync(CORE_SPRITE_PATH));
    expect(core.width).toBe(3584);
    expect(core.height).toBe(448);

    // Paint a small bright artifact dot inside the center of the visor on a copy to verify cleanVisor removal.
    const dirtyRgba = new Uint8Array(blank.rgba);
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const idx = ((578 + dy) * blank.width + (512 + dx)) * 4;
        dirtyRgba[idx] = 255;
        dirtyRgba[idx + 1] = 255;
        dirtyRgba[idx + 2] = 255;
        dirtyRgba[idx + 3] = 255;
      }
    }
    const dirtyBuf = encodeRgbaToPng(blank.width, blank.height, dirtyRgba);
    const rigged = rigAvatarImageBuffer(dirtyBuf, { cleanVisor: true, preserveGlow: true });
    const sprite = decodePngToRgba(rigged.spritePng);
    const source = decodePngToRgba(rigged.sourcePng);
    expect(sprite.width).toBe(3584);
    expect(sprite.height).toBe(448);
    expect(source.width).toBe(448);
    expect(source.height).toBe(448);
    expect(source.rgba[3]).toBe(0);
    expect(rigged.rig.eyes[0]![0]).toBeLessThan(50);
    expect(rigged.rig.eyes[1]![0]).toBeGreaterThan(50);
    expect(rigged.rig.earL[0]).toBeLessThan(35);
    expect(rigged.rig.earR[0]).toBeGreaterThan(65);

    const cx = Math.round(((rigged.rig.eyes[0]![0] + rigged.rig.eyes[1]![0]) * 0.5 / 100) * source.width);
    const cy = Math.round((rigged.rig.eyes[0]![1] / 100) * source.height);
    const p = (cy * source.width + cx) * 4;
    const centerLuma = 0.299 * source.rgba[p]! + 0.587 * source.rgba[p + 1]! + 0.114 * source.rgba[p + 2]!;
    expect(centerLuma).toBeLessThan(80);
  });

  it("rigs v2 3x3 multi-yaw and legacy 3x2 pose sheets, suppresses divider lines, and detects eye spots", () => {
    const corePoses = decodePngToRgba(fs.readFileSync(CORE_V2_POSES_PATH));
    const corePort = decodePngToRgba(fs.readFileSync(CORE_V2_PORTRAIT_PATH));
    const clayPoses = decodePngToRgba(fs.readFileSync(CLAY_V2_POSES_PATH));
    const clayPort = decodePngToRgba(fs.readFileSync(CLAY_V2_PORTRAIT_PATH));
    expect(corePoses.width).toBe(1152);
    expect(corePoses.height).toBe(1152);
    expect(corePort.width).toBe(256);
    expect(corePort.height).toBe(256);
    expect(clayPoses.width).toBe(1152);
    expect(clayPoses.height).toBe(1152);
    expect(clayPort.height).toBe(256);
    expect(clayPoses.rgba[3]).toBe(0);

    const coreRigCheck = rigPoseSheetImageBuffer(fs.readFileSync(CORE_V2_POSES_PATH), { layout: "grid_3x3" });
    expect(coreRigCheck.poseMeta.grid).toEqual([3, 3]);
    expect(coreRigCheck.poseMeta.cells.idle.eyeSpots).toBeDefined();
    expect(inferPoseSheetLayout(fs.readFileSync(MANNEQUIN_V2_PATH))).toBe("grid_3x3");

    const manBuf = fs.readFileSync(MANNEQUIN_V2_PATH);
    const man = decodePngToRgba(manBuf);
    const withGrid = new Uint8Array(man.rgba);
    for (const gx of [Math.round(man.width / 3), Math.round((man.width * 2) / 3)]) {
      for (let y = 0; y < man.height; y++) {
        const idx = (y * man.width + gx) * 4;
        withGrid[idx] = 48; withGrid[idx + 1] = 52; withGrid[idx + 2] = 60; withGrid[idx + 3] = 255;
      }
    }
    for (const gy of [Math.round(man.height / 3), Math.round((man.height * 2) / 3)]) {
      for (let x = 0; x < man.width; x++) {
        const idx = (gy * man.width + x) * 4;
        withGrid[idx] = 48; withGrid[idx + 1] = 52; withGrid[idx + 2] = 60; withGrid[idx + 3] = 255;
      }
    }
    const gridRig3x3 = rigPoseSheetImageBuffer(encodeRgbaToPng(man.width, man.height, withGrid), { layout: "grid_3x3" });
    expect(gridRig3x3.warnings).toEqual([]);
    const outSheet3x3 = decodePngToRgba(gridRig3x3.poseSheetPng);
    expect(outSheet3x3.width).toBe(1152);
    expect(outSheet3x3.height).toBe(1152);
    for (const k of POSE_KEYS_3X3) expect(gridRig3x3.poseMeta.cells[k]?.baselineY).toBe(0.88);
    expect(Math.abs(gridRig3x3.poseMeta.cells.idle_left!.bbox[3] - gridRig3x3.poseMeta.cells.idle_right!.bbox[3])).toBeLessThan(0.03);

    // Backward compatibility: 3x2 rectangular sheet & single full-body layout
    const legacy3x2Rgba = clayPoses.rgba.subarray(0, 1152 * 768 * 4);
    const legacy3x2Buf = encodeRgbaToPng(1152, 768, legacy3x2Rgba);
    expect(inferPoseSheetLayout(legacy3x2Buf)).toBe("grid_3x2");
    const gridRig3x2 = rigPoseSheetImageBuffer(legacy3x2Buf, { layout: "grid_3x2" });
    expect(gridRig3x2.poseMeta.grid).toEqual([3, 2]);
    for (const k of POSE_KEYS) expect(gridRig3x2.poseMeta.cells[k].baselineY).toBe(0.88);

    const singleRig = rigPoseSheetImageBuffer(fs.readFileSync(BLANK_PNG_PATH), { layout: "single" });
    expect(singleRig.poseMeta.layoutMode).toBe("single");
    expect(decodePngToRgba(singleRig.portraitPng).width).toBe(256);
  });

  it("supports offline sovereignty import/customize/delete and both Gemini wire protocols", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-avatar-studio-"));
    cleanups.push(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const blankBuf = fs.readFileSync(BLANK_PNG_PATH);

    const studio = new SugentAvatarStudio(tmp, { env: {}, blankAssetPath: BLANK_PNG_PATH });
    const st0 = studio.listState();
    expect(st0.activeId).toBe("sugent-core");
    expect(st0.imageModelReady).toBe(false);
    expect(st0.packs.length).toBe(ALL_BUILTIN_AVATARS.length);

    const imp = studio.importFromImage({
      name: "离线测试机",
      dataBase64: blankBuf.toString("base64"),
      accentColor: "#ff9900",
      eyeStyle: "visor",
      eyeColor: "#ff9900",
      auraHue: 38,
      motionPersonality: "minimal",
    });
    expect(imp.ok).toBe(true);
    expect(imp.pack.schemaVersion).toBe("pose_sheet_v2");
    expect(imp.pack.poseMeta?.layoutMode).toBe("single");
    expect(imp.state.activeId).toBe(imp.pack.id);
    expect(fs.existsSync(studio.resolveAssetFile(imp.pack.id, "poses")!)).toBe(true);
    expect(fs.existsSync(studio.resolveAssetFile(imp.pack.id, "portrait")!)).toBe(true);
    expect(studio.resolveAssetFile("../etc/passwd", "poses")).toBeUndefined();

    const customBuiltin = studio.updatePackAppearance({
      id: "sugent-core",
      accentColor: "#00ffee",
      eyeStyle: "round",
      eyeColor: "#00ffee",
      auraHue: 180,
    });
    expect(customBuiltin.pack.accentColor).toBe("#00ffee");
    expect(customBuiltin.pack.eyeColor).toBe("#00ffee");
    expect(() => studio.deletePack("sugent-core")).toThrow();
    expect(() => studio.deletePack("clay-atelier")).toThrow();

    const afterDel = studio.deletePack(imp.pack.id);
    expect(afterDel.activeId).toBe("sugent-core");
    expect(afterDel.packs.some((p) => p.id === imp.pack.id)).toBe(false);

    // Case A: Gemini native generateContent wire protocol (3x2 sheet)
    const b64 = fs.readFileSync(CLAY_V2_POSES_PATH).toString("base64");
    const nativeStudio = new SugentAvatarStudio(tmp, {
      env: {},
      blankAssetPath: BLANK_PNG_PATH,
      endpointOverride: {
        baseUrl: `${HTTP_PROTO}${LOOPBACK}:9999/v1`,
        apiKey: "mock-token",
        model: "gemini-3.1-flash-image-preview",
        source: "override",
      },
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: b64 } }] } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    });
    const genA = await nativeStudio.generateFromBlank({ prompt: "博朗钛银", name: "Gemini 原生测试" });
    expect(genA.ok).toBe(true);
    expect(genA.wireProtocol).toBe("gemini-generate-content");

    // Case B: OpenAI /chat/completions fallback when native returns 404
    const fallbackStudio = new SugentAvatarStudio(tmp, {
      env: {},
      blankAssetPath: BLANK_PNG_PATH,
      endpointOverride: {
        baseUrl: `${HTTP_PROTO}${LOOPBACK}:9999/v1`,
        apiKey: "mock-token",
        model: "gemini-3.1-flash-image-preview",
        source: "override",
      },
      fetchImpl: (async (url) => {
        if (String(url).includes(":generateContent")) {
          return new Response("not found", { status: 404 });
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${b64}` } }] } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch,
    });
    const genB = await fallbackStudio.generateFromBlank({ prompt: "冰川白", name: "OpenAI 回退测试" });
    expect(genB.ok).toBe(true);
    expect(genB.wireProtocol).toBe("openai-chat-completions");
  });

  it("exposes avatar studio & companion web APIs and preserves normalizeSettings invariants", async () => {
    expect(normalizeSettings({ avatar: "sugent-core" }).avatar).toBe("sugent-core");
    expect(normalizeSettings({ avatar: "clay-atelier" }).avatar).toBe("clay-atelier");
    expect(normalizeSettings({ avatar: "custom:ava-1" }).avatar).toBe("custom:ava-1");
    expect(normalizeSettings({ avatar: "pink" }).avatar).toBe("");

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-ava-web-data-"));
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-ava-web-home-"));
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app = new App(cfg, { printQrToTerminal: false, fileLog: false, stewardHomeDir: homeDir });
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    const callApi = async (pathname: string, method = "GET", body?: unknown) => {
      const res = await app.web!.inject(`/amb/api${pathname}`, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : {},
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, text: res.text, json: res.text ? JSON.parse(res.text) : {} };
    };

    const listRes = await callApi("/steward/avatars");
    expect(listRes.status).toBe(200);
    expect(listRes.json.activeId).toBe("sugent-core");

    const blankAsset = await app.web!.inject("/amb/api/steward/avatars/asset?kind=blank");
    expect(blankAsset.status).toBe(200);
    expect(blankAsset.text.slice(1, 4)).toBe("PNG");

    const manAsset = await app.web!.inject("/amb/api/steward/avatars/asset?kind=mannequin");
    expect(manAsset.status).toBe(200);
    expect(manAsset.text.slice(1, 4)).toBe("PNG");

    const blankB64 = fs.readFileSync(BLANK_PNG_PATH).toString("base64");
    const impRes = await callApi("/steward/avatars/import", "POST", {
      name: "Web 离线导入",
      dataBase64: blankB64,
    });
    expect(impRes.status).toBe(200);
    const customId = impRes.json.pack.id as string;
    expect(impRes.json.pack.schemaVersion).toBe("pose_sheet_v2");
    expect(impRes.json.state.activeId).toBe(customId);

    const posesRes = await app.web!.inject(`/amb/api/steward/avatars/asset?id=${encodeURIComponent(customId)}&kind=poses`);
    expect(posesRes.status).toBe(200);
    expect(posesRes.text.slice(1, 4)).toBe("PNG");
    const portRes = await app.web!.inject(`/amb/api/steward/avatars/asset?id=${encodeURIComponent(customId)}&kind=portrait`);
    expect(portRes.status).toBe(200);
    expect(portRes.text.slice(1, 4)).toBe("PNG");

    const custRes = await callApi("/steward/avatars/customize", "PUT", {
      id: customId,
      eyeStyle: "visor",
      eyeColor: "#ff5500",
    });
    expect(custRes.status).toBe(200);
    expect(custRes.json.pack.eyeStyle).toBe("visor");
    expect(custRes.json.pack.eyeColor).toBe("#ff5500");

    const actRes = await callApi("/steward/avatars/activate", "POST", { id: "sugent-core" });
    expect(actRes.status).toBe(200);
    expect(actRes.json.activeId).toBe("sugent-core");

    const delRes = await callApi(`/steward/avatars/${encodeURIComponent(customId)}`, "DELETE");
    expect(delRes.status).toBe(200);
    expect(delRes.json.packs.some((p: { id: string }) => p.id === customId)).toBe(false);

    const compState = await callApi("/steward/companion");
    expect(compState.status).toBe(200);
    expect(compState.json.supported).toBe(false);

    const compHtml = await app.web!.inject("/companion");
    expect(compHtml.status).toBe(200);
    expect(compHtml.text).toContain("companion.js");
  });

  it("bridges companion signal HTTP API and DesktopHooks for live studio & handoff sync", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-comp-sig-data-"));
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-comp-sig-home-"));
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`,
        AMB_UI_PORT: "0",
        AMB_AGENT: "off",
        AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9`,
      },
    });
    const app = new App(cfg, { printQrToTerminal: false, fileLog: false, stewardHomeDir: homeDir });
    const notified: Array<Record<string, unknown>> = [];
    const handoffs: Array<{ hash?: string; draftText?: string; source?: string }> = [];
    app.desktop = {
      autostart: () => ({ supported: false, on: false }),
      setAutostart: () => {},
      applyZoom: () => {},
      openDataDir: () => {},
      openInBrowser: () => {},
      openExternal: () => {},
      companionState: () => ({ supported: true, visible: true, expanded: false, dockEdge: "bottom", facing: "left", dockMode: "screen" }),
      notifyCompanion: (payload) => notified.push(payload),
      handoffCompanionToMain: (payload) => handoffs.push(payload),
    };
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    const callApi = async (pathname: string, method = "GET", body?: unknown) => {
      const res = await app.web!.inject(`/amb/api${pathname}`, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : {},
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, json: res.text ? JSON.parse(res.text) : {} };
    };

    const initComp = await callApi("/steward/companion");
    expect(initComp.status).toBe(200);
    expect(initComp.json.supported).toBe(true);
    expect(initComp.json.lastSignal).toBeNull();

    const blankB64 = fs.readFileSync(BLANK_PNG_PATH).toString("base64");
    const imp = await callApi("/steward/avatars/import", "POST", { name: "Signal Test", dataBase64: blankB64 });
    expect(imp.status).toBe(200);
    const customId = imp.json.pack.id as string;
    expect(notified.at(-1)?.kind).toBe("studio_updated");

    const cust = await callApi("/steward/avatars/customize", "PUT", { id: customId, eyeColor: "#00ffee" });
    expect(cust.status).toBe(200);
    expect(notified.at(-1)?.kind).toBe("studio_updated");

    const act = await callApi("/steward/avatars/activate", "POST", { id: "sugent-core" });
    expect(act.status).toBe(200);
    expect(notified.at(-1)?.kind).toBe("studio_updated");

    const del = await callApi(`/steward/avatars/${encodeURIComponent(customId)}`, "DELETE");
    expect(del.status).toBe(200);
    expect(notified.filter((n) => n.kind === "studio_updated")).toHaveLength(4);
    expect(handoffs).toHaveLength(0);

    const badSig = await callApi("/steward/companion/signal", "POST", { kind: "unknown_kind" });
    expect(badSig.status).toBe(400);

    const clientAt = Date.now() - 500;
    const mainSig = await callApi("/steward/companion/signal", "POST", {
      kind: "main_state",
      state: "thinking",
      cue: "done",
      notice: "Draft ready",
      at: clientAt,
    });
    expect(mainSig.status).toBe(200);
    expect(mainSig.json.ok).toBe(true);
    expect(mainSig.json.signal).toMatchObject({
      kind: "main_state",
      state: "thinking",
      cue: "done",
      notice: "Draft ready",
      at: clientAt,
    });
    expect(notified.at(-1)).toMatchObject({ kind: "main_state", state: "thinking", cue: "done" });
    expect(handoffs).toHaveLength(0);

    const afterMain = await callApi("/steward/companion");
    expect(afterMain.status).toBe(200);
    expect(afterMain.json.lastSignal).toMatchObject({ kind: "main_state", state: "thinking", cue: "done" });

    const studioSig = await callApi("/steward/companion/signal", "POST", { kind: "studio_updated" });
    expect(studioSig.status).toBe(200);
    expect(studioSig.json.signal.kind).toBe("studio_updated");
    expect(notified.at(-1)?.kind).toBe("studio_updated");
    expect((await callApi("/steward/companion")).json.lastSignal.kind).toBe("studio_updated");

    const handoffSig = await callApi("/steward/companion/signal", "POST", {
      kind: "handoff",
      hash: "#/chat/default",
      draftText: "Continue reviewing contract",
      source: "companion",
    });
    expect(handoffSig.status).toBe(200);
    expect(handoffSig.json.ok).toBe(true);
    expect(handoffSig.json.signal).toMatchObject({
      kind: "handoff",
      hash: "#/chat/default",
      draftText: "Continue reviewing contract",
      source: "companion",
    });
    expect(notified.at(-1)).toMatchObject({ kind: "handoff", hash: "#/chat/default" });
    expect(handoffs).toEqual([
      { hash: "#/chat/default", draftText: "Continue reviewing contract", source: "companion" },
    ]);

    const afterHandoff = await callApi("/steward/companion");
    expect(afterHandoff.status).toBe(200);
    expect(afterHandoff.json.lastSignal).toMatchObject({
      kind: "handoff",
      hash: "#/chat/default",
      draftText: "Continue reviewing contract",
      source: "companion",
    });
  });

  it("decodes real JPEG & 16-bit PNG without hanging and routes custom-openai image endpoints directly", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-avatar-jpeg-"));
    cleanups.push(() => fs.rmSync(tmp, { recursive: true, force: true }));

    // Build a real JPEG from clay-atelier-poses.png when a host codec (sharp/PIL/sips) exists
    const realJpg = await makeTestJpegFromPng(CLAY_V2_POSES_PATH, 90);
    const sampleBuf = realJpg ?? fs.readFileSync(CLAY_V2_POSES_PATH);
    const sampleMime = realJpg ? "image/jpeg" : "image/png";

    if (realJpg) {
      const asyncJpg = await decodeImageBufferToRgbaAsync(realJpg);
      expect(asyncJpg.width).toBe(1152);
      expect(asyncJpg.height).toBe(1152);
      const syncJpg = decodeImageBufferToRgba(realJpg);
      expect(syncJpg.width).toBe(1152);
    }

    // Build a valid 16-bit RGBA PNG (2x2) to verify 16-bit depth support
    const crc = (b: Buffer) => {
      let c = 0xffffffff;
      for (const byte of b) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (t: string, d: Buffer) => {
      const l = Buffer.alloc(4); l.writeUInt32BE(d.length, 0);
      const body = Buffer.concat([Buffer.from(t, "ascii"), d]);
      const cb = Buffer.alloc(4); cb.writeUInt32BE(crc(body), 0);
      return Buffer.concat([l, body, cb]);
    };
    const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 16, 6, 0, 0, 0]);
    const raw16 = Buffer.alloc(2 * (1 + 2 * 8));
    for (let y = 0; y < 2; y++) {
      const row = y * 17;
      for (let x = 0; x < 2; x++) {
        const p = row + 1 + x * 8;
        raw16[p] = 0xaa; raw16[p + 2] = 0x55; raw16[p + 4] = 0xff; raw16[p + 6] = 0xff;
      }
    }
    const png16 = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw16)), chunk("IEND", Buffer.alloc(0))]);
    const dec16 = await decodeImageBufferToRgbaAsync(png16);
    expect(dec16.width).toBe(2);
    expect([dec16.rgba[0], dec16.rgba[1], dec16.rgba[2], dec16.rgba[3]]).toEqual([0xaa, 0x55, 0xff, 0xff]);

    const seenUrls: string[] = [];
    const customStudio = new SugentAvatarStudio(tmp, {
      env: {},
      blankAssetPath: BLANK_PNG_PATH,
      mannequinAssetPath: MANNEQUIN_V2_PATH,
      customProviders: () => [{
        id: "proxy-1",
        name: "Local Proxy",
        baseUrl: `${HTTP_PROTO}${LOOPBACK}:9998/v1`,
        apiKey: "tok",
        enabled: true,
        isDefault: true,
        imageModels: ["gemini-3.1-flash-image"],
      }],
      fetchImpl: (async (url) => {
        seenUrls.push(String(url));
        return new Response(JSON.stringify({
          choices: [{ message: { content: `![avatar](data:${sampleMime};base64,${sampleBuf.toString("base64")})` } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch,
    });
    expect(customStudio.listState().imageModelReady).toBe(true);
    const gen = await customStudio.generateFromBlank({ prompt: "柴犬管家", name: "自定义通道测试" });
    expect(gen.ok).toBe(true);
    expect(gen.wireProtocol).toBe("openai-chat-completions");
    expect(seenUrls.every((u) => !u.includes(":generateContent"))).toBe(true);

    const impJpg = await customStudio.importFromImageAsync({
      name: "JPEG导入",
      dataBase64: `data:${sampleMime};base64,${sampleBuf.toString("base64")}`,
    });
    expect(impJpg.ok).toBe(true);
    expect(impJpg.pack.schemaVersion).toBe("pose_sheet_v2");
  });

  it("closes conversational avatar_studio E2E loop across DSH steward_fleet, workspace staging, bot settings sync, and agent revision", async () => {
    const realJpg = await makeTestJpegFromPng(CLAY_V2_POSES_PATH, 88);
    const sampleBuf = realJpg ?? fs.readFileSync(CLAY_V2_POSES_PATH);
    const sampleMime = realJpg ? "image/jpeg" : "image/png";
    const sampleFile = realJpg ? "pasted.jpg" : "pasted.png";

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-ava-e2e-data-"));
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-ava-e2e-home-"));
    const cfg = loadConfig({
      dataDir,
      env: { AMB_MAGPIE_BASE_URL: `${HTTP_PROTO}${LOOPBACK}:43199/v1`, AMB_UI_PORT: "0", AMB_AGENT: "off", AMB_WEIXIN_API_BASE: `${HTTP_PROTO}${LOOPBACK}:9` },
    });
    const app = new App(cfg, {
      printQrToTerminal: false,
      fileLog: false,
      stewardHomeDir: homeDir,
    });
    app.providers.upsertProvider({
      id: "custom-img",
      name: "Custom Img",
      preset: "custom-openai",
      baseUrl: `${HTTP_PROTO}${LOOPBACK}:43211/v1`,
      apiKey: "tok",
      enabled: true,
      models: ["gpt-mock"],
      defaultModel: "gpt-mock",
      imageModels: ["gemini-3.1-flash-image"],
      setDefault: true,
    });
    const notified: Array<Record<string, unknown>> = [];
    let llmCall = 0;
    app.desktop = {
      autostart: () => ({ supported: false, on: false }),
      setAutostart: () => {}, applyZoom: () => {}, openDataDir: () => {}, openInBrowser: () => {}, openExternal: () => {},
      companionState: () => ({ supported: true, visible: true, expanded: false }),
      notifyCompanion: (p) => notified.push(p),
      fetch: (async (_url: unknown, init?: RequestInit) => {
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
        if (Array.isArray(body.tools)) {
          llmCall++;
          if (llmCall === 1) {
            return new Response(JSON.stringify({
              choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "tc_ava_1", type: "function", function: { name: "manage_briefing_and_prefs", arguments: JSON.stringify({ action: "avatar_studio", subAction: "activate", avatarId: "sugent-core" }) } }] } }],
            }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "已为你切换形象。" } }] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify({
          choices: [{ message: { images: [{ image_url: { url: `data:${sampleMime};base64,${sampleBuf.toString("base64")}` } }] } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch,
    };
    await app.start();
    cleanups.push(async () => {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    });

    const agentBefore = JSON.parse((await app.web!.inject("/amb/api/agent")).text);
    const rev0 = agentBefore.avatarStudioRev as string;
    expect(typeof rev0).toBe("string");

    const genRes = await app.stewardService.executeDshStewardFleetOp({
      botId: "default",
      op: "avatar_studio",
      args: { subAction: "generate", title: "对话柴犬", prompt: "穿风衣的柴犬管家" },
    });
    expect(genRes.ok).toBe(true);
    const createdId = genRes.activeId as string;
    expect(typeof genRes.workspacePortraitPath).toBe("string");
    expect(fs.existsSync(path.join(dataDir, "workspaces", "default", String(genRes.workspacePortraitPath)))).toBe(true);
    expect(app.store.getBot("default")?.settings.avatar).toBe(`custom:${createdId}`);
    expect(notified.at(-1)?.kind).toBe("studio_updated");

    const agentAfter = JSON.parse((await app.web!.inject("/amb/api/agent")).text);
    expect(agentAfter.avatarStudioRev).not.toBe(rev0);

    // Workspace JPEG/PNG import + traversal rejection
    const wsInbox = path.join(dataDir, "workspaces", "default", "inbox");
    fs.mkdirSync(wsInbox, { recursive: true });
    fs.writeFileSync(path.join(wsInbox, sampleFile), sampleBuf);
    const impRes = await app.stewardService.executeDshStewardFleetOp({
      botId: "default",
      op: "avatar_studio",
      args: { subAction: "import", title: "工作区JPG", docPath: `inbox/${sampleFile}` },
    });
    expect(impRes.ok).toBe(true);
    const travRes = await app.stewardService.executeDshStewardFleetOp({
      botId: "default",
      op: "avatar_studio",
      args: { subAction: "import", docPath: "../outside.jpg" },
    });
    expect(travRes.ok).toBe(false);
    expect(travRes.errorCode).toBe("INVALID_WORKSPACE_PATH");

    // Bidirectional sync from bot settings back to Avatar Studio
    const putSet = await app.web!.inject("/amb/api/bots/default/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ avatar: "clay-atelier" }),
    });
    expect(putSet.status).toBe(200);
    expect(app.stewardService.avatarStudio.getActiveId()).toBe("clay-atelier");

    // StewardLlmAgent tool closure via manage_briefing_and_prefs(action="avatar_studio")
    const turn = await app.stewardService.llmAgent.runTurn({
      text: "把头像切换回曜石雕塑",
      channel: "weixin",
      callerDomain: "owner_private",
    });
    if (!turn.ok) throw new Error(turn.fallbackReason);
    expect(turn.toolCallsExecuted).toContain("manage_briefing_and_prefs");
    expect(app.stewardService.avatarStudio.getActiveId()).toBe("sugent-core");
  });
});
