import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentManager } from "../src/agent/manager.js";
import { MediaService } from "../src/agent/media.js";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { Store } from "../src/store/db.js";
import {
  ProviderRegistry,
  SugentModelCatalog,
  assertSafeImageDownloadUrl,
  clearCustomOpenAIMediaDiscoveryCache,
  detectImageMagic,
  isLikelyCustomOpenAIImageModel,
  sanitizeCustomOpenAIMediaText,
} from "../src/sugent/index.js";

const VALID_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de",
  "hex",
);
const VALID_JPEG = Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex");
const VALID_GIF = Buffer.from("47494638396101000100800000ffffff0000002c00000000010001000002024401003b", "hex");
const VALID_WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x10, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
]);

async function listen(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void | Promise<void>,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((err) => {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(err));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function readRawBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  return Buffer.concat(chunks).toString("utf8");
}

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

afterEach(() => {
  clearCustomOpenAIMediaDiscoveryCache();
});

describe("custom-openai 生图模型发现与文档适配（AC-1）", () => {
  it("常见生图模型 ID 规则准确区分生图模型与纯对话/嵌入/音频/视频模型", () => {
    for (const id of [
      "gemini-3.1-flash-image",
      "gemini-2.5-flash-image-preview",
      "gemini-2.0-flash-exp-image-generation",
      "gpt-image-1",
      "gpt-image-1-mini",
      "dall-e-3",
      "dall-e-2",
      "flux-1.1-pro",
      "flux-schnell",
      "black-forest-labs/flux.1-dev",
      "imagen-3.0-generate-002",
      "imagen-4",
    ]) {
      expect(isLikelyCustomOpenAIImageModel(id), `expected image model: ${id}`).toBe(true);
    }

    for (const id of [
      "gemini-4-neon",
      "gemini-2.5-pro",
      "gpt-4o",
      "claude-sonnet-4-6",
      "deepseek-chat",
      "text-embedding-3-large",
      "whisper-1",
      "veo-3",
      "omni-moderation-latest",
    ]) {
      expect(isLikelyCustomOpenAIImageModel(id), `expected non-image model: ${id}`).toBe(false);
    }
  });

  it("无 Modelflare Key、仅配置 custom-openai（含 gemini-3.1-flash-image）时，media_models(kind='image') 正确列出并设为默认，media_docs 返回本地说明", async () => {
    let docsFetches = 0;
    const docsSrv = await listen((_req, res) => {
      docsFetches++;
      res.writeHead(500).end("should not be called");
    });
    const secretKey = "sk-custom-openai-secret-ac1-998877";
    const ws = makeTempDir("sugent-media-ac1-");
    try {
      const media = new MediaService({
        baseUrl: () => "https://unused-modelflare.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => ws,
        docsUrl: docsSrv.url,
        customProviders: () => [
          {
            id: "custom-openai",
            name: "My Proxy",
            baseUrl: "http://127.0.0.1:8317/v1",
            apiKey: secretKey,
            enabled: true,
            isDefault: true,
            models: [
              "gemini-4-neon",
              "gemini-3.1-flash-image",
              "gpt-image-1",
              "dall-e-3",
              "flux-1.1-pro",
              "imagen-3",
            ],
            imageModels: ["my-custom-painter"],
            modelCapabilities: {
              "dall-e-3": { image: false },
            },
          },
        ],
      });

      const list = await media.models("b1", "image");
      expect(list.map((m) => m.id)).toEqual([
        "my-custom-painter",
        "gemini-3.1-flash-image",
        "gpt-image-1",
        "flux-1.1-pro",
        "imagen-3",
      ]);
      expect(list.every((m) => m.source === "custom-openai" && m.route === "custom-openai")).toBe(true);
      expect(JSON.stringify(list)).not.toContain(secretKey);

      const text = await media.listText("b1", "image");
      expect(text).not.toContain("这把 Key 没有可用的图片模型");
      expect(text).toContain("my-custom-painter（默认）");
      expect(text).toContain("gemini-3.1-flash-image");
      expect(text).toContain("来源 custom-openai");
      expect(text).not.toContain(secretKey);

      // 不指定 kind 时同时列图片与视频，也不因无 Modelflare Key 报错
      const bothText = await media.listText("b1", undefined);
      expect(bothText).toContain("可用的图片模型");
      expect(bothText).toContain("gemini-3.1-flash-image");

      // media_docs 对 custom-openai 返回本地说明，不强查 docs.modelflare.dev
      const docText = await media.docs("gemini-3.1-flash-image");
      expect(docsFetches).toBe(0);
      expect(docText).toContain("gemini-3.1-flash-image");
      expect(docText).toContain("custom-openai");
      expect(docText).toContain("/chat/completions");
      expect(docText).toContain("workspace:");
      expect(docText).toContain("workspace-base64:");
      expect(docText).not.toContain(secretKey);
    } finally {
      await docsSrv.close();
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it("仅配置 gemini-3.1-flash-image（无 imageModels 显式列表）时自动选它为默认，且支持未填 models 时探测 /models 与目录覆写", async () => {
    const srv = await listen((req, res) => {
      if (req.url === "/v1/models") {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            data: [
              { id: "gemini-4-neon" },
              { id: "gemini-3.1-flash-image" },
              { id: "corp-art-v1", capabilities: { image_generation: true } },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });
    const dataDir = makeTempDir("sugent-reg-");
    try {
      const catalog = new SugentModelCatalog(dataDir);
      catalog.setModelOverride("special-canvas-x", { imageGen: true });
      const reg = new ProviderRegistry(dataDir);
      reg.upsertProvider({
        id: "cp",
        preset: "custom-openai",
        baseUrl: `${srv.url}/v1`,
        apiKey: "sk-probe-secret-1122",
        imageProtocol: "chat_completions",
        imageModels: ["special-canvas-x"],
        modelCapabilities: {
          "special-canvas-x": { image: true, imageProtocol: "images_api" },
        },
        setDefault: true,
      });

      // 重新从磁盘加载验证持久化与脱敏 publicView
      const reloaded = new ProviderRegistry(dataDir);
      const p = reloaded.getProvider("cp")!;
      expect(p.imageModels).toEqual(["special-canvas-x"]);
      expect(p.imageProtocol).toBe("chat_completions");
      expect(p.modelCapabilities).toEqual({
        "special-canvas-x": { image: true, imageProtocol: "images_api" },
      });
      expect(JSON.stringify(reloaded.publicView())).not.toContain("sk-probe-secret-1122");

      // 无 models 时自动探测 /v1/models
      const media = new MediaService({
        baseUrl: () => "https://unused.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => dataDir,
        customProviders: () => [
          {
            id: "auto-proxy",
            baseUrl: `${srv.url}/v1`,
            apiKey: "sk-probe-secret-1122",
            enabled: true,
            isDefault: true,
          },
        ],
      });
      const discovered = await media.models("b1", "image");
      expect(discovered.map((m) => m.id)).toEqual(["gemini-3.1-flash-image", "corp-art-v1"]);
      const text = await media.listText("b1", "image");
      expect(text).toContain("- gemini-3.1-flash-image（默认） — 来源 custom-openai");
    } finally {
      await srv.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

describe("custom-openai 双协议直连生图、安全落盘与零 apiKey 泄露（AC-2）", () => {
  it("Chat Completions 多模态出图：支持 Markdown data URL、结构化 image_url/inline_data/images 块并去重落盘 media/", async () => {
    const secretKey = "sk-chat-img-secret-xyz789";
    let mode: "markdown" | "structured" | "inline_and_images" = "markdown";
    const seenAuth: string[] = [];
    const seenBodies: any[] = [];

    const srv = await listen(async (req, res) => {
      seenAuth.push(String(req.headers.authorization ?? ""));
      const raw = await readRawBody(req);
      seenBodies.push(JSON.parse(raw));
      if (req.url === "/v1/chat/completions") {
        if (mode === "markdown") {
          const payload = {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: `画好了：\n![cyber cat](data:image/png;base64,${VALID_PNG.toString("base64")})`,
                },
              },
            ],
          };
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(payload));
          return;
        }
        if (mode === "structured") {
          const payload = {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: [
                    { type: "text", text: "生成结果如下" },
                    {
                      type: "image_url",
                      image_url: { url: `data:image/jpeg;base64,${VALID_JPEG.toString("base64")}` },
                    },
                  ],
                },
              },
            ],
          };
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(payload));
          return;
        }
        // inline_data + message.images（故意放一张重复的 WebP 验证 SHA-256 去重）
        const payload = {
          choices: [
            {
              message: {
                role: "assistant",
                content: [
                  {
                    inline_data: {
                      mime_type: "image/webp",
                      data: VALID_WEBP.toString("base64"),
                    },
                  },
                ],
                images: [
                  {
                    type: "image_url",
                    image_url: { url: `data:image/webp;base64,${VALID_WEBP.toString("base64")}` },
                  },
                  {
                    b64_json: VALID_GIF.toString("base64"),
                  },
                ],
              },
            },
          ],
        };
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(payload));
        return;
      }
      res.writeHead(404).end();
    });

    const ws = makeTempDir("sugent-media-chat-");
    try {
      const media = new MediaService({
        baseUrl: () => "https://unused.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => ws,
        customProviders: () => [
          {
            id: "custom-openai",
            baseUrl: `${srv.url}/v1`,
            apiKey: secretKey,
            models: ["gemini-4-neon", "gemini-3.1-flash-image"],
          },
        ],
      });

      // 1) Markdown data URL (PNG)
      mode = "markdown";
      const out1 = await media.run("b1", "image", { prompt: "赛博橘猫" });
      expect(out1).toContain("gemini-3.1-flash-image");
      expect(out1).toContain("custom-openai");
      expect(out1).toContain("chat_completions");
      expect(out1).toContain("present");
      expect(out1).toContain("read_image");
      expect(out1).not.toContain(secretKey);
      const file1 = out1.match(/media\/image-[\w-]+\.png/)![0];
      expect(fs.readFileSync(path.join(ws, file1))).toEqual(VALID_PNG);

      // 2) 结构化 image_url (JPEG)
      mode = "structured";
      const out2 = await media.run("b1", "image", { prompt: "日落海滩" });
      const file2 = out2.match(/media\/image-[\w-]+\.jpg/)![0];
      expect(fs.readFileSync(path.join(ws, file2))).toEqual(VALID_JPEG);

      // 3) inline_data + message.images (WebP 去重 + GIF)
      mode = "inline_and_images";
      const out3 = await media.run("b1", "image", { prompt: "像素小狐狸" });
      expect(out3).toContain("生成 2 张图片");
      const webpFile = out3.match(/media\/image-[\w-]+\.webp/)![0];
      const gifFile = out3.match(/media\/image-[\w-]+\.gif/)![0];
      expect(fs.readFileSync(path.join(ws, webpFile))).toEqual(VALID_WEBP);
      expect(fs.readFileSync(path.join(ws, gifFile))).toEqual(VALID_GIF);

      expect(seenAuth.every((h) => h === `Bearer ${secretKey}`)).toBe(true);
      expect(seenBodies[0]).toMatchObject({
        model: "gemini-3.1-flash-image",
        stream: false,
        messages: [{ role: "user", content: "赛博橘猫" }],
      });
    } finally {
      await srv.close();
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it("OpenAI Images API（/images/generations）：支持 b64_json、安全同源 URL 下载与 auto 协议安全回退", async () => {
    const secretKey = "sk-images-api-secret-556677";
    const hitPaths: string[] = [];
    let downloadAuthHeader: string | undefined;

    const srv = await listen(async (req, res) => {
      hitPaths.push(req.url || "");
      if (req.url === "/v1/chat/completions") {
        // 模拟不支持 /chat/completions 生图的反代，触发 auto 回退到 /images/generations
        res.writeHead(404, { "content-type": "application/json" }).end(
          JSON.stringify({ error: { message: "route not found" } }),
        );
        return;
      }
      if (req.url === "/v1/images/generations") {
        const body = JSON.parse(await readRawBody(req));
        if (body.model === "gpt-image-1") {
          res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify({ data: [{ b64_json: VALID_PNG.toString("base64") }] }),
          );
          return;
        }
        // gemini-3.1-flash-image 回退到这里，返回同源图片链接
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({ data: [{ url: `${srv.url}/assets/generated.jpg` }] }),
        );
        return;
      }
      if (req.url === "/assets/generated.jpg") {
        downloadAuthHeader = req.headers.authorization;
        res.writeHead(200, { "content-type": "image/jpeg" }).end(VALID_JPEG);
        return;
      }
      res.writeHead(404).end();
    });

    const ws = makeTempDir("sugent-media-imgapi-");
    try {
      const media = new MediaService({
        baseUrl: () => "https://unused.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => ws,
        customProviders: () => [
          {
            id: "custom-openai",
            baseUrl: `${srv.url}/v1`,
            apiKey: secretKey,
            models: ["gpt-image-1", "gemini-3.1-flash-image"],
          },
        ],
      });

      // gpt-image-1 默认直走 /images/generations (b64_json)
      const out1 = await media.run("b1", "image", {
        prompt: "极简建筑摄影",
        model: "gpt-image-1",
        size: "1024x1024",
      });
      expect(out1).toContain("images_api");
      expect(out1).not.toContain(secretKey);
      const pngFile = out1.match(/media\/image-[\w-]+\.png/)![0];
      expect(fs.readFileSync(path.join(ws, pngFile))).toEqual(VALID_PNG);

      // gemini-3.1-flash-image auto 先试 /chat/completions → 404 后安全回退到 /images/generations → 下载同源 JPG
      const out2 = await media.run("b1", "image", {
        prompt: "雪山晨雾",
        model: "gemini-3.1-flash-image",
      });
      expect(out2).toContain("images_api");
      const jpgFile = out2.match(/media\/image-[\w-]+\.jpg/)![0];
      expect(fs.readFileSync(path.join(ws, jpgFile))).toEqual(VALID_JPEG);
      // 下载结果图片时绝不附带 Authorization 密钥头
      expect(downloadAuthHeader).toBeUndefined();
      expect(hitPaths).toEqual([
        "/v1/images/generations",
        "/v1/chat/completions",
        "/v1/images/generations",
        "/assets/generated.jpg",
      ]);
    } finally {
      await srv.close();
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it("上游错误回显 apiKey 时彻底脱敏，错误与工具返回零 apiKey 泄露", async () => {
    const secretKey = "sk-never-leak-token-4455667788";
    const srv = await listen((_req, res) => {
      res.writeHead(401, { "content-type": "application/json" }).end(
        JSON.stringify({
          error: {
            message: `Invalid key ${secretKey} in Authorization: Bearer ${secretKey}`,
          },
        }),
      );
    });
    const ws = makeTempDir("sugent-media-leak-");
    try {
      const media = new MediaService({
        baseUrl: () => "https://unused.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => ws,
        customProviders: () => [
          {
            id: "custom-openai",
            baseUrl: `${srv.url}/v1`,
            apiKey: secretKey,
            models: ["gemini-3.1-flash-image"],
          },
        ],
      });

      let thrown = "";
      try {
        await media.run("b1", "image", { prompt: "测试密钥脱敏" });
      } catch (e) {
        thrown = (e as Error).message;
      }
      expect(thrown).toContain("HTTP 401");
      expect(thrown).not.toContain(secretKey);
      expect(thrown).toContain("***");
      expect(
        sanitizeCustomOpenAIMediaText(`url?key=${encodeURIComponent(secretKey)}`, [secretKey]),
      ).not.toContain(secretKey);
    } finally {
      await srv.close();
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});

describe("参考图输入、非图片/异常/SSRF 防护与 Modelflare 零回归（AC-3）", () => {
  it("兼容 workspace: 与 workspace-base64: 参考图（Chat Completions 与 /images/edits 含 multipart 回退），并拒绝越界路径", async () => {
    const recorded: Array<{ path: string; contentType: string; body: string }> = [];
    let editsCalls = 0;

    const srv = await listen(async (req, res) => {
      const ct = String(req.headers["content-type"] ?? "");
      const body = await readRawBody(req);
      recorded.push({ path: req.url || "", contentType: ct, body });

      if (req.url === "/v1/chat/completions") {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `![edited](data:image/png;base64,${VALID_PNG.toString("base64")})`,
                },
              },
            ],
          }),
        );
        return;
      }
      if (req.url === "/v1/images/edits") {
        editsCalls++;
        // 首次模拟严格要求 multipart/form-data 的 OpenAI 兼容服务端
        if (editsCalls === 1 && ct.includes("application/json")) {
          res.writeHead(415, { "content-type": "application/json" }).end(
            JSON.stringify({ error: { message: "Expected multipart/form-data" } }),
          );
          return;
        }
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({ data: [{ b64_json: VALID_JPEG.toString("base64") }] }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const ws = makeTempDir("sugent-media-refs-");
    fs.mkdirSync(path.join(ws, "inbox"), { recursive: true });
    fs.writeFileSync(path.join(ws, "inbox", "ref.png"), VALID_PNG);

    try {
      const media = new MediaService({
        baseUrl: () => "https://unused.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => ws,
        customProviders: () => [
          {
            id: "custom-openai",
            baseUrl: `${srv.url}/v1`,
            apiKey: "sk-ref-test",
            models: ["gemini-3.1-flash-image", "gpt-image-1"],
          },
        ],
      });

      // 1) Chat Completions + workspace: 参考图
      await media.run("b1", "image", {
        prompt: "改为水彩画风",
        model: "gemini-3.1-flash-image",
        body: { reference_images: ["workspace:inbox/ref.png"] },
      });
      const chatReq1 = JSON.parse(recorded[0].body);
      expect(chatReq1.messages[0].content).toEqual([
        { type: "text", text: "改为水彩画风" },
        {
          type: "image_url",
          image_url: { url: `data:image/png;base64,${VALID_PNG.toString("base64")}` },
        },
      ]);

      // 2) Chat Completions + workspace-base64:（Gemini contents 风格自动转换）
      await media.run("b1", "image", {
        prompt: "加上星空背景",
        model: "gemini-3.1-flash-image",
        body: {
          contents: [
            {
              role: "user",
              parts: [
                { text: "加上星空背景" },
                { inline_data: { mime_type: "image/png", data: "workspace-base64:inbox/ref.png" } },
              ],
            },
          ],
        },
      });
      const chatReq2 = JSON.parse(recorded[1].body);
      expect(chatReq2.messages[0].content).toEqual([
        { type: "text", text: "加上星空背景" },
        {
          type: "image_url",
          image_url: { url: `data:image/png;base64,${VALID_PNG.toString("base64")}` },
        },
      ]);

      // 3) Images API /images/edits + 415 自动切 multipart/form-data
      const editOut = await media.run("b1", "image", {
        prompt: "戴一顶红帽",
        model: "gpt-image-1",
        endpoint: "edits",
        body: { image: "workspace-base64:inbox/ref.png" },
      });
      expect(editOut).toMatch(/media\/image-[\w-]+\.jpg/);
      expect(recorded[2].path).toBe("/v1/images/edits");
      expect(recorded[2].contentType).toContain("application/json");
      expect(recorded[3].path).toBe("/v1/images/edits");
      expect(recorded[3].contentType).toContain("multipart/form-data");
      expect(recorded[3].body).toContain('name="image"');

      // 4) 工作区外越界引用必须拒绝
      await expect(
        media.run("b1", "image", {
          prompt: "越界测试",
          model: "gemini-3.1-flash-image",
          body: { reference_images: ["workspace:../../etc/passwd"] },
        }),
      ).rejects.toThrow(/工作区/);
    } finally {
      await srv.close();
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it("非图片载荷（纯文本、伪造 HTML/SVG 魔数）、异常非 JSON 响应与 SSRF 地址均严格拦截且不写坏文件", async () => {
    let scenario: "text_only" | "fake_html" | "fake_svg" | "non_json" | "ssrf_url" = "text_only";
    const srv = await listen((req, res) => {
      if (req.url === "/v1/chat/completions") {
        if (scenario === "text_only") {
          res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify({ choices: [{ message: { content: "抱歉，我无法生成这张图片。" } }] }),
          );
          return;
        }
        if (scenario === "fake_html") {
          const fake = Buffer.from("<html><body>not png</body></html>").toString("base64");
          res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify({
              choices: [{ message: { content: `![bad](data:image/png;base64,${fake})` } }],
            }),
          );
          return;
        }
        if (scenario === "fake_svg") {
          const fake = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>").toString("base64");
          res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify({
              choices: [{ message: { images: [{ b64_json: fake }] } }],
            }),
          );
          return;
        }
        if (scenario === "non_json") {
          res.writeHead(200, { "content-type": "text/html" }).end("<html>502 Bad Gateway</html>");
          return;
        }
        if (scenario === "ssrf_url") {
          res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    images: [{ url: "http://169.254.169.254/latest/meta-data/iam" }],
                  },
                },
              ],
            }),
          );
          return;
        }
      }
      res.writeHead(404).end();
    });

    const ws = makeTempDir("sugent-media-invalid-");
    try {
      const media = new MediaService({
        baseUrl: () => "https://unused.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => ws,
        customProviders: () => [
          {
            id: "custom-openai",
            baseUrl: `${srv.url}/v1`,
            apiKey: "sk-check",
            imageProtocol: "chat_completions",
            models: ["gemini-3.1-flash-image"],
          },
        ],
      });

      scenario = "text_only";
      await expect(media.run("b1", "image", { prompt: "x" })).rejects.toThrow(/未包含有效图片/);

      scenario = "fake_html";
      await expect(media.run("b1", "image", { prompt: "x" })).rejects.toThrow(/不是有效的图片文件/);

      scenario = "fake_svg";
      await expect(media.run("b1", "image", { prompt: "x" })).rejects.toThrow(/不是有效的图片文件/);

      scenario = "non_json";
      await expect(media.run("b1", "image", { prompt: "x" })).rejects.toThrow(/非 JSON/);

      scenario = "ssrf_url";
      await expect(media.run("b1", "image", { prompt: "x" })).rejects.toThrow(/HTTPS|内网|本机/);

      // 验证工作区 media/ 未落盘任何损坏文件
      expect(fs.existsSync(path.join(ws, "media"))).toBe(false);

      // 直接验证魔数与 SSRF 防护函数
      expect(detectImageMagic(Buffer.from("not-an-image"))).toBeUndefined();
      expect(() => assertSafeImageDownloadUrl("https://127.0.0.1/a.png")).toThrow(/内网|本机/);
      expect(() => assertSafeImageDownloadUrl("https://169.254.169.254/a.png")).toThrow(/内网|本机/);
      expect(() => assertSafeImageDownloadUrl("http://cdn.example.com/a.png")).toThrow(/HTTPS/);
      expect(assertSafeImageDownloadUrl("https://cdn.example.com/a.png").hostname).toBe("cdn.example.com");
    } finally {
      await srv.close();
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it("Modelflare 既有路径零回归：Modelflare 与 custom-openai 共存互不干扰，且经 AgentManager bridge 端到端贯通", async () => {
    const mfHits: Array<{ url: string; auth?: string; skill?: string }> = [];
    const mfSrv = await listen(async (req, res) => {
      mfHits.push({
        url: req.url || "",
        auth: req.headers.authorization,
        skill: req.headers["x-modelflare-skill"] as string | undefined,
      });
      if (req.url?.startsWith("/v1/models")) {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            data: [{ id: "mf-image-pro", kind: "image", image_route: "images" }],
          }),
        );
        return;
      }
      if (req.url === "/v1/images/generations") {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({ data: [{ b64_json: VALID_PNG.toString("base64") }] }),
        );
        return;
      }
      if (req.url === "/llms-full.txt") {
        res.writeHead(200, { "content-type": "text/plain" }).end(
          `# mf-image-pro API\n\nSource: ${mfSrv.url}/models/image/mf-image-pro/\n\nModelflare doc body`,
        );
        return;
      }
      res.writeHead(404).end();
    });

    const customHits: Array<{ url: string; auth?: string; skill?: string }> = [];
    const customSrv = await listen(async (req, res) => {
      customHits.push({
        url: req.url || "",
        auth: req.headers.authorization,
        skill: req.headers["x-modelflare-skill"] as string | undefined,
      });
      if (req.url === "/v1/chat/completions") {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `![ok](data:image/jpeg;base64,${VALID_JPEG.toString("base64")})`,
                },
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const ws = makeTempDir("sugent-media-coexist-");
    const store = new Store(":memory:");
    store.createBot({ id: "b1", name: "b1" });

    try {
      const media = new MediaService({
        baseUrl: () => `${mfSrv.url}/v1`,
        keyFor: () => "sk-mf-key",
        headers: () => ({ "x-modelflare-skill": "anymodel-bot/test" }),
        workspace: () => ws,
        docsUrl: mfSrv.url,
        customProviders: () => [
          {
            id: "custom-openai",
            baseUrl: `${customSrv.url}/v1`,
            apiKey: "sk-custom-key",
            models: ["gemini-3.1-flash-image"],
          },
        ],
      });

      // 合并列出双方模型，Modelflare 原样保留在前
      const list = await media.models("b1", "image");
      expect(list.map((m) => m.id)).toEqual(["mf-image-pro", "gemini-3.1-flash-image"]);

      // 查文档：Modelflare 走 docsUrl，custom-openai 走本地文档
      expect(await media.docs("mf-image-pro")).toContain("Modelflare doc body");
      expect(await media.docs("gemini-3.1-flash-image")).toContain("custom-openai 通道本地文档");

      // 调 Modelflare 模型仍走 Modelflare key 与头
      const mfOut = await media.run("b1", "image", { prompt: "海浪", model: "mf-image-pro" });
      expect(mfOut).toContain("mf-image-pro");
      expect(mfHits.some((h) => h.url === "/v1/images/generations" && h.auth === "Bearer sk-mf-key" && h.skill === "anymodel-bot/test")).toBe(true);

      // 调 custom-openai 模型走 custom-openai key，绝不透传 Modelflare key 或 header
      const customOut = await media.run("b1", "image", {
        prompt: "樱花小径",
        model: "gemini-3.1-flash-image",
      });
      expect(customOut).toContain("gemini-3.1-flash-image");
      expect(customHits).toEqual([
        { url: "/v1/chat/completions", auth: "Bearer sk-custom-key", skill: undefined },
      ]);

      // 通过 AgentManager loopback bridge 端到端测试无 Modelflare Key 的 custom-openai 通道
      const customOnlyMedia = new MediaService({
        baseUrl: () => "https://unused.invalid/v1",
        keyFor: () => "",
        headers: () => ({}),
        workspace: () => ws,
        customProviders: () => [
          {
            id: "custom-openai",
            baseUrl: `${customSrv.url}/v1`,
            apiKey: "sk-custom-key",
            models: ["gemini-4-neon", "gemini-3.1-flash-image"],
          },
        ],
      });
      const mgr = new AgentManager({
        store,
        dataDir: makeTempDir("sugent-mgr-"),
        runtimeDir: undefined,
        upstream: () => ({ baseUrl: "", apiKey: "" }),
        enabled: false,
        media: customOnlyMedia,
      });
      (mgr as any).hosts.set("b1", {});
      (mgr as any).activeConvs.set("b1", new Set(["c1"]));
      await mgr.bridge.start();
      try {
        const callBridge = async (op: string, args: Record<string, unknown>) => {
          const r = await fetch(`${mgr.bridge.url}/dsh/media`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${mgr.bridge.token}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({ botId: "b1", sessionId: "s1", op, args }),
          });
          return (await r.json()) as { text?: string; error?: string };
        };

        const modelsRes = await callBridge("models", { kind: "image" });
        expect(modelsRes.error).toBeUndefined();
        expect(modelsRes.text).toContain("gemini-3.1-flash-image（默认）");

        const docsRes = await callBridge("docs", { model: "gemini-3.1-flash-image" });
        expect(docsRes.error).toBeUndefined();
        expect(docsRes.text).toContain("custom-openai");

        const genRes = await callBridge("image", { prompt: "一只戴耳机写代码的柴犬" });
        expect(genRes.error).toBeUndefined();
        expect(genRes.text).toMatch(/media\/image-[\w-]+\.jpg/);
      } finally {
        await mgr.bridge.stop();
      }
    } finally {
      store.close();
      await mfSrv.close();
      await customSrv.close();
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it("真实 App 宿主接线：无 Modelflare Key 且未启用 magpie 时，仅配置 custom-openai 即可列出、查文档并直连生图落盘", async () => {
    const secretKey = "sk-app-wire-secret-001122";
    const srv = await listen(async (req, res) => {
      if (req.url === "/v1/models") {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            data: [{ id: "gemini-4-neon" }, { id: "gemini-3.1-flash-image" }],
          }),
        );
        return;
      }
      if (req.url === "/v1/chat/completions") {
        expect(req.headers.authorization).toBe(`Bearer ${secretKey}`);
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: `![neon](data:image/png;base64,${VALID_PNG.toString("base64")})`,
                },
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const dataDir = makeTempDir("sugent-app-media-");
    const homeDir = makeTempDir("sugent-app-home-");
    const cfg = loadConfig({
      dataDir,
      env: {
        AMB_MAGPIE_BASE_URL: `${srv.url}/v1`,
        AMB_MAGPIE_API_KEY: "gw-unused",
        AMB_AGENT: "off",
        AMB_UI_PORT: "0",
      },
    });
    const app = new App(cfg, {
      noWeb: true,
      fileLog: false,
      printQrToTerminal: false,
      stewardHomeDir: homeDir,
    });
    try {
      app.providers.upsertProvider({
        id: "custom-openai",
        preset: "custom-openai",
        baseUrl: `${srv.url}/v1`,
        apiKey: secretKey,
        models: ["gemini-4-neon", "gemini-3.1-flash-image"],
        defaultModel: "gemini-4-neon",
        setDefault: true,
      });

      const uiModels = await app.mediaModels();
      expect(uiModels.image).toEqual(["gemini-3.1-flash-image"]);
      expect(uiModels.recommended.image).toBe("gemini-3.1-flash-image");

      expect(app.agent.media).toBeDefined();
      const listOut = await app.agent.media!.listText("default", "image");
      expect(listOut).toContain("gemini-3.1-flash-image（默认） — 来源 custom-openai");
      expect(listOut).not.toContain(secretKey);

      const docOut = await app.agent.media!.docs("gemini-3.1-flash-image");
      expect(docOut).toContain("custom-openai");
      expect(docOut).not.toContain(secretKey);

      const genOut = await app.agent.media!.run("default", "image", {
        prompt: "赛博霓虹东京雨夜",
      });
      expect(genOut).toContain("gemini-3.1-flash-image");
      expect(genOut).toContain("present");
      expect(genOut).toContain("read_image");
      expect(genOut).not.toContain(secretKey);
      const savedRel = genOut.match(/media\/image-[\w-]+\.png/)![0];
      expect(
        fs.readFileSync(path.join(dataDir, "workspaces", "default", savedRel)),
      ).toEqual(VALID_PNG);
    } finally {
      await app.stop().catch(() => undefined);
      await srv.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    }
  });
});
