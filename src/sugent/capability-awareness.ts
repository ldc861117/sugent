import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SugentKnowledgeGraph } from "./knowledge-graph.js";

export interface CapabilityDescriptor {
  toolName: string;
  title: string;
  summary: string;
  whenToUse: string[];
  addedIn?: string;
}

export const STEWARD_CAPABILITY_DESCRIPTORS: readonly CapabilityDescriptor[] = [
  { toolName: "query_personal_memory", title: "五维个人记忆检索", summary: "查询目标、待办、联系人禁忌、价值红线/墓碑、档案与图谱", whenToUse: ["查目标/待办/红线/联系人/历史档案"] },
  { toolName: "capture_note_or_todo", title: "静默记事与待办归档", summary: "快速记下随口交代的待办、临期提醒或本地档案", whenToUse: ["记一下/备忘/待办/存档案"] },
  { toolName: "manage_focus_goals", title: "北极星主目标管理", summary: "新增、替换（上限 3 项）、暂停或达成重点目标", whenToUse: ["设目标/换目标/目标完成"] },
  { toolName: "complete_todo", title: "待办销账", summary: "标记待办或承诺已完成并积累配合度", whenToUse: ["某事办妥了/搞定了/销账"] },
  { toolName: "prepare_offline_errand", title: "线下事务前 80% 准备包", summary: "查清流程、翻齐本地证件与可复制话术", whenToUse: ["线下办理/政务/报销/无工具跑腿"] },
  { toolName: "manage_messages", title: "社交消息耳麦代理", summary: "查看外部来信、稳健/积极拟稿、发前确认与缓冲期撤回", whenToUse: ["有人找我吗/回复某客户/撤回消息"] },
  { toolName: "manage_antigravity", title: "Antigravity 会话观测与唤醒", summary: "查看开发项目实时进度、安全信封解读或唤醒原根会话", whenToUse: ["项目在跑啥/看会话进度/叫醒原会话"] },
  { toolName: "read_authorized_file", title: "受控本地项目与制品全文读取", summary: "在已注册项目、绑定仓与 brain 制品目录检索并分段读取完整 .md/日志全文（单次最高 24000 字）", whenToUse: ["要看完整报告/.md全文/每日复盘/排查截断摘要"] },
  { toolName: "manage_briefing_and_prefs", title: "简报巡检与隐私偏好", summary: "扫描今日提醒、开关免打扰或调整自治信任等级", whenToUse: ["今日简报/开免打扰/调整自治度"] },
  { toolName: "manage_model_routing", title: "CLIProxyAPI 全量模型对齐与自适应路由", summary: "查看模型池与经验评分、同步全量可用模型、切换省配额/平衡/旗舰策略或设定偏好约束", whenToUse: ["同步模型池/查看当前自动选模情况/切换省钱或旗舰策略/以后某类任务优先或禁用某模型"] },
  { toolName: "manage_hot_update", title: "分层热启动与热更新控制 (L0-L3)", summary: "查看热更新/A-B槽位状态、触发 UI 热刷新、Core 热重启、安全回滚槽位或恢复出厂金丝雀", whenToUse: ["热重启/热更新状态/UI热刷新/回滚槽位/恢复出厂镜像"] },
  { toolName: "delegate_local_execution", title: "本机终端/文件/桌面操控异步下沉执行", summary: "将耗时终端命令、本地文件整理或原生桌面软件操控委托给后台 DSH 执行引擎异步推进", whenToUse: ["执行本机命令/整理本地文件夹/操控桌面软件/导出本地报表"] },
  { toolName: "recall_chat_history", title: "全渠道跨天对话记忆召回", summary: "检索微信、网页端与飞书跨天原始聊天记录（支持昨天/前天/上周或按项目关键词检索）", whenToUse: ["昨天我们聊了什么/回忆之前对话/查找某天聊过的决定"] },
  { toolName: "dispatch_edge_antigravity", title: "Antigravity 随身对讲与甲方派单", summary: "把主理人目标、跨界业务背景与红线传给本机或云端 Antigravity 原生执行，并将离席卡点/完工验收推回微信", whenToUse: ["让本机或云端 Antigravity 改代码/给某项目派开发任务/唤醒远端会话"] },
  { toolName: "analyze_forwarded_chat", title: "微信合并转发记录 3 秒参谋与落账", summary: "对转发的聊天记录执行安全信封隔离、历史底价/红线核验、生成双版本回复话术并幂等写入五维待办与档案", whenToUse: ["主人转发聊天记录/粘贴客户对话请参谋怎么回/提取对方承诺记账"] },
  { toolName: "manage_wechat_envoy", title: "双微信号助理边车、项目群纪要与官网访客管理", summary: "管理独立手机号助理微信边车、提炼或审批白名单项目群纪要入账、以及代回官网数字分身访客咨询", whenToUse: ["助理微信号状态/提炼或批准群聊纪要/更新群白名单/回复官网来客"] },
  { toolName: "manage_airtoken_ops", title: "AirToken 双链金库与实盘运维管控", summary: "免密查询 AirToken 运行状态与 Solana 战绩、续期 IPC 会话、切换执行模式、退租回收、锁库及获取安全解锁链接", whenToUse: ["查AirToken状态或战绩/续期会话/切回纸盘或Canary/退租/锁库/获取解锁链接"] },
  { toolName: "search_web_brief", title: "安全信封联网轻量微查证", summary: "经只读 0o400 安全信封快速检索公开互联网事实摘要（<60s 单步微查证，免拉起重型任务目录）", whenToUse: ["快速核实外部最新进展/开源发布/公开规范或参数"] },
  { toolName: "manage_schedule_or_reminder", title: "定时发送消息与周期巡检规则", summary: "创建、查看、修改或删除定时发送的提醒消息与周期巡检（支持相对时间 in 3m / 绝对时间 / daily / cron）", whenToUse: ["几分钟后提醒我/定时发消息/每天固定时间提醒/查看或取消定时任务"] },
];

export interface BuildManifest {
  buildId: string;
  version: string;
  gitHead: string;
  builtAtIso: string;
  builtAtMs: number;
  capabilityHighlights: string[];
}

export interface RuntimeDriftStatus {
  bootBuildId?: string;
  diskBuildId?: string;
  drifted: boolean;
  diskBuiltAtIso?: string;
  summary: string;
}

export interface InstalledSkillSummary {
  name: string;
  description: string;
  filePath: string;
}

export interface EvolutionRecord {
  buildId: string;
  version: string;
  recordedAtIso: string;
  highlights: string[];
}

export interface CapabilityAwarenessSnapshot {
  bootBuild?: BuildManifest;
  drift: RuntimeDriftStatus;
  tools: CapabilityDescriptor[];
  installedSkills: InstalledSkillSummary[];
  recentEvolutions: EvolutionRecord[];
  readableProjectCount: number;
}

function writeJsonAtomic600(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, filePath);
}
export function readBuildManifest(explicitPath?: string): BuildManifest | undefined {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = explicitPath
    ? [path.resolve(explicitPath)]
    : [
        path.resolve(here, "..", "..", "sugent-build-manifest.json"),
        path.resolve(here, "..", "..", "..", "dist", "sugent-build-manifest.json"),
        path.resolve(process.cwd(), "dist", "sugent-build-manifest.json"),
      ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<BuildManifest>;
      if (typeof parsed?.buildId === "string" && parsed.buildId.trim()) {
        return {
          buildId: parsed.buildId.trim(),
          version: String(parsed.version ?? "0.0.0"),
          gitHead: String(parsed.gitHead ?? "nogit"),
          builtAtIso: String(parsed.builtAtIso ?? ""),
          builtAtMs: Number(parsed.builtAtMs ?? 0),
          capabilityHighlights: Array.isArray(parsed.capabilityHighlights) ? parsed.capabilityHighlights.map(String) : [],
        };
      }
    } catch {
      // ignore corrupted build manifest
    }
  }
  return undefined;
}

function parseSkillFrontmatter(skillFile: string, fallbackName: string): InstalledSkillSummary | undefined {
  try {
    const raw = fs.readFileSync(skillFile, "utf8");
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    let name = fallbackName;
    let description = "";
    if (fm?.[1]) {
      const nMatch = fm[1].match(/^\s*name:\s*["']?(.+?)["']?\s*$/m);
      const dMatch = fm[1].match(/^\s*description:\s*["']?(.+?)["']?\s*$/m);
      if (nMatch?.[1]) name = nMatch[1].trim();
      if (dMatch?.[1]) description = dMatch[1].trim();
    }
    if (!description) {
      const bodyLine = raw.replace(/^---[\s\S]*?---/, "").split(/\r?\n/).find((l) => l.trim() && !l.startsWith("#"));
      description = bodyLine ? bodyLine.trim().slice(0, 140) : "已安装技能";
    }
    return { name, description, filePath: skillFile };
  } catch {
    return undefined;
  }
}

export function scanInstalledSkills(dataDir: string, workspaceRoot?: string): InstalledSkillSummary[] {
  const dirs = [
    path.join(path.resolve(dataDir), "self-repo", "extensions", "skills"),
    path.join(path.resolve(dataDir), "dsh", "default", "skills"),
    ...(workspaceRoot ? [path.join(path.resolve(workspaceRoot), "skills")] : []),
  ];
  const seen = new Map<string, InstalledSkillSummary>();
  for (const base of dirs) {
    if (!fs.existsSync(base)) continue;
    try {
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const skillFile = path.join(base, entry.name, "SKILL.md");
        if (!fs.existsSync(skillFile)) continue;
        const parsed = parseSkillFrontmatter(skillFile, entry.name);
        if (parsed && !seen.has(parsed.name)) seen.set(parsed.name, parsed);
      }
    } catch {
      // ignore unreadable skill root
    }
  }
  return Array.from(seen.values());
}
export function formatCapabilityAwarenessPrompt(
  snap: CapabilityAwarenessSnapshot,
  boundRepos: readonly { alias: string; repoRoot: string }[] = [],
): string {
  const lines: string[] = [];
  if (snap.drift.drifted) {
    lines.push(
      `【重要：运行态版本漂移提示】${snap.drift.summary} 若主人询问刚刚新增的能力为何不可用或要求使用新能力，请坦诚说明当前服务尚未重启加载最新编译产物，并建议重启工作台生效。`,
    );
  } else if (snap.bootBuild) {
    lines.push(`当前运行构建：${snap.bootBuild.buildId}（编译于 ${snap.bootBuild.builtAtIso}）`);
  }
  if (snap.recentEvolutions.length > 0) {
    const latest = snap.recentEvolutions[0]!;
    if (latest.highlights.length > 0) {
      lines.push(`最近一次能力迭代摘要：${latest.highlights.join("；")}`);
    }
  }
  lines.push(`当前可受控查阅的本地项目与目录数：${snap.readableProjectCount} 个`);
  if (boundRepos.length > 0) {
    lines.push(`已绑定的可定制开发代码仓：${boundRepos.map((b) => `${b.alias}(${b.repoRoot})`).join(" | ")}`);
  }
  lines.push("已装载的能力剧本（遇到对应诉求务必优先调用以下工具，绝不凭空猜或误报做不到）：");
  for (const t of snap.tools) {
    lines.push(`- ${t.title} [${t.toolName}]：${t.summary}；触发时机：${t.whenToUse.join(" / ")}`);
  }
  if (snap.installedSkills.length > 0) {
    lines.push(
      `已安装的扩展技能：${snap.installedSkills.slice(0, 8).map((s) => `${s.name}(${s.description})`).join("；")}`,
    );
  }
  return lines.join("\n");
}

export interface CapabilityAwarenessOptions {
  dataDir: string;
  manifestPath?: string;
  workspaceRoot?: string;
  knowledgeGraph?: SugentKnowledgeGraph;
  recordInKnowledgeGraph?: boolean;
  tools: readonly CapabilityDescriptor[];
  nowIso?: () => string;
}

export class CapabilityAwarenessEngine {
  readonly filePath: string;
  readonly bootBuild: BuildManifest | undefined;
  private readonly nowIsoFn: () => string;
  private history: EvolutionRecord[] = [];

  constructor(private readonly opts: CapabilityAwarenessOptions) {
    this.filePath = path.join(path.resolve(opts.dataDir), "sugent-stewardship", "capability-evolution.json");
    this.nowIsoFn = opts.nowIso ?? (() => new Date().toISOString());
    this.bootBuild = readBuildManifest(opts.manifestPath);
    this.loadAndRecordBoot();
  }
  private loadAndRecordBoot(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as { history?: EvolutionRecord[] };
        if (Array.isArray(parsed?.history)) this.history = parsed.history.filter((x) => typeof x?.buildId === "string");
      }
    } catch {
      this.history = [];
    }
    if (!this.bootBuild) return;
    if (!this.history.some((h) => h.buildId === this.bootBuild!.buildId)) {
      const rec: EvolutionRecord = {
        buildId: this.bootBuild.buildId,
        version: this.bootBuild.version,
        recordedAtIso: this.nowIsoFn(),
        highlights: this.bootBuild.capabilityHighlights,
      };
      this.history = [rec, ...this.history].slice(0, 10);
      writeJsonAtomic600(this.filePath, { history: this.history });
      if (this.opts.knowledgeGraph && (this.opts.recordInKnowledgeGraph || Boolean(this.opts.knowledgeGraph.getNode("proj:sugent")))) {
        this.opts.knowledgeGraph.applyDelta(
          {
            nodes: [
              {
                id: `cap:build:${this.bootBuild.buildId}`,
                kind: "tool",
                name: `Sugent 能力版本 ${this.bootBuild.buildId}`,
                summary: this.bootBuild.capabilityHighlights.join("；") || `构建于 ${this.bootBuild.builtAtIso}`,
                tags: ["capability", "self-evolution"],
                reinforcements: 2,
              },
            ],
            edges: [
              {
                from: "proj:sugent",
                relation: "evolves_via",
                to: `cap:build:${this.bootBuild.buildId}`,
                source: "capability-awareness",
              },
            ],
          },
          this.nowIsoFn(),
        );
      }
    }
  }

  checkDrift(): RuntimeDriftStatus {
    const disk = readBuildManifest(this.opts.manifestPath);
    if (!disk) {
      return {
        ...(this.bootBuild ? { bootBuildId: this.bootBuild.buildId } : {}),
        drifted: false,
        summary: "源码实时态运行中（无独立构建清单）。",
      };
    }
    if (!this.bootBuild || disk.buildId !== this.bootBuild.buildId) {
      return {
        ...(this.bootBuild ? { bootBuildId: this.bootBuild.buildId } : {}),
        diskBuildId: disk.buildId,
        diskBuiltAtIso: disk.builtAtIso,
        drifted: true,
        summary: `磁盘已于 ${disk.builtAtIso} 编译新版 ${disk.buildId}，当前进程仍运行旧版 ${this.bootBuild?.buildId ?? "unknown"}。`,
      };
    }
    return {
      bootBuildId: this.bootBuild.buildId,
      diskBuildId: disk.buildId,
      diskBuiltAtIso: disk.builtAtIso,
      drifted: false,
      summary: `当前运行版本与磁盘最新构建一致（${this.bootBuild.buildId}）。`,
    };
  }

  snapshot(readableProjectCount = 0): CapabilityAwarenessSnapshot {
    return {
      ...(this.bootBuild ? { bootBuild: this.bootBuild } : {}),
      drift: this.checkDrift(),
      tools: [...this.opts.tools],
      installedSkills: scanInstalledSkills(this.opts.dataDir, this.opts.workspaceRoot),
      recentEvolutions: [...this.history],
      readableProjectCount,
    };
  }
}
