#!/usr/bin/env node
/**
 * `npm run sugent:import-gemini -- <takeout-zip-or-dir-or-json> [--dry-run] [--max-conversations N] [--json]`
 *
 * 离线解析 Google Takeout (`My Activity -> Gemini Apps`) 导出的历史对话归档，
 * 幂等写入 `ChatTranscriptRecallService` (`channel: "gemini_app"`) 与 `StereoscopicAtlas`。
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { defaultDataDir } from "../config.js";
import { resolveUnifiedCausalLedgerDir } from "../sugent/causal-ledger.js";
import { ChatTranscriptRecallService } from "../sugent/chat-transcript-recall.js";
import { importGeminiTakeoutArchive } from "../sugent/gemini-takeout-importer.js";
import { StereoscopicAtlas } from "../sugent/stereoscopic-atlas.js";

export interface ImportGeminiCliOptions {
  dataDir: string;
  sourcePath?: string;
  dryRun: boolean;
  maxConversations?: number;
  json: boolean;
}

export function parseImportGeminiCliArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): ImportGeminiCliOptions {
  let dataDir = env.AMB_DATA_DIR ? path.resolve(env.AMB_DATA_DIR) : defaultDataDir();
  let sourcePath: string | undefined;
  let dryRun = false;
  let maxConversations: number | undefined;
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--dry-run" || arg === "-n") {
      dryRun = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--data-dir" && argv[i + 1]) {
      dataDir = path.resolve(argv[++i]!);
    } else if (arg.startsWith("--data-dir=")) {
      dataDir = path.resolve(arg.slice("--data-dir=".length));
    } else if (arg === "--max-conversations" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) maxConversations = parsed;
    } else if (arg.startsWith("--max-conversations=")) {
      const parsed = Number.parseInt(arg.slice("--max-conversations=".length), 10);
      if (Number.isFinite(parsed) && parsed > 0) maxConversations = parsed;
    } else if (!arg.startsWith("-") && !sourcePath) {
      sourcePath = path.resolve(arg);
    }
  }

  return {
    dataDir,
    ...(sourcePath ? { sourcePath } : {}),
    dryRun,
    ...(maxConversations !== undefined ? { maxConversations } : {}),
    json,
  };
}

export function runImportGeminiCli(opts: ImportGeminiCliOptions): { exitCode: number; output: string } {
  if (!opts.sourcePath) {
    return {
      exitCode: 1,
      output: [
        "用法: npm run sugent:import-gemini -- <Takeout.zip | 解压目录 | MyActivity.json> [--dry-run] [--max-conversations N] [--json]",
        "导出提示: 在 takeout.google.com 取消全选 -> 勾选「My Activity (我的活动记录)」-> 子项仅勾选「Gemini Apps」(格式选 JSON)。",
      ].join("\n"),
    };
  }

  const stewardDir = resolveUnifiedCausalLedgerDir(opts.dataDir);
  const atlas = new StereoscopicAtlas(path.join(stewardDir, "atlas"));
  const chatRecall = new ChatTranscriptRecallService({ dataDir: opts.dataDir, atlas });
  try {
    const res = importGeminiTakeoutArchive({
      sourcePath: opts.sourcePath,
      dataDir: opts.dataDir,
      atlas,
      chatRecall,
      dryRun: opts.dryRun,
      ...(opts.maxConversations !== undefined ? { maxConversations: opts.maxConversations } : {}),
    });

    if (opts.json) {
      return { exitCode: res.ok ? 0 : 1, output: JSON.stringify(res, null, 2) };
    }
    if (!res.ok) {
      return {
        exitCode: 1,
        output: `导入失败 [${res.errorCode}]: ${res.remediationZh ?? "未知错误"}`,
      };
    }

    const lines = [
      `Gemini Takeout 历史归档${res.dryRun ? "（演练预览 dry-run）" : "导入完成"}：`,
      `- 识别源文件: ${res.detectedSourceFiles.join(", ")}`,
      `- 解析交互总数: ${res.totalExchangesParsed}（跳过已导入去重: ${res.deduplicatedExchanges}，本次新入账: ${res.importedExchanges}）`,
      `- 重组多轮会话: ${res.reconstructedConversations} 组（写入立体图谱高显著性节点: ${res.salientAtlasNodesCreated} 个）`,
      ...res.conversationsPreview.slice(0, 8).map(
        (c) => `  · [${c.startedAtIso.slice(0, 10)}] (${c.turnCount}轮 · ${c.plane}${c.salient ? " · 已入星图" : ""}) ${c.title}`,
      ),
    ];
    return { exitCode: 0, output: lines.join("\n") };
  } finally {
    chatRecall.close();
    try {
      atlas.close();
    } catch {
      // ignore close errors
    }
  }
}

const isDirectEntry =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  const opts = parseImportGeminiCliArgs(process.argv.slice(2));
  const res = runImportGeminiCli(opts);
  console.log(res.output);
  process.exitCode = res.exitCode;
}
