import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function runS5RealDshScenario(injected = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-s5-dsh-"));
  let maxToolRounds = 0;
  const toolCallsObserved = [];
  const srv = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
    const toolMsgs = msgs.filter((m) => m.role === "tool").length;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (obj) => res.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", model: body.model, ...obj })}\n\n`);
    if (!hasTools) {
      send({ choices: [{ index: 0, delta: { role: "assistant", content: "对话标题" }, finish_reason: "stop" }] });
    } else if (toolMsgs < 6) {
      const step = toolMsgs + 1;
      maxToolRounds = Math.max(maxToolRounds, step);
      const tc = { id: `call_s5_${step}`, type: "function", function: { name: "steward_fleet", arguments: JSON.stringify({ action: "recall_memory", query: `step_${step}` }) } };
      toolCallsObserved.push(`steward_fleet:recall_memory#${step}`);
      send({ choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, ...tc }] }, finish_reason: null }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
    } else {
      maxToolRounds = Math.max(maxToolRounds, 7);
      send({ choices: [{ index: 0, delta: { role: "assistant", content: "6步联合检索已完成。" }, finish_reason: "stop" }] });
    }
    send({ choices: [], usage: { prompt_tokens: 90, completion_tokens: 20, total_tokens: 110 } });
    res.write("data: [DONE]\n\n");
    res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  let App = injected.App;
  let loadConfig = injected.loadConfig;
  if (!App || !loadConfig) {
    const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist/src");
    ({ App } = await import(pathToFileURL(path.join(distDir, "app.js")).href));
    ({ loadConfig } = await import(pathToFileURL(path.join(distDir, "config.js")).href));
  }
  const cfg = loadConfig({
    dataDir: rootDir,
    env: {
      AMB_MAGPIE_BASE_URL: `http://127.0.0.1:${port}/v1`,
      AMB_MAGPIE_API_KEY: "tok-s5-dsh",
      AMB_AGENT_API: "chat",
      AMB_UI_PORT: "0",
      AMB_WEIXIN_API_BASE: "http://127.0.0.1:9",
      AMB_DEFAULT_MODEL: "gpt-5-mini",
    },
  });
  const app = new App(cfg, { noWeb: true, fileLog: false, printQrToTerminal: false, stewardHomeDir: path.join(rootDir, "home"), enableStewardPulseTimer: false, enableWeChatEnvoyPoller: false });
  const t0 = Date.now();
  try {
    await app.start();
    app.store.saveWeixinAccount({ botId: "default", botToken: "wx-tok", ilinkBotId: "wx-bot", baseUrl: "http://127.0.0.1:9", ownerUserId: "wx-owner-s5" });
    const ops = [];
    await app.runtime.handle(
      { id: "msg-s5-dsh", receivedAt: Date.now(), botId: "default", account: "default", channel: "weixin", conversation: { kind: "dm", id: "wx-owner-s5" }, sender: { id: "wx-owner-s5", name: "Owner" }, parts: [{ type: "text", text: "帮我深挖过去跨年多轮对话并比对目标红线（6步工具）" }], replyHandle: { contextToken: "ctx-s5" } },
      { apply: async (op) => void ops.push(op) },
    );
    const fin = ops.filter((o) => o.type === "stream.finish" || (o.type === "text" && !o.ack)).map((o) => o.text).at(-1) ?? "";
    return {
      replyText: fin,
      toolCalls: toolCallsObserved,
      toolCallRounds: maxToolRounds,
      turnLatencyMs: Math.max(1, Date.now() - t0),
    };
  } finally {
    await app.stop().catch(() => {});
    await new Promise((r) => srv.close(r));
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = await runS5RealDshScenario();
  process.stdout.write(`__S5_DSH_RESULT__=${JSON.stringify(out)}\n`);
}
