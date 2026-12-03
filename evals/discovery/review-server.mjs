#!/usr/bin/env node
/**
 * Sugent SOTA Eval — 零依赖交互式 Trace 错误发现评审台 (error-discovery)
 * 用法：node evals/discovery/review-server.mjs [--data-dir=evals/data/error_discovery] [--port=4789]
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_DATA_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../data/error_discovery",
);

function readJsonOr(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, filePath);
}

const HTML_APP = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Sugent Error Discovery · Trace 人工标注评审台</title>
<style>
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:#0f1117; color:#e6edf3; }
  header { display:flex; gap:12px; align-items:center; padding:12px 20px; background:#161b22; border-bottom:1px solid #30363d; }
  header button { background:#21262d; color:#e6edf3; border:1px solid #30363d; border-radius:6px; padding:6px 12px; cursor:pointer; }
  header button.active { background:#1f6feb; border-color:#388bfd; }
  .wrap { display:flex; height:calc(100vh - 54px); }
  .sidebar { width:260px; border-right:1px solid #30363d; overflow:auto; padding:10px; }
  .sample-item { padding:8px 10px; border-radius:6px; cursor:pointer; margin-bottom:6px; border:1px solid transparent; }
  .sample-item.active { background:#1c2128; border-color:#388bfd; }
  .badge { display:inline-block; font-size:11px; padding:2px 6px; border-radius:4px; background:#da363333; color:#ff7b72; margin-right:4px; }
  .main { flex:1; overflow:auto; padding:20px 28px; display:flex; gap:20px; }
  .trace-col { flex:1; max-width:740px; }
  .margin-col { width:260px; border-left:1px dashed #30363d; padding-left:14px; }
  .turn { border-left:4px solid #388bfd; background:#161b22; border-radius:6px; padding:10px 14px; margin-bottom:12px; }
  .turn.user { border-left-color:#3fb950; }
  .turn.tool { border-left-color:#d29922; font-family:ui-monospace,monospace; font-size:12px; }
  .turn.assistant { border-left-color:#58a6ff; }
  .role-lbl { font-size:11px; font-weight:700; text-transform:uppercase; opacity:0.8; margin-bottom:6px; }
  .note-card { background:#1c2128; border-left:3px solid #f0883e; padding:8px 10px; border-radius:6px; margin-bottom:8px; font-size:13px; }
  textarea, select { width:100%; background:#0d1117; color:#e6edf3; border:1px solid #30363d; border-radius:6px; padding:8px; margin-top:6px; }
</style>
</head>
<body>
<header>
  <strong>Sugent Trace Error Discovery</strong>
  <button id="tab-article" class="active" onclick="setView('article')">Trace 边注视图</button>
  <button id="tab-map" onclick="setView('map')">2D 聚类分布</button>
  <button id="tab-progress" onclick="setView('progress')">失败模式统计</button>
</header>
<div class="wrap">
  <div class="sidebar" id="sidebar"></div>
  <div class="main" id="main"></div>
</div>
`;
const HTML_SCRIPT = `<script>
let samples = [], annotations = [], patterns = [], curIdx = 0, view = 'article';
async function loadAll() {
  samples = await (await fetch('/api/samples')).json();
  annotations = await (await fetch('/api/annotations')).json();
  patterns = await (await fetch('/api/patterns')).json();
  render();
}
function setView(v) {
  view = v;
  ['article','map','progress'].forEach(k => document.getElementById('tab-'+k).classList.toggle('active', k===v));
  render();
}
async function addNote() {
  const s = samples[curIdx]; if (!s) return;
  const sel = window.getSelection()?.toString()?.trim() || s.title;
  const note = document.getElementById('note-input')?.value?.trim();
  const mode = document.getElementById('mode-input')?.value?.trim() || '未分类失败模式';
  if (!note) return;
  annotations.push({ id: 'ann-' + Date.now(), sampleId: s.id, quote: sel.slice(0,120), mode, note, at: new Date().toISOString() });
  await fetch('/api/annotations', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(annotations) });
  render();
}
function render() {
  document.getElementById('sidebar').innerHTML = samples.map((s,i) =>
    '<div class="sample-item '+(i===curIdx?'active':'')+'" onclick="curIdx='+i+';setView(\\'article\\')">' +
    '<div><strong>'+(s.title||s.id)+'</strong></div>' +
    '<div>'+(s.outlierFlags||[]).map(f=>'<span class="badge">'+f+'</span>').join('')+'</div></div>'
  ).join('') || '<div>暂无样本，请先运行 npm run eval:sota</div>';
  const main = document.getElementById('main');
  if (view === 'map') {
    const pts = samples.map((s,i)=>{
      const x = 60 + ((i*97)%540), y = 50 + ((s.meta?.lengthChars||100)%260);
      const hasAnn = annotations.some(a=>a.sampleId===s.id);
      return '<circle cx="'+x+'" cy="'+y+'" r="'+(hasAnn?9:6)+'" fill="'+(hasAnn?'#f0883e':'#58a6ff')+'" onclick="curIdx='+i+';setView(\\'article\\')" style="cursor:pointer"><title>'+(s.title||s.id)+'</title></circle>';
    }).join('');
    main.innerHTML = '<svg width="680" height="360" style="background:#161b22;border:1px solid #30363d;border-radius:8px">'+pts+'</svg>';
    return;
  }
  if (view === 'progress') {
    const counts = {};
    annotations.forEach(a => counts[a.mode] = (counts[a.mode]||0)+1);
    main.innerHTML = '<div class="trace-col"><h3>失败模式统计（'+annotations.length+' 条人工标注）</h3>' +
      Object.entries(counts).map(([m,c])=>'<div class="note-card"><strong>'+m+'</strong>：'+c+' 条</div>').join('') +
      '</div>';
    return;
  }
  const s = samples[curIdx];
  if (!s) { main.innerHTML = '<div>无样本数据</div>'; return; }
  const notes = annotations.filter(a => a.sampleId === s.id);
  main.innerHTML = '<div class="trace-col"><h3>'+s.title+'</h3>' +
    s.turns.map(t => '<div class="turn '+t.role+'"><div class="role-lbl">'+t.role+'</div><div>'+t.content.replace(/</g,'&lt;')+'</div></div>').join('') +
    '</div><div class="margin-col"><h4>右侧边注（划词后填批注）</h4>' +
    '<input id="mode-input" placeholder="失败模式（如：客服腔/丢图）" style="width:100%;padding:6px;background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:6px"/>' +
    '<textarea id="note-input" rows="3" placeholder="输入人工自由批注..."></textarea>' +
    '<button onclick="addNote()" style="margin-top:8px;padding:6px 12px;background:#238636;color:#fff;border:0;border-radius:6px;cursor:pointer">保存标注</button>' +
    '<div style="margin-top:14px">' + notes.map(n=>'<div class="note-card"><div><strong>'+n.mode+'</strong></div><div style="opacity:.7;font-size:12px">“'+n.quote+'”</div><div>'+n.note+'</div></div>').join('') + '</div></div>';
}
loadAll();
</script></body></html>`;
async function readReqBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

export function createErrorDiscoveryServer(opts = {}) {
  const dataDir = path.resolve(opts.dataDir ?? DEFAULT_DATA_DIR);
  const files = {
    samples: path.join(dataDir, "samples.json"),
    annotations: path.join(dataDir, "annotations.json"),
    patterns: path.join(dataDir, "patterns.json"),
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const sendJson = (code, data) => {
      res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(data));
    };
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(HTML_APP + HTML_SCRIPT);
      return;
    }
    const routeMap = {
      "/api/samples": files.samples,
      "/api/annotations": files.annotations,
      "/api/patterns": files.patterns,
    };
    const targetFile = routeMap[url.pathname];
    if (!targetFile) {
      sendJson(404, { ok: false, error: "NOT_FOUND" });
      return;
    }
    if (req.method === "GET") {
      sendJson(200, readJsonOr(targetFile, []));
      return;
    }
    if (req.method === "POST") {
      const parsed = JSON.parse((await readReqBody(req)) || "[]");
      writeJsonAtomic(targetFile, parsed);
      sendJson(200, { ok: true, count: Array.isArray(parsed) ? parsed.length : 1 });
      return;
    }
    sendJson(405, { ok: false, error: "METHOD_NOT_ALLOWED" });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const portArg = process.argv.find((a) => a.startsWith("--port="))?.split("=")[1];
  const dirArg = process.argv.find((a) => a.startsWith("--data-dir="))?.split("=")[1];
  const port = Number(portArg ?? 4789);
  const srv = createErrorDiscoveryServer({ dataDir: dirArg || DEFAULT_DATA_DIR });
  srv.listen(port, "127.0.0.1", () => {
    console.log(`Sugent Error Discovery UI running at http://127.0.0.1:${port}`);
  });
}
