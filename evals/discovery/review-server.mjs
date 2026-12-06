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

function normalizeAnnotation(row) {
  const r = row && typeof row === "object" ? row : {};
  const label = r.humanLabel === "Pass" || r.humanLabel === "Fail" ? r.humanLabel : r.mode && r.mode !== "pass" ? "Fail" : "Pass";
  const tags = Array.isArray(r.tags) ? r.tags.map(String).filter(Boolean) : r.mode ? [String(r.mode)] : [];
  return {
    id: String(r.id || `ann-${Date.now()}`),
    sampleId: String(r.sampleId || r.traceId || ""),
    traceId: String(r.traceId || r.sampleId || ""),
    humanLabel: label,
    mode: String(r.mode || tags[0] || (label === "Pass" ? "pass" : "未分类失败模式")),
    tags,
    quote: String(r.quote || ""),
    note: String(r.note || ""),
    at: String(r.at || new Date().toISOString()),
  };
}

function readAnnotationsUnified(jsonlPath, jsonPath) {
  if (fs.existsSync(jsonlPath)) {
    const out = [];
    for (const line of fs.readFileSync(jsonlPath, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { out.push(normalizeAnnotation(JSON.parse(line))); } catch { /* ignore */ }
    }
    return out;
  }
  const arr = readJsonOr(jsonPath, []);
  return Array.isArray(arr) ? arr.map(normalizeAnnotation) : [];
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, filePath);
}

function writeAnnotationsUnified(jsonlPath, jsonPath, rows) {
  const normalized = (Array.isArray(rows) ? rows : [rows]).map(normalizeAnnotation);
  writeJsonAtomic(jsonPath, normalized);
  const tmp = `${jsonlPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, normalized.map((r) => JSON.stringify(r)).join("\n") + (normalized.length ? "\n" : ""), "utf8");
  fs.renameSync(tmp, jsonlPath);
  return normalized;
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
let samples = [], annotations = [], patterns = [], curId = '', view = 'article', fSurface = 'all', fFlag = 'all';
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function renderMd(txt){
  let h = esc(txt).replace(/\\*\\*([^*]+)\\*\\*/g,'<strong>$1</strong>').replace(/\`([^\`]+)\`/g,'<code>$1</code>');
  h = h.replace(/(https?:\\/\\/[^\\s<]+\\/s\\/[^\\s<]+|\\/s\\/[A-Za-z0-9._-]+)/g,'<a href="$1" target="_blank" style="color:#58a6ff">$1</a>');
  return h.replace(/\\n/g,'<br/>');
}
async function loadAll() {
  samples = await (await fetch('/api/samples')).json();
  annotations = await (await fetch('/api/annotations')).json();
  patterns = await (await fetch('/api/patterns')).json();
  if (!curId && samples[0]) curId = samples[0].id;
  render();
}
function setView(v) { view = v; ['article','map','progress'].forEach(k => document.getElementById('tab-'+k).classList.toggle('active', k===v)); render(); }
async function addNote() {
  const s = samples.find(x=>x.id===curId) || samples[0]; if (!s) return;
  const sel = window.getSelection()?.toString()?.trim() || s.title;
  const note = document.getElementById('note-input')?.value?.trim() || '';
  const humanLabel = document.getElementById('label-input')?.value || 'Fail';
  const mode = document.getElementById('mode-input')?.value?.trim() || (humanLabel==='Pass'?'pass':'未分类失败模式');
  const tags = mode.split(/[,，\\s]+/).filter(Boolean);
  annotations.push({ id:'ann-'+Date.now(), sampleId:s.id, traceId:s.id, humanLabel, quote:sel.slice(0,120), mode, tags, note, at:new Date().toISOString() });
  await fetch('/api/annotations', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(annotations) });
  render();
}
function render() {
  const surfs = ['all', ...new Set(samples.map(s=>s.surface).filter(Boolean))];
  const flags = ['all', ...new Set(samples.flatMap(s=>s.outlierFlags||[]))];
  const filtered = samples.filter(s => (fSurface==='all'||s.surface===fSurface) && (fFlag==='all'||(s.outlierFlags||[]).includes(fFlag)));
  const filterBar = '<div style="margin-bottom:8px;display:flex;gap:4px;flex-direction:column">' +
    '<select onchange="fSurface=this.value;render()">'+surfs.map(x=>'<option value="'+esc(x)+'"'+(x===fSurface?' selected':'')+'>表面: '+esc(x)+'</option>').join('')+'</select>' +
    '<select onchange="fFlag=this.value;render()">'+flags.map(x=>'<option value="'+esc(x)+'"'+(x===fFlag?' selected':'')+'>异常: '+esc(x)+'</option>').join('')+'</select></div>';
  document.getElementById('sidebar').innerHTML = filterBar + (filtered.map(s =>
    '<div class="sample-item '+(s.id===curId?'active':'')+'" onclick="curId=\\''+esc(s.id)+'\\';setView(\\'article\\')">' +
    '<div><strong>'+esc(s.title||s.id)+'</strong></div>' +
    '<div style="font-size:11px;opacity:.7">'+esc(s.surface)+(s.meta?.latencyMs?' · '+s.meta.latencyMs+'ms':'')+'</div>' +
    '<div>'+(s.outlierFlags||[]).map(f=>'<span class="badge">'+esc(f)+'</span>').join('')+'</div></div>'
  ).join('') || '<div>无匹配样本</div>');
  const main = document.getElementById('main');
  if (view === 'map') {
    const pts = filtered.map((s,i)=>{
      const x = 60 + ((i*97)%540), y = 50 + ((s.meta?.lengthChars||100)%260);
      const hasFail = annotations.some(a=>a.sampleId===s.id && a.humanLabel==='Fail');
      return '<circle cx="'+x+'" cy="'+y+'" r="'+(hasFail?9:6)+'" fill="'+(hasFail?'#f85149':'#58a6ff')+'" onclick="curId=\\''+esc(s.id)+'\\';setView(\\'article\\')" style="cursor:pointer"><title>'+esc(s.title||s.id)+'</title></circle>';
    }).join('');
    main.innerHTML = '<svg width="680" height="360" style="background:#161b22;border:1px solid #30363d;border-radius:8px">'+pts+'</svg>';
    return;
  }
  if (view === 'progress') {
    const counts = {}, labels = { Pass: 0, Fail: 0 };
    annotations.forEach(a => { counts[a.mode] = (counts[a.mode]||0)+1; if(a.humanLabel) labels[a.humanLabel]=(labels[a.humanLabel]||0)+1; });
    main.innerHTML = '<div class="trace-col"><h3>失败模式统计（Pass='+labels.Pass+' / Fail='+labels.Fail+'）</h3>' +
      Object.entries(counts).map(([m,c])=>'<div class="note-card"><strong>'+esc(m)+'</strong>：'+c+' 条</div>').join('') + '</div>';
    return;
  }
  const s = filtered.find(x=>x.id===curId) || filtered[0];
  if (!s) { main.innerHTML = '<div>无样本数据</div>'; return; }
  const notes = annotations.filter(a => a.sampleId === s.id);
  const sheetCard = s.meta?.microSheet ? '<div class="note-card" style="border-left-color:#3fb950"><strong>MicroSheet 卡片</strong> ['+esc(s.meta.microSheet.kind)+'] '+esc(s.meta.microSheet.title)+(s.meta.microSheet.url?' — <a href="'+esc(s.meta.microSheet.url)+'" target="_blank" style="color:#58a6ff">打开便签</a>':'')+'</div>' : '';
  main.innerHTML = '<div class="trace-col"><h3>'+esc(s.title)+'</h3>' + sheetCard +
    s.turns.map(t => '<div class="turn '+t.role+'"><div class="role-lbl">'+t.role+'</div><div>'+renderMd(t.content)+'</div></div>').join('') +
    '</div><div class="margin-col"><h4>右侧边注（划词后填批注）</h4>' +
    '<select id="label-input"><option value="Fail">Fail</option><option value="Pass">Pass</option></select>' +
    '<input id="mode-input" placeholder="失败标签（如：voice_card_leak, bubble_spam）" style="width:100%;margin-top:6px;padding:6px;background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:6px"/>' +
    '<textarea id="note-input" rows="3" placeholder="输入人工自由批注..."></textarea>' +
    '<button onclick="addNote()" style="margin-top:8px;padding:6px 12px;background:#238636;color:#fff;border:0;border-radius:6px;cursor:pointer">保存标注</button>' +
    '<div style="margin-top:14px">' + notes.map(n=>'<div class="note-card"><div><strong>['+esc(n.humanLabel||'Fail')+'] '+esc(n.mode)+'</strong></div><div style="opacity:.7;font-size:12px">“'+esc(n.quote)+'”</div><div>'+esc(n.note)+'</div></div>').join('') + '</div></div>';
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
    annotationsJson: path.join(dataDir, "annotations.json"),
    annotationsJsonl: path.join(dataDir, "annotations.jsonl"),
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
    if (url.pathname === "/api/annotations") {
      if (req.method === "GET") {
        sendJson(200, readAnnotationsUnified(files.annotationsJsonl, files.annotationsJson));
        return;
      }
      if (req.method === "POST") {
        const parsed = JSON.parse((await readReqBody(req)) || "[]");
        const saved = writeAnnotationsUnified(files.annotationsJsonl, files.annotationsJson, parsed);
        sendJson(200, { ok: true, count: saved.length });
        return;
      }
      sendJson(405, { ok: false, error: "METHOD_NOT_ALLOWED" });
      return;
    }
    const routeMap = { "/api/samples": files.samples, "/api/patterns": files.patterns };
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
