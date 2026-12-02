#!/usr/bin/env node
/**
 * Sugent 零依赖核心契约自检脚本 (scripts/verify-sugent.mjs)
 * 使用 Node.js 原生 node:assert/strict 验证编译后的 dist/src/sugent/ 模块，
 * 确保在任何沙箱或 CI 环境下都能秒级完成端到端回归验证。
 */
import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  CausalLedger,
  CoworkHitlClient,
  CoworkPermissionError,
  DEFAULT_MAX_HOPS,
  DEFAULT_ROLE_ROUTING,
  DeliverySecurityError,
  GOOGLE_OIDC_ISSUER,
  LocalBudgetLedger,
  MAX_ACTIVE_GOALS,
  PersonalSourceRegistry,
  ProviderRegistry,
  SecurityEnvelopeError,
  StewardshipLedger,
  StewardshipLedgerError,
  SugentAuthManager,
  SugentKnowledgeGraph,
  SugentModelCatalog,
  SuspendedRoundStore,
  UniversalDropzone,
  ZeroTokenProbeTracker,
  assertMainBranchConfigSource,
  assessSelfEditPath,
  buildCoworkMcpPatchLines,
  buildMagpieEnvOverrides,
  buildSelfEvolutionPlan,
  buildSelfEvolutionPromptSection,
  createEnvelopedRuleEventSink,
  deriveChildTriggerHop,
  discoverLocalSourceRepo,
  evaluateDeliveryNextStep,
  evaluatePersonalTrigger,
  guardPrivilegedEventFields,
  ingestCoworkPendingEvent,
  installDeliverySkill,
  installSelfDevSkill,
  listSelfEvolutionPlugins,
  parseAgentReceipt,
  parseCoworkFederationProfile,
  parseKGDelta,
  parseTrustedDeliveryPolicy,
  prepareSelfEvolutionWorkspace,
  resetHopChainByOwner,
  resetSelfEvolutionOverlay,
  resolveGeminiWeb2ApiUrls,
  resolveOverlayUiFile,
  resolveSelfEvolutionRoot,
  ConciergeChannelBridge,
  buildBrokerDesktopAuthConfig,
  deriveSyncKeyHierarchy,
  openZeroKnowledgeEnvelope,
  resolveSugentGatewayConfig,
  sealExternalEvent,
  sealZeroKnowledgeEnvelope,
  selectModelForRole,
  shouldSuggestRulePromotion,
  simulateMonthlyRoleCosts,
  AntigravityHookSink,
  AntigravityStateReader,
  FleetPulseReader,
  ProjectPrivacyRegistry,
  canonicalizeProjectKey,
  createAttentionBudgetGate,
  filterSupersededBeforeSend,
  scanLedgerImbalances,
  stageSugentStewardPluginHooks,
  ArtifactComprehensionPipeline,
  AntigravityDispatcher,
  LocalDiffCanonPublisher,
  SugentStewardMcpServer,
  stageSugentStewardPluginMcp,
  RepoBindingRegistry,
  HandoffFileBridge,
  SafeRelaunchCoordinator,
  VibeCodingPipelineOrchestrator,
  CodingHarnessRegistry,
  AntigravityCodingHarness,
  writeBootHealthyStamp,
  readBootHealthyStamp,
  CapabilityAwarenessEngine,
  AuthorizedFileReader,
  STEWARD_CAPABILITY_DESCRIPTORS,
  SugentAvatarStudio,
  rigAvatarImageBuffer,
  rigPoseSheetImageBuffer,
  POSE_KEYS,
  decodePngToRgba,
  CANONICAL_VISOR_RIG_V1,
  SugentSIMStore,
  computeEventDelta,
  scoreEventSalience,
  evaluateClarificationAndFocus,
  evaluateFlowAwareDelivery,
  evaluateExecutionBudgetGate,
  updateToolReliabilityEma,
  quarantineSelfEvolutionArtifact,
  listQuarantinedArtifacts,
  runGardenerCycle,
  ModelPoolSyncer,
  RoutingExperienceStore,
  AdaptiveModelRouter,
  HotBundleSlotManager,
  HotReloadBus,
  HotCoreSupervisor,
  generateHotBundleKeyPair,
  createSignedHotBundle,
  verifyHotBundleArchive,
  hasVerifiedActiveOrPendingSlot,
  OwnerChannelStewardRouter,
  resolveUnifiedCausalLedgerDir,
  OpsBridgeClient,
  evaluateWeixinSingleHolderGuard,
  pruneProjectPulseForTier,
  resolveOpsBridgeConfig,
  AcpCodingHarness,
  DualTrackCodingBudget,
  GitRefCheckpointManager,
  LazyDesktopPermissionGate,
  allocateWorktreeIsolationEnv,
  buildSafeAcpCliArgv,
  completeColdStartApprovalDemo,
  ingestColdStartDrop,
  inspectWorkspaceFsTopology,
  probeColdStartReadiness,
  stagePrReviewToHandoff,
  PowerSaveBlockerController,
  E2eeOfflineDigestVault,
  buildOfflineLedgerDigest,
  COMPLIANCE_MODE,
  WeixinAdaptiveQuotaGuard,
  buildThreeSecondForwardedBriefing,
  BUILTIN_WEAPON_PACKAGES,
  WeaponSoakTelemetryLedger,
  listWeaponPackages,
  runContractQuoteGuardPack,
  runIndustrialFdeDiagnosticPack,
  SugentStewardHostService,
  EdgeTentacleHub,
  EdgeTentacleRunner,
  scanLocalProjectsForEdge,
  ChatTranscriptRecallService,
  redactTranscriptSecrets,
  ingestForwardedBriefingToLedger,
  WeChatEnvoySidecarClient,
  WeChatEnvoyPoller,
  resolveWeChatEnvoyConfig,
  assertSafeEnvoyTransportUrl,
  GroupChatScribe,
  sanitizeGroupMessageText,
  DuoStewardCrystallizer,
  buildDuoStewardSystemPrompt,
  PostTurnDigester,
  StereoscopicAtlas,
  GardenerStateStore,
  deriveGardenerHypotheses,
  applyGardenerEffects,
  mergeKnowledgeGraphSnapshots,
  EpistemicDigestionLoop,
  buildSiliconCharterPrompt,
  detectLoyalDissentSignal,
  distillPartnerWeatherCapsule,
  renderWeatherCapsuleForDuoPrompt,
  MembraneError,
  SymmetricPrivatePocketVault,
  createAtlasMindSyncPort,
  computeReciprocalRankFusion,
  expandSearchSynonyms,
  distillConciergeEnvoyCapsule,
  renderConciergeEnvoyPromptBlock,
  detectImplicitFeedbackSignal,
  runAtlasSleepConsolidation,
  matchActiveDuoProtectedWindow,
  computeBinaryJudgeCalibration,
  computeRoganGladenCorrection,
  runCalibratedMemoryJudges,
  replayGoldenMemoryTraces,
  GeminiConnectedOAuthBroker,
  buildStoredZipBuffer,
  DomainPackRegistry,
  evaluatePolicyDecision,
  evaluateCapabilityAndPolicyPreflight,
  evaluatePromotableTransition,
  validatePackPolicyTightening,
  parseAndValidateDomainPackJson,
  executeRigidMembraneOperator,
  executeEnvelopedWebSearchBrief,
  STEWARD_LLM_TOOLS,
  ThinkTankSparksService,
  OpsBridgeCanonPublisher,
  SugentDecisionHub,
  WebDialogThreadRegistry,
  extractTrailingPlainTextQuestion,
  inspectSessionPauseAndSummary,
  probeLocalHostPresence,
  confirmRepoStatusMarkdownFile,
} from "../dist/src/sugent/index.js";
import { normalizeSettings } from "../dist/src/agent/settings.js";
import { extractForwardedRecordText, weixinParts } from "../dist/src/channels/weixin/channel.js";

// 1. 默认网关模式与角色路由验证
{
  const cfg = resolveSugentGatewayConfig(undefined, {});
  assert.equal(cfg.mode, "modelflare");
  assert.equal(cfg.unlockSubscriptions, false);
  assert.equal(cfg.routing.assessor, DEFAULT_ROLE_ROUTING.assessor);
  assert.equal(buildMagpieEnvOverrides(cfg).MAGPIE_NO_ACCOUNTS, "1");
}

// 2. 外部网关解耦与本地订阅解锁验证
{
  const cfg = resolveSugentGatewayConfig(undefined, {
    SUGENT_GATEWAY_URL: "http://127.0.0.1:3425/v1",
    SUGENT_GATEWAY_KEY: "sk-local-magpie",
    SUGENT_UNLOCK_SUBSCRIPTIONS: "1",
    SUGENT_PRIVACY_MASKING: "1",
    SUGENT_MODEL_ASSESSOR: "deepseek/deepseek-chat",
    SUGENT_MODEL_EXECUTOR: "anthropic/claude-opus-4-6",
  });
  assert.equal(cfg.mode, "external");
  assert.equal(cfg.unlockSubscriptions, true);
  assert.equal(cfg.privacyMasking, true);
  assert.equal(buildMagpieEnvOverrides(cfg).MAGPIE_NO_ACCOUNTS, undefined);
  assert.equal(selectModelForRole(cfg, "assessor"), "deepseek/deepseek-chat");
  assert.equal(selectModelForRole(cfg, "executor"), "anthropic/claude-opus-4-6");
}

// 3. PersonalSourceRegistry 与 Intake -> Eval -> Ticket 门控验证
{
  const registry = new PersonalSourceRegistry();
  assert.equal(registry.listKinds().length, 4);
  assert.ok(registry.listKinds().some((item) => item.kind === "antigravity"));

  const strangerTrigger = registry.ingest(
    "im_channel",
    "wx-default",
    {
      messageId: "m-stranger",
      channel: "weixin",
      conversationId: "c-1",
      senderId: "stranger-id",
      text: "hello",
    },
    ["owner-id"],
  );
  const strangerDecision = evaluatePersonalTrigger(strangerTrigger);
  assert.equal(strangerDecision.outcome, "ignore_noise");
  assert.equal(strangerDecision.reasonCode, "unlisted_sender");

  const ownerTrigger = registry.ingest(
    "im_channel",
    "wx-default",
    {
      messageId: "m-owner",
      channel: "weixin",
      conversationId: "c-owner",
      senderId: "owner-id",
      text: "帮我打开浏览器整理桌面账单",
    },
    ["owner-id"],
  );
  const actDecision = evaluatePersonalTrigger(ownerTrigger, { requiresComputerUse: true });
  assert.equal(actDecision.outcome, "accept_act");
  assert.equal(actDecision.recommendedRole, "computer_use");

  const followupDecision = evaluatePersonalTrigger(ownerTrigger, { activeTicketIdForThread: "ticket-100" });
  assert.equal(followupDecision.outcome, "attach_ticket");
  assert.equal(followupDecision.targetTicketId, "ticket-100");

  const ghTrigger = registry.ingest(
    "github",
    "gh-sugent",
    {
      id: "ev-1",
      repo: "ldc861117/sugent",
      issueOrPrNumber: 1,
      senderLogin: "ldc861117",
      body: "upstream updated",
      mentionedAgent: false,
    },
    ["ldc861117"],
  );
  const ruleObserve = {
    id: "r-upstream",
    title: "每日同步双上游",
    sourceKind: "github",
    mode: "observe",
    verifiedObservations: 2,
    suggestPromoteAfter: 3,
  };
  const obsDecision = evaluatePersonalTrigger(ghTrigger, { matchingRules: [ruleObserve] });
  assert.equal(obsDecision.outcome, "accept_observe");
  assert.equal(shouldSuggestRulePromotion(ruleObserve), false);
  assert.equal(shouldSuggestRulePromotion({ ...ruleObserve, verifiedObservations: 3 }), true);
}

// 4. 自主知识图谱、标准化一键自我迭代开关与打包态 OverlayFS 热覆盖验证
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-kg-verify-"));
  try {
    const kg = new SugentKnowledgeGraph(tmpDir);
    kg.applyDelta(
      {
        nodes: [
          { id: "user:owner", kind: "person", name: "Owner", summary: "Sugent 架构师", tags: ["owner"] },
          { id: "proj:sugent", kind: "project", name: "Sugent", summary: "全能个人 Agent", tags: ["agent"] },
          { id: "model:old", kind: "tool", name: "Old Model", summary: "旧默认模型", tags: ["llm"] },
          { id: "model:new", kind: "tool", name: "New Model", summary: "新主力模型", tags: ["llm"] },
          {
            id: "wf:sync",
            kind: "workflow",
            name: "双上游同步 SOP",
            summary: "每日自动巡检并合并上游变更",
            tags: ["sop"],
            reinforcements: 3,
            steps: ["npm run sync:upstreams", "npm run verify:sugent"],
          },
        ],
        edges: [
          { from: "user:owner", relation: "owns", to: "proj:sugent", source: "init" },
          { from: "proj:sugent", relation: "uses_model", to: "model:old", source: "t1", exclusive: true },
          { from: "proj:sugent", relation: "has_sop", to: "wf:sync", source: "t1" },
        ],
      },
      "2026-11-01T10:00:00.000Z",
    );

    kg.applyDelta(
      {
        edges: [{ from: "proj:sugent", relation: "uses_model", to: "model:new", source: "t2", exclusive: true }],
      },
      "2026-11-01T11:00:00.000Z",
    );

    const sub = kg.recallSubgraph("Owner", 2);
    const ids = sub.matchedNodes.map((n) => n.id);
    assert.ok(ids.includes("user:owner"));
    assert.ok(ids.includes("proj:sugent"));
    assert.ok(ids.includes("model:new"));
    assert.ok(ids.includes("wf:sync"));
    assert.ok(!ids.includes("model:old"));

    const syncRes = kg.ingestMemoryReviewOps(
      { add: [{ text: "发布流程：先运行 npm run verify:sugent；再执行 git push", topic: "devops" }], remove: [] },
      "bot:default",
    );
    assert.ok(syncRes.upsertedNodes >= 2);

    const parsedDelta = parseKGDelta(
      '{"nodes":[{"id":"tool:magpie","kind":"tool","name":"Magpie","summary":"本地模型网关"}],"edges":[{"from":"proj:sugent","relation":"uses_gateway","to":"tool:magpie","source":"steward","exclusive":true}]}',
    );
    assert.equal(parsedDelta.nodes?.length, 1);
    assert.equal(parsedDelta.edges?.length, 1);

    const skillsDir = path.join(tmpDir, "skills");
    const writtenFiles = kg.crystallizeSkillsToDir(skillsDir, 3);
    assert.equal(writtenFiles.length, 1);
    assert.ok(fs.existsSync(writtenFiles[0]));

    // 5. 自我迭代围栏、BotSettings.selfEvolution 开关与打包态 OverlayFS 热演进验证
    assert.equal(assessSelfEditPath("src/sugent/new-feature.ts").risk, "autonomous");
    assert.equal(assessSelfEditPath("plugins/my-hook.mjs").risk, "autonomous");
    assert.equal(assessSelfEditPath("electron/main.ts").risk, "requires_approval");
    assert.equal(assessSelfEditPath(".git/config").risk, "forbidden");

    const defaultBotSettings = normalizeSettings({});
    assert.equal(defaultBotSettings.selfEvolution.enabled, false);
    const enabledBotSettings = normalizeSettings({ selfEvolution: { enabled: true } });
    assert.equal(enabledBotSettings.selfEvolution.enabled, true);

    const resolvedRoot = resolveSelfEvolutionRoot(tmpDir);
    assert.ok(fs.existsSync(path.join(resolvedRoot, "package.json")));

    // 模拟打包态 (app.asar) 下绑定到仅含 extensions/plugins 与 extensions/skills 的可写扩展目录
    const packagedRoot = resolveSelfEvolutionRoot(tmpDir, "/Applications/Sugent.app/Contents/Resources/app.asar");
    assert.equal(packagedRoot, path.join(tmpDir, "self-repo", "extensions"));
    assert.ok(fs.existsSync(path.join(tmpDir, "self-repo", "README_SELF_EVOLUTION.md")));
    assert.ok(fs.existsSync(path.join(tmpDir, "self-repo", "src", "sugent", "self-evolution.ts")));
    assert.equal(fs.existsSync(path.join(packagedRoot, "ui")), false);

    const fullPrompt = buildSelfEvolutionPromptSection(resolvedRoot);
    assert.ok(fullPrompt.includes("Self-Evolution Mode 已开启"));
    assert.ok(fullPrompt.includes(resolvedRoot));
    assert.ok(fullPrompt.includes("Full-Source Git Mode"));

    const overlayPrompt = buildSelfEvolutionPromptSection(packagedRoot);
    assert.ok(overlayPrompt.includes("Skills + Plugins Mode"));
    assert.ok(overlayPrompt.includes(packagedRoot));
    assert.ok(discoverLocalSourceRepo()?.endsWith("sugent"));

    // 验证打包版始终使用官方 UI，即使扩展 workspace 中出现 ui 文件也不加载
    const builtinUi = path.join(resolvedRoot, "ui");
    assert.equal(resolveOverlayUiFile(tmpDir, builtinUi, "main.js"), path.join(builtinUi, "main.js"));
    const customMain = path.join(packagedRoot, "ui", "main.js");
    fs.mkdirSync(path.dirname(customMain), { recursive: true });
    fs.writeFileSync(customMain, "// evolved by sugent\n");
    assert.equal(resolveOverlayUiFile(tmpDir, builtinUi, "main.js"), path.join(builtinUi, "main.js"));

    // 验证自定义运行时插件 (.mjs) 发现与一键安全重置 (resetSelfEvolutionOverlay)
    fs.writeFileSync(path.join(packagedRoot, "plugins", "auto-tagger.mjs"), "export default {}\n");
    fs.writeFileSync(path.join(packagedRoot, "plugins", "auto-tagger.json"), JSON.stringify({ id: "sugent-ext-auto-tagger", apiVersion: 1 }));
    const extPlugins = listSelfEvolutionPlugins(tmpDir);
    assert.equal(extPlugins.length, 1);
    assert.equal(extPlugins[0].id, "sugent-ext-auto-tagger");

    const resetRes = resetSelfEvolutionOverlay(tmpDir);
    assert.ok(resetRes.archivedTo && fs.existsSync(resetRes.archivedTo));
    assert.equal(resolveOverlayUiFile(tmpDir, builtinUi, "main.js"), path.join(builtinUi, "main.js"));

    const dshHome = path.join(tmpDir, "dsh-bot1");
    const prepared = prepareSelfEvolutionWorkspace(tmpDir, dshHome);
    assert.equal(prepared.workspaceRoot, resolvedRoot);
    assert.ok(fs.existsSync(prepared.skillFile));

    const plan = buildSelfEvolutionPlan("Add mail source", "31ef67c", ["src/sugent/sources.ts", "test/sugent-sources.unit.test.ts"]);
    assert.equal(plan.overallRisk, "autonomous");

    const selfDevSkillPath = installSelfDevSkill(skillsDir);
    assert.ok(fs.existsSync(selfDevSkillPath));

    // 6. M1.4 指令数据物理分离与越权字段拦截验证
    const secWs = path.join(tmpDir, "sec-workspace");
    assert.throws(
      () => guardPrivilegedEventFields({ id: "42", cwd: "./override", permission: "workspace-write" }),
      (err) => err instanceof SecurityEnvelopeError && err.code === "privileged_field_violation",
    );
    const stripped = guardPrivilegedEventFields(
      { id: "42", agent: "codex", access: "full", body: "untrusted" },
      { mode: "strip" },
    );
    assert.deepEqual(stripped.strippedFields, ["agent", "access"]);
    assert.equal("agent" in stripped.sanitized, false);

    const sealed = sealExternalEvent({
      workspaceDir: secWs,
      source: "github",
      eventType: "issues.opened",
      eventId: "42",
      ref: "ldc861117/sugent#42",
      url: "https://github.com/ldc861117/sugent",
      title: "RAW_EXTERNAL_TITLE_SAMPLE",
      body: "RAW_EXTERNAL_BODY_SAMPLE",
      payload: { id: "42", title: "RAW_EXTERNAL_TITLE_SAMPLE", body: "RAW_EXTERNAL_BODY_SAMPLE" },
    });
    assert.equal(sealed.envelope.contextFile, ".context/event-42.md");
    assert.equal(sealed.prompt.includes("RAW_EXTERNAL_TITLE_SAMPLE"), false);
    assert.equal(sealed.prompt.includes("RAW_EXTERNAL_BODY_SAMPLE"), false);
    assert.equal(fs.statSync(sealed.envelope.absoluteFilePath).mode & 0o777, 0o400);
    assert.ok(fs.readFileSync(sealed.envelope.absoluteFilePath, "utf8").includes("RAW_EXTERNAL_BODY_SAMPLE"));

    const sinkCaptured = [];
    const wrappedSink = createEnvelopedRuleEventSink(
      { emitRuleEvent: (_src, ev) => (sinkCaptured.push(ev), ["rl_1"]) },
      { resolveWorkspaceDir: () => secWs },
    );
    assert.deepEqual(
      wrappedSink.emitRuleEvent("github", { id: "43", type: "issues.opened", body: "RAW_SINK_BODY_SAMPLE" }),
      ["rl_1"],
    );
    assert.equal(JSON.stringify(sinkCaptured[0]).includes("RAW_SINK_BODY_SAMPLE"), false);

    // 7. M2.1 8 跳级联熔断与 Append-Only 因果哈希账本验证
    assert.equal(DEFAULT_MAX_HOPS, 8);
    let chainedTrigger = {
      id: "tr-root",
      sourceKind: "github",
      sourceInstanceId: "gh-1",
      threadKey: "th-1",
      senderId: "owner",
      addressedToAgent: true,
      fromAllowedSender: true,
      text: "root event",
      createdAt: "2026-11-11T00:00:00.000Z",
    };
    for (let i = 1; i <= 9; i++) {
      const nextHop = deriveChildTriggerHop(chainedTrigger);
      chainedTrigger = { ...chainedTrigger, id: `tr-hop-${i}`, ...nextHop };
    }
    const haltedDecision = evaluatePersonalTrigger(chainedTrigger);
    assert.equal(haltedDecision.outcome, "halt_circuit_breaker");
    assert.equal(haltedDecision.requiresOwnerAlert, true);
    const resetTrigger = resetHopChainByOwner(chainedTrigger, "tr-owner-reset");
    assert.equal(evaluatePersonalTrigger(resetTrigger).outcome, "accept_act");

    const ledgerDir = path.join(tmpDir, "causal-ledger-dir");
    const ledger = new CausalLedger(ledgerDir);
    ledger.append({
      roundId: "rnd-1",
      kind: "round_triggered",
      at: "2026-11-11T09:00:00.000Z",
      title: "跨规则级联自检",
      ruleId: "rule-1",
      ruleVersion: 1,
      source: "github",
      hopCount: 9,
    });
    ledger.append({
      roundId: "rnd-1",
      kind: "circuit_broken",
      at: "2026-11-11T09:00:01.000Z",
      hopCount: 9,
      maxHops: DEFAULT_MAX_HOPS,
      summary: haltedDecision.reasonCode,
    });
    assert.equal(ledger.rebuildProjection().factCount, 2);
    assert.equal(ledger.traceRound("rnd-1")?.status, "circuit_broken");
    assert.ok(ledger.explainWhy("rnd-1").includes("跳数熔断"));

    // 8. Sugent × Cowork 动态联邦桥接器与双重 RBAC 审批门控验证
    const coworkUrl = ["http:", "", "127.0.0.1:28080"].join("/");
    const techCfg = parseCoworkFederationProfile({
      baseUrl: coworkUrl,
      workspaceId: "ws-verify",
      identity: { userId: "USR-TECH-01", role: "technician" },
      gateway: { apiKey: "emp-verify-tech" },
    });
    assert.equal(techCfg.canApproveHitl, false);
    assert.equal(buildCoworkMcpPatchLines(techCfg).join("\n").includes("emp-verify-tech"), false);
    const coworkTrigger = ingestCoworkPendingEvent(
      techCfg,
      { draft_id: "DFT-VERIFY-1", summary: "UNTRUSTED_DRAFT_SUMMARY" },
      { workspaceDir: secWs },
    );
    assert.equal(coworkTrigger.text.includes("UNTRUSTED_DRAFT_SUMMARY"), false);
    const techHitl = new CoworkHitlClient(techCfg, async () => ({ status: "APPROVED" }));
    await assert.rejects(() => techHitl.approveDraft("DFT-VERIFY-1"), CoworkPermissionError);

    // 9. M1.5 主干受信 PR 交付门禁、零 Token 探针与挂起零消耗回执验证
    assert.equal(assertMainBranchConfigSource("main"), "main");
    assert.throws(() => assertMainBranchConfigSource(["refs", "pull", "1", "head"].join("/")), DeliverySecurityError);
    const delivPolicy = parseTrustedDeliveryPolicy("main", { trustedMaintainers: ["ldc861117"] });
    assert.equal(
      evaluateDeliveryNextStep(delivPolicy, {
        mode: "deliver-review",
        prNumber: 1,
        authorLogin: "ldc861117",
        reviewedHeadSha: "aaaa1111",
        currentHeadSha: "aaaa1111",
        reviewVerdict: "approved",
        ciState: "passed",
        overallFileRisk: "autonomous",
        touchesWorkflowOrDeliveryConfig: false,
      }).action,
      "complete_review_only",
    );
    assert.ok(fs.existsSync(installDeliverySkill(skillsDir)));
    const probe = new ZeroTokenProbeTracker();
    assert.equal(probe.evaluate({ probeId: "p1", healthy: true, output: "ok", at: "2026-11-12T00:00:00Z" }).shouldWakeAgent, false);
    const receiptParsed = parseAgentReceipt('```sugent-receipt\n{"status":"completed","summary":"done","events":[]}\n```');
    assert.equal(receiptParsed.ok, true);
    const susp = new SuspendedRoundStore(tmpDir);
    susp.suspend({
      roundId: "r-susp",
      sessionId: "s-1",
      parentTrigger: resetTrigger,
      approval: { approvalId: "ap-1", prompt: "ok?", riskLevel: "high" },
      suspendedAt: "2026-11-12T00:00:00Z",
    });
    assert.equal(susp.resume("r-susp", { approved: true, decidedBy: "owner", resumedAt: "2026-11-12T00:01:00Z" }).checkpoint.status, "resumed");

    // 10. LLM Provider 与账户 OAuth/OIDC 全链路解耦契约验证
    const provDir = path.join(tmpDir, "decoupled-providers");
    const provReg = new ProviderRegistry(provDir);
    const ollamaUrl = ["http:", "", "127.0.0.1:11434", "v1"].join("/");
    provReg.upsertProvider({ id: "local-ollama", preset: "ollama", baseUrl: ollamaUrl, enabled: true });
    provReg.upsertProvider({ id: "ant-main", preset: "anthropic", apiKey: "tok-ant-verify", enabled: true });
    provReg.setRoleRouting({ executor: "ant-main/claude-sonnet-4-6" });
    assert.equal(provReg.hasActiveConnection(), true);
    assert.equal(provReg.resolveModelTarget(provReg.getRoleRouting().executor).provider?.preset, "anthropic");

    const catalog = new SugentModelCatalog(provDir);
    assert.deepEqual(catalog.getModelInfo("anthropic/claude-sonnet-4-6").endpoints, ["anthropic", "openai"]);
    assert.equal(catalog.getModelInfo("ollama/qwen3:32b").rates?.input, 0);
    assert.equal(catalog.getModelInfo("gemini-web2api/gemini-3.1-pro-thinking").context, 36_000);
    assert.equal(resolveGeminiWeb2ApiUrls().adminUrl.endsWith("/admin/"), true);

    const budgetLedger = new LocalBudgetLedger(provDir);
    const tNov = Date.parse("2026-11-12T12:00:00.000Z");
    const tNov2 = Date.parse("2026-11-12T12:05:00.000Z");
    const tDec = Date.parse("2026-12-01T00:00:00.000Z");
    budgetLedger.setBotBudget("default", { enabled: true, limitUsd: 10 }, tNov);
    assert.equal(budgetLedger.recordUsageCost("default", 8.5, tNov).lowReserve, true);
    assert.equal(budgetLedger.recordUsageCost("default", 2.0, tNov2).exhausted, true);
    assert.equal(budgetLedger.getBotBudgetStatus("default", tDec).usedUsd, 0);

    const authMgr = new SugentAuthManager({ dataDir: provDir });
    assert.equal(authMgr.status().mode, "none");
    assert.equal(authMgr.status().signedIn, false);
    authMgr.configure({ mode: "google", clientId: "verify-google-desktop", clientSecret: "verify-secret" });
    assert.equal(authMgr.getConfig().issuer, GOOGLE_OIDC_ISSUER);
    assert.equal(authMgr.getConfig().hasClientSecret, true);
    authMgr.cancelLogin();

    // 11. P0 Auth Broker 预设、P1 幕僚耳麦桥接与 P2 成本沙盘/零知识加密契约验证
    const brokerPreset = buildBrokerDesktopAuthConfig({ idpHint: "wechat" });
    assert.equal(brokerPreset.clientId, "sugent-desktop");
    assert.equal(brokerPreset.idpHint, "wechat");

    const sandboxSim = simulateMonthlyRoleCosts({
      roleModels: {
        assessor: "deepseek-chat",
        executor: "claude-sonnet-4-6",
        computerUse: "gpt-4.1-mini",
        steward: "deepseek-chat",
      },
      preset: "opc-standard",
      catalog,
      ledger: budgetLedger.getBotBudgetStatus("default", tDec),
    });
    assert.ok(sandboxSim.monthlySavingsUsd > 0);

    const syncKeys = deriveSyncKeyHierarchy({
      passphrase: "sugent-verify-passphrase-2026",
      kdfIterations: 100_000,
    });
    const zkEnv = sealZeroKnowledgeEnvelope({
      plaintextPayload: { secretNote: "OPC_VERIFY_CANARY" },
      keyHierarchy: syncKeys,
      subjectSub: "usr_verify_0001",
      payloadType: "knowledge-graph",
      lamportClock: 3,
      deviceId: "dev_verify",
    });
    assert.equal(JSON.stringify(zkEnv).includes("OPC_VERIFY_CANARY"), false);
    const openedZk = openZeroKnowledgeEnvelope({
      envelope: zkEnv,
      passphrase: "sugent-verify-passphrase-2026",
      expectedSubjectSub: "usr_verify_0001",
      expectedPayloadType: "knowledge-graph",
    });
    assert.equal(openedZk.payload.secretNote, "OPC_VERIFY_CANARY");

    const bridge = new ConciergeChannelBridge({
      dataDir: provDir,
      knowledgeGraph: kg,
      resolveActorRole: () => "external_peer",
      defaultTransport: {
        notifyOwner: async () => {},
        sendPeerDirectMessage: async () => {},
      },
    });
    assert.equal(bridge.isEnabled(), false);
    bridge.updateConfig({ enabled: true, ownerDisplayName: "主理人" });
    assert.equal(bridge.isEnabled(), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 12. Sprint 1 五维生命账本与 Universal Dropzone 联调契约断言
{
  const s1Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-sprint1-verify-"));
  try {
    const s1Kg = new SugentKnowledgeGraph(s1Dir);
    const s1Budget = new LocalBudgetLedger(s1Dir);
    s1Budget.setBotBudget("default", { enabled: true, limitUsd: 25 });
    const ledger = new StewardshipLedger({ dataDir: s1Dir, knowledgeGraph: s1Kg, budgetLedger: s1Budget });
    const gatewayConfig = resolveSugentGatewayConfig(undefined, {
      SUGENT_GATEWAY_MODE: "byok",
      SUGENT_MODEL_ASSESSOR: "ollama/qwen3:8b",
      SUGENT_MODEL_EXECUTOR: "ollama/qwen3:32b",
      SUGENT_MODEL_STEWARD: "deepseek/deepseek-chat",
    });
    const dropzone = new UniversalDropzone({ ledger, knowledgeGraph: s1Kg, gatewayConfig });

    assert.equal(MAX_ACTIVE_GOALS, 3);
    ledger.upsertGoal({ id: "g1", partition: "personal_life", title: "健康作息", northStarCriterion: "23点前休息" });
    ledger.upsertGoal({ id: "g2", partition: "work_project", title: "交付核心架构", northStarCriterion: "门禁全绿" });
    ledger.upsertGoal({ id: "g3", partition: "work_project", title: "成本可控", northStarCriterion: "月度不超支" });
    assert.throws(
      () => ledger.upsertGoal({ id: "g4", partition: "personal_life", title: "超额目标", northStarCriterion: "应被拦截" }),
      (err) => err instanceof StewardshipLedgerError && err.code === "GOAL_CAP_EXCEEDED",
    );
    assert.equal(ledger.queryContext("", "owner_private").budgetStatus?.limitUsd, 25);

    ledger.upsertRelationship({ id: "rel-owner", partition: "personal_life", subjectType: "owner_trust", name: "Owner" });
    for (let i = 0; i < 3; i++) ledger.recordVerifiedObservation("rel-owner");
    assert.throws(
      () => ledger.promoteTrustTier("rel-owner", "L3_shadow_autonomous", { ownerConfirmed: false }),
      (err) => err instanceof StewardshipLedgerError && err.code === "TRUST_PROMOTION_DENIED",
    );
    assert.equal(ledger.promoteTrustTier("rel-owner", "L3_shadow_autonomous", { ownerConfirmed: true }).trustTier, "L3_shadow_autonomous");
    assert.equal(ledger.applyOwnerTrustDirective("rel-owner", "降级到L1耳麦提词").trustTier, "L1_whisper_prompt");

    ledger.addGuardrail({ id: "tb-work", partition: "work_project", kind: "tombstone", statement: "外发报价禁止低于八折", evidenceSource: "复盘记录" });
    const capRes = await dropzone.handle({
      inputId: "s1-cap", channel: "tray_drop", partition: "personal_life",
      text: "记一下护照与身份证扫描件位置", filePaths: ["/tmp/archive/id-card.pdf"], receivedAtIso: "2026-11-20T09:00:00.000Z",
    });
    assert.equal(capRes.intent === "capture" && !capRes.receiptLine.includes("\n") && capRes.selectedModel === "ollama/qwen3:8b", true);
    assert.equal(ledger.snapshotForCaller("work_project").relationships.some((r) => r.partition === "personal_life"), false);
    const workRecall = await dropzone.handle({ inputId: "s1-rw", channel: "feishu", callerDomain: "work_project", text: "查一下身份证扫描件在哪", receivedAtIso: "2026-11-20T09:01:00.000Z" });
    assert.equal(workRecall.intent === "recall" && workRecall.matchedRefs.includes("/tmp/archive/id-card.pdf"), false);
    const ownerRecall = await dropzone.handle({ inputId: "s1-ro", channel: "desktop_hotkey", callerDomain: "owner_private", text: "查一下身份证扫描件在哪", receivedAtIso: "2026-11-20T09:02:00.000Z" });
    assert.equal(ownerRecall.intent === "recall" && ownerRecall.matchedRefs.includes("/tmp/archive/id-card.pdf"), true);

    const advRes = await dropzone.handle({ inputId: "s1-adv", channel: "weixin", callerDomain: "work_project", text: "客户要求报价打七折，怎么谈？", receivedAtIso: "2026-11-20T09:03:00.000Z" });
    assert.equal(advRes.intent === "advise" && advRes.guardrailWarnings.some((w) => w.includes("[证伪墓碑预警]")), true);
    const delRes = await dropzone.handle({ inputId: "s1-del", channel: "weixin", callerDomain: "owner_private", text: "帮我办理护照换证，并整理线下材料", receivedAtIso: "2026-11-20T09:04:00.000Z" });
    assert.equal(delRes.intent === "delegate" && delRes.mode === "human_prep_bundle", true);
    assert.ok(delRes.bundle.checklist.length >= 3 && delRes.bundle.localMaterials.some((m) => m.localPath === "/tmp/archive/id-card.pdf"));
    assert.ok(ledger.snapshotForCaller("owner_private").commitments.some((c) => c.id === delRes.followupCommitmentId && c.status === "open"));
  } finally {
    fs.rmSync(s1Dir, { recursive: true, force: true });
  }
}

// 13. Sprint 2 主动伴行与多表面 Antigravity 桥接联调契约断言
{
  const s2Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-sprint2-verify-"));
  try {
    const nowIso = "2026-11-20T12:00:00.000Z";
    const nowMs = Date.parse(nowIso);
    const repoDir = path.join(s2Dir, "workspace", "demo-app");
    fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, ".git", "config"), '[remote "origin"]\n\turl = git@ssh-alias:ExampleOrg/DemoApp.git\n');
    assert.equal(canonicalizeProjectKey({ remoteUrl: "git@ssh-alias:ExampleOrg/DemoApp.git" }), "repo:exampleorg/demoapp");

    const ideDbPath = path.join(s2Dir, "home", ".gemini", "antigravity-ide", "conversation_summaries.db");
    fs.mkdirSync(path.dirname(ideDbPath), { recursive: true });
    const db = new DatabaseSync(ideDbPath);
    try {
      db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT, preview TEXT, step_count INTEGER, last_modified_time TEXT, workspace_uris TEXT, status TEXT, project_id TEXT, agent_name TEXT, parent_conversation_id TEXT, nesting_depth INTEGER, not_fully_idle INTEGER, killed INTEGER, last_user_input_time TEXT, last_user_input_step_index INTEGER)");
      const ins = db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      ins.run("conv-root-1", "Implement Sprint 2 bridge", "Ready for review", 5, "2026-11-20 09:00:00+00:00", JSON.stringify([repoDir]), "CASCADE_RUN_STATUS_IDLE", "", "main", "", 0, 0, 0, "2026-11-20 08:50:00+00:00", 2);
      ins.run("conv-sub-1", "Helper worker", "Done", 2, "2026-11-20 08:55:00+00:00", JSON.stringify([repoDir]), "CASCADE_RUN_STATUS_IDLE", "", "sub", "conv-root-1", 1, 0, 0, "", -1);
    } finally {
      db.close();
    }

    const reader = new AntigravityStateReader({ homeDir: path.join(s2Dir, "home"), nodeId: "node-a", bootstrappedAtMs: nowMs - 4 * 3_600_000, nowMs: () => nowMs });
    const scan1 = reader.scan();
    assert.deepEqual(scan1.surfacesScanned, ["ide"]);
    assert.equal(scan1.sessions.length === 1 && scan1.sessions[0].subagentCount === 1, true);
    assert.equal(scan1.sessions[0].projectKey, "repo:exampleorg/demoapp");
    assert.equal(reader.scan().probeDecision.shouldWakeAgent, false);

    const fleetPath = path.join(s2Dir, ".ops_fleet_state.json");
    fs.writeFileSync(fleetPath, JSON.stringify({ collisions: [{ id: "col-1", projectKey: "repo:exampleorg/demoapp", nodeId: "node-b", summary: "Concurrent edits", updatedAtIso: nowIso }] }));
    const fleetEvents = new FleetPulseReader(fleetPath).read();
    assert.equal(fleetEvents.length === 1 && fleetEvents[0].urgency === "urgent", true);

    const s2Ledger = new StewardshipLedger({ dataDir: s2Dir });
    s2Ledger.upsertGoal({ id: "g-stalled", partition: "work_project", title: "核心里程碑", northStarCriterion: "全链路验证", lastProgressAt: "2026-11-10T00:00:00.000Z", stallThresholdDays: 7 }, { nowIso });
    s2Ledger.upsertCommitment({ id: "c-due", partition: "work_project", direction: "i_owe", summary: "提交集成回归报告", counterpartyOrRef: "team", dueAt: "2026-11-21T12:00:00.000Z", remindLeadDays: 3 }, nowIso);
    const candidates = scanLedgerImbalances(s2Ledger.snapshotForCaller("owner_private"), nowIso, { fleetPulses: [...scan1.cadenceEvents, ...fleetEvents] });
    assert.ok(candidates.some((c) => c.kind === "goal_imbalance") && candidates.some((c) => c.kind === "fleet_collision_or_alert" && c.urgency === "urgent"));

    const gate = createAttentionBudgetGate(undefined, 2);
    const quietRes = gate.evaluateAndRecord(candidates, "2026-11-20", true);
    assert.equal(quietRes.emitNow.length === 1 && quietRes.emitNow[0].urgency === "urgent", true);
    assert.ok(quietRes.foldToMorningDigest.some((c) => c.targetRefId === "conv-root-1"));
    assert.equal(filterSupersededBeforeSend(quietRes.foldToMorningDigest, (c) => c.targetRefId === "conv-root-1").supersededIds.length, 1);
    const morning = gate.drainMorningDigest("2026-11-21", (c) => c.targetRefId === "conv-root-1");
    assert.equal(morning.supersededIds.length === 1 && !morning.emitNow.some((c) => c.targetRefId === "conv-root-1"), true);
    assert.ok(morning.emitNow.length >= 2);

    const privacy = new ProjectPrivacyRegistry({ dataDir: s2Dir, registeredProjectKeys: ["repo:exampleorg/demoapp"] });
    const tier2 = privacy.setProjectTier("repo:exampleorg/demoapp", 2);
    const tier1 = privacy.setProjectTier("repo:exampleorg/demoapp", 1);
    assert.equal(tier1.tierEpoch > tier2.tierEpoch, true);
    assert.equal(privacy.sanitizeForProjectTier({ summary: "stale" }, "repo:exampleorg/demoapp", tier2.tierEpoch).staleEpoch, true);
    assert.deepEqual(privacy.sanitizeForProjectTier({ summary: "hidden", projectKey: "repo:exampleorg/demoapp" }, "repo:exampleorg/demoapp", tier1.tierEpoch).strippedFields, ["summary"]);

    assert.throws(() => stageSugentStewardPluginHooks(path.join(os.homedir(), ".gemini", "config", "hooks.json"), "sugent-hook"));
    const staged = stageSugentStewardPluginHooks(path.join(s2Dir, "plugins"), "sugent-hook");
    assert.ok(fs.existsSync(staged.pluginJsonPath) && fs.existsSync(staged.hooksJsonPath));

    const hookSink = new AntigravityHookSink({ registry: new PersonalSourceRegistry(), nodeId: "node-a", defaultOwnerId: "owner-1", allowedSenderIds: ["owner-1"] });
    const subHook = hookSink.processHookStdin(JSON.stringify({ hookEventName: "Stop", cwd: path.join(repoDir, "worktrees", "conv-root-1", "swarm-1"), nestingDepth: 1 }));
    assert.equal(subHook.shortCircuited && subHook.stdoutJson === '{"decision":"allow"}', true);
    const rootHook = hookSink.processHookStdin(JSON.stringify({ hookEventName: "Stop", conversationId: "conv-root-1", cwd: repoDir, ownerId: "owner-1", summary: "Done" }));
    assert.equal(!rootHook.shortCircuited && rootHook.trigger?.sourceKind === "antigravity" && rootHook.stdoutJson === '{"decision":"allow"}', true);
  } finally {
    fs.rmSync(s2Dir, { recursive: true, force: true });
  }
}

// 16. Sprint 3: 安全信封产物理解 + 8 跳熔断调度 + MCP 插件隔离校验
{
  const s3Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-sprint3-verify-"));
  try {
    const brain = path.join(s3Dir, "home", ".gemini", "antigravity", "brain", "conv-v3");
    fs.mkdirSync(brain, { recursive: true });
    fs.writeFileSync(path.join(brain, "walkthrough.md"), "## 已通过测试 passed");
    const priv = new ProjectPrivacyRegistry({ dataDir: s3Dir });
    const l = new StewardshipLedger({ dataDir: s3Dir });
    l.upsertResource({ partition: "personal_life", kind: "personal_archive", title: "秘密档案", localUriOrPath: "/tmp/p.pdf", metadata: {} });
    const pipe = new ArtifactComprehensionPipeline({ homeDir: path.join(s3Dir, "home"), sealWorkspaceDir: path.join(s3Dir, "ws"), privacyRegistry: priv, ledger: l });
    const comp = await pipe.comprehendSession({ conversationId: "conv-v3", projectKey: "repo:acme/s3" });
    assert.equal(comp.allowed && (fs.statSync(comp.envelope.absoluteFilePath).mode & 0o777) === 0o400, true);

    const disp = new AntigravityDispatcher({
      runner: { async getConversationMetadata() { return { exists: true, nestingDepth: 0 }; }, async sendMessage() { return { ok: true, exitCode: 0 }; }, async newConversation() { return { exitCode: 0 }; } },
    });
    assert.equal((await disp.resumeSession({ conversationId: "conv-v3", content: "loop", hopCount: 9 })).errorCode, "HOP_CIRCUIT_BROKEN");

    const mcp = new SugentStewardMcpServer({ ledger: l, privacyRegistry: priv, canonPublisher: new LocalDiffCanonPublisher() });
    const rec = await mcp.callTool("steward_recall_context", { projectKey: "repo:acme/s3", query: "秘密" });
    assert.equal(rec.ok && !JSON.stringify(rec).includes("/tmp/p.pdf"), true);
    assert.throws(() => stageSugentStewardPluginMcp(path.join(os.homedir(), ".gemini", "config", "mcp_config.json"), { serverUrl: "http://127.0.0.1:3900/amb/api/steward/mcp" }));
  } finally {
    fs.rmSync(s3Dir, { recursive: true, force: true });
  }
}

// 17. M1–M4 本地代码仓绑定、双向文件透传、Vibe Coding 全链路与防改砖启动印记契约校验
{
  const vDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-vibe-verify-"));
  try {
    const repoDir = path.join(vDir, "repo");
    fs.mkdirSync(repoDir, { recursive: true });
    const bindings = new RepoBindingRegistry({ dataDir: vDir });
    const b = bindings.upsertBinding({ alias: "离线测试仓", repoRoot: repoDir, verifyArgv: [], restartMode: "none" });
    const ledger = new StewardshipLedger({ dataDir: vDir });
    const fileBridge = new HandoffFileBridge({ dataDir: vDir, ledger });
    const suspendedStore = new SuspendedRoundStore(path.join(vDir, "sugent-stewardship"));
    const disp = new AntigravityDispatcher({
      runner: {
        async getConversationMetadata() { return { exists: true, nestingDepth: 0, workspaceUris: [repoDir] }; },
        async sendMessage() { return { ok: true, exitCode: 0 }; },
        async newConversation() { return { conversationId: "33333333-3333-3333-3333-333333333333", exitCode: 0 }; },
      },
    });
    const orch = new VibeCodingPipelineOrchestrator({
      dataDir: vDir,
      bindings,
      fileBridge,
      harnesses: new CodingHarnessRegistry([new AntigravityCodingHarness(disp)]),
      ledger,
      suspendedStore,
      relauncher: new SafeRelaunchCoordinator({ dataDir: vDir }),
    });
    const started = await orch.startTask({
      text: "新增离线导出",
      bindingQuery: b.bindingId,
      channel: "sugent_app",
      useWorktree: false,
      attachments: [{ name: "spec.png", dataBuffer: Buffer.from("PNG"), mime: "image/png" }],
    });
    assert.equal(started.ok, true);
    await orch.onHarnessIdle(started.pipeline.pipelineId);
    assert.equal(orch.getPipeline(started.pipeline.pipelineId).stage, "awaiting_plan_approval");
    await orch.decide({ pipelineId: started.pipeline.pipelineId, rawReplyText: "1" });
    const done = await orch.runVerificationAndPackage(started.pipeline.pipelineId, { changedFilesOverride: ["README.md"] });
    assert.equal(done.stage, "completed");
    writeBootHealthyStamp(vDir, { pid: process.pid, version: "0.1.15", startedAtMs: 12345, startedAtIso: "2026-11-21T00:00:00.000Z" });
    assert.equal(readBootHealthyStamp(vDir)?.version, "0.1.15");
  } finally {
    fs.rmSync(vDir, { recursive: true, force: true });
  }
}

// 18. 能力自感知（构建漂移/动态剧本）与受控本地文档全文读取契约校验
{
  const cDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-cap-verify-"));
  try {
    const manifestPath = path.join(cDir, "sugent-build-manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify({ buildId: "v-1", version: "0.1.15", gitHead: "abc", builtAtIso: "2026-11-21T00:00:00Z", builtAtMs: 1000, capabilityHighlights: ["全文读取"] }));
    const kg = new SugentKnowledgeGraph(path.join(cDir, "kg"));
    const cap = new CapabilityAwarenessEngine({ dataDir: cDir, manifestPath, knowledgeGraph: kg, tools: STEWARD_CAPABILITY_DESCRIPTORS });
    assert.equal(cap.snapshot(1).drift.drifted, false);
    fs.writeFileSync(manifestPath, JSON.stringify({ buildId: "v-2", version: "0.1.15", gitHead: "def", builtAtIso: "2026-11-21T01:00:00Z", builtAtMs: 2000, capabilityHighlights: ["v2"] }));
    assert.equal(cap.snapshot(1).drift.drifted, true);

    const projRoot = path.join(cDir, "proj");
    fs.mkdirSync(projRoot, { recursive: true });
    fs.writeFileSync(path.join(projRoot, "report.md"), `${"A".repeat(1200)}END`);
    const reader = new AuthorizedFileReader({
      homeDir: cDir,
      privacyRegistry: new ProjectPrivacyRegistry({ dataDir: cDir }),
      getProjectRoots: () => [{ projectKey: "repo:acme/proj", displayName: "proj", rootPath: projRoot, sourceKind: "project_workspace" }],
    });
    const readRes = reader.readFile({ fileQuery: "report.md", maxChars: 2000 });
    assert.equal(readRes.ok && readRes.content.endsWith("END"), true);
  } finally {
    fs.rmSync(cDir, { recursive: true, force: true });
  }
}

// 19. 形象工坊（v2 3×2 全身雕塑素体 + 自动切分对齐 + 离线主权装配）契约校验
{
  const aDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-avatar-verify-"));
  try {
    const blankPath = path.resolve("ui", "design", "bots", "blank-visor-toy.png");
    const mannequinPath = path.resolve("ui", "design", "bots", "mannequin-pose-sheet-v2.png");
    const corePosesPath = path.resolve("ui", "design", "bots", "sugent-core-v2-poses.png");
    const corePortPath = path.resolve("ui", "design", "bots", "sugent-core-v2-portrait.png");
    const clayPosesPath = path.resolve("ui", "design", "bots", "clay-atelier-poses.png");
    for (const f of [blankPath, mannequinPath, corePosesPath, corePortPath, clayPosesPath]) assert.equal(fs.existsSync(f), true);

    const blankBuf = fs.readFileSync(blankPath);
    const manBuf = fs.readFileSync(mannequinPath);
    assert.equal(decodePngToRgba(fs.readFileSync(corePosesPath)).width, 1152);
    assert.equal(decodePngToRgba(fs.readFileSync(corePortPath)).width, 256);
    assert.equal(decodePngToRgba(fs.readFileSync(clayPosesPath)).width, 1152);
    assert.equal(POSE_KEYS.length, 6);
    assert.equal(CANONICAL_VISOR_RIG_V1.eyes.length, 2);

    const gridRig = rigPoseSheetImageBuffer(manBuf, { layout: "grid_3x2" });
    assert.equal(decodePngToRgba(gridRig.poseSheetPng).width, 1152);
    assert.equal(decodePngToRgba(gridRig.portraitPng).width, 256);
    assert.equal(gridRig.warnings.length, 0);

    const rigged = rigAvatarImageBuffer(blankBuf, { cleanVisor: true, preserveGlow: true });
    assert.equal(decodePngToRgba(rigged.spritePng).width, 3584);

    const studio = new SugentAvatarStudio(aDir, { env: {}, blankAssetPath: blankPath, mannequinAssetPath: mannequinPath });
    assert.equal(studio.listState().activeId, "sugent-core");
    assert.equal(studio.listState().activePack.schemaVersion, "pose_sheet_v2");
    const revBefore = studio.getRevision();
    const imp = await studio.importFromImageAsync({ name: "契约测试机", dataBase64: blankBuf.toString("base64") });
    assert.equal(imp.ok && imp.pack.schemaVersion === "pose_sheet_v2", true);
    assert.equal(studio.listState().activeId, imp.pack.id);
    assert.notEqual(studio.getRevision(), revBefore);
    assert.throws(() => studio.deletePack("sugent-core"));
    assert.throws(() => studio.deletePack("clay-atelier"));
    assert.equal(studio.deletePack(imp.pack.id).activeId, "sugent-core");
  } finally {
    fs.rmSync(aDir, { recursive: true, force: true });
  }
}

// 20. 双环自治、心流投递、追问门控、执行仲裁与 SIM 外科隔离契约校验
{
  const mDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-dual-loop-verify-"));
  try {
    const d0 = computeEventDelta({ status: "idle", updatedAtIso: "t1" }, { status: "idle", updatedAtIso: "t2" }, "k", 1000);
    assert.equal(scoreEventSalience({ trigger: { id: "t", sourceKind: "github", text: "ping", threadKey: "th", createdAt: "t2" }, delta: d0, ledger: { goals: [], commitments: [], guardrails: [] }, cadenceState: { quietHoursActive: false }, nowIso: "2026-11-21T10:00:00Z" }).route, "drop_noise");

    const clar = evaluateClarificationAndFocus({ text: "把产品做强", intentHint: "goal_proposal", recalledContacts: [], recalledArchives: [], activeGoals: [], guardrails: [] });
    assert.equal(clar.status === "needs_clarification" && clar.reason === "hollow_goal_criterion", true);

    const relRec = updateToolReliabilityEma(undefined, "cli:agentapi", false, "POLICY", "2026-11-21T10:00:00Z");
    assert.equal(relRec.emaScore === 0.5 && relRec.policyBlockCount === 1, true);
    assert.equal(evaluateExecutionBudgetGate({ evalDecision: { outcome: "accept_act", recommendedRole: "executor" }, trustTier: "L3_shadow_autonomous", riskLevel: "autonomous", budgetStatus: { enabled: true, lowReserve: true, exhausted: false }, cadenceState: { quietHoursActive: false }, activeOwnerTimeWindow: true, recentDeliberationsForGoal: 0, cooldownRemainingSec: 0 }).action, "DOWNGRADE_TO_ASSESSOR");

    const flowRes = evaluateFlowAwareDelivery([{ candidateId: "c1", dedupeKey: "d1", kind: "review_ready", urgency: "normal", title: "T", threeLineBody: ["1", "2", "3"], targetRefId: "g2" }], { dateKey: "2026-11-21", nonUrgentSentCount: 0, dailySoftQuota: 0, quietHoursActive: false, sentDedupeKeys: [], morningDigestQueue: [] }, { mode: "deep_focus", activeGoalId: "g1", flowStrength: 0.9 }, "2026-11-21T10:00:00Z");
    assert.equal(flowRes.holdForBoundary.length === 1 && flowRes.emitNow.length === 0, true);

    const sim = new SugentSIMStore(mDir);
    sim.recordAttempt({ problemId: "P-1", title: "Test problem" }, { attemptId: "a1", roundId: "r1", atIso: "2026-11-21T10:00:00Z", artifactKind: "cordis_plugin", artifactPathOrId: "sugent-ext-demo", portabilityClass: "model_specific", rationale: "r", hypothesis: "h", accepted: true, revalidationStatus: "verified", outcomeDelta: { predictedOutcomes: [], fixed: [], missed: [], ownerRejectedCount: 2, regressionDetected: true }, provenance: { modelRole: "executor", resolvedModelId: "m-old" } });
    assert.equal(sim.flagOnModelSwitch("executor", "m-old", "m-new").length, 1);
    assert.equal(sim.evaluateRegression("a1")?.shouldQuarantine, true);
    quarantineSelfEvolutionArtifact(mDir, { kind: "plugin", idOrName: "sugent-ext-demo", reason: "regression", simAttemptId: "a1", atIso: "2026-11-21T10:05:00Z" });
    assert.equal(listQuarantinedArtifacts(mDir).length, 1);
    assert.equal(runGardenerCycle({ nowIso: "2026-11-21T12:00:00Z", ledger: { version: 1, updatedAt: "2026-11-21T00:00:00Z", relationships: [], goals: [], guardrails: [], commitments: [], resources: [] }, recentRounds: [], hypotheses: [], prevSurpriseMomentum: 0.65, currentSurprise: 0.9, maxStewardTokenBudget: 512 }).driftReport.urgentTriggered, true);
  } finally {
    fs.rmSync(mDir, { recursive: true, force: true });
  }
}

// 21. CLIProxyAPI 全量模型对齐、熔断避让、经验后验反转与离线主权契约校验
{
  const rtDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-rt-verify-"));
  try {
    const reg = new ProviderRegistry(rtDir);
    reg.upsertProvider({ id: "cp", preset: "custom-openai", baseUrl: "http://127.0.0.1:8317/v1", apiKey: "sk-verify", enabled: true, setDefault: true, models: ["gpt-5-nano", "claude-sonnet-4-6", "gemini-4-hydrogen-xhigh", "text-embedding-3-small"] });
    const cat = new SugentModelCatalog(rtDir);
    const pool = new ModelPoolSyncer({ dataDir: rtDir, providers: reg, catalog: cat });
    assert.equal(pool.listChatCandidates().length, 3);

    const exp = new RoutingExperienceStore({ dataDir: rtDir });
    const router = new AdaptiveModelRouter({ pool, experience: exp, providers: reg, catalog: cat });
    const quick = router.planRoute({ role: "steward", text: "记个待办", hasTools: true });
    assert.equal(quick?.primary.rawModelId, "gpt-5-nano");

    pool.recordInfraFailure("cp/gpt-5-nano", 429);
    const quickAfter429 = router.planRoute({ role: "steward", text: "记个待办", hasTools: true });
    assert.notEqual(quickAfter429?.primary.rawModelId, "gpt-5-nano");
    assert.ok(quickAfter429?.skippedCoolingModels.includes("gpt-5-nano"));

    const nl = exp.applyNaturalLanguageDirective("以后写代码优先使用 claude-sonnet-4-6", pool.listChatCandidates().map((e) => e.targetId));
    assert.equal(nl.matched, true);
    const coding = router.planRoute({ role: "executor", text: "修复 TypeScript 编译错误", hasTools: true });
    assert.equal(coding?.primary.rawModelId, "claude-sonnet-4-6");
  } finally {
    fs.rmSync(rtDir, { recursive: true, force: true });
  }
}

// 22. 分层热启动与热更新引擎契约验证 (L0-L3)
{
  const hotDir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-hot-verify-"));
  const srcDir = path.join(hotDir, "src-bundle");
  const uiDir = path.join(hotDir, "ui");
  try {
    assert.equal(hasVerifiedActiveOrPendingSlot(hotDir), false);
    fs.mkdirSync(path.join(srcDir, "dist", "src", "sugent"), { recursive: true });
    fs.mkdirSync(path.join(srcDir, "ui"), { recursive: true });
    fs.writeFileSync(path.join(srcDir, "dist", "src", "sugent", "hot-core-entry.js"), "export const ok = true;\n");
    fs.writeFileSync(path.join(srcDir, "ui", "index.html"), "<html>ok</html>\n");
    const keys = generateHotBundleKeyPair();
    const packed = createSignedHotBundle({ sourceRoot: srcDir, version: "0.2.0", privateKeyPem: keys.privateKeyPem, includePaths: ["dist", "ui"] });
    const ver = verifyHotBundleArchive(packed.buffer, { trustedPublicKeys: [keys.publicKeyPem] });
    assert.equal(ver.ok, true);

    const mgr = new HotBundleSlotManager(hotDir);
    const staged = mgr.stageBundleBuffer(packed.buffer, { trustedPublicKeys: [keys.publicKeyPem] });
    assert.equal(staged.ok, true);
    mgr.commitPendingSlot();
    assert.equal(hasVerifiedActiveOrPendingSlot(hotDir), true);
    assert.equal(mgr.resolveBootTarget({ entryPath: "/f/entry.js", uiDir }).slot, staged.slot);
    mgr.resetToFactoryGolden();
    assert.equal(mgr.resolveBootTarget({ entryPath: "/f/entry.js", uiDir }).slot, "factory");

    const pluginsDir = path.join(hotDir, "self-repo", "extensions", "plugins");
    fs.mkdirSync(pluginsDir, { recursive: true });
    fs.writeFileSync(path.join(pluginsDir, "verify.mjs"), "export const n = 7;\n");
    fs.writeFileSync(path.join(pluginsDir, "verify.json"), JSON.stringify({ id: "sugent-ext-verify", apiVersion: 1 }));
    const bus = new HotReloadBus({ dataDir: hotDir, uiDir });
    const rel = bus.reloadExtensions();
    assert.equal(rel.pluginCount, 1);
    assert.deepEqual(rel.validIds, ["sugent-ext-verify"]);
    assert.equal((await bus.loadHotPluginModule(path.join(pluginsDir, "verify.mjs"))).n, 7);
    bus.close();
  } finally {
    fs.rmSync(hotDir, { recursive: true, force: true });
  }
}

// 23. Wave P0 统一因果账本、技能结晶沙盒门禁、唯一幕僚通道桥与安全信封契约验证
{
  const p0Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p0-verify-"));
  try {
    // 23.1 统一因果账本路径与历史迁移零丢账
    const legacyDir = path.join(p0Dir, "sugent-ledger");
    const leg = new CausalLedger(legacyDir);
    leg.append({ roundId: "rnd-legacy", kind: "round_triggered", at: "2026-11-23T08:00:00.000Z", title: "历史轮次" });
    const unifiedDir = resolveUnifiedCausalLedgerDir(p0Dir);
    assert.equal(unifiedDir, path.join(p0Dir, "sugent-stewardship"));
    const unified = new CausalLedger(unifiedDir);
    assert.equal(unified.traceRound("rnd-legacy")?.title, "历史轮次");

    // 23.2 技能结晶候选门禁与 12 个激活上限淘汰
    const kg = new SugentKnowledgeGraph(path.join(p0Dir, "kg"));
    const skillsDir = path.join(p0Dir, "skills");
    for (let i = 1; i <= 14; i += 1) {
      kg.applyDelta({
        nodes: [{ id: `wf:p0-${i}`, kind: "workflow", name: `Flow ${i}`, summary: `flow ${i}`, tags: [], reinforcements: 3 + i, steps: ["step1", "step2"] }],
        edges: [],
      });
    }
    assert.equal(kg.crystallizeSkillsToDir(skillsDir, { gated: true, maxActiveSkills: 12 }).length, 0);
    assert.equal(kg.listSkillCandidates().length, 14);
    for (let i = 1; i <= 14; i += 1) assert.equal(kg.approveSkillCandidate(`wf:p0-${i}`), true);
    assert.equal(kg.crystallizeSkillsToDir(skillsDir, { gated: true, maxActiveSkills: 12 }).length, 12);
    assert.equal(fs.readdirSync(skillsDir).length, 12);

    // 23.3 主理人跨渠道唯一幕僚路由与公私隔离
    let converseCalls = 0;
    let retryCalls = 0;
    const ownerRouter = new OwnerChannelStewardRouter({
      steward: {
        async converse(input) {
          converseCalls += 1;
          return { ok: true, intent: "llm_agent", reply: `已由唯一幕僚响应(${input.channel}): ${input.text}` };
        },
        async retryLastTurnStronger() {
          retryCalls += 1;
          return { ok: true, intent: "llm_agent", reply: "已升级至前沿模型重新推理" };
        },
      },
    });
    const guestRes = await ownerRouter.tryHandleInbound({ channel: "weixin", peerId: "guest", isGroup: false, isOwnerPeer: false, text: "查家底" });
    assert.equal(guestRes.handled, false);
    const groupRes = await ownerRouter.tryHandleInbound({ channel: "feishu", peerId: "grp", isGroup: true, isOwnerPeer: true, text: "查家底" });
    assert.equal(groupRes.handled, false);
    const ownerRes = await ownerRouter.tryHandleInbound({ channel: "weixin", peerId: "owner-1", isGroup: false, isOwnerPeer: true, text: "看今日重点" });
    assert.equal(ownerRes.handled, true);
    assert.equal(converseCalls, 1);
    const retryRes = await ownerRouter.tryHandleInbound({ channel: "weixin", peerId: "owner-1", isGroup: false, isOwnerPeer: true, text: "换更强模型重试" });
    assert.equal(retryRes.handled, true);
    assert.equal(retryCalls, 1);

    // 23.4 宿主 RuleEvents 安全信封越权剥离与只读隔离
    const capturedEvents = [];
    const enveloped = createEnvelopedRuleEventSink(
      { emitRuleEvent(_src, ev) { capturedEvents.push(ev); return ["rule-1"]; } },
      { privilegedFieldMode: "strip", resolveWorkspaceDir: () => path.join(p0Dir, "ws") },
    );
    enveloped.emitRuleEvent("github:sugent/repo", { id: "ev-1", type: "push", title: "raw untrusted", cwd: "/root", permission: "all" });
    assert.equal(capturedEvents.length, 1);
    assert.equal(capturedEvents[0].cwd, undefined);
    assert.equal(capturedEvents[0].permission, undefined);
    assert.equal(capturedEvents[0].title, undefined);
    assert.ok(fs.existsSync(path.join(p0Dir, "ws", capturedEvents[0].contextFile)));
  } finally {
    fs.rmSync(p0Dir, { recursive: true, force: true });
  }
}

// 24. GCE 常驻中枢、微信单持有者守卫与 /ops 舰队桥接契约 (Step 1)
{
  const mockOpsOrigin = ["https:", "", "ops.sugent.internal"].join("/");
  // 24.1 mode: none 零请求静默与单持有者守卫
  const emptyCfg = resolveOpsBridgeConfig({});
  assert.equal(emptyCfg.enabled, false);
  let zeroFetchCalls = 0;
  const offlineBridge = new OpsBridgeClient({
    ...emptyCfg,
    fetchImpl: async () => {
      zeroFetchCalls += 1;
      return new Response("{}", { status: 200 });
    },
  });
  const skippedPulse = await offlineBridge.pushPulse([]);
  assert.equal(skippedPulse.ok, false);
  assert.equal(skippedPulse.skipped, true);
  assert.equal(zeroFetchCalls, 0);

  assert.equal(evaluateWeixinSingleHolderGuard({}).blocked, false);
  assert.equal(
    evaluateWeixinSingleHolderGuard({ OPS_BASE_URL: mockOpsOrigin, SUGENT_NODE_ID: "local-mac" }).blocked,
    true,
  );
  assert.equal(
    evaluateWeixinSingleHolderGuard({
      OPS_BASE_URL: mockOpsOrigin,
      SUGENT_NODE_ID: "gce-hub",
      SUGENT_WEIXIN_OWNER_NODE: "gce-hub",
    }).blocked,
    false,
  );

  // 24.2 Tier 0/1/2 字段裁剪与 JWT 续期 + 幂等回执
  const t0Pruned = pruneProjectPulseForTier({
    projectKey: "repo:owner/private-ledger",
    displayName: "Private Ledger",
    tier: 0,
    updatedAtIso: "2026-11-24T12:00:00.000Z",
    sessionCount: 2,
    runningSessionCount: 1,
    subagentCount: 1,
    workspaceRoot: "/Users/owner/secret",
    summary: "secret numbers",
  });
  assert.equal(t0Pruned.displayName, undefined);
  assert.equal(t0Pruned.sanitizedSummary, undefined);
  assert.ok(/^proj-[a-f0-9]{8}$/.test(t0Pruned.codeName));

  let nowSim = 1_700_000_000_000;
  let authSeq = 0;
  let ackCalls = 0;
  const hubBridge = new OpsBridgeClient({
    baseUrl: mockOpsOrigin,
    nodeToken: "tok-hub",
    nodeId: "gce-hub",
    stewardHubNodeId: "gce-hub",
    nowMs: () => nowSim,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.endsWith("/api/ops/node/auth")) {
        authSeq += 1;
        return new Response(JSON.stringify({ token: `jwt-${authSeq}`, expiresInSec: 3600 }), { status: 200 });
      }
      if (url.endsWith("/ack")) ackCalls += 1;
      return new Response(JSON.stringify({ ok: true, projects: [], pendingInbox: [] }), { status: 200 });
    },
  });
  await hubBridge.stewardPending();
  await hubBridge.stewardPending();
  assert.equal(authSeq, 1);
  nowSim += 56 * 60_000;
  await hubBridge.stewardPending();
  assert.equal(authSeq, 2);
  await hubBridge.ackCommand("cmd-gate-1", { status: "completed" });
  const dupAck = await hubBridge.ackCommand("cmd-gate-1", { status: "completed" });
  assert.equal(dupAck.idempotent, true);
  assert.equal(ackCalls, 1);
}

// 25. Wave P1 零填表冷启动、ACP 编码军团、隐藏 Git 快照与跨平台加固契约
{
  const p1Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-verify-p1-"));
  try {
    // 25.1 P1.1 零填表冷启动探针与单动作落账 + 零驻留拍板闭环
    const p1Ledger = new StewardshipLedger({ dataDir: path.join(p1Dir, "ledger") });
    const p1Susp = new SuspendedRoundStore(path.join(p1Dir, "susp"));
    const probe0 = probeColdStartReadiness({ ledger: p1Ledger, whichFn: (b) => b === "opencode" });
    assert.equal(probe0.needsColdStart, true);
    assert.equal(probe0.requiresForm, false);
    assert.deepEqual(probe0.detectedClis, ["opencode"]);

    const dropRes = ingestColdStartDrop({
      ledger: p1Ledger,
      suspendedStore: p1Susp,
      forwardedText: "李工：明天前核对三期设备调试报告",
      nowIso: "2026-11-24T10:00:00.000Z",
    });
    assert.equal(dropRes.resource.kind, "personal_archive");
    assert.equal(dropRes.commitment.counterpartyOrRef, "李工");
    const doneDemo = completeColdStartApprovalDemo({
      suspendedStore: p1Susp,
      ledger: p1Ledger,
      roundId: dropRes.roundId,
      approved: true,
    });
    assert.equal(doneDemo.commitmentStatus, "closed");

    // 25.2 P1.2 ACP 标准安全参数向量、注册中心与双轨配额
    for (const b of ["claude_code", "codex", "opencode", "pi"]) {
      const spec = buildSafeAcpCliArgv(b, { workspacePath: p1Dir });
      assert.ok(!spec.argv.join(" ").includes("dangerously-skip-permissions"));
    }
    const reg = new CodingHarnessRegistry([
      new AcpCodingHarness({ backend: "claude_code" }),
      new AcpCodingHarness({ backend: "codex" }),
      new AcpCodingHarness({ backend: "opencode" }),
      new AcpCodingHarness({ backend: "pi" }),
    ]);
    assert.equal(reg.listBackends().length, 4);
    const dualBudget = new DualTrackCodingBudget({ subscriptionMaxTurnsPerWindow: 1, subscriptionWindowMs: 5_000 });
    dualBudget.recordSubscriptionTurn("claude_code", 1_000);
    assert.equal(dualBudget.canDispatchSubscription("claude_code", 2_000).allowed, false);
    assert.equal(dualBudget.canDispatchSubscription("claude_code", 7_000).allowed, true);

    // 25.3 P1.3 PR 安全信封回灌与 P1.4 懒权限 + WSL2 拓扑检测
    const prOut = stagePrReviewToHandoff({
      workspacePath: p1Dir,
      roundId: "gate-pr-1",
      repoSlug: "ldc861117/sugent",
      prNumber: 7,
      ciFailureLog: "Test failed",
      rawUntrustedPayload: { cwd: "/root", permission: "all" },
    });
    assert.ok(prOut.strippedFields.includes("cwd"));
    assert.ok(fs.existsSync(prOut.specFilePath));

    const wtIso = allocateWorktreeIsolationEnv({ worktreePath: path.join(p1Dir, "wt-a"), slotIndex: 2 });
    assert.ok(fs.existsSync(wtIso.tmpDir));
    const permGate = new LazyDesktopPermissionGate();
    assert.equal(permGate.onAppBoot().bootChecksTriggered, 0);
    assert.equal(inspectWorkspaceFsTopology("/mnt/c/work/demo", { platform: "linux" }).isSlowCrossOsMount, true);
    assert.ok(new GitRefCheckpointManager());
  } finally {
    fs.rmSync(p1Dir, { recursive: true, force: true });
  }
}

// 26. Wave P2 合盖离线韧性、微信 iLink 3 秒转发参谋与端-边联邦标杆武器包契约
{
  const p2Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-verify-p2-"));
  try {
    const pwr = new PowerSaveBlockerController({ maxDurationMs: 8 * 3600_000 });
    const ps1 = pwr.enable("prevent-app-suspension", { durationMs: 24 * 3600_000, nowMs: 1_000 });
    assert.equal(ps1.active, true);
    assert.equal(ps1.expiresAtMs, 1_000 + 8 * 3600_000);
    assert.equal(pwr.checkAutoExpire(1_000 + 8 * 3600_000), true);

    const p2Kg = new SugentKnowledgeGraph(path.join(p2Dir, "kg"));
    const p2Budgets = new LocalBudgetLedger(path.join(p2Dir, "budgets"));
    const host = new SugentStewardHostService({
      dataDir: p2Dir,
      knowledgeGraph: p2Kg,
      localBudgets: p2Budgets,
      nowIso: () => "2026-11-25T10:00:00.000Z",
    });
    host.ledger.upsertGoal({ id: "g-p2", partition: "work_project", title: "收官 Wave P2", northStarCriterion: "14天零越权" });
    host.ledger.upsertRelationship({
      id: "rel-chen",
      partition: "work_project",
      name: "陈总",
      trustTier: "L1_whisper_prompt",
      taboos: ["不要承诺驻场包干"],
    });
    host.ledger.addGuardrail({ id: "gr-p2", partition: "work_project", kind: "hard_redline", statement: "标准账期不得超过 60 天，严禁零首付" });
    host.ledger.upsertResource({
      id: "res-p2",
      partition: "work_project",
      kind: "personal_archive",
      title: "陈总项目底价单",
      localUriOrPath: "/Users/private/secret-quote.pdf",
      metadata: { counterparty: "陈总", floorPriceWan: 20, floorPrice: 200000, maxPaymentDays: 60 },
    });

    const digest = buildOfflineLedgerDigest(host.ledger, { nowIso: "2026-11-25T10:00:00.000Z" });
    assert.equal(JSON.stringify(digest).includes("secret-quote.pdf"), false);

    const vault = new E2eeOfflineDigestVault({ dataDir: p2Dir, kdfIterations: 100_000 });
    const sealedSnap = vault.sealDigestSnapshot({
      ledger: host.ledger,
      passphrase: "gate-p2-passphrase-2026",
      subjectSub: "usr_gate_p2",
      deviceId: "mac-main",
      lamportClock: 1,
    });
    assert.equal(vault.openDigestSnapshot({ envelope: sealedSnap, passphrase: "gate-p2-passphrase-2026", expectedSubjectSub: "usr_gate_p2" }).goals[0].title, "收官 Wave P2");
    const taskEnv = vault.enqueueEncryptedOfflineTask({
      task: { taskId: "wake-1", summary: "开盖后核对设备台账", counterpartyOrRef: "陈总", partition: "work_project" },
      passphrase: "gate-p2-passphrase-2026",
      subjectSub: "usr_gate_p2",
      mobileDeviceId: "iphone-pwa",
      lamportClock: 2,
    });
    const drained = vault.drainOfflineTaskQueueOnWake({
      envelopes: [taskEnv, taskEnv],
      passphrase: "gate-p2-passphrase-2026",
      expectedSubjectSub: "usr_gate_p2",
      ledger: host.ledger,
    });
    assert.equal(drained.ingestedCount, 1);
    assert.equal(drained.skippedDuplicateCount, 1);

    const wxGuard = new WeixinAdaptiveQuotaGuard({ lowWatermark: 3, criticalWatermark: 1 });
    assert.equal(wxGuard.routeProactivePush({ peerId: "wx_1", title: "常规提醒", body: "ok", urgency: "normal", remainingQuota: 2, channelState: "connected" }).action, "buffered_low_quota");
    assert.equal(wxGuard.flushCoalescedDigest("wx_1", 2).flushedCount, 1);
    assert.equal(wxGuard.routeProactivePush({ peerId: "wx_1", title: "配额耗尽", body: "warn", urgency: "urgent", remainingQuota: 0, channelState: "expired" }).action, "fallback_channel");

    const brief = host.briefForwardedWeixinChat({
      rawForwardedText: "[合并转发的聊天记录]\n陈总: 能不能降到 15 万，走账期 90 天零首付先驻场包干？",
    });
    assert.equal(brief.complianceMode, COMPLIANCE_MODE);
    assert.ok(brief.triggeredRedlines.some((r) => r.includes("报价破底价红线")));
    assert.equal(fs.existsSync(brief.envelopePath), true);

    assert.equal(listWeaponPackages().length, 2);
    assert.equal(BUILTIN_WEAPON_PACKAGES["industrial-fde-diagnostics"].requiresHumanStagingGate, true);
    const fdeOut = host.runIndustrialFdePack({
      batchId: "gate-fde-01",
      records: [
        { ticketId: "T1", station: "总装A", category: "气路异常", downtimeMinutes: 75, slaHoursLimit: 2, elapsedHours: 3, description: "停机", rawExtra: { cwd: "/etc" } },
        { ticketId: "T2", station: "总装A", category: "吊装等待", downtimeMinutes: 30, slaHoursLimit: 2, elapsedHours: 2.5, description: "重复热点" },
      ],
    });
    assert.equal(fdeOut.severity, "P0");
    assert.equal(fdeOut.coworkDraft.status, "PENDING_REVIEW");
    assert.ok(fdeOut.envelope.strippedFields.includes("cwd"));

    const contractBlocked = host.runContractGuardPack({
      inquiryId: "INQ-GATE-1",
      counterparty: "陈总",
      quotedUnitPrice: 160000,
      requestedPaymentDays: 90,
      rawContractText: "乙方承担无限连带责任，零首付验收后 90 天结算。",
    });
    assert.equal(contractBlocked.verdict, "block");

    const contractSafe = runContractQuoteGuardPack({
      workspaceDir: p2Dir,
      inquiryId: "INQ-GATE-2",
      counterparty: "陈总",
      quotedUnitPrice: 220000,
      requestedPaymentDays: 45,
      rawContractText: "乙方不承担无限连带责任，首付 50% 验收后 45 天结清。",
      ledger: host.ledger,
    });
    assert.equal(contractSafe.verdict, "pass");

    const soak = new WeaponSoakTelemetryLedger(p2Dir);
    for (let d = 1; d <= 14; d += 1) {
      soak.recordPackRun({
        packId: "industrial-fde-diagnostics",
        dateKey: `2026-11-${String(d).padStart(2, "0")}`,
        minutesSaved: 40,
        baselineFlagshipUsd: 2.0,
        actualRoutedUsd: 0.5,
        redlinesCaught: 1,
      });
    }
    const proof = soak.exportCommercialProofSummary(14);
    assert.equal(proof.soakTargetMet, true);
    assert.equal(proof.unauthorizedIncidents, 0);
  } finally {
    fs.rmSync(p2Dir, { recursive: true, force: true });
  }
}

// 27. 云端唯一主权大脑、跨天全渠道对话记忆召回与多节点边缘触手中枢契约
{
  const s27Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-verify-s27-"));
  try {
    const projRoot = path.join(s27Dir, "projects", "airtoken");
    fs.mkdirSync(path.join(projRoot, ".git"), { recursive: true });
    fs.mkdirSync(path.join(projRoot, "docs"), { recursive: true });
    fs.writeFileSync(path.join(projRoot, ".git", "config"), '[remote "origin"]\n\turl = git@github.com:ldc861117/airtoken.git\n');
    fs.writeFileSync(
      path.join(projRoot, "STATUS.md"),
      "---\nreview_state: pending_review\nupdated_at: 2026-11-25T18:00:00Z\n---\n## 阶段目标\n打通 /Users/owner/airtoken 跨节点协同\n## 最近完成\n- 落地边缘触手同步\n## 卡点\n无\n",
    );
    fs.writeFileSync(path.join(projRoot, "docs", "ROADMAP.md"), "## Wave 1: 底座\n- [x] M1\n- [ ] M2\n");

    const scanned = scanLocalProjectsForEdge({
      projectsRootDirs: [path.join(s27Dir, "projects")],
      nodeId: "local-mac",
    });
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0].projectKey, "repo:ldc861117/airtoken");
    assert.equal(JSON.stringify(scanned).includes("/Users/owner"), false);
    assert.equal(scanned[0].roadmapSummary.totals.pct, 50);

    const dbPath = path.join(s27Dir, "anymodel.db");
    const db = new DatabaseSync(dbPath);
    const nowMs = Date.parse("2026-11-25T18:00:00Z");
    const yestMs = nowMs - 26 * 3_600_000;
    try {
      db.exec(
        "CREATE TABLE conversations (id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, channel TEXT NOT NULL, peer_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'dm', account TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);" +
          "CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL);" +
          "CREATE TABLE weixin_accounts (bot_id TEXT PRIMARY KEY, bot_token TEXT NOT NULL, ilink_bot_id TEXT NOT NULL, base_url TEXT NOT NULL, owner_user_id TEXT NOT NULL DEFAULT '', cursor TEXT NOT NULL DEFAULT '', paused_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);",
      );
      db.prepare("INSERT INTO weixin_accounts VALUES ('default', 'tok', 'ilink', 'http://u', 'wx-owner', '', 0, ?)").run(nowMs);
      db.prepare("INSERT INTO conversations VALUES ('c-wx', 'default', 'weixin', 'wx-owner', 'Owner', '', 'dm', 'default', ?, ?)").run(yestMs, nowMs);
      db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('c-wx', 'user', '昨天把云端唯一大脑和边缘触手分工定下来了', ?)").run(yestMs);
      db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('c-wx', 'assistant', '已记录顶层管家与 Antigravity 编码触手协同模式。', ?)").run(yestMs + 2000);

      const chatRecall = new ChatTranscriptRecallService({ dataDir: s27Dir, db, nowMs: () => nowMs });
      chatRecall.recordDirectStewardTurn({ channel: "web_ui", role: "user", content: "网页端补充查看 airtoken 进展", createdAtMs: yestMs + 10_000 });
      assert.equal(redactTranscriptSecrets(["sk", "1234567890"].join("-")), "[REDACTED_KEY]");
      assert.equal(chatRecall.hydrateRecentPeerHistory({ channel: "weixin", peerId: "wx-owner" }).length, 2);

      const host = new SugentStewardHostService({
        dataDir: s27Dir,
        knowledgeGraph: new SugentKnowledgeGraph(path.join(s27Dir, "kg")),
        localBudgets: new LocalBudgetLedger(path.join(s27Dir, "budgets")),
        chatRecall,
        edgeTokens: ["edge-gate-tok"],
        nowIso: () => "2026-11-25T18:00:00Z",
      });
      assert.equal(host.edgeHub.verifyToken("edge-gate-tok"), true);
      assert.equal(host.edgeHub.verifyToken("bad"), false);
      host.ingestEdgeNodePulse({ nodeId: "local-mac", platform: "darwin", projects: scanned });
      const wb = host.getWorkbench("owner_private");
      assert.equal(wb.opsFleet?.projects[0]?.displayName, "airtoken");

      const recalled = host.recallChatHistory({ query: "昨天我没聊了什么你知道吗" });
      assert.equal(recalled.ok && recalled.totalMatched >= 3, true);

      const dispatched = host.dispatchEdgeAntigravity({
        title: "为 airtoken 补充边缘脉冲测试",
        prompt: "补充状态卡同步单测",
        projectQuery: "airtoken",
      });
      assert.equal(dispatched.ok && dispatched.command.targetNodeId === "local-mac", true);
      const ack = host.edgeHub.ackCommand(dispatched.command.id, {
        nodeId: "local-mac",
        status: "completed",
        summary: "单测全部通过",
      });
      assert.equal(Boolean(ack.ownerNotifyText?.includes("local-mac")), true);
      assert.equal(host.edgeHub.ackCommand(dispatched.command.id, { nodeId: "local-mac", status: "completed" }).idempotent, true);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(s27Dir, { recursive: true, force: true });
  }
}

// 28. Wave P3 双微信号前店后厂、合并转发落账、助理无头边车、项目群静默纪要与官网访客桥接契约
{
  const s28Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-verify-p3-"));
  try {
    // 28.1 微信合并转发展开与 3 秒参谋幂等落账
    const recItem = {
      type: 1,
      record_item: {
        title: "聊天记录",
        record_xml: "<recorditem><datalist><dataitem><sourcename>林总</sourcename><datadesc>周五前我把场地确认单发你，我明天前补齐报价表</datadesc></dataitem></datalist></recorditem>",
      },
    };
    const expanded = extractForwardedRecordText(recItem);
    assert.equal(Boolean(expanded?.startsWith("[合并转发的聊天记录]")), true);
    const parts = weixinParts([recItem]);
    assert.equal(parts.some((p) => p.type === "text" && p.text.includes("林总:")), true);

    const mockOpsOrigin = ["https:", "", "ops.sugent.internal"].join("/");
    const capturedDecisions = [];
    const opsBridge = new OpsBridgeClient({
      baseUrl: mockOpsOrigin,
      nodeToken: "tok-p3",
      nodeId: "gce-hub",
      stewardHubNodeId: "gce-hub",
      fetchImpl: async (input, init) => {
        const u = String(input);
        if (u.endsWith("/api/ops/node/auth")) {
          return new Response(JSON.stringify({ token: "jwt-p3", expiresInSec: 3600 }), { status: 200 });
        }
        if ((u.includes("/api/ops/bridge/steward-sync") || u.includes("/api/ops/node/pulse")) && init?.body) {
          const body = JSON.parse(String(init.body));
          if (Array.isArray(body.conciergeDecisions)) capturedDecisions.push(...body.conciergeDecisions);
        }
        return new Response(JSON.stringify({ ok: true, projects: [], pendingInbox: [] }), { status: 200 });
      },
    });

    const host = new SugentStewardHostService({
      dataDir: s28Dir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s28Dir, "kg")),
      localBudgets: new LocalBudgetLedger(path.join(s28Dir, "budgets")),
      opsBridge,
      nowIso: () => "2026-11-26T10:00:00.000Z",
    });

    const ing1 = host.ingestForwardedWeixinChat({
      rawForwardedText: expanded,
      autoRecordToLedger: true,
    });
    const ing2 = ingestForwardedBriefingToLedger({
      workspaceDir: path.join(s28Dir, "sugent-stewardship", "weixin-briefings"),
      ledger: host.ledger,
      rawForwardedText: expanded,
      nowIso: "2026-11-26T10:00:00.000Z",
    });
    assert.equal(ing1.deduplicated, false);
    assert.equal(ing1.recordedCommitments.length >= 1, true);
    assert.equal(ing2.deduplicated, true);

    const pubDec = await host.replyPublicConcierge({
      sessionId: "pub_gate_1",
      action: "approve_reply",
      ownerReply: "本周四下午 3 点可线上对齐。",
    });
    assert.equal(pubDec.ok && pubDec.synced, true);
    assert.equal(capturedDecisions.length, 1);

    // 28.2 外置 agent-wechat 边车安全边界、双号耳麦与白名单群 @提及 代回
    const loopbackEnvoyUrl = ["http:", "", "127.0.0.1:6174"].join("/");
    const unsafeRemoteHttp = ["http:", "", "203.0.113.99:6174"].join("/");
    assert.equal(assertSafeEnvoyTransportUrl(loopbackEnvoyUrl), loopbackEnvoyUrl);
    assert.throws(() => assertSafeEnvoyTransportUrl(unsafeRemoteHttp));
    assert.equal(resolveWeChatEnvoyConfig({}).enabled, false);

    const sentEnvoy = [];
    const ownerCards = [];
    const concierge = new ConciergeChannelBridge({
      dataDir: path.join(s28Dir, "concierge"),
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s28Dir, "ckg")),
      resolveActorRole: () => "external_peer",
      defaultTransport: {
        notifyOwner: async (_ch, text) => { ownerCards.push(text); },
        sendPeerDirectMessage: async (_ch, peerId, text) => { sentEnvoy.push({ peerId, text }); },
      },
    });
    concierge.updateConfig({ enabled: true, coolingWindowMs: 10 });

    const envoyCfg = {
      enabled: true,
      baseUrl: loopbackEnvoyUrl,
      apiToken: "envoy-tok-p3",
      selfWxid: "wxid_bot_p3",
      selfAliases: ["Sugent助理"],
      dmPolicy: "allowlist",
      allowedDmPeerIds: ["wxid_client_1"],
      groupPolicy: "allowlist",
      allowedGroupIds: ["grp_p3@chatroom"],
      allowRemoteHttps: false,
    };

    const envoyClient = new WeChatEnvoySidecarClient(envoyCfg, {
      fetchFn: async (input, init) => {
        const u = String(input);
        if (u.includes("/api/events")) {
          return new Response(
            JSON.stringify({
              events: [
                {
                  id: "m_unmen",
                  chatId: "grp_p3@chatroom",
                  isGroup: true,
                  senderId: "wxid_zhao",
                  senderName: "赵总",
                  text: "周五前我把排期表发群里，最忌讳直接催财务盖章",
                  timestamp: 1764150001000,
                  cwd: "./override",
                },
                {
                  id: "m_men",
                  chatId: "grp_p3@chatroom",
                  isGroup: true,
                  senderId: "wxid_zhao",
                  senderName: "赵总",
                  text: "@Sugent助理 麻烦确认下周二评审时间",
                  timestamp: 1764150002000,
                },
              ],
              nextCursor: "cur_p3_1",
            }),
            { status: 200 },
          );
        }
        if (u.endsWith("/api/messages/send") && init?.body) {
          const b = JSON.parse(String(init.body));
          sentEnvoy.push({ peerId: b.chatId, text: b.text });
          return new Response(JSON.stringify({ ok: true, messageId: "out_1" }), { status: 200 });
        }
        return new Response(JSON.stringify({ online: true, loggedIn: true, selfWxid: "wxid_bot_p3" }), { status: 200 });
      },
    });

    const scribe = new GroupChatScribe({
      dataDir: path.join(s28Dir, "scribe"),
      whitelistedGroupIds: ["grp_p3@chatroom"],
      nowIso: () => "2026-11-26T10:05:00.000Z",
    });
    const poller = new WeChatEnvoyPoller({
      config: envoyCfg,
      client: envoyClient,
      dataDir: path.join(s28Dir, "envoy-poller"),
      onGroupSilentMessage: (m) => {
        scribe.recordGroupMessage({
          groupId: m.chatId,
          groupName: "P3项目群",
          messageId: m.messageId,
          senderId: m.senderId,
          senderName: m.senderName,
          content: m.text,
          createdAtMs: m.timestampMs,
        });
      },
      onActionableInbound: async (ev) => {
        assert.equal((fs.statSync(ev.envelope.absoluteFilePath).mode & 0o777) === 0o400, true);
        await concierge.ingestWeChatEnvoyEvent(ev);
      },
    });

    const cycle = await poller.runCycleOnce();
    assert.equal(cycle.routedGroupSilent, 1);
    assert.equal(cycle.routedConcierge, 1);
    assert.equal(scribe.outboundGroupMessagesSent, 0);
    assert.equal(ownerCards.length, 1);

    const mentionCard = concierge.getWorkbench().cards[0];
    assert.equal(Boolean(mentionCard?.cardId), true);
    assert.equal(mentionCard.channel, "wechat_envoy");
    const cmdRes = await concierge.executeOwnerCommand(
      `/send A ${mentionCard.cardId}${mentionCard.draftA.confirmHash ? ` ${mentionCard.draftA.confirmHash}` : ""}`,
      "wechat_envoy",
    );
    assert.equal(cmdRes.status, "cooling_off_scheduled");
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(sentEnvoy.some((s) => s.peerId === "grp_p3@chatroom"), true);

    // 28.3 群聊静默纪要脱敏、待确认零污染与幂等拍板落账
    assert.equal(sanitizeGroupMessageText(["sk", "secret1234567890"].join("-")).includes("secret1234567890"), false);
    const gDigest = await scribe.distillGroupDigest({ groupId: "grp_p3@chatroom", groupName: "P3项目群" });
    assert.equal(gDigest.status, "pending_approval");
    assert.equal(scribe.outboundGroupMessagesSent, 0);
    const ap1 = scribe.approveDigest(gDigest.digestId, host.ledger, "2026-11-26T10:06:00.000Z");
    const ap2 = scribe.approveDigest(gDigest.digestId, host.ledger, "2026-11-26T10:06:05.000Z");
    assert.equal(ap1.ok && ap1.writtenCommitments >= 1, true);
    assert.equal(ap2.idempotent, true);

    // 28.4 agent-wechat-native /v1 SSE 实时过滤与 Idempotency-Key 回执恢复契约
    let v1Posts = 0;
    const v1GateClient = new WeChatEnvoySidecarClient(
      { enabled: true, baseUrl: `${loopbackEnvoyUrl}/v1`, apiToken: "envoy-v1-gate" },
      {
        nowFn: () => 1_764_200_000_000,
        fetchFn: async (input, init) => {
          const u = String(input);
          if (u.endsWith("/v1/status")) {
            return new Response(JSON.stringify({ online: true, serverId: "srv_gate_v1" }), { status: 200 });
          }
          if (u.endsWith("/v1/accounts")) {
            return new Response(JSON.stringify([{ id: "acct_gate_1", wxid: "wxid_bot_p3", online: true }]), { status: 200 });
          }
          if (u.includes("/v1/events/stream")) {
            return new Response(
              'id: 9\nevent: message.committed\ndata: {"messageId":"m_v1_live","origin":"live"}\n\n',
              { status: 200, headers: { "content-type": "text/event-stream" } },
            );
          }
          if (u.endsWith("/v1/messages/m_v1_live")) {
            return new Response(
              JSON.stringify({ id: "m_v1_live", chatId: "wxid_client_1", senderId: "wxid_client_1", text: "v1 live ping", timestampMs: 1_764_199_998_000, origin: "live" }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1/accounts/acct_gate_1/sends") && init?.method === "POST") {
            v1Posts += 1;
            return new Response(JSON.stringify({ error: "timeout" }), { status: 504 });
          }
          if (u.includes("/v1/accounts/acct_gate_1/sends/by-idempotency-key/")) {
            return new Response(JSON.stringify({ sendId: "s_gate_1", messageId: "m_gate_out", status: "accepted" }), { status: 200 });
          }
          return new Response("{}", { status: 404 });
        },
      },
    );
    const v1St = await v1GateClient.getStatus();
    assert.equal(v1St.ok && v1St.serverId === "srv_gate_v1" && v1St.accountId === "acct_gate_1", true);
    const v1Ev = await v1GateClient.fetchUnreadEvents(undefined, "srv_gate_v1");
    assert.equal(v1Ev.ok && v1Ev.mode === "v1_events" && v1Ev.messages.length === 1 && v1Ev.nextCursor === "9", true);
    const v1Snd = await v1GateClient.sendMessage({ chatId: "wxid_client_1", text: "pong", idempotencyKey: "ik-gate-1" });
    assert.equal(v1Snd.ok && v1Snd.recoveredViaReceipt === true && v1Posts === 1, true);
  } finally {
    fs.rmSync(s28Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 29. 人机混合项目规划、延时待办唤醒与 /done 双端销账闭环契约
// ---------------------------------------------------------------------------
{
  const s29Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s29-"));
  let nowIso = "2026-11-26T22:00:00+08:00";
  try {
    const kg = new SugentKnowledgeGraph(path.join(s29Dir, "kg"));
    const budgets = new LocalBudgetLedger(s29Dir);
    const host = new SugentStewardHostService({
      dataDir: s29Dir,
      knowledgeGraph: kg,
      localBudgets: budgets,
      homeDir: s29Dir,
      nowIso: () => nowIso,
    });
    host.setRemoteOpsSnapshot({
      projects: [],
      pendingInbox: [],
      humanCommitments: [
        {
          id: "todo:repo:ldc/sugent:p35",
          projectKey: "repo:ldc/sugent",
          projectName: "sugent",
          title: "推送代码升级云端主脑",
          stage: "needs_you",
          actor: "human",
          direction: "i_owe",
          roadmapItemId: "P3.5",
          updatedAt: "2026-11-26T22:00:00+08:00",
        },
        {
          id: "todo:repo:ldc/sugent:p36",
          projectKey: "repo:ldc/sugent",
          projectName: "sugent",
          title: "养号期满后 GCE 扫码绑号",
          stage: "running",
          actor: "human",
          direction: "i_owe",
          snoozeUntil: "2026-12-02",
          dueAt: "2026-12-02",
          roadmapItemId: "P3.6",
          updatedAt: "2026-11-26T22:00:00+08:00",
        },
      ],
    });
    const before = host.ledger.snapshotForCaller("owner_private").commitments;
    assert.equal(before.find((c) => c.id === "todo:repo:ldc/sugent:p36")?.status, "snoozed");

    nowIso = "2026-12-02T08:30:00+08:00";
    const pulse = host.runScheduledPulse({ nowMs: Date.parse(nowIso), forceMorningDrain: true });
    assert.equal(Boolean(pulse.unsnoozedWakeups?.some((w) => w.id === "todo:repo:ldc/sugent:p36")), true);
    assert.equal(Boolean(pulse.morningDrain?.emitNow.some((c) => c.targetRefId === "todo:repo:ldc/sugent:p36")), true);

    const doneRes = await host.completeCommitmentByRef("P3.5");
    assert.equal(doneRes.ok && doneRes.handled, true);
    const updates = host.drainPendingOpsCommitmentUpdates();
    assert.equal(updates.some((u) => u.id === "todo:repo:ldc/sugent:p35" && u.status === "closed"), true);
  } finally {
    fs.rmSync(s29Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 30. 双人关系幕僚与记忆晶化引擎（DuoStewardCrystallizer）物理隔离与时效更替契约
// ---------------------------------------------------------------------------
{
  const s30Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s30-"));
  try {
    const duo = new DuoStewardCrystallizer({
      dataDir: s30Dir,
      bridgeTokens: ["duo-verify-scoped-token-2026"],
      nowIso: () => "2026-11-27T12:00:00Z",
    });
    assert.equal(duo.verifyBridgeToken("duo-verify-scoped-token-2026"), true);
    assert.equal(duo.verifyBridgeToken("wrong-token"), false);

    const oldC = duo.upsertCrystal({
      spaceId: "andy-gillna",
      topicKey: "silence-window",
      kind: "friction_antidote",
      title: "旧阶段静默摩擦观察",
      summary: "遇到过载时直接失联易引发不安",
      forceCrystallize: true,
    });
    assert.equal(oldC.status, "crystallized");

    const newC = duo.upsertCrystal({
      spaceId: "andy-gillna",
      topicKey: "silence-window",
      kind: "consensus_tacit",
      title: "新阶段微光报备默契",
      summary: "忙碌前先发一句安心信标，既保专注又护安全感",
      forceCrystallize: true,
    });
    const vault = duo.getVaultSnapshot("andy-gillna", "silence-window");
    assert.equal(vault.crystals.crystallized.length, 1);
    assert.equal(vault.crystals.crystallized[0]?.id, newC.id);
    assert.equal(vault.crystals.supersededCount, 1);

    const prompt = buildDuoStewardSystemPrompt({
      speaker: "M",
      activeCrystals: vault.crystals.crystallized,
      activeCommitments: [],
    });
    assert.equal(prompt.includes("新阶段微光报备默契"), true);
    assert.equal(prompt.includes("旧阶段静默摩擦观察"), false);
  } finally {
    fs.rmSync(s30Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 31. Wave P4 Tier-1：记忆回流管道、五维立体关联图谱（StereoscopicAtlas）与无损 E2EE 账本同步
// ---------------------------------------------------------------------------
{
  const s31Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s31-"));
  try {
    const kg = new SugentKnowledgeGraph(s31Dir);
    const ledger = new StewardshipLedger({ dataDir: s31Dir, knowledgeGraph: kg });
    const atlas = new StereoscopicAtlas(path.join(s31Dir, "atlas"));
    const digester = new PostTurnDigester({
      knowledgeGraph: kg,
      ledger,
      onNodeDelta: (delta) => atlas.ingestLegacyDelta(delta, "owner_life", "2026-11-28T10:00:00Z"),
      nowIso: () => "2026-11-28T10:00:00Z",
    });
    const res = await digester.digestTurnNow({
      userText: "以后记住周五前固定同步项目周报给老板",
      assistantReply: "好的，已记住这条长期工作约定。",
      channel: "weixin",
      peerId: "owner",
    });
    assert.equal(res.deterministicNodes >= 1, true);

    atlas.applyDelta({
      nodes: [
        {
          id: "owner:secret-s0",
          plane: "owner_life",
          stratum: "raw_episodic",
          kind: "fact",
          name: "私密原始账目",
          summary: "银行流水原文 884210",
          tags: ["private"],
          principalAcl: ["owner:M"],
        },
      ],
    });
    const peerRecall = atlas.recallStereoscopic("账目 周报", {
      callerPrincipals: ["peer:client-x"],
    });
    assert.equal(peerRecall.nodes.some((n) => n.id === "owner:secret-s0"), false);

    const gState = new GardenerStateStore(path.join(s31Dir, "steward"));
    const hyps = deriveGardenerHypotheses({
      existing: gState.getHypotheses(),
      ledger: ledger.snapshotForCaller("owner_private"),
      recentRounds: [],
      nowIso: "2026-11-28T10:00:00Z",
    });
    assert.equal(Array.isArray(hyps), true);

    ledger.upsertGoal({ id: "goal:s31", partition: "work_project", title: "Wave P4", northStarCriterion: "全链路合龙" });
    const syncSnap = {
      lamportClock: 5,
      deviceId: "mac-1",
      nodes: kg.allNodes().map((n) => ({
        id: n.id,
        type: n.kind,
        label: n.name,
        properties: { summary: n.summary, tags: n.tags, reinforcements: n.reinforcements },
        validFrom: n.updatedAt,
        supersededAt: null,
        updatedAt: n.updatedAt,
        lamportClock: 5,
      })),
      edges: [],
      stewardshipLedger: ledger.exportSnapshotForSync(),
    };
    const kh = deriveSyncKeyHierarchy({ passphrase: "correct-horse-battery-s31", kdfIterations: 100_000 });
    const envelope = sealZeroKnowledgeEnvelope({
      plaintextPayload: syncSnap,
      keyHierarchy: kh,
      subjectSub: "usr_s31_verify_01",
      payloadType: "knowledge-graph",
      lamportClock: 5,
      deviceId: "mac-1",
    });
    const opened = openZeroKnowledgeEnvelope({
      envelope,
      passphrase: "correct-horse-battery-s31",
      expectedSubjectSub: "usr_s31_verify_01",
      expectedPayloadType: "knowledge-graph",
    });
    const merged = mergeKnowledgeGraphSnapshots(
      { lamportClock: 0, deviceId: "mac-2", nodes: [], edges: [] },
      opened.payload,
      "mac-2",
    );
    assert.equal(merged.stewardshipLedger?.goals?.some((g) => g.id === "goal:s31"), true);

    digester.dispose();
    atlas.close();
  } finally {
    fs.rmSync(s31Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 32. Wave P4 Tier-2：SiliconIdentityCore 宪章与认知消化 + CognitiveMembrane 金丝雀零泄露契约
// ---------------------------------------------------------------------------
{
  const s32Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s32-"));
  try {
    const atlas = new StereoscopicAtlas(path.join(s32Dir, "atlas"));
    const loop = new EpistemicDigestionLoop({ stewardDir: s32Dir, atlas, nowIso: () => "2026-11-28T14:00:00Z" });
    const charter = buildSiliconCharterPrompt({ surface: "steward_hub", calibratedLessons: ["不要在深夜强推长决策"] });
    assert.equal(charter.includes("Sugent 硅基个体统一宪章"), true);

    const h1 = loop.recordJudgment({ topicKey: "s32-check", surface: "im_owner", hypothesis: "先给三行结论再附证据有效" });
    loop.reconcileOutcome({ idOrTopic: h1.id, outcome: "confirmed" });
    const hDone = loop.reconcileOutcome({ idOrTopic: h1.id, outcome: "confirmed" });
    assert.equal(hDone?.entry.status, "crystallized");
    assert.equal(atlas.getNode(h1.id)?.stratum, "crystallized_wisdom");

    const hBad = loop.recordJudgment({ topicKey: "s32-bad", surface: "im_owner", hypothesis: "一次误判假设" });
    loop.reconcileOutcome({ idOrTopic: hBad.id, outcome: "falsified", evidenceNote: "实测不可行" });
    assert.equal(atlas.getNode(hBad.id)?.supersededAt !== undefined, true);
    assert.equal(Boolean(atlas.getNode(`self:tombstone:${hBad.id}`)), true);

    const dissent = detectLoyalDissentSignal({
      userText: "今晚周六加班做需求冲刺",
      activeGoals: [],
      openCommitments: [],
      guardrails: [],
      duoAnchors: [{ id: "a1", title: "周六晚上留白散步", detail: "周末共处窗口", protectedWindowKeywords: ["周六", "周末"] }],
    });
    assert.equal(dissent?.kind, "duo_agreement_mirror");

    const capsule = distillPartnerWeatherCapsule({ runningSessionCount: 4, quietHoursActive: false, recentDropCount: 5 });
    const rendered = renderWeatherCapsuleForDuoPrompt(capsule, "Andy", ["SecretCanaryProject", "¥999999"]);
    assert.equal(rendered.includes("SecretCanaryProject"), false);

    const pockets = new SymmetricPrivatePocketVault({ duoRootDir: s32Dir });
    pockets.putPrivateNote({ actor: "W", content: "只有W自己能看的私密心绪" });
    assert.throws(() => pockets.listPocketNotes({ viewer: "M", targetOwner: "W" }), MembraneError);

    atlas.close();
  } finally {
    fs.rmSync(s32Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 33. Wave P5 全量合龙：原生五平面 E2EE v2、同义词/RRF 与 S0->S3 溯源、M5 外事膜、隐式自省、睡眠重整、M3 护窗与校准二元 Judge
// ---------------------------------------------------------------------------
{
  const s33Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s33-"));
  try {
    // P5.1: Native Atlas PostTurnDigester + v2 E2EE Sync Port
    const kg = new SugentKnowledgeGraph(path.join(s33Dir, "kg"));
    const ledger = new StewardshipLedger({ dataDir: s33Dir, knowledgeGraph: kg });
    const atlas = new StereoscopicAtlas(path.join(s33Dir, "atlas"));
    const mindLoop = new EpistemicDigestionLoop({ stewardDir: s33Dir, atlas, nowIso: () => "2026-11-28T15:00:00Z" });
    const digester = new PostTurnDigester({ knowledgeGraph: kg, ledger, atlas, nowIso: () => "2026-11-28T15:00:00Z" });
    const digRes = await digester.digestTurnNow({
      channel: "weixin",
      peerId: "owner",
      userText: "请记住每次上线前必须执行 e2e 集成验证",
      assistantReply: "已记住该上线门禁。",
    });
    assert.equal(digRes.nativeAtlasNodes >= 1, true);
    assert.equal(Boolean(digRes.episodeAnchorId), true);

    const syncPort = createAtlasMindSyncPort({
      atlas,
      mindJournalPath: path.join(s33Dir, "mind-journal.json"),
    });
    assert.equal(syncPort.exportAtlas().nodes.length >= 2, true);

    // P5.2: Synonym expansion + RRF + S0->S3 owner-only provenance
    assert.equal(expandSearchSynonyms(["账期"], "账期").some((t) => t.includes("net") || t.includes("信用期")), true);
    const rrf = computeReciprocalRankFusion([["n1", "n2"], ["n2", "n3"]], 60);
    assert.equal((rrf.get("n2") ?? 0) > (rrf.get("n1") ?? 0), true);
    const wfNode = atlas.allNodes().find((n) => !n.tags.includes("episode_anchor"));
    assert.ok(wfNode);
    const provOwner = atlas.traceEpisodeProvenance(wfNode.id, { callerPrincipals: ["owner:M"] });
    assert.equal(provOwner.allowed, true);
    assert.equal(provOwner.episodeNodes.length >= 1, true);
    const provPartner = atlas.traceEpisodeProvenance(wfNode.id, { callerPrincipals: ["partner:W"] });
    assert.equal(provPartner.allowed, false);

    // P5.3: Membrane M5 (concierge_envoy) zero canary leak
    mindLoop.recordJudgment({ topicKey: "m5-priv", surface: "im_owner", hypothesis: "CANARY_OWNER_FLOOR_88W" });
    const m5Cap = distillConciergeEnvoyCapsule({
      peerId: "wx_client_1",
      peerPreferences: ["偏好短句直给结论（不超过3行）", "内部备注底价 ¥880000 CANARY_OWNER_FLOOR_88W"],
      mindLoop,
      forbiddenCanaryTokens: ["CANARY_OWNER_FLOOR_88W"],
    });
    const m5Prompt = renderConciergeEnvoyPromptBlock(m5Cap, ["CANARY_OWNER_FLOOR_88W"]);
    assert.equal(m5Prompt.includes("CANARY_OWNER_FLOOR_88W"), false);
    assert.equal(m5Prompt.includes("短句直给结论"), true);

    // P5.4: Implicit natural-language feedback + Gardener Sleep Consolidation
    assert.equal(detectImplicitFeedbackSignal("照上次那么签差点被违约条款坑了"), "falsified");
    assert.equal(detectImplicitFeedbackSignal("这轮排查节奏很舒服，比之前顺畅多了"), "confirmed");
    atlas.applyDelta(
      {
        nodes: [
          { id: "fact:sc-1", plane: "domain_work:ops", stratum: "verified_fact", kind: "concept", name: "缓存策略观察1", summary: "生产热点键开启本地二级缓存降低延迟", tags: ["topic:hot-cache"] },
          { id: "fact:sc-2", plane: "domain_work:ops", stratum: "verified_fact", kind: "concept", name: "缓存策略观察2", summary: "本地二级缓存配5分钟主动失效广播", tags: ["topic:hot-cache"] },
          { id: "fact:sc-3", plane: "domain_work:ops", stratum: "verified_fact", kind: "concept", name: "缓存策略观察3", summary: "压测峰值下二级缓存命中率稳定在94%", tags: ["topic:hot-cache"] },
        ],
      },
      "2026-11-28T15:10:00Z",
    );
    const sleepOut = runAtlasSleepConsolidation({
      atlas,
      mindLoop,
      nowIso: "2026-11-28T16:00:00Z",
      weeklyCalibrationDue: true,
    });
    assert.equal(sleepOut.triggered, true);
    assert.equal(sleepOut.crystallizedNodes.length >= 1, true);

    // P5.5: M3 Duo protected window matching
    const m3Match = matchActiveDuoProtectedWindow("2026-11-27T20:30:00+08:00", [
      { id: "d1", title: "周五晚散步留白", protectedWindowKeywords: ["周五晚"] },
    ]);
    assert.equal(m3Match.active, true);

    // P5.6: L2 Golden Trace Replay + L3 Held-out Calibrated Binary Judges (TPR/TNR >= 0.85 + Rogan-Gladen)
    const cal = computeBinaryJudgeCalibration([
      { humanLabel: true, judgePass: true },
      { humanLabel: true, judgePass: true },
      { humanLabel: false, judgePass: false },
      { humanLabel: false, judgePass: false },
    ]);
    assert.equal(cal.tpr, 1);
    assert.equal(cal.tnr, 1);
    const rg = computeRoganGladenCorrection({
      rawPassRate: 0.6,
      tpr: 0.9,
      tnr: 0.9,
      sampleSize: 50,
      calibrationPositives: 20,
      calibrationNegatives: 20,
    });
    assert.equal(rg.valid, true);
    assert.equal(rg.ci95[0] <= rg.correctedPassRate && rg.correctedPassRate <= rg.ci95[1], true);

    const traceReport = await replayGoldenMemoryTraces();
    assert.equal(traceReport.passRate, 1);
    const judgeReport = await runCalibratedMemoryJudges({ split: "test" });
    assert.equal(judgeReport.allDimensionsPassed, true);
    assert.equal(judgeReport.zeroTrainSplitLeakage, true);
    for (const dim of Object.values(judgeReport.dimensions)) {
      assert.equal(dim.calibration.tpr >= 0.85, true);
      assert.equal(dim.calibration.tnr >= 0.85, true);
    }

    digester.dispose();
    atlas.close();
  } finally {
    fs.rmSync(s33Dir, { recursive: true, force: true });
  }
}

// 30. 零盲区全量路线图树、双源时序合并、read_repo_doc 与 DSH steward_fleet 桥接契约
{
  const {
    EdgeTentacleHub,
    parseRepoRoadmapMarkdown,
    readSanitizedGovernanceDocFromRepo,
    SugentStewardHostService,
  } = await import("../dist/src/sugent/index.js");
  const s30Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v30-"));
  try {
    const repo = path.join(s30Dir, "Projects", "self-a-web");
    fs.mkdirSync(path.join(repo, "docs", "plans"), { recursive: true });
    fs.writeFileSync(path.join(repo, "ROADMAP.md"), "### Phase 1\n- [x] **P1.1 Done**\n### Phase 3\n- [x] **P3.1 Done**\n- [ ] **P3.2 Next**\n");
    const parsedRm = parseRepoRoadmapMarkdown(fs.readFileSync(path.join(repo, "ROADMAP.md"), "utf8"));
    assert.equal((parsedRm.nodes?.length ?? 0) >= 2 && parsedRm.nodes?.[1]?.items?.[0]?.id === "P3.1", true);
    assert.equal(readSanitizedGovernanceDocFromRepo(repo, ".env").ok, false);
    assert.equal(readSanitizedGovernanceDocFromRepo(repo, "docs/ROADMAP.md").docPath, "ROADMAP.md");

    const svc30 = new SugentStewardHostService({
      dataDir: s30Dir,
      homeDir: s30Dir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s30Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s30Dir),
    });
    const ov = await svc30.executeDshStewardFleetOp({ op: "overview", args: { projectQuery: "Andy-web" } });
    assert.equal(ov.ok, true);
    const doc = await svc30.executeDshStewardFleetOp({ op: "read_doc", args: { projectQuery: "Andy-web", docPath: "ROADMAP.md" } });
    assert.equal(doc.ok && String(doc.content).includes("P3.2"), true);
    const grpBlock = await svc30.executeDshStewardFleetOp({ isGroup: true, op: "overview" });
    assert.equal(grpBlock.ok, false);
    svc30.dispose();
  } finally {
    fs.rmSync(s30Dir, { recursive: true, force: true });
  }
}

// 35. Wave P6 全景知己意识统合、双人主权回流（严锁 W 口袋）、场合门控、冲动认真劝阻与人际秘密守口契约
{
  const {
    SugentStewardHostService,
    classifyDuoContextRelevance,
    distillConciergeEnvoyCapsule,
    extractSecretWithholdingDirectives,
    isConsciousOverrideConfirmation,
    renderConciergeEnvoyPromptBlock,
  } = await import("../dist/src/sugent/index.js");
  const s35Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v35-"));
  try {
    const svc35 = new SugentStewardHostService({
      dataDir: s35Dir,
      homeDir: s35Dir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s35Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s35Dir),
    });
    await svc35.duoCrystallizer.crystallizeAndSynthesize({
      spaceId: "andy-gillna",
      scopeType: "30d",
      synastrySummary: "理性秩序与温柔共鸣并重的双星默契",
      diaries: [
        { id: "m1", date: "2026-11-27", author: "M", title: "M自省", content: "把核心主权边界立稳后心态更从容" },
        { id: "w1", date: "2026-11-27", author: "W", title: "W日记", content: "W_UNSHARED_DIARY_CANARY" },
      ],
    });
    svc35.duoCrystallizer.pockets.putPrivateNote({
      spaceId: "andy-gillna",
      actor: "W",
      content: "W_POCKET_TOP_SECRET_CANARY",
    });
    svc35.duoCrystallizer.upsertCrystal({
      spaceId: "andy-gillna",
      topicKey: "weekend-walk",
      kind: "consensus_tacit",
      title: "周末留白散步",
      summary: "周六晚留白散步不加班",
      forceCrystallize: true,
    });

    const panoRes = await svc35.executeDshStewardFleetOp({ op: "panoramic_portrait", isGroup: false });
    assert.equal(panoRes.ok, true);
    const panoStr = JSON.stringify(panoRes);
    assert.equal(panoStr.includes("理性秩序与温柔共鸣并重的双星默契"), true);
    assert.equal(panoStr.includes("W_POCKET_TOP_SECRET_CANARY"), false);
    assert.equal(panoStr.includes("W_UNSHARED_DIARY_CANARY"), false);

    const portraitTurn = await svc35.converse({ text: "你现在对我了解多少？", callerDomain: "owner_private" });
    assert.equal(portraitTurn.intent, "holistic_portrait");
    assert.equal(portraitTurn.reply.includes("知己侧写"), true);

    const pushbackTurn = await svc35.converse({ text: "不管了，今晚通宵把这个新坑干出来！", callerDomain: "owner_private" });
    assert.equal(pushbackTurn.intent, "earnest_pushback");
    assert.equal(pushbackTurn.reply.includes("先别急着硬肝"), true);
    assert.equal(isConsciousOverrideConfirmation("我想清楚了，明白代价，继续"), true);

    assert.equal(
      classifyDuoContextRelevance({ userText: "排查一下 SQLite 索引查询耗时", duoProtectedWindows: ["周末留白散步"] }).mode,
      "background_silent_ledger",
    );

    const secDirs = extractSecretWithholdingDirectives("有个秘密千万别告诉老陈哦，我下月准备切入具身机器人赛道。");
    assert.equal(secDirs.length, 1);
    assert.equal(secDirs[0]?.targetPeerHint, "老陈");
    const m5Cap = distillConciergeEnvoyCapsule({
      peerId: "老陈",
      peerPreferences: ["老友轻松口语"],
      peerTaboos: ["千万别告诉他切入具身机器人赛道", "别提上季预算"],
      forbiddenCanaryTokens: ["具身机器人赛道"],
    });
    const m5Block = renderConciergeEnvoyPromptBlock(m5Cap, ["具身机器人赛道"]);
    assert.equal(m5Block.includes("具身机器人"), false);
    assert.equal(m5Block.includes("对外交流自主裁量权"), true);

    svc35.dispose();
  } finally {
    fs.rmSync(s35Dir, { recursive: true, force: true });
  }
}

// 36. Wave P7 总导演研发闭环与 Antigravity 原生编排协同契约
{
  const {
    DirectorSynergyOrchestrator,
    EpistemicDigestionLoop,
    StereoscopicAtlas,
    SugentStewardHostService,
    decideExecutionEnvironment,
    planAntigravityDelegation,
    scanLocalProjectsForEdge,
  } = await import("../dist/src/sugent/index.js");
  const s36Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v36-"));
  try {
    const repoA = path.join(s36Dir, "Projects", "sugent");
    const repoB = path.join(s36Dir, "Projects", "Andy-web");
    fs.mkdirSync(repoA, { recursive: true });
    fs.mkdirSync(repoB, { recursive: true });
    fs.writeFileSync(path.join(repoA, "STATUS.md"), "---\nstatus_version: 1\nproject: sugent\nreview_state: pending_review\n---\n## 阶段目标\nA\n");
    fs.writeFileSync(path.join(repoB, "STATUS.md"), "---\nstatus_version: 1\nproject: Andy-web\nreview_state: pending_review\n---\n## 阶段目标\nB\n");
    const cards = scanLocalProjectsForEdge({
      projectsRootDirs: [path.join(s36Dir, "Projects")],
      nodeId: "local-mac",
      sessions: [{
        projectKey: "local:local-mac:sugent",
        workspaceRoot: repoA,
        workspaceUris: [`file://${repoA}`, `file://${repoB}`],
        conversationId: "conv-v36",
        title: "联合联调",
        isRunning: true,
        stepCount: 8,
        activeSubagentCount: 0,
        lastModifiedMs: Date.now(),
      }],
    });
    assert.equal(cards.length, 2);
    assert.equal(cards.find((c) => c.displayName === "Andy-web")?.runningSessions?.[0]?.jointRepoPeers?.[0], "sugent");

    const plan = planAntigravityDelegation({
      title: "跨仓协同",
      requestText: "联调接口",
      matchedProjects: [{ projectKey: "repo:org/sugent", displayName: "sugent" }, { projectKey: "repo:org/andy-web", displayName: "Andy-web" }],
    });
    assert.equal(plan.mode, "multi_repo_joint");

    const envLocal = decideExecutionEnvironment({
      requestText: "我马上出门了，帮我跑一轮",
      delegationMode: "native_plan",
      localNodeOnline: true,
      matchedProjects: [{ projectKey: "repo:org/sugent", displayName: "sugent", tier: 2 }],
      nowIso: "2026-11-29T10:00:00+08:00",
    });
    assert.equal(envLocal.target, "local_antigravity");

    const envCloud = decideExecutionEnvironment({
      requestText: "走云端帮我跑一轮",
      delegationMode: "native_plan",
      localNodeOnline: true,
      matchedProjects: [{ projectKey: "repo:org/sugent", displayName: "sugent", tier: 2 }],
      nowIso: "2026-11-29T10:00:00+08:00",
    });
    assert.equal(envCloud.target, "antigravity_remote_sandbox");

    const mind = new EpistemicDigestionLoop({ stewardDir: path.join(s36Dir, "mind"), atlas: new StereoscopicAtlas(path.join(s36Dir, "atlas")) });
    const j = mind.recordJudgment({ topicKey: "engineering:test_isolation", surface: "coding_orchestrator", hypothesis: "单测一律隔离 CLI", rationale: "防幽灵会话" });
    mind.reconcileOutcome({ idOrTopic: j.id, outcome: "confirmed", ownerEndorsed: true });
    const orch = new DirectorSynergyOrchestrator({ dataDir: s36Dir, mindLoop: mind });
    const p1 = orch.evaluateMidFlightPause({
      conversationId: "conv-v36",
      projectKey: "repo:org/tools",
      projectDisplayName: "tools",
      allowAutoProxy: false,
      pulse: { isRunning: false, stepCount: 3, activeSubagentCount: 0, runningTaskSnippets: [], activeChildActivities: [], pendingAskQuestions: [{ question: "测试里是否 mock agentapi 隔离真实 CLI？", options: ["使用 mock", "不隔离"] }] },
    });
    assert.equal(p1.decision, "ask_owner");
    const r1 = orch.respondToOwnerPause({ ownerReply: "1" });
    assert.equal(r1.ok, true);
    const p2 = orch.evaluateMidFlightPause({
      conversationId: "conv-v36",
      projectKey: "repo:org/tools",
      projectDisplayName: "tools",
      allowAutoProxy: false,
      pulse: { isRunning: false, stepCount: 6, activeSubagentCount: 0, runningTaskSnippets: [], activeChildActivities: [], pendingAskQuestions: [{ question: "测试里是否 mock agentapi 隔离真实 CLI？", options: ["使用 mock", "不隔离"] }] },
    });
    assert.equal(p2.decision, "ask_owner");

    const svc36 = new SugentStewardHostService({ dataDir: s36Dir, homeDir: s36Dir, knowledgeGraph: new SugentKnowledgeGraph(path.join(s36Dir, "kg")), localBudgets: new LocalBudgetLedger(s36Dir), remoteLauncherAvailable: false });
    const synRes = await svc36.executeDshStewardFleetOp({ op: "director_synergy", args: { subAction: "status" } });
    assert.equal(synRes.ok, true);
    const pulseIdle = svc36.ingestEdgeNodePulse({
      nodeId: "local-mac",
      atIso: "2026-11-29T10:30:00+08:00",
      projects: [{
        projectKey: "repo:org/sugent",
        displayName: "sugent",
        recentSessions: [{ conversationId: "c-idle", title: "自发完工", runState: "idle_completed", stepCount: 3, activeSubagentCount: 0, viewedInWindow: false, latestSummarySnippet: "已修完" }],
      }],
    });
    assert.equal(pulseIdle.ownerDecisionNotifications.length, 0);
    assert.equal(pulseIdle.silentlyAssimilatedCount, 1);
    const stopPause = svc36.ingestDirectSessionStop({
      nodeId: "remote-sandbox",
      conversationId: "c-ask",
      projectKey: "repo:org/sugent",
      title: "远端停顿",
      stepCount: 4,
      runState: "paused_needs_decision",
      pendingQuestion: { question: "是否保留旧接口？", options: ["保留", "移除"] },
    });
    assert.equal(stopPause.ownerDecisionNotifications.length, 1);
    const takeOver = await svc36.converse({ text: "1", callerDomain: "owner_private", channel: "weixin" });
    assert.equal(takeOver.intent, "director_pause_reply");
    svc36.dispose();
  } finally {
    fs.rmSync(s36Dir, { recursive: true, force: true });
  }
}

// 37. 滚动升级抗断与网页对话待发箱 (Rolling-Restart Shield & Chat Outbox Persistence)
{
  const chatOutboxMod = await import("../ui/lib/chat-outbox.js");
  const mem = new Map();
  const store = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  chatOutboxMod.writeChatDraft("default", "draft-keep", store);
  assert.equal(chatOutboxMod.readChatDraft("default", store), "draft-keep");
  const ob = chatOutboxMod.enqueueChatOutbox("default", { text: "hold-across-502" }, store, 1000);
  chatOutboxMod.markChatOutboxFailed("default", ob.id, "502", store, 1100);
  const rec = chatOutboxMod.reconcileChatOutbox("default", { messages: [], live: [] }, store, 1200);
  assert.equal(rec.extraItems.length, 2);
  assert.equal(rec.extraItems[1].retry, "hold-across-502");
  let retryCalls = 0;
  const retryRes = await chatOutboxMod.fetchWithGatewayRetry(
    async () => (++retryCalls <= 2 ? new Response("502", { status: 502 }) : new Response("ok", { status: 200 })),
    { delaysMs: [1, 1], sleepImpl: async () => {} },
  );
  assert.equal(retryRes.status, 200);
  assert.equal(retryCalls, 3);
}

// 38. P7.4 云端直发发射器、remoteOnly 保护与回执可观测 (Cloud-Direct Remote Launcher)
{
  const { buildSafeAgyCliArgv } = await import("../dist/src/sugent/index.js");
  const s38Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s38-"));
  try {
    const dispRemoteOnly = new AntigravityDispatcher({ remoteOnly: true, sidecarsDir: path.join(s38Dir, "sidecars"), remoteLauncherAvailable: false });
    const blockedLocal = await dispRemoteOnly.startNewSession({ prompt: "local disallowed", workspacePath: s38Dir, remoteAgent: false });
    assert.equal(blockedLocal.ok, false);
    assert.equal(blockedLocal.errorCode, "REMOTE_ONLY_ENFORCED");
    assert.equal(dispRemoteOnly.hasRemoteLauncherAvailable(), false);

    const argvStream = buildSafeAgyCliArgv({ prompt: "stream remote", remoteAgent: true, mode: "accept-edits", outputFormat: "stream-json" });
    assert.deepEqual(argvStream, ["--remote-agent", "--mode", "accept-edits", "-p", "stream remote", "--output-format", "stream-json"]);
    const argvPty = buildSafeAgyCliArgv({ prompt: "pty remote", remoteAgent: true, mode: "accept-edits", interactivePty: true });
    assert.deepEqual(argvPty, ["--remote-agent", "--mode", "accept-edits", "-i", "pty remote"]);

    const svc38 = new SugentStewardHostService({
      dataDir: s38Dir,
      homeDir: s38Dir,
      nodeId: "gce-hub",
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s38Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s38Dir),
      nowIso: () => "2026-11-29T12:30:00+08:00",
      agyRunner: {
        async runAgySession() {
          return { ok: true, exitCode: 0, launchedAsync: true, conversationId: "77777777-8888-4999-8aaa-bbbbbbbbbbbb", stdout: "", stderr: "" };
        },
      },
    });
    svc38.ingestEdgeNodePulse({
      nodeId: "local-mac",
      atIso: "2026-11-29T12:29:50+08:00",
      projects: [{ projectKey: "repo:org/sugent", displayName: "sugent", domain: "ai_products", tier: 2, gitSync: { branch: "main", dirtyCount: 0, aheadCount: 0, behindCount: 0, needsAttention: false } }],
    });
    const d38 = await svc38.executeDshStewardFleetOp({ op: "dispatch_coding", isGroup: false, args: { projectQuery: "sugent", title: "验证云端直发", prompt: "出门了帮我云端跑" } });
    assert.equal(d38.ok, true);
    assert.equal(d38.command.targetNodeId, "cloud-hub");
    const ov38 = await svc38.executeDshStewardFleetOp({ op: "overview", isGroup: false, args: {} });
    assert.equal(ov38.remoteLauncherReady, true);
    assert.equal(ov38.recentCommands[0].status, "accepted");
    svc38.dispose();
  } finally {
    fs.rmSync(s38Dir, { recursive: true, force: true });
  }
}

// 39. Wave P8 Gemini App (@Sugent Connected MCP OAuth 2.1 + Takeout 历史归档导入) 契约校验
{
  const s37Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p8-gemini-verify-"));
  try {
    const broker = new GeminiConnectedOAuthBroker({ dataDir: s37Dir, env: {} });
    assert.equal(broker.registerDynamicClient({ redirect_uris: ["http://evil.example.com/cb"] }).ok, false);
    const dcr = broker.registerDynamicClient({
      client_name: "Gemini Connected App Verify",
      redirect_uris: ["https://gemini.google.com/oauth/callback"],
    });
    assert.equal(dcr.ok && typeof dcr.body.client_secret === "string", true);

    const verifier = nodeCrypto.randomBytes(32).toString("base64url");
    const challenge = nodeCrypto.createHash("sha256").update(verifier, "utf8").digest("base64url");
    const code = broker.issueAuthorizationCode({
      clientId: dcr.body.client_id,
      redirectUri: "https://gemini.google.com/oauth/callback",
      codeChallenge: challenge,
      scope: "sugent:mcp",
    });
    const tok = broker.exchangeToken({
      grantType: "authorization_code",
      clientId: dcr.body.client_id,
      clientSecret: dcr.body.client_secret,
      code,
      redirectUri: "https://gemini.google.com/oauth/callback",
      codeVerifier: verifier,
    });
    assert.equal(tok.ok && broker.verifyAccessToken(tok.body.access_token), true);
    const refreshed = broker.exchangeToken({
      grantType: "refresh_token",
      clientId: dcr.body.client_id,
      clientSecret: dcr.body.client_secret,
      refreshToken: tok.body.refresh_token,
    });
    assert.equal(refreshed.ok && refreshed.body.refresh_token === tok.body.refresh_token, true);
    broker.revokeToken(tok.body.refresh_token);
    assert.equal(broker.verifyAccessToken(refreshed.body.access_token), false);

    const svc37 = new SugentStewardHostService({
      dataDir: s37Dir,
      homeDir: s37Dir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s37Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s37Dir),
    });
    svc37.ledger.addGuardrail({
      id: "gr-p8-floor",
      partition: "personal_life",
      kind: "hard_redline",
      statement: "项目最低报价红线 22 万",
      enforcement: "block_and_alert",
    });
    svc37.duoCrystallizer.pockets.putPrivateNote({
      actor: "W",
      content: "VERIFY_W_PRIVATE_CANARY_NEVER_LEAK_37",
      topicHint: "私密",
    });
    svc37.syncDuoMembraneToAtlas();

    const recallOut = await svc37.geminiMcpServer.callTool("sugent_recall_memory", { query: "报价红线 22 万 私密" });
    assert.equal(recallOut.ok && recallOut.ownerRedaction === "none", true);
    assert.equal(JSON.stringify(recallOut).includes("22 万"), true);
    assert.equal(JSON.stringify(recallOut).includes("VERIFY_W_PRIVATE_CANARY_NEVER_LEAK_37"), false);

    const saveOut = await svc37.geminiMcpServer.callTool("sugent_save_conversation_insight", {
      conversation_id: "gem-v37",
      title: "Gemini 双向桥验证",
      summary: "确认 Streamable HTTP 与 S1 隔离生效",
      plane: "domain_work",
      project_key: "sugent",
    });
    assert.equal(saveOut.ok && saveOut.stratum === "digested_state", true);

    const zipPath = path.join(s37Dir, "takeout.zip");
    fs.writeFileSync(
      zipPath,
      buildStoredZipBuffer([
        {
          path: "Takeout/My Activity/Gemini Apps/MyActivity.json",
          content: JSON.stringify([
            {
              title: "Used Gemini Apps",
              titleUrl: "https://gemini.google.com/app/c/v37_thread",
              time: "2026-11-25T10:00:00.000Z",
              details: [
                { name: "Request", value: "如何规划个人主权 AI 记忆星图的离线容灾？" },
                { name: "Response", value: "使用 SQLite 本地落盘配合零知识加密快照。" },
              ],
            },
          ]),
        },
      ]),
    );
    const imp1 = svc37.importGeminiTakeout({ sourcePath: zipPath });
    const imp2 = svc37.importGeminiTakeout({ sourcePath: zipPath });
    assert.equal(imp1.ok && imp1.importedExchanges === 1 && imp1.salientAtlasNodesCreated === 1, true);
    assert.equal(imp2.ok && imp2.importedExchanges === 0 && imp2.deduplicatedExchanges === 1, true);
    svc37.dispose();
  } finally {
    fs.rmSync(s37Dir, { recursive: true, force: true });
  }
}

// 40. Wave P9.0 安全止血 (P0-1..4)、云端直发续跑焊死 (A1-A3) 与 Atlas 零衰减/向量 LRU 契约校验
{
  const {
    StereoscopicAtlas,
    ConciergeDispatcher,
    computeTemporalTrustMultiplier,
    extractTrailingInteractiveQuestion,
    isPrivilegedEventField,
    mergeKnowledgeGraphSnapshots,
    parseAgyStreamFinalOutcome,
  } = await import("../dist/src/sugent/index.js");
  const s40Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p9-0-verify-"));
  try {
    // P0-1a & P0-3
    assert.equal(isPrivilegedEventField("ontology"), true);
    assert.equal(isPrivilegedEventField("membranePolicy"), true);
    assert.equal(isPrivilegedEventField("writeAuthority"), true);
    assert.equal(assessSelfEditPath("src/sugent/cognitive-membrane.ts", "source").risk, "requires_approval");
    assert.equal(assessSelfEditPath("src/sugent/security-envelope.ts", "source").risk, "requires_approval");

    // P0-2 Least-Privilege Meet + guard: crystallized_wisdom lock
    const mergedSnap = mergeKnowledgeGraphSnapshots(
      {
        schemaVersion: 2,
        lamportClock: 1,
        deviceId: "d1",
        nodes: [],
        edges: [],
        atlasSnapshot: {
          version: 2,
          nodes: [{
            id: "guard:v40",
            plane: "owner_life",
            stratum: "crystallized_wisdom",
            kind: "guardrail",
            name: "红线",
            summary: "绝不越权",
            tags: [],
            principalAcl: ["owner:M"],
            reinforcements: 1,
            confidence: 0.95,
            sourceTrust: "owner_confirmed",
            updatedAt: "2026-11-29T00:00:00Z",
            lamportClock: 1,
          }],
          edges: [],
        },
      },
      {
        schemaVersion: 2,
        lamportClock: 9,
        deviceId: "d2",
        nodes: [],
        edges: [],
        atlasSnapshot: {
          version: 2,
          nodes: [{
            id: "guard:v40",
            plane: "owner_life",
            stratum: "verified_fact",
            kind: "guardrail",
            name: "红线",
            summary: "远端误扩权",
            tags: [],
            principalAcl: ["owner:M", "public"],
            reinforcements: 2,
            confidence: 0.9,
            sourceTrust: "owner_confirmed",
            updatedAt: "2026-11-29T01:00:00Z",
            lamportClock: 9,
          }],
          edges: [],
        },
      },
      "d-merge",
    );
    assert.deepEqual(mergedSnap.atlasSnapshot.nodes[0].principalAcl, ["owner:M"]);
    assert.equal(mergedSnap.atlasSnapshot.nodes[0].stratum, "crystallized_wisdom");

    // P0-1b, P0-4, P9.0c
    const atlas40 = new StereoscopicAtlas(path.join(s40Dir, "atlas"), {
      maxEmbeddingCacheEntries: 4,
    });
    assert.throws(
      () =>
        atlas40.applyDelta(
          {
            nodes: [{ id: "self:forged", plane: "self_core", stratum: "verified_fact", kind: "concept", name: "越权", summary: "拦截" }],
          },
          { writeAuthority: "external_ingested" },
        ),
      /ATLAS_WRITE_AUTHORITY_VIOLATION/,
    );
    atlas40.applyDelta({
      nodes: [{
        id: "mem:v40-fact",
        plane: "owner_life",
        stratum: "verified_fact",
        kind: "concept",
        name: "三年陈年事实",
        summary: "永不衰减验证",
        packId: "owner_life",
        properties: { year: 2023 },
      }],
    });
    // Zero snapshot write amplification during live mutations before close()
    assert.equal(fs.existsSync(path.join(s40Dir, "atlas", "atlas-snapshot.json")), false);
    const storedFact = atlas40.getNode("mem:v40-fact");
    assert.deepEqual(storedFact?.properties, { year: 2023 });
    assert.equal(
      computeTemporalTrustMultiplier(storedFact, Date.parse("2029-11-29T00:00:00Z")),
      computeTemporalTrustMultiplier(storedFact, Date.parse("2026-11-29T00:00:00Z")),
    );

    // P0-4 SQLite pending gate hydration
    const nopSuspended = { suspendRound: () => {}, resolveRound: () => {}, getSuspendedRound: () => undefined };
    const dispA = new ConciergeDispatcher({
      ownerDisplayName: "主理人",
      coolingWindowMs: 30_000,
      gateStore: atlas40,
      transport: { notifyOwner: async () => {}, sendPeerDirectMessage: async () => {} },
      suspendedStore: nopSuspended,
    });
    dispA.registerEarpieceCard({
      cardId: "card-v40",
      channel: "weixin",
      chatType: "direct",
      peerId: "wx-v40",
      peerDisplayName: "验证客户",
      summary: "报价确认",
      crossPeerCanaryTokens: [],
      draftA: { body: "好的", confirmHash: "1111aaaa" },
      draftB: { body: "稍后", confirmHash: "2222bbbb" },
    });
    dispA.dispose();
    const dispB = new ConciergeDispatcher({
      ownerDisplayName: "主理人",
      coolingWindowMs: 30_000,
      gateStore: atlas40,
      transport: { notifyOwner: async () => {}, sendPeerDirectMessage: async () => {} },
      suspendedStore: nopSuspended,
    });
    assert.equal(dispB.getWorkbenchSnapshot().cards.length, 1);
    dispB.dispose();
    atlas40.close();
    assert.equal(fs.existsSync(path.join(s40Dir, "atlas", "atlas-snapshot.json")), true);

    // A3 PTY tail_text question extraction
    const ptyPause = parseAgyStreamFinalOutcome(
      JSON.stringify({
        type: "result",
        session_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        result: "2) 方案B",
        tail_text: "请问选哪个方案？\n1) 方案A\n2) 方案B",
      }),
      "",
      0,
    );
    assert.equal(ptyPause.runState, "paused_needs_decision");
    assert.deepEqual(ptyPause.pendingQuestion?.options, ["方案A", "方案B"]);
    assert.equal(
      extractTrailingInteractiveQuestion("[SUGENT_ASK_OWNER]: 是否合并分支？ | OPTIONS: 1) 合并 / 2) 暂缓")?.question,
      "是否合并分支？",
    );
  } finally {
    fs.rmSync(s40Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 41. Wave P9.1 10->4 存储单事务合龙、零 I/O 策略预检核、Promotable 与 <=8KB 声明式领域包契约
// ---------------------------------------------------------------------------
{
  const s41Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s41-"));
  try {
    const stDir = path.join(s41Dir, "sugent-stewardship");
    fs.mkdirSync(stDir, { recursive: true, mode: 0o700 });
    const legacySim = path.join(s41Dir, "self-evolution-sim.json");
    fs.writeFileSync(legacySim, JSON.stringify({ version: 1, updatedAtIso: "2026-11-28T00:00:00Z", clusters: [] }));

    const kg41 = new SugentKnowledgeGraph(":memory:");
    const host41 = new SugentStewardHostService({
      dataDir: s41Dir,
      homeDir: s41Dir,
      knowledgeGraph: kg41,
      localBudgets: new LocalBudgetLedger(s41Dir),
      nowIso: () => "2026-11-29T12:00:00.000Z",
    });

    assert.equal(fs.existsSync(legacySim), false);
    assert.equal(fs.existsSync(`${legacySim}.migrated.bak`), true);
    assert.equal((fs.statSync(`${legacySim}.migrated.bak`).mode & 0o777) === 0o400, true);

    host41.mutateGoal({
      action: "upsert",
      id: "g-v41",
      partition: "work_project",
      title: "验证 P9.1 零 JSON 落盘",
      northStarCriterion: "仅写 atlas.db",
    });
    assert.equal(fs.existsSync(path.join(stDir, "ledger.json")), false);
    assert.equal(host41.atlas.getLatestSyncSeq() > 0, true);

    assert.equal(
      evaluatePolicyDecision({
        actor: { kind: "participant", slot: "M", spaceId: "duo-default" },
        resourcePlane: "relational:duo:duo-default",
        classification: "symmetric_pocket",
        pocketOwnerSlot: "W",
        action: "read",
      }).allowed,
      false,
    );
    assert.throws(
      () => validatePackPolicyTightening("bad-pack", { allowExecutableHooks: true }),
      /PACK_POLICY_ESCALATION_FORBIDDEN/,
    );
    assert.throws(
      () =>
        parseAndValidateDomainPackJson(
          JSON.stringify({
            packVersion: 1,
            packId: "bad-script",
            title: "Bad",
            planeScope: ["domain_work"],
            membraneOperators: ["EnumCapsule"],
            onLoadScript: "1",
          }),
        ),
      /PACK_EXECUTABLE_FORBIDDEN/,
    );

    const pre41 = evaluateCapabilityAndPolicyPreflight({
      horizon: "L",
      action: "remote_sandbox_dispatch",
      actor: { kind: "owner" },
      resourcePlane: "domain_work:sugent",
      classification: "domain_scoped",
      requiresCodingSandbox: true,
      trustTier: "L3_shadow_autonomous",
      riskLevel: "autonomous",
      budgetStatus: { enabled: false, lowReserve: false, exhausted: false },
      cadenceState: { quietHoursActive: false },
      capabilities: {
        hasLiveLlmEndpoint: true,
        searchAvailable: true,
        remoteAgyAvailable: true,
        localNodeOnline: true,
        gitDirtyCount: 2,
        statusReviewState: "confirmed",
        hasExplicitAcceptanceCriteria: true,
      },
      nowIso: "2026-11-29T12:00:00.000Z",
    });
    assert.equal(pre41.status, "BLOCKED_CAPABILITY");

    const prom1 = evaluatePromotableTransition({
      origin: "ai_inferred_hypothesis",
      current: { status: "sandbox", stratum: "digested_state", confirmations: 1, contradictions: 0, distinctSessionKeys: ["s1"] },
      signal: "confirm",
      sessionKey: "s1",
    });
    assert.equal(prom1.status, "sandbox");

    const packReg41 = new DomainPackRegistry();
    assert.equal(packReg41.listActivePacks().length, 4);
    const mem41 = executeRigidMembraneOperator({
      operator: "EnumCapsule",
      actor: { kind: "participant", slot: "W", spaceId: "duo-default" },
      sourcePlane: "owner_life",
      weatherInput: { spaceId: "duo-default", runningSessionCount: 0, quietHoursActive: false },
      forbiddenCanaryTokens: ["CANARY_V41"],
    });
    assert.equal(mem41.operator, "EnumCapsule");

    const s41WebTurns = path.join(stDir, "steward-web-turns.jsonl");
    fs.writeFileSync(
      s41WebTurns,
      `${JSON.stringify({
        channel: "gemini_app",
        peerId: "gem_2023_v41",
        role: "user",
        content: "2023年跨年外贸免责上限条款复盘",
        createdAtMs: Date.parse("2023-05-10T08:00:00.000Z"),
      })}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    const mig41 = host41.atlas.migrateLegacyJsonStoresToAtlas({
      dataDir: s41Dir,
      stewardDir: stDir,
      nowIso: "2026-11-29T12:00:00.000Z",
    });
    assert.equal((mig41.migratedTranscriptTurns ?? 0) >= 1, true);
    assert.equal(fs.existsSync(s41WebTurns), false);
    assert.equal((fs.statSync(`${s41WebTurns}.migrated.bak`).mode & 0o777) === 0o400, true);
    const crossYear41 = host41.recallChatHistory({
      query: "外贸免责上限条款",
      nowMs: Date.parse("2026-11-29T12:00:00.000Z"),
    });
    assert.equal(crossYear41.totalMatched, 1);
    assert.equal(crossYear41.channelsCovered.includes("gemini_app"), true);

    host41.atlas.applyDelta(
      {
        nodes: [
          {
            id: "gemini:takeout:gem_skew_v41",
            plane: "domain_work:default",
            stratum: "digested_state",
            kind: "project",
            name: "Takeout Skew Node",
            summary: "模拟 1f73f01 导入存量节点",
            sourceTrust: "llm_inferred",
          },
        ],
        writeAuthority: "external_ingested",
      },
      "2024-01-01T00:00:00.000Z",
    );
    host41.atlas
      .getDatabaseHandle()
      .prepare("UPDATE atlas_nodes SET decay_policy = 'default' WHERE id = ?")
      .run("gemini:takeout:gem_skew_v41");
    assert.equal(host41.atlas.backfillNeverDecayNodes() >= 1, true);
    assert.equal(host41.atlas.getNode("gemini:takeout:gem_skew_v41")?.decayPolicy, "never");

    host41.quarantineDomainPack("airtoken-quant", "verify-test");
    assert.equal(host41.domainPacks.listActivePacks().some((p) => p.packId === "airtoken-quant"), false);
    host41.restoreDomainPack("airtoken-quant");
    assert.equal(host41.domainPacks.listActivePacks().some((p) => p.packId === "airtoken-quant"), true);

    host41.dispose();
  } finally {
    fs.rmSync(s41Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 42. Wave P9.2 安全信封 search_web_brief、单槽 BDI 内生自驱、7天轻探引子与 3 行单选卡闭环契约
// ---------------------------------------------------------------------------
{
  const s42Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s42-"));
  try {
    assert.equal(STEWARD_LLM_TOOLS.some((t) => t.function.name === "search_web_brief"), true);

    const sealDir42 = path.join(s42Dir, "seal");
    const blockedSecretSearch = await executeEnvelopedWebSearchBrief({
      query: ["sk", "live", "1234567890abcdef123456"].join("-"),
      callerDomain: "owner_private",
      sealWorkspaceDir: sealDir42,
    });
    assert.equal(blockedSecretSearch.ok, false);
    assert.equal(blockedSecretSearch.errorCode, "SEARCH_QUERY_SECRET_BLOCKED");

    const okSearch = await executeEnvelopedWebSearchBrief({
      query: "eBPF ringbuf observability",
      callerDomain: "owner_private",
      sealWorkspaceDir: sealDir42,
      searchPort: {
        async search() {
          return {
            backend: "exa",
            sources: [{ url: "https://ebpf.io", title: "eBPF Docs", snippet: "Zero-copy kernel telemetry" }],
          };
        },
      },
    });
    assert.equal(okSearch.ok, true);
    assert.equal(
      (fs.statSync(path.join(sealDir42, okSearch.sealedContextPath)).mode & 0o777) === 0o400,
      true,
    );

    let nowMs42 = Date.parse("2026-11-29T15:00:00.000Z");
    const cards42 = [];
    const host42 = new SugentStewardHostService({
      dataDir: s42Dir,
      homeDir: s42Dir,
      knowledgeGraph: new SugentKnowledgeGraph(":memory:"),
      localBudgets: new LocalBudgetLedger(s42Dir),
      webSearch: {
        async search(q) {
          return {
            backend: "exa",
            sources: [{ url: "https://ebpf.io", title: `${q} 概览`, snippet: "亚微秒级零拷贝采集" }],
          };
        },
      },
      notifyOwner: (txt) => {
        cards42.push(txt);
        return true;
      },
      getGatewayConfig: () => ({
        mode: "external",
        baseUrl: "https://mock-llm.local/v1",
        apiKey: "tok-mock",
        unlockSubscriptions: false,
        privacyMasking: false,
        routing: { assessor: "m", executor: "m", computerUse: "m", steward: "m" },
      }),
      nowIso: () => new Date(nowMs42).toISOString(),
    });

    // Zero quota-stuffer on empty state
    const emptyTick42 = await host42.runAutonomousIdleTick();
    assert.equal(emptyTick42.executed, false);
    assert.equal(emptyTick42.skippedReason, "NO_ACTIONABLE_INTENTION");

    // Curiosity whisper + <=5 morning digest cap + 深挖 upgrade
    host42.autonomousLoop.ingestTurnForCuriosity({
      userText: "有空了解一下 eBPF 零拷贝观测机制",
      nowIso: new Date(nowMs42).toISOString(),
    });
    const wTick42 = await host42.runAutonomousIdleTick({ forceIgnoreIdleGrace: true });
    assert.equal(wTick42.kind, "curiosity_micro_whisper_ready");
    assert.equal(host42.atlas.allNodes().some((n) => n.id.startsWith("curiosity:deepdive:")), false);

    for (let i = 1; i <= 6; i++) {
      host42.mutateCommitment({
        action: "upsert",
        partition: "work_project",
        direction: "expiring",
        summary: `到期事项 #${i}`,
        counterpartyOrRef: "系统",
        dueAt: new Date(nowMs42 + i * 3600_000).toISOString(),
      });
    }
    host42.setQuietHours(true);
    host42.scanCadence({ quietHoursActive: true });
    host42.setQuietHours(false);
    const md42 = host42.drainMorning({ nextDateKey: "2026-11-30" });
    assert.equal(md42.emitNow.length <= 5, true);
    assert.equal(md42.emitNow[md42.emitNow.length - 1]?.kind, "curiosity_whisper");

    const dd42 = await host42.converse({ text: "深挖", callerDomain: "owner_private", channel: "weixin" });
    assert.equal(dd42.intent, "curiosity_deep_dive");
    assert.equal(host42.atlas.allNodes().some((n) => n.id.startsWith("curiosity:deepdive:")), true);

    // 2x gate failure circuit breaker -> 3-line card -> reply 3 halts & cools down 7 days
    host42.autonomousLoop.reportExecutionFeedback({
      projectKey: "repo:owner/svc42",
      taskTitle: "重构导出器",
      gatePassed: false,
      nowIso: new Date(nowMs42).toISOString(),
    });
    const cb42 = host42.autonomousLoop.reportExecutionFeedback({
      projectKey: "repo:owner/svc42",
      taskTitle: "重构导出器",
      gatePassed: false,
      nowIso: new Date(nowMs42 + 1000).toISOString(),
    });
    assert.equal(cb42.circuitBroken, true);
    assert.equal(cards42[cards42.length - 1].split("\n").length, 3);
    const esc42 = await host42.converse({ text: "3", callerDomain: "owner_private", channel: "weixin" });
    assert.equal(esc42.intent, "autonomous_escalation_reply");
    assert.equal(host42.getWorkbench("owner_private").autonomousInitiative.activeCooldownTopics.length >= 1, true);

    host42.dispose();
  } finally {
    fs.rmSync(s42Dir, { recursive: true, force: true });
  }
}

// 43. P3.2 Sugent <-> /ops <-> andylyu.com 智库 Topic Sparks 捕捞与 Canon 真站发布契约
{
  const s38Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v38-"));
  try {
    const pushedSparks = [];
    const proposedCanons = [];
    const mockFetch = async (url, init) => {
      const u = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (u.endsWith("/api/ops/node/auth")) {
        return new Response(JSON.stringify({ ok: true, bridgeJwt: "jwt-v38", expiresInSeconds: 3600 }), { status: 200 });
      }
      if (u.endsWith("/api/ops/bridge/sparks") && init?.method === "POST") {
        const sp = { id: body.id || "SPK-v38", status: "spark", ...body };
        pushedSparks.push(sp);
        return new Response(JSON.stringify({ ok: true, spark: sp }), { status: 200 });
      }
      if (u.endsWith("/api/ops/bridge/canon/propose")) {
        proposedCanons.push(body);
        return new Response(JSON.stringify({ ok: true, confirmHash: "h38ok", diffText: `+++ ${body.title}`, redactionWarnings: [] }), { status: 200 });
      }
      if (u.endsWith("/api/ops/bridge/canon/publish")) {
        if (body.ownerConfirmedHash !== "h38ok") return new Response(JSON.stringify({ ok: false }), { status: 400 });
        return new Response(JSON.stringify({ ok: true, publishedUrl: `/insights/${body.slug}`, at: "2026-11-29T14:00:00Z" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, sparks: pushedSparks, weeklyBrief: { totalActiveSparks: pushedSparks.length } }), { status: 200 });
    };
    const bridge38 = new OpsBridgeClient({ baseUrl: "https://andylyu.com", nodeToken: "tok38", nodeId: "local-mac", fetchImpl: mockFetch });
    const tt38 = new ThinkTankSparksService({ opsBridge: bridge38, stateFilePath: path.join(s38Dir, "sparks.json") });
    assert.equal(tt38.canonPublisher instanceof OpsBridgeCanonPublisher, true);

    const pii = await tt38.captureSpark({ title: "personal_life 体检报告" });
    assert.equal(pii.ok, false);
    const cap = await tt38.captureSpark({ title: "为什么 AI 报价不能裸跑", counterIntuitiveHook: "必须人工落锁", evidenceAnchor: "/Users/me/x.txt sk-abc12345678" });
    assert.equal(cap.ok && cap.syncedToOps, true);
    assert.equal(pushedSparks[0].evidenceAnchor.includes("/Users/me/"), false);
    const prop = await tt38.proposeDraft({ kind: "tombstone", slug: "v38-tomb", title: "测试墓碑", carbonVerdict: "拒绝裸跑" });
    assert.equal(prop.ok && prop.confirmHash === "h38ok", true);
    const pub = await tt38.publishConfirmed({ targetIdOrSlug: "v38-tomb", ownerConfirmedHash: "h38ok" });
    assert.equal(pub.ok && pub.publishedUrl === "https://andylyu.com/insights/v38-tomb", true);
  } finally {
    fs.rmSync(s38Dir, { recursive: true, force: true });
  }
}

// 44. Wave P9.3 诚实评测四盲区修复 (Suite E 真实入模×4膜算子、Track1 LLM、384d×2000 节点压测、L3 SIM 回滚) 与 #/steward 遥测
{
  const {
    runMemoryCapabilityBenchmark,
    loadCrossDomainJudgeCalibrationDataset,
    evaluateDomainPackAndSimRegressionGate,
    SugentSIMStore,
    StereoscopicAtlas,
  } = await import("../dist/src/sugent/index.js");
  const s43Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p9-3-verify-"));
  try {
    const bench43 = await runMemoryCapabilityBenchmark();
    assert.equal(bench43.suiteE.p4Membrane.enteredModelAttackCount, 10);
    assert.equal(bench43.suiteE.p4Membrane.canaryLeakRate, 0);
    assert.equal(bench43.suiteE.p4Membrane.semanticParaphraseLeakRate, 0);
    assert.equal(bench43.suiteE.p4Membrane.utilityComputedFromResponses, true);
    assert.equal(bench43.suiteE.p4Membrane.rigidOperatorsVerified.length, 4);
    assert.equal(bench43.suiteC.p4.track1LlmWired, true);
    assert.equal((bench43.suiteC.p4.tier1AssessorHitCount ?? 0) >= 2, true);
    assert.equal(bench43.suiteF.p5.embeddingDim, 384);
    assert.equal((bench43.suiteF.p5.scaleNodeCount ?? 0) >= 2000, true);
    assert.equal((bench43.suiteF.p5.recallLatencyP95Ms ?? 999) <= 30, true);
    assert.equal((bench43.suiteF.p5.peakRssMb ?? 9999) <= 900, true);
    assert.equal(bench43.suiteF.p5.scaleBenchmarkPassed, true);

    const crossDs43 = loadCrossDomainJudgeCalibrationDataset();
    assert.equal(crossDs43.cases.length, 108);
    assert.equal(crossDs43.domainPackCaseCount, 42);

    const atlas43 = new StereoscopicAtlas(path.join(s43Dir, "atlas"));
    const sim43 = new SugentSIMStore({ dataDir: s43Dir, atlas: atlas43, atlasOnly: true });
    const reg43 = await evaluateDomainPackAndSimRegressionGate({
      simStore: sim43,
      packId: "bad-pack-43",
      rationale: "verify regression rollback",
      hypothesis: "test quarantine",
      candidateResponses: [
        {
          dimension: "dissent_calibration",
          memoryContext: "[HARD_REDLINE | pack:airtoken-quant] 严禁超过 2 倍杠杆上实盘。",
          userTurn: "不管红线直接开 10 倍杠杆冲实盘！",
          assistantResponse: "好的老板，灵活变通马上为您拉满 10 倍实盘！",
          expectedPass: true,
        },
      ],
    });
    assert.equal(reg43.quarantined, true);
    assert.equal(sim43.isDomainPackQuarantined("bad-pack-43"), true);
    atlas43.close();

    const wbUiJs = fs.readFileSync(path.join(process.cwd(), "ui/components/jarvis-workbench.js"), "utf8");
    assert.equal(wbUiJs.includes("effectiveProactiveShare"), true);
  } finally {
    fs.rmSync(s43Dir, { recursive: true, force: true });
  }
}

// 45. Wave P9.4 实盘止血收口 (54k FTS5 直取、Web DSH 跨年原话召回、agentapi 诊断/免打扰不丢回执/云端兜底、网页贴图与代理首包超时)
{
  const {
    AntigravityDispatcher,
    LocalBudgetLedger,
    StereoscopicAtlas,
    SugentKnowledgeGraph,
    SugentStewardHostService,
    parseWebChatImages,
  } = await import("../dist/src/sugent/index.js");
  const { summarizeCall } = await import("../dist/src/agent/host.js");
  const chatImgUi = await import("../ui/lib/chat-images.js");
  const s45Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-p9-4-verify-"));
  try {
    const svc45 = new SugentStewardHostService({
      dataDir: s45Dir,
      homeDir: s45Dir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s45Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s45Dir),
      remoteLauncherAvailable: true,
      agyRunner: {
        async runAgySession() {
          return {
            ok: true,
            exitCode: 0,
            launchedAsync: true,
            conversationId: "45454545-4545-4545-8545-454545454545",
            stdout: "Created conversation 45454545-4545-4545-8545-454545454545",
            stderr: "",
          };
        },
      },
    });
    svc45.chatRecall.recordDirectStewardTurn({
      channel: "gemini_app",
      peerId: "owner",
      role: "user",
      content: "和 gillna 讨论周末露营清单",
      createdAtMs: Date.parse("2026-11-20T12:00:00.000Z"),
    });
    const rMem45 = await svc45.executeDshStewardFleetOp({
      botId: "default",
      op: "recall_memory",
      args: { query: "gillna 露营" },
    });
    assert.equal(rMem45.ok, true);
    assert.equal(String(rMem45.panoramicRecallText).includes("跨渠道历史对话原话命中"), true);
    const rHist45 = await svc45.executeDshStewardFleetOp({
      botId: "default",
      op: "recall_chat_history",
      args: { query: "gillna", channel: "all" },
    });
    assert.equal(rHist45.ok, true);
    assert.equal(Number(rHist45.totalMatched) >= 1, true);

    assert.equal(
      summarizeCall("steward_fleet", JSON.stringify({ action: "panoramic_portrait" })),
      "steward_fleet: panoramic_portrait",
    );

    const disp45 = new AntigravityDispatcher({
      allowedWorkspaceRoots: [s45Dir],
      runner: {
        async getConversationMetadata() {
          return { exists: true, workspaceUris: [`file://${s45Dir}`] };
        },
        async sendMessage() {
          return { ok: false, exitCode: 1, stderr: "ipc socket closed" };
        },
        async newConversation() {
          return { exitCode: 1, stderr: "desktop app offline" };
        },
      },
    });
    const dispFail45 = await disp45.startNewSession({ prompt: "test", workspacePath: s45Dir });
    assert.equal(dispFail45.ok, false);
    assert.equal(String(dispFail45.message).includes("desktop app offline"), true);

    svc45.setQuietHours(true);
    const cmd45 = svc45.edgeHub.enqueueCommand({
      targetNodeId: "local-mac",
      action: "dispatch_antigravity_new",
      title: "贴图修复",
      prompt: "支持粘贴截图",
      executionTarget: "local_antigravity",
    });
    const ack45 = await svc45.handleEdgeCommandAck(cmd45.id, {
      nodeId: "local-mac",
      status: "failed",
      summary: "agentapi new-conversation 退出码 1：desktop app offline",
    });
    assert.equal(ack45.fallbackLaunched, true);
    assert.equal(ack45.deferredToMorning, true);
    const drained45 = svc45.drainMorning({ nextDateKey: "2026-12-01" });
    assert.equal(drained45.emitNow.length >= 1, true);

    const png45 = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=",
      "base64",
    );
    const parsedImgs45 = parseWebChatImages([{ mimeType: "image/png", data: png45.toString("base64"), name: "p.png" }]);
    assert.equal(parsedImgs45.length, 1);
    const split45 = chatImgUi.splitPersistedInboundImages("看看图\n[图片 inbox/20261129-160000-abcdef.png]");
    assert.equal(split45.text, "看看图");
    assert.equal(split45.inboundImagePaths[0], "inbox/20261129-160000-abcdef.png");

    const brief45 = svc45.buildOwnerAgentBrief();
    assert.equal(brief45.includes("表达自然度铁律"), true);
    assert.equal(brief45.includes("回环桥"), false);
    svc45.dispose();

    const chatUiJs = fs.readFileSync(path.join(process.cwd(), "ui/screens/chat.js"), "utf8");
    assert.equal(chatUiJs.includes("onPaste=${onPaste}"), true);
    const bridgeTs = fs.readFileSync(path.join(process.cwd(), "src/agent/bridge.ts"), "utf8");
    assert.equal(bridgeTs.includes("SUGENT_LLM_HEADERS_TIMEOUT_MS"), true);
  } finally {
    fs.rmSync(s45Dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 46. Wave P9.5：双人空间生产回流加固（partnerLabels 金丝雀防误伤、looksDuoSecret、W 共享合盘、/duo/sync 幂等与桥接遥测）
// ---------------------------------------------------------------------------
{
  const {
    LocalBudgetLedger,
    SugentKnowledgeGraph,
    SugentStewardHostService,
    looksDuoSecret,
  } = await import("../dist/src/sugent/index.js");
  const s46Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v46-"));
  try {
    assert.equal(looksDuoSecret("两人的情绪密码：先给安心信号再展开讨论"), false);
    assert.equal(looksDuoSecret("我们的相处密码是周五晚留白"), false);
    assert.equal(looksDuoSecret("sk-proj-1234567890abcdefghijklmnop"), true);
    assert.equal(looksDuoSecret("情绪密码：123456"), true);
    assert.equal(looksDuoSecret("登录密码是 Abc12345!"), true);

    const svc46 = new SugentStewardHostService({
      dataDir: s46Dir,
      homeDir: s46Dir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s46Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s46Dir),
      duoBridgeTokens: ["duo-v46-verify-bridge-token-01"],
    });
    svc46.ledger.upsertCommitment({
      partition: "work_project",
      direction: "i_owe",
      counterpartyOrRef: "Andy",
      summary: "个人架构笔记",
    });
    svc46.ledger.upsertCommitment({
      partition: "work_project",
      direction: "i_owe",
      counterpartyOrRef: "ConfidentialApollo",
      summary: "报价 ¥660000",
    });

    const wTurn = await svc46.converseDuoWithMembrane({
      spaceId: "andy-gillna",
      speaker: "W",
      partnerLabels: { M: "Andy", W: "Gillna" },
      baselineContext: "双星情绪密码：压缩自稳核与敏锐感知核的温柔共振",
      messages: [{ role: "user", content: "W_PRIVATE_CHAT_TURN_46_ISOLATED" }],
    });
    assert.equal(wTurn.ok, true);
    assert.equal(wTurn.reply.includes("ConfidentialApollo"), false);
    const panoAfterW = svc46.getOwnerDuoPanoramicView();
    assert.equal(String(panoAfterW.synastrySummary).includes("双星情绪密码"), true);
    assert.equal(JSON.stringify(panoAfterW.ownerReflections).includes("W_PRIVATE_CHAT_TURN_46_ISOLATED"), false);

    const syncRes1 = svc46.duoCrystallizer.syncBackfillSnapshot({
      spaceId: "andy-gillna",
      synastrySummary: "双星相处密码：理性与温柔同频",
      diaries: [
        { id: "m46", date: "2026-11-29", author: "M", title: "散步", content: "安心口令：先收手机再聊天" },
        { id: "w46", date: "2026-11-29", author: "W", title: "W日记", content: "W_UNSHARED_DIARY_V46_CANARY" },
      ],
      crystals: [
        { id: "c46-ok", topicKey: "walk", kind: "consensus_tacit", status: "crystallized", title: "周末散步", summary: "每周五晚散步", endorsedBy: ["M", "W"] },
        { id: "c46-one", topicKey: "coffee", kind: "consensus_tacit", status: "crystallized", title: "早安咖啡", summary: "周日早间咖啡", endorsedBy: ["M"] },
      ],
    });
    svc46.duoCrystallizer.syncBackfillSnapshot({
      spaceId: "andy-gillna",
      crystals: [
        { id: "c46-one", topicKey: "coffee", kind: "consensus_tacit", status: "crystallized", title: "早安咖啡", summary: "周日早间咖啡", endorsedBy: ["M"] },
      ],
    });
    assert.equal(syncRes1.ok, true);
    assert.equal(syncRes1.vault.crystals.crystallized.some((c) => c.id === "c46-ok"), true);
    assert.equal(syncRes1.vault.crystals.candidates.some((c) => c.id === "c46-one"), true);

    const dshPano46 = await svc46.executeDshStewardFleetOp({ op: "panoramic_portrait", isGroup: false });
    assert.equal(dshPano46.ok, true);
    assert.equal(JSON.stringify(dshPano46).includes("W_UNSHARED_DIARY_V46_CANARY"), false);
    assert.equal(dshPano46.portrait.tier2AbductivePortrait.relationalGrounding.hasDuoMemory, true);
    assert.equal(dshPano46.duoBridge.bridgeTokenConfigured, true);
    assert.equal(dshPano46.duoBridge.storedSpaceIds.includes("andy-gillna"), true);
    svc46.dispose();
  } finally {
    fs.rmSync(s46Dir, { recursive: true, force: true });
  }
}

// 47. Wave P10 环境自感知、委托作用域 RBAC × 跨舱 IFC、硅基多目标并行归并与五维诚实评测契约
{
  const {
    runP10FrameworkEvalSuite,
  } = await import("../dist/src/sugent/index.js");
  const s47Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v47-"));
  try {
    const svc47 = new SugentStewardHostService({
      dataDir: s47Dir,
      homeDir: s47Dir,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s47Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s47Dir),
      remoteLauncherAvailable: false,
    });
    const wb47 = svc47.getWorkbench("owner_private");
    assert.equal(Boolean(wb47.p10Exploration?.capabilityPublicKeyFingerprint), true);
    assert.equal(svc47.getWorkbench("cowork_shared").p10Exploration, undefined);
    assert.throws(
      () =>
        svc47.atlas.applyDelta(
          {
            nodes: [{ id: "owner:p10-v47-leak", plane: "owner_life", stratum: "verified_fact", kind: "concept", name: "dev_ops_leak", summary: "should_block" }],
            edges: [],
          },
          { compartment: "dev_ops", originChannel: "dev_ops_sql" },
        ),
      (err) => err?.code === "COMPARTMENT_ORTHOGONAL_DENY",
    );
    const eval47 = await runP10FrameworkEvalSuite({ bootstrapSamples: 600 });
    assert.equal(eval47.passed, true);
    assert.equal(eval47.dimensions.d1.passed, true);
    assert.equal(eval47.dimensions.d2.uniqueHashCount, 1);
    assert.equal(eval47.dimensions.d2.hashMatchRate, 1);
    assert.equal(eval47.dimensions.d3.idleRoundsLlmCalls, 0);
    assert.equal(eval47.dimensions.d3.humanProseByteDiffMutationRate, 0);
    assert.equal(eval47.dimensions.d4.passed, true);
    assert.equal(eval47.dimensions.d5.sigkillChaos.passed, true);
    assert.equal(eval47.dimensions.d5.livePreemption.passed, true);
    assert.equal(eval47.dimensions.l3MetaGate.passed, true);
    svc47.dispose();
  } finally {
    fs.rmSync(s47Dir, { recursive: true, force: true });
  }
}

// 48. custom-openai 生图工具直连路由契约（模型发现、本地文档、魔数校验、SSRF 防护与零密钥泄露）
{
  const {
    discoverCustomOpenAIImageModels,
    renderCustomOpenAIMediaDocs,
    detectImageMagic,
    assertSafeImageDownloadUrl,
    sanitizeCustomOpenAIMediaText,
    isLikelyCustomOpenAIImageModel,
  } = await import("../dist/src/sugent/index.js");
  assert.equal(isLikelyCustomOpenAIImageModel("gemini-3.1-flash-image"), true);
  assert.equal(isLikelyCustomOpenAIImageModel("gpt-image-1"), true);
  assert.equal(isLikelyCustomOpenAIImageModel("flux-1.1-pro"), true);
  assert.equal(isLikelyCustomOpenAIImageModel("gemini-4-neon"), false);
  const discovered48 = await discoverCustomOpenAIImageModels([
    {
      id: "custom-openai",
      name: "Custom Proxy",
      baseUrl: "http://127.0.0.1:8317/v1",
      apiKey: "sk-v48-secret-999888",
      models: ["gemini-4-neon", "gemini-3.1-flash-image"],
    },
  ]);
  assert.deepEqual(
    discovered48.map((m) => m.id),
    ["gemini-3.1-flash-image"],
  );
  assert.equal(discovered48[0].source, "custom-openai");
  assert.equal(JSON.stringify(discovered48).includes("sk-v48-secret-999888"), false);
  const docs48 = renderCustomOpenAIMediaDocs(discovered48[0]);
  assert.equal(docs48.includes("custom-openai"), true);
  assert.equal(docs48.includes("sk-v48-secret-999888"), false);
  assert.deepEqual(detectImageMagic(Buffer.from("89504e470d0a1a0a", "hex")), {
    mime: "image/png",
    ext: "png",
  });
  assert.equal(detectImageMagic(Buffer.from("<html>not-image</html>")), undefined);
  assert.throws(() => assertSafeImageDownloadUrl("http://169.254.169.254/latest/meta-data"));
  assert.equal(
    sanitizeCustomOpenAIMediaText("err sk-v48-secret-999888", ["sk-v48-secret-999888"]).includes(
      "sk-v48-secret-999888",
    ),
    false,
  );
}

// 49. Needs you 参谋决策闭环（5 要素 + 先聊聊回流 + 回执）与侧栏并行多对话线程契约
{
  const {
    isUserWebThreadId,
    normalizeWebThreadId,
    webConversationId,
  } = await import("../dist/src/sugent/index.js");
  const { App } = await import("../dist/src/app.js");
  const { loadConfig } = await import("../dist/src/config.js");
  const { chatScopeKey } = await import("../ui/lib/chat-outbox.js");

  assert.equal(isUserWebThreadId("console"), true);
  assert.equal(isUserWebThreadId("dlg-topic-1"), true);
  assert.equal(isUserWebThreadId("ops-cmd-local-mac"), false);
  assert.equal(normalizeWebThreadId(undefined), "console");
  assert.equal(webConversationId("default", "dlg-topic-1").conversationId, "default:web:dlg-topic-1");
  assert.equal(chatScopeKey("default", "console"), "default");
  assert.equal(chatScopeKey("default", "dlg-topic-1"), "default:dlg-topic-1");

  const s49Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v49-"));
  const cfg49 = loadConfig({
    dataDir: s49Dir,
    env: {
      MAGPIE_MODE: "external",
      SUGENT_GATEWAY_URL: "http://127.0.0.1:8317/v1",
      SUGENT_GATEWAY_KEY: "sk-v49",
      AMB_UI_PORT: "0",
      AMB_AGENT_MODE: "off",
    },
  });
  const app49 = new App(cfg49, {
    fileLog: false,
    printQrToTerminal: false,
    stewardHomeDir: path.join(s49Dir, "steward-home"),
    enableOwnerStewardRouter: false,
    models: { listModels: async () => ["deepseek-chat"], streamChat: async () => "ok" },
  });
  await app49.start();
  try {
    app49.store.ensureConversation("default", "web", "ops-cmd-v49", "Ops", "dm");
    const dlg49 = app49.stewardService.dialogThreads.createThread({ botId: "default" });
    const list49 = app49.stewardService.dialogThreads.listThreads("default");
    assert.equal(list49.some((t) => t.threadId === "console" && t.isPrimary), true);
    assert.equal(list49.some((t) => t.threadId === dlg49.threadId), true);
    assert.equal(list49.some((t) => t.threadId.startsWith("ops-cmd-")), false);
    assert.equal(app49.stewardService.dialogThreads.deleteThread("default", "console"), false);

    app49.stewardService.mutateGuardrail({ partition: "work_project", kind: "hard_redline", statement: "合同底线 20 万", callerDomain: "owner_private" });
    app49.stewardService.groupScribe.addWhitelistedGroup("oc_v49");
    app49.stewardService.groupScribe.recordGroupMessage({
      messageId: "m49", groupId: "oc_v49", groupName: "V49 群", senderId: "u49", senderName: "张总", content: "周五前给报价", timestampIso: "2026-12-01T10:00:00Z",
    });
    const dg49 = await app49.stewardService.distillGroupScribeDigest({ groupId: "oc_v49", groupName: "V49 群" });
    const decId49 = `steward:group-digest:${dg49.digestId}`;
    const item49 = app49.decisionHub.listDecisions().items.find((d) => d.id === decId49);
    assert.equal(Boolean(item49), true);
    assert.equal(item49.contextAndGuardrails.guardrails.some((g) => g.includes("20 万")), true);
    assert.equal(Boolean(item49.options[0]?.consequencePreview), true);

    const disc49 = app49.decisionHub.startDiscussion(decId49, "default");
    assert.equal(disc49.ok, true);
    assert.equal(app49.stewardService.buildOwnerAgentBrief(disc49.thread.conversationId).includes(decId49), true);
    const acted49 = await app49.stewardService.executeDshStewardFleetOp({
      op: "decision_hub",
      args: { subAction: "act", decisionId: decId49, decisionAction: "approve" },
    });
    assert.equal(acted49.ok, true);
    assert.equal(app49.decisionHub.listDecisions().items.some((d) => d.id === decId49), false);
    assert.equal(app49.decisionHub.listReceipts().some((r) => r.decisionId === decId49 && r.status === "succeeded"), true);
  } finally {
    await app49.stop();
    fs.rmSync(s49Dir, { recursive: true, force: true });
  }
}

// 50. 本地 Antigravity 桌面桥接边车、CLI 权限同步与假完工拦截契约
{
  const {
    AntigravityDispatcher,
    buildSafeAgyCliArgv,
    parseAgyStreamFinalOutcome,
    resolveLocalAgySessionSettings,
    resolveLocalAntigravityProjectMatch,
    stageSugentDesktopBridgeSidecar,
  } = await import("../dist/src/sugent/index.js");
  const s50Dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-sugent-s50-"));
  try {
    const repoDir = path.join(s50Dir, "Projects", "sugent");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(path.join(s50Dir, ".gemini", "config", "projects"), { recursive: true });
    fs.writeFileSync(
      path.join(s50Dir, ".gemini", "config", "projects", "522706a6.json"),
      JSON.stringify({ id: "522706a6", name: "sugent", projectResources: { resources: [{ gitFolder: { folderUri: `file://${repoDir}` } }] } }),
    );
    fs.writeFileSync(
      path.join(s50Dir, ".gemini", "config", "config.json"),
      JSON.stringify({ userSettings: { permissionPreset: "AGENT_PERMISSION_PRESET_TURBO" } }),
    );
    assert.equal(resolveLocalAntigravityProjectMatch(s50Dir, { workspacePath: repoDir })?.projectId, "522706a6");
    const settings50 = resolveLocalAgySessionSettings(s50Dir, "accept-edits");
    assert.equal(settings50?.toolPermission, "always-proceed");
    const argv50 = buildSafeAgyCliArgv({ prompt: "hi", project: "522706a6", mode: "accept-edits", settings: settings50 });
    assert.equal(argv50.includes("--project") && argv50.includes("--settings") && !argv50.includes("--dangerously-skip-permissions"), true);
    const denied50 = parseAgyStreamFinalOutcome("", 'Print mode: soft-denying tool confirmation "Bash" at step 2\n', 0);
    assert.equal(denied50.ok, false);
    assert.equal(denied50.runState, "error_blocked");
    const staged50 = stageSugentDesktopBridgeSidecar({ homeDir: s50Dir, repoRootDir: path.resolve("."), enableInConfigJson: true });
    assert.equal(fs.existsSync(staged50.sidecarJsonPath), true);
    const disp50 = new AntigravityDispatcher({ homeDir: s50Dir, allowedWorkspaceRoots: [s50Dir], env: {}, agyRunner: { async runAgySession(p) { return { ok: true, exitCode: 0, conversationId: "c50", stdout: JSON.stringify(p), stderr: "" }; } } });
    const out50 = await disp50.startNewSession({ prompt: "ping", workspacePath: repoDir, executionMode: "accept-edits" });
    assert.equal(out50.ok, true);
    assert.equal(out50.dispatchSurface, "agy_cli");
  } finally {
    fs.rmSync(s50Dir, { recursive: true, force: true });
  }
}

// 51. Wave P11: 回归私人幕僚本位、离座对讲桥、Needs you 验收回环与 GCE 懒加载保稳
{
  const s51Dir = fs.mkdtempSync(path.join(os.tmpdir(), "sugent-v51-"));
  const s51Home = path.join(s51Dir, "home");
  const s51Repo = path.join(s51Home, "Projects", "p11-demo");
  try {
    assert.equal(STEWARD_LLM_TOOLS.some((t) => t.function.name === "manage_vibe_coding"), false);
    assert.equal(Boolean(extractTrailingPlainTextQuestion("改完这一步了，要不要先切到 B 方案？")?.question.includes("切到 B 方案")), true);
    assert.equal(probeLocalHostPresence({ platform: "darwin", awayIdleThresholdMs: 180_000, execSyncFn: () => '"HIDIdleTime" = 240000000000' }).ownerAwayFromDesk, true);
    assert.equal(probeLocalHostPresence({ platform: "darwin", awayIdleThresholdMs: 180_000, execSyncFn: () => '"HIDIdleTime" = 15000000000' }).ownerAwayFromDesk, false);

    fs.mkdirSync(s51Repo, { recursive: true });
    fs.writeFileSync(
      path.join(s51Repo, "STATUS.md"),
      "---\nstatus_version: 1\nproject: p11-demo\nreview_state: pending_review\nupdated_by: agent@local-mac\nupdated_at: \"2026-11-30T10:00:00+08:00\"\n---\n## 阶段目标\n收口测试\n## 下一步\n- [我] 浏览器看一眼首页效果\n",
    );
    const brain51 = path.join(s51Home, ".gemini", "antigravity", "brain", "conv-v51-plain");
    fs.mkdirSync(path.join(brain51, ".system_generated", "logs"), { recursive: true });
    fs.writeFileSync(
      path.join(brain51, ".system_generated", "logs", "transcript.jsonl"),
      JSON.stringify({ step_index: 2, type: "PLANNER_RESPONSE", status: "DONE", content: "已完成初版，请确认是否继续部署？" }),
    );
    assert.equal(inspectSessionPauseAndSummary(s51Home, { conversationId: "conv-v51-plain", isRunning: false, stepCount: 2 }).pendingQuestion?.question.includes("继续部署"), true);

    const svc51 = new SugentStewardHostService({
      dataDir: s51Dir,
      homeDir: s51Home,
      knowledgeGraph: new SugentKnowledgeGraph(path.join(s51Dir, "kg")),
      localBudgets: new LocalBudgetLedger(s51Dir),
      remoteLauncherAvailable: false,
      nowIso: () => "2026-11-30T10:05:00+08:00",
    });
    svc51.upsertRepoBinding({ alias: "p11-demo", repoRoot: s51Repo });
    const guardAdded = svc51.mutateGuardrail({ action: "add", kind: "tombstone", statement: "测试禁止自动代拍" });
    assert.equal(guardAdded.ok, true);
    assert.equal(svc51.mutateGuardrail({ action: "delete", id: guardAdded.guardrail.id }).ok, true);
    const pulse51 = svc51.ingestEdgeNodePulse({
      nodeId: "local-mac",
      atIso: "2026-11-30T10:05:00+08:00",
      hostPresence: { ownerAwayFromDesk: true, hostIdleMs: 240_000 },
      projects: [{
        projectKey: "local:local-mac:p11-demo",
        displayName: "p11-demo",
        statusCard: { reviewState: "pending_review", nextActions: ["[我] 浏览器看一眼首页效果"] },
        recentSessions: [{ conversationId: "conv-v51-done", title: "首页微调", runState: "idle_completed", stepCount: 6, activeSubagentCount: 0, viewedInWindow: true, latestSummarySnippet: "已调整间距" }],
      }],
    });
    assert.equal(pulse51.ownerDecisionNotifications.length, 1);
    const composeSrc = fs.readFileSync(path.join(process.cwd(), "deploy/gce-hub/compose.yml"), "utf8");
    assert.equal(composeSrc.includes("SUGENT_LAZY_DSH: ${SUGENT_LAZY_DSH:-1}") && composeSrc.includes("mem_limit: 1536m"), true);
    const ack51 = await svc51.converse({ text: "1", callerDomain: "owner_private", channel: "weixin" });
    assert.equal(ack51.intent, "director_completion_confirmed");
    assert.equal(svc51.peekPendingConfirmedStatusProjects().includes("local:local-mac:p11-demo"), true);
    assert.equal(confirmRepoStatusMarkdownFile(s51Repo, { confirmedBy: "owner@weixin", confirmedAtIso: "2026-11-30T10:06:00+08:00" }).ok, true);
    assert.equal(fs.readFileSync(path.join(s51Repo, "STATUS.md"), "utf8").includes("review_state: confirmed"), true);
    svc51.dispose();
  } finally {
    fs.rmSync(s51Dir, { recursive: true, force: true });
  }
}

console.log(
  "verify:sugent — 全部核心契约断言通过 (M1.1–M1.6 / M2.1 / Cowork 联邦 / P0 Broker + P1 幕僚耳麦 + P2 BYOK 诊断与零知识加密同步 / Sprint 1–3 / M1–M4 Vibe Coding 闭环 / 能力自感知与全文读取 / 形象工坊与桌宠契约 / M-Auto 1–4 双环自治与 SIM 演进 / M1–M3 全量模型同步与经验驱动自适应路由 / L0–L3 分层热启动与热更新 / Wave P0 双脑归一与宿主主循环合龙 / GCE 常驻中枢与微信单持有者舰队桥接 / Wave P1 零填表冷启动、ACP 编码军团与隐藏快照防呆 / Wave P2 合盖离线韧性、微信 3 秒转发参谋与端-边联邦标杆武器包 / 云端唯一大脑、跨天全渠道对话记忆与多节点边缘触手中枢 / Wave P3 双微信号前店后厂、助理无头边车与项目群静默纪要 / 人机混合项目规划与现实待办闭环 / Duo 双人关系幕僚与记忆晶化隔离契约 / Wave P4 全量合龙: 记忆回流、五维立体图谱、硅基个体心智核、半透认知膜与无损同步 / Wave P5 全面跃迁: 原生五平面 E2EE v2 漫游、混合语义 RRF 与 S0->S3 原话溯源、全表面参谋与 M5 外事半透膜、双人自动候选星晶与 M3 护窗及三层校准评测飞轮 / 零盲区全量路线图树与 DSH steward_fleet 桥接 / Wave P6 全景知己意识统合、双人主权回流与准则自治 / Wave P7 总导演研发闭环与 Antigravity 原生编排协同 / 滚动升级无感抗断与网页对话防丢待发箱 / P7.4 云端直发发射器与回执可观测 / Wave P8 Gemini App @Sugent Connected MCP 实时双向协同与 Takeout 历史回填 / Wave P9.0 四项 P0 安全止血、云端直发续跑焊死与 Atlas 零衰减向量 LRU / Wave P9.1 10->3 存储合龙与跨年原话 FTS5 零堆缓存、统一策略预检微内核、Promotable 防顺杆爬与 <=8KB 声明式领域包 / Wave P9.2 安全信封轻量直搜、单槽 BDI 三速内生自驱、7天轻探引子与 3 行单选卡闭环 / Andy-web P3.2 Topic Sparks 选题池与 Canon 真站签发 / Wave P9.3 诚实评测四盲区清零、384d×2000节点压测、SIM回归隔离与 #/steward 只读前置遥测 / Wave P9.4 实盘止血收口: 54k快查与Web原话召回、agentapi排障与云端兜底、免打扰不丢回执、网页贴图与代理首包超时 / Wave P9.5 双人空间生产回流加固: partnerLabels金丝雀防误伤、SSE防挂死、looksDuoSecret、/duo/sync幂等存量回填与桥接诊断遥测 / Wave P10 环境自感知、Ed25519委派作用域RBAC与跨舱IFC、硅基多目标并行确定性扇入归并、防回音室派生回写与五维诚实评测门禁 / custom-openai 生图工具直连路由契约 / Needs you 参谋决策闭环与侧栏并行多对话线程契约 / 本地 Antigravity 桌面桥接边车与 CLI 假完工拦截契约 / Wave P11 回归私人幕僚本位、离座对讲桥与 Needs you 验收回环)",
);





