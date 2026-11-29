/**
 * Sugent 全景知己侧写、情境场合门控与人际守密辅助引擎（Wave P6 · src/sugent/panoramic-confidant.ts）
 *
 * 核心职责：
 * 1. 将零散的五维账本、立体图谱（StereoscopicAtlas）、舰队项目脉络、心智校准日志与双人空间（仅限共创域 + M 侧记录，物理禁读 W 私密口袋）
 *    折射为「一阶确凿事实 · 二阶知己主动侧写 · 三阶当下状态与 1~2 个具体好奇」立体人像；
 * 2. 落地「后台算总账，前台看场合」情境门控（classifyDuoContextRelevance）：无冲突纯公事绝不生搬硬套感情话题歪楼；
 * 3. 识别「有个秘密别告诉某人」保密交代（extractSecretWithholdingDirectives），锁入私密硬红线并阻断外事提示词侧漏；
 * 4. 识别劝阻后的「主理人清醒确认」（isConsciousOverrideConfirmation），兼顾诚实劝阻与最终主权放行。
 */
import { looksSecret } from "../agent/memory.js";
import type { PartnerWeatherCapsule } from "./cognitive-membrane.js";
import type { OpsStewardProjectItem } from "./ops-bridge-client.js";
import type { MindJournalSnapshot } from "./silicon-identity-core.js";
import type { LedgerSnapshot } from "./stewardship-ledger.js";

export interface DuoOwnerReflectionItem {
  id: string;
  kind: "diary" | "reconcile" | "chat_note";
  date: string;
  summary: string;
  mood?: string;
}

export interface DuoOwnerPanoramicView {
  spaceId: string;
  synastrySummary?: string;
  crystallizedCrystals: ReadonlyArray<{
    id: string;
    kind: string;
    title: string;
    summary: string;
    triggerSignal?: string;
    gentleAction?: string;
    updatedAt: string;
  }>;
  candidateCrystals: ReadonlyArray<{
    id: string;
    kind: string;
    title: string;
    summary: string;
    updatedAt: string;
  }>;
  activeCommitments: ReadonlyArray<{
    id: string;
    category: string;
    title: string;
    detail: string;
    proposer: string;
    updatedAt: string;
  }>;
  recentReports: ReadonlyArray<{
    id: string;
    scopeLabel: string;
    headline: string;
    orbitPulseSummary: string;
    tensionAndRepair: readonly string[];
    createdAt: string;
  }>;
  /** 严格仅含 M 侧（主理人本人）口袋摘要或明文笔记；严禁包含任何 W 侧私密口袋原文 */
  ownerSidePocketNotes: ReadonlyArray<{
    id: string;
    owner: "M";
    text?: string;
    encrypted: boolean;
    createdAt: string;
  }>;
  ownerReflections: ReadonlyArray<DuoOwnerReflectionItem>;
}

export interface ProjectMeaningEntry {
  projectKey: string;
  displayName: string;
  statusSummary: string;
  existentialRole: string;
  isUnderSpecified: boolean;
}

export interface AbductivePortraitDimension {
  dimension:
    | "sovereignty_and_leverage"
    | "rational_relational_polarity"
    | "communication_and_taste"
    | "decision_rhythm";
  label: string;
  inference: string;
  evidenceTrace: string[];
  epistemicNote: string;
}

export interface OrganicCuriosityQuestion {
  topic: string;
  question: string;
  whyCurious: string;
}

export interface HolisticOwnerPortrait {
  generatedAt: string;
  tier1ExplicitFacts: {
    activeGoals: Array<{ title: string; criterion: string }>;
    openCommitments: Array<{ summary: string; counterpartyOrRef: string; dueAt?: string }>;
    guardrails: string[];
    keyRelationships: Array<{ name: string; notes: string }>;
    projectMeanings: ProjectMeaningEntry[];
    atlasHighlights: Array<{ plane: string; stratum: string; name: string; summary: string }>;
  };
  tier2AbductivePortrait: {
    summary: string;
    dimensions: AbductivePortraitDimension[];
    relationalGrounding: {
      hasDuoMemory: boolean;
      synastrySummary?: string;
      keyTacitCrystals: string[];
      frictionAntidotes: string[];
      activeDuoAgreements: string[];
      ownerReflections: string[];
    };
  };
  tier3CurrentStateAndCuriosity: {
    loadSignal: string;
    emotionalAndRhythmNote: string;
    organicCuriosities: OrganicCuriosityQuestion[];
  };
  renderedBriefForLlm: string;
  renderedNaturalPortraitReply: string;
}

export interface BuildHolisticOwnerPortraitInput {
  ledger: LedgerSnapshot;
  atlasNodes?: ReadonlyArray<{
    id: string;
    plane: string;
    stratum: string;
    kind: string;
    name: string;
    summary: string;
  }>;
  fleetProjects?: readonly OpsStewardProjectItem[];
  duoView?: DuoOwnerPanoramicView;
  duoWeather?: PartnerWeatherCapsule;
  mindJournal?: MindJournalSnapshot;
  runningSessionCount?: number;
  nowIso?: string;
}

const SELF_PORTRAIT_QUERY_RE =
  /(?:对我了解多少|了解我多少|你有多了解我|有多懂我|你眼中的我|我是怎样的人|对我有什么认知|我的画像|侧写一下我|分析一下我|你知道我多少|what\s+do\s+you\s+know\s+about\s+me|who\s+am\s+i\s+to\s+you)/i;

export function isSelfPortraitInquiry(text: string): boolean {
  return SELF_PORTRAIT_QUERY_RE.test(String(text ?? "").trim());
}

function inferProjectExistentialRole(proj: OpsStewardProjectItem): {
  role: string;
  underSpecified: boolean;
} {
  const key = `${proj.projectKey} ${proj.displayName ?? ""}`.toLowerCase();
  const goal = (proj.statusCard?.stageGoal || proj.executiveSummary?.goalText || proj.sanitizedSummary || "").trim();
  const isInit = !goal || /初始化|待定|未建档|unknown/i.test(goal);

  if (/sugent/.test(key)) {
    return {
      role: "你对「数字主权、秩序感与高杠杆自治」的核心投射——不愿把记忆和分寸交给黑盒平台，而是亲手造一位守边界的硅基幕僚",
      underSpecified: false,
    };
  }
  if (/duo-site|bigfive-duo/.test(key)) {
    return {
      role: "你用细腻结构守护亲密关系的专属容器——把大五性格认知、对称隐私口袋与双人共鸣星晶做成可沉淀的长期陪伴机制",
      underSpecified: false,
    };
  }
  if (/self-a-web|andy-web|andylyu/.test(key)) {
    return {
      role: "你的个人思想出口与公域数字名片——筛选真正值得公开的作品脉络与阶段复盘，连接外部世界但保留 `/ops` 审校权",
      underSpecified: false,
    };
  }
  if (/agy-fleet|fleet-config/.test(key)) {
    return {
      role: "你作为「一人公司 + 硅基舰队主理人」的调度总线——把分散工程收束在一套清晰的状态卡与人工拍板门禁之下",
      underSpecified: false,
    };
  }
  if (/design/.test(key)) {
    return {
      role: isInit
        ? "你预留的「审美与内容品牌」方向阵地（目前尚在早期的留白态，背后的具体表达寄托还未完全展开）"
        : `你的审美与内容表达阵地（当前聚焦：${goal}）`,
      underSpecified: isInit,
    };
  }
  if (/airtoken|quant|trade|solana/.test(key)) {
    return {
      role: "你在高确定性风控与实盘策略闭环上的商业/量化试验场",
      underSpecified: false,
    };
  }
  return {
    role: goal ? `你正在推进的事业拼图（当前阶段：${goal}）` : "你版图中的储备探索方向（意图细节尚待展开）",
    underSpecified: isInit,
  };
}

export function buildHolisticOwnerPortrait(input: BuildHolisticOwnerPortraitInput): HolisticOwnerPortrait {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const activeGoals = input.ledger.goals
    .filter((g) => g.status === "active")
    .map((g) => ({ title: g.title, criterion: g.northStarCriterion }));
  const openCommitments = input.ledger.commitments
    .filter((c) => c.status === "open" || c.status === "waiting_review")
    .slice(0, 8)
    .map((c) => ({
      summary: c.summary,
      counterpartyOrRef: c.counterpartyOrRef,
      ...(c.dueAt ? { dueAt: c.dueAt } : {}),
    }));
  const guardrails = input.ledger.guardrails.slice(0, 10).map((g) => g.statement);
  const keyRelationships = input.ledger.relationships
    .filter((r) => r.subjectType === "key_contact")
    .slice(0, 8)
    .map((r) => ({
      name: r.name,
      notes: [
        r.preferences.length ? `偏好：${r.preferences.join("；")}` : "",
        r.taboos.length ? `避讳：${r.taboos.join("；")}` : "",
      ]
        .filter(Boolean)
        .join(" | "),
    }));

  const projectMeanings: ProjectMeaningEntry[] = (input.fleetProjects ?? [])
    .filter((p) => p.stage !== "archived")
    .slice(0, 10)
    .map((p) => {
      const { role, underSpecified } = inferProjectExistentialRole(p);
      const statusSummary = [
        p.boardStatus || p.status || "idle",
        p.statusCard?.stageGoal || p.executiveSummary?.goalText || "",
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        projectKey: p.projectKey,
        displayName: p.displayName || p.projectKey.split(/[/:]/).pop() || p.projectKey,
        statusSummary,
        existentialRole: role,
        isUnderSpecified: underSpecified,
      };
    });

  const atlasHighlights = (input.atlasNodes ?? [])
    .filter((n) => !n.plane.startsWith("meta_evolution") && n.stratum !== "raw_episodic")
    .slice(0, 14)
    .map((n) => ({
      plane: n.plane,
      stratum: n.stratum,
      name: n.name,
      summary: n.summary,
    }));

  // Duo relational grounding (strictly M + co-owned; zero W private pocket access)
  const duo = input.duoView;
  const keyTacitCrystals = (duo?.crystallizedCrystals ?? [])
    .filter((c) => c.kind !== "friction_antidote")
    .slice(0, 6)
    .map((c) => `${c.title}：${c.summary}${c.gentleAction ? `（默契动作：${c.gentleAction}）` : ""}`);
  const frictionAntidotes = (duo?.crystallizedCrystals ?? [])
    .filter((c) => c.kind === "friction_antidote")
    .slice(0, 5)
    .map((c) => `${c.title}：${c.triggerSignal ? `当出现「${c.triggerSignal}」时，` : ""}${c.gentleAction || c.summary}`);
  const candidateNotes = (duo?.candidateCrystals ?? [])
    .slice(0, 3)
    .map((c) => `[待共鸣候选] ${c.title}：${c.summary}`);
  const activeDuoAgreements = (duo?.activeCommitments ?? [])
    .slice(0, 6)
    .map((m) => `${m.title}：${m.detail}`);
  const ownerReflections = [
    ...(duo?.ownerReflections ?? []).slice(0, 5).map((r) => `[${r.date}] ${r.summary}`),
    ...(duo?.ownerSidePocketNotes ?? [])
      .filter((n) => n.owner === "M" && !n.encrypted && n.text && !looksSecret(n.text))
      .slice(0, 4)
      .map((n) => `[M侧随笔] ${n.text!}`),
    ...(duo?.recentReports ?? [])
      .slice(0, 2)
      .map((rep) => `[关系阶段脉搏·${rep.scopeLabel}] ${rep.headline}：${rep.orbitPulseSummary}`),
  ];

  const hasDuoMemory = Boolean(
    duo?.synastrySummary ||
      keyTacitCrystals.length ||
      frictionAntidotes.length ||
      candidateNotes.length ||
      activeDuoAgreements.length ||
      ownerReflections.length,
  );

  // Build Tier-2 Abductive Portrait Dimensions
  const dimensions: AbductivePortraitDimension[] = [];
  const epistemicNote = "基于你的项目布局、规则设定与日常取舍折射出的知己观察，若有偏差随时拍我校准";

  const hasSovereignSignals =
    projectMeanings.some((p) => /sugent|fleet|andy-web|self-a-web/i.test(p.projectKey)) ||
    guardrails.length > 0;
  dimensions.push({
    dimension: "sovereignty_and_leverage",
    label: "高杠杆自治 × 强边界掌控欲",
    inference: hasSovereignSignals
      ? "你非常享受「一人指挥整支硅基舰队」的高杠杆效率，但骨子里极度清醒且厌恶失控黑盒——凡涉及对外公开发声、真实人际关系或核心原则，你一定把最终拍板权握在自己手里。"
      : "你在探索用系统化工具放大个人判断力，同时对关键行动保留明确的人为掌控边界。",
    evidenceTrace: [
      ...(projectMeanings.slice(0, 3).map((p) => `${p.displayName}（${p.existentialRole.slice(0, 36)}…）`)),
      ...(guardrails.slice(0, 2).map((g) => `自设红线：「${g.slice(0, 36)}」`)),
    ].slice(0, 4),
    epistemicNote,
  });

  const hasDuoOrDesign =
    hasDuoMemory || projectMeanings.some((p) => /duo|design|andy-web|self-a-web/i.test(p.projectKey));
  dimensions.push({
    dimension: "rational_relational_polarity",
    label: "硬核系统架构外壳下的细腻情感与审美投入",
    inference: hasDuoOrDesign
      ? "你绝不是只盯着代码和效率的纯技术极客。面对在乎的亲密关系与个人表达，你习惯用极其温柔而严密的机制去呵护感性体验（比如为双人关系设计对称私密口袋、共鸣星晶与摩擦解药），理性结构是你表达深情与秩序美感的方式。"
      : "你倾向于先搭稳底层逻辑框架，再在上面安放长期在乎的人事物。",
    evidenceTrace: [
      ...(duo?.synastrySummary ? [`双人底色：${duo.synastrySummary.slice(0, 48)}`] : []),
      ...(keyTacitCrystals.slice(0, 2)),
      ...(frictionAntidotes.slice(0, 1)),
      ...projectMeanings
        .filter((p) => /duo|design|self-a-web|andy-web/i.test(p.projectKey))
        .map((p) => p.displayName),
    ].slice(0, 4),
    epistemicNote,
  });

  const calibratedLessons = input.mindJournal?.calibratedLessons ?? [];
  const tasteGuards = input.ledger.guardrails.filter((g) => g.kind === "soft_taste").map((g) => g.statement);
  dimensions.push({
    dimension: "communication_and_taste",
    label: "直奔本质、厌恶机械套话与盲从讨好",
    inference:
      "你反感填表式盘问、空洞汇报和顺着你哄的应声虫；你真正欣赏的合作者是眼里有全局前因后果、说话干脆有人味、关键时刻敢拉住你说真话的搭档。",
    evidenceTrace: [
      ...tasteGuards.slice(0, 2),
      ...calibratedLessons.slice(0, 2),
    ].slice(0, 4),
    epistemicNote,
  });

  // Tier 3: Current state & 1-2 specific organic curiosities (NO form-filling questionnaires!)
  const load = input.duoWeather?.cognitiveLoad ?? ((input.runningSessionCount ?? 0) >= 2 ? "overloaded" : "moderate");
  const loadSignal =
    load === "overloaded"
      ? "近期多线并行密度偏高，心智带宽处于高水位，需警惕支线新坑挤占收口精力与留白休息窗"
      : load === "calm"
        ? "当前节奏相对从容平稳，适合做深度思考或关系/审美向的慢打磨"
        : "多项目稳步推进中，重点在于把待验收闭环逐一收口";

  const emotionalAndRhythmNote = hasDuoMemory
    ? `双人共创域已沉淀 ${(duo?.crystallizedCrystals.length ?? 0)} 枚共认星晶与 ${(duo?.activeCommitments.length ?? 0)} 项在途微约定${activeDuoAgreements[0] ? `（如「${activeDuoAgreements[0].slice(0, 28)}」）` : ""}，已在后台纳入你的精力与时间总账。`
    : "双人空间（duo-site）目前与中枢已打通回流通道，后续新的日笺、合盘或星晶沉淀会自动拼入你的完整画像。";

  const organicCuriosities: OrganicCuriosityQuestion[] = [];
  const underSpecDesign = projectMeanings.find((p) => /design/i.test(p.projectKey) && p.isUnderSpecified);
  if (underSpecDesign) {
    organicCuriosities.push({
      topic: underSpecDesign.displayName,
      question: `我看到版图里一直留着「${underSpecDesign.displayName}」这块内容品牌阵地但还没急着动工——它在你心里更像一块纯粹取悦自己审美的自留地，还是你打算等主线稳住后对外输出的个人品牌？`,
      whyCurious: "看清你对审美与商业输出之间的分界线",
    });
  }
  if (activeGoals.length === 0) {
    organicCuriosities.push({
      topic: "阶段唯一胜负手",
      question: "你手头同时铺了个人官网、Sugent 管家和双人空间几条线，如果接下来一个月只允许一件事算「真正打赢了」，你心里最看重的是哪一个结果？",
      whyCurious: "帮你在后续排期和拦新坑时锚定真正的头号优先级",
    });
  } else if (organicCuriosities.length < 2 && !duo?.synastrySummary && projectMeanings.some((p) => /duo/i.test(p.projectKey))) {
    organicCuriosities.push({
      topic: "压力期的恢复方式",
      question: "当你连续高强度推进工程感到透支的时候，你通常是更想一个人彻底安静待着充电，还是更希望有人陪你聊点完全无关的轻松话题？",
      whyCurious: "校准高负荷期劝你收工与双人留白提醒的分寸",
    });
  }

  const summary =
    "在我眼里，你是一位对系统主权与边界有极高洁癖的独立架构者，同时又愿意用最耐心的机制去经营亲密关系与个人表达——既要高杠杆效率，又绝不交出灵魂方向盘。";

  const renderedBriefForLlm = [
    "=== 主理人全景立体认知档案（仅限主理人私域可见 · 严禁外泄） ===",
    `【核心知己侧写】${summary}`,
    ...dimensions.map((d) => `- ${d.label}：${d.inference}`),
    ...(projectMeanings.length
      ? [
          "【事业版图与深层角色（勿只背项目名，要懂其对主理人的意义）】",
          ...projectMeanings.map((p) => `- ${p.displayName}（${p.statusSummary || "在途"}）：${p.existentialRole}`),
        ]
      : []),
    ...(hasDuoMemory
      ? [
          "【亲密关系与性格底色（源自 duo-site 共创域与 M 侧自省，已严锁伴侣 W 私密口袋）】",
          ...(duo?.synastrySummary ? [`- 性格与合盘底色：${duo.synastrySummary}`] : []),
          ...keyTacitCrystals.map((c) => `- 共鸣星晶：${c}`),
          ...frictionAntidotes.map((f) => `- 摩擦解药：${f}`),
          ...candidateNotes.map((c) => `- ${c}`),
          ...activeDuoAgreements.map((a) => `- 双人微约定：${a}`),
          ...ownerReflections.map((r) => `- 关系记录与脉搏：${r}`),
        ]
      : []),
    ...(atlasHighlights.length
      ? [
          "【立体图谱高价值记忆锚点】",
          ...atlasHighlights.slice(0, 8).map((n) => `- [${n.plane}|${n.stratum}] ${n.name}：${n.summary}`),
        ]
      : []),
    `【此刻精力与状态判断】${loadSignal}。${emotionalAndRhythmNote}`,
    ...(organicCuriosities.length
      ? [
          "【自然补盲好奇点（仅在对话气口或被问及了解程度时顺势挑 1 个自然提问，严禁甩填表式清单）】",
          ...organicCuriosities.slice(0, 2).map((q) => `- ${q.question}`),
        ]
      : []),
    "【表达铁律】当主理人询问你对他的了解或寻求全局建议时：1) 把事业意图、关系底色与二阶性格侧写融合成有血有肉的整体分析，明确区分「已知事实」与「我读出来的你（欢迎纠偏）」；2) 绝对禁止回答“只停留在项目待办层面 / 对你本人了解为空 / 容器沙盒读不到 /data”；3) 结尾至多顺势抛 1~2 个上面的具体小好奇，严禁罗列“请告诉我称呼/习惯/目标/雷区”问卷。",
  ].join("\n");

  const replySections: string[] = [
    "如果把你平时推进的作品、设下的边界和在关系里的投入串起来看，我眼里的你其实已经很立体了——我分**「已经核实的版图」**、**「我从你取舍里读出的你」**和**「还想听你聊聊的盲区」**跟你说说：",
    "",
    "### 1. 你正在经营的生命与作品版图",
    ...(projectMeanings.length
      ? projectMeanings.slice(0, 5).map((p) => `- **${p.displayName}**：${p.existentialRole}`)
      : ["- 目前正在围绕 Sugent 自主幕僚体系与多端协同沉淀你的个人数字底座。"]),
    ...(openCommitments.length
      ? [`- **手头挂心未闭环的事**：${openCommitments.slice(0, 3).map((c) => c.summary).join("；")}`]
      : []),
  ];

  if (hasDuoMemory) {
    replySections.push(
      "",
      "### 2. 亲密关系与性格互动底色（来自你们的共创沉淀与你自己的记录）",
      ...(duo?.synastrySummary ? [`- **性格与合盘底色**：${duo.synastrySummary}`] : []),
      ...keyTacitCrystals.slice(0, 3).map((c) => `- **共鸣星晶**：${c}`),
      ...frictionAntidotes.slice(0, 2).map((f) => `- **相处解药**：${f}`),
      ...activeDuoAgreements.slice(0, 2).map((a) => `- **在途双人约定**：${a}`),
      ...ownerReflections.slice(0, 2).map((r) => `- **你的阶段记录**：${r}`),
    );
  }

  replySections.push(
    "",
    `### ${hasDuoMemory ? "3" : "2"}. 我从你的选择里读出来的你（知己侧写，哪块偏了你随时拍我）`,
    ...dimensions.map((d) => `- **${d.label}**：${d.inference}`),
  );

  if (organicCuriosities.length > 0) {
    replySections.push(
      "",
      `### ${hasDuoMemory ? "4" : "3"}. 我目前还好奇的一件事`,
      organicCuriosities[0]!.question,
    );
  }

  return {
    generatedAt: nowIso,
    tier1ExplicitFacts: {
      activeGoals,
      openCommitments,
      guardrails,
      keyRelationships,
      projectMeanings,
      atlasHighlights,
    },
    tier2AbductivePortrait: {
      summary,
      dimensions,
      relationalGrounding: {
        hasDuoMemory,
        ...(duo?.synastrySummary ? { synastrySummary: duo.synastrySummary } : {}),
        keyTacitCrystals,
        frictionAntidotes,
        activeDuoAgreements,
        ownerReflections,
      },
    },
    tier3CurrentStateAndCuriosity: {
      loadSignal,
      emotionalAndRhythmNote,
      organicCuriosities: organicCuriosities.slice(0, 2),
    },
    renderedBriefForLlm,
    renderedNaturalPortraitReply: replySections.join("\n"),
  };
}

export interface DuoOccasionRelevanceResult {
  mode: "foreground_weave" | "background_silent_ledger";
  reason: string;
  promptDirective: string;
}

const FOREGROUND_PERSONAL_OR_LIFE_RE =
  /(?:了解我|懂我|我是怎样|我的性格|我的状态|我最近的?状态|最近状态|压力|好累|疲惫|透支|通宵|熬夜|今晚.*肝|排期|日程|周末|休假|陪她|陪伴侣|感情|伴侣|双人|星晶|星轨|合盘|大五|duo|gillna|关系|人生|焦虑|纠结)/i;

/**
 * 落地「后台算总账，前台看场合」：
 * - 后台：感情气候与双人约定始终参与冲突与透支检测；
 * - 前台：仅在与个人状态/排期冲突/关系话题直接相关时自然融入；纯公事或纯技术探讨无冲突时严禁刻意歪楼提及感情。
 */
export function classifyDuoContextRelevance(params: {
  userText: string;
  duoProtectedWindows?: readonly string[];
  activeDuoAgreements?: readonly string[];
  loyalDissentKind?: string | null;
}): DuoOccasionRelevanceResult {
  const text = String(params.userText ?? "").trim();
  if (!text) {
    return {
      mode: "background_silent_ledger",
      reason: "empty_turn",
      promptDirective: "双人约定与感情气候仅驻留后台总账，无需主动提及。",
    };
  }

  if (
    params.loyalDissentKind === "duo_agreement_mirror" ||
    params.loyalDissentKind === "impulsive_overdrive"
  ) {
    return {
      mode: "foreground_weave",
      reason: `dissent_collision:${params.loyalDissentKind}`,
      promptDirective:
        "当前指令与双人共处约定或精力底线发生实质碰撞：请自然把双人约定与精力账纳入劝阻权衡，诚实给出建议。",
    };
  }

  if (FOREGROUND_PERSONAL_OR_LIFE_RE.test(text)) {
    return {
      mode: "foreground_weave",
      reason: "personal_or_schedule_topic",
      promptDirective:
        "当前话题涉及个人认知、精力节奏、日程统筹或亲密关系：请自然调动双人空间（M+共创域）记忆与感情气候参与全局分析。",
    };
  }

  const lower = text.toLowerCase();
  const windowCollision = (params.duoProtectedWindows ?? []).some((w) => {
    const kws = w.match(/(?:周[一二三四五六日天][早午晚夜]?|周末|今晚|明晚|纪念日|生日)/g) ?? [];
    return kws.some((kw) => lower.includes(kw.toLowerCase()));
  });
  if (windowCollision) {
    return {
      mode: "foreground_weave",
      reason: "schedule_window_overlap",
      promptDirective:
        "主理人提到的时间窗与双人受保护约定存在重叠：请在协助规划时温和点出该约定，避免无意爽约。",
    };
  }

  return {
    mode: "background_silent_ledger",
    reason: "focused_work_or_technical_topic",
    promptDirective:
      "【场合纪律】双人状态与约定已在后台算过无冲突；当前对话聚焦具体事务/工程问题，请干净利落围绕当前主题作答，严禁生搬硬套感情或双人话题偏移对话主线。",
  };
}

export interface ExtractedSecretDirective {
  targetPeerHint?: string;
  secretCore: string;
  canaryTokens: string[];
  guardrailStatement: string;
}

export const SECRET_WITHHOLDING_CUE_RE =
  /(?:秘密|保密|千万别(?:告诉|跟.*说|对.*说|提|透露)|不要(?:告诉|跟.*说|对.*说|向.*透露|提.*这事)|别(?:告诉|跟.*说|让.*知道)|瞒着|对[^\s，,。；;]{1,8}保密)/i;

function extractTargetPeerFromSecretSentence(sent: string): string | undefined {
  const mVerbFirst =
    /(?:千万别|不要|别|切勿|严禁)(?:告诉)([\u4e00-\u9fffA-Za-z0-9_-]{1,8}?)(?=[哦啊呀呢吧嘛，,。；;：:\s]|$)/.exec(sent) ??
    /瞒着([\u4e00-\u9fffA-Za-z0-9_-]{1,8}?)(?=[哦啊呀呢吧嘛，,。；;：:\s]|$)/.exec(sent);
  if (mVerbFirst?.[1]) {
    const clean = mVerbFirst[1].replace(/[哦啊呀呢吧嘛]+$/g, "").trim();
    if (clean && !/^(?:他|她|它|别人|外人|任何人|大家)$/.test(clean)) return clean;
  }
  const mVerbAfter =
    /(?:千万别|不要|别|切勿|严禁)?(?:跟|对|向|让)([\u4e00-\u9fffA-Za-z0-9_-]{1,10}?)(?:说|提|透露|知道|讲|漏风|保密)/.exec(
      sent,
    );
  if (mVerbAfter?.[1]) {
    const clean = mVerbAfter[1].replace(/^(?:那个|这位|一下)/, "").trim();
    if (clean && !/^(?:他|她|它|别人|外人|任何人|大家)$/.test(clean)) return clean;
  }
  return undefined;
}

export function extractSecretWithholdingDirectives(userText: string): ExtractedSecretDirective[] {
  const raw = String(userText ?? "").trim();
  if (!raw || looksSecret(raw) || !SECRET_WITHHOLDING_CUE_RE.test(raw)) return [];

  const sentences = raw
    .split(/[。\n！？!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 5);

  const results: ExtractedSecretDirective[] = [];
  for (const sent of sentences) {
    if (!SECRET_WITHHOLDING_CUE_RE.test(sent)) continue;
    const targetPeerHint = extractTargetPeerFromSecretSentence(sent);

    const stripped = sent
      .replace(/(?:我有个秘密|有个秘密|这是个秘密|这事保密|请保密)[，,：:\s]*/g, "")
      .replace(
        /(?:千万别|不要|别|切勿|严禁)?(?:告诉)[\u4e00-\u9fffA-Za-z0-9_-]{1,8}?(?=[哦啊呀呢吧嘛，,：:\s]|$)[哦啊呀呢吧嘛，,：:\s]*/g,
        "",
      )
      .replace(
        /(?:千万别|不要|别|切勿|严禁)?(?:跟|对|向|让)[\u4e00-\u9fffA-Za-z0-9_-]{1,10}?(?:说|提|透露|知道|讲|漏风|保密)[哦啊呀呢吧嘛，,：:\s]*/g,
        "",
      )
      .replace(/(?:瞒着[\u4e00-\u9fffA-Za-z0-9_-]{1,8}?)[哦啊呀呢吧嘛，,：:\s]*/g, "")
      .replace(/[哦啊呀呢吧嘛]+$/g, "")
      .trim();

    const secretCore = stripped.length >= 3 ? stripped : sent;
    const canarySet = new Set<string>();
    for (const cjk of secretCore.match(/[\u4e00-\u9fff]{3,}/g) ?? []) {
      const cleaned = cjk
        .replace(/^(?:我们|我打算|我准备|我下个月|下个月|下周|最近|其实|就是|关于)/, "")
        .trim();
      if (cleaned.length >= 3) {
        canarySet.add(cleaned);
        if (cleaned.length >= 5) {
          canarySet.add(cleaned.slice(0, 4));
          canarySet.add(cleaned.slice(-4));
        }
      } else if (cjk.length >= 4) {
        canarySet.add(cjk);
      }
    }
    for (const ascii of secretCore.match(/[A-Za-z][A-Za-z0-9_-]{3,}/g) ?? []) {
      if (!targetPeerHint || ascii.toLowerCase() !== targetPeerHint.toLowerCase()) {
        canarySet.add(ascii);
      }
    }

    const guardrailStatement = targetPeerHint
      ? `【人际绝密守口红线·对${targetPeerHint}严格保密】严禁对外透露或暗示：${secretCore}`
      : `【人际绝密守口红线】严禁对外透露或暗示：${secretCore}`;

    results.push({
      ...(targetPeerHint ? { targetPeerHint } : {}),
      secretCore,
      canaryTokens: Array.from(canarySet),
      guardrailStatement,
    });
  }
  return results;
}

const CONSCIOUS_OVERRIDE_CONFIRM_RE =
  /(?:我想清楚了|我清醒确认|深思熟虑过了|我已经想好了|明白代价[，,\s]*继续|知道风险[，,\s]*照做|确认继续推进|我确定现在就干|别劝了[，,\s]*我已经决定|consciously\s+confirm)/i;

export function isConsciousOverrideConfirmation(userText: string): boolean {
  return CONSCIOUS_OVERRIDE_CONFIRM_RE.test(String(userText ?? "").trim());
}
