// Sugent steward fleet loopback bridge plugin for DSH SuperAgent.
// Exposes `steward_fleet` in owner DM conversations via host /dsh/steward-fleet (never in group chats).
let defineTool = (spec) => spec
try {
  ;({ defineTool } = await import('@deepseek-ai/dsh-tools'))
} catch {
  // Unit-test fallback when dsh-runtime/node_modules is not bundled yet
}

export const name = 'amb-steward-fleet'
export const inject = ['tools']

function bridge() {
  const url = process.env.AMB_BRIDGE_URL
  const token = process.env.AMB_BRIDGE_TOKEN
  if (!url || !token) return undefined
  return async (path, body, signal) => {
    const res = await fetch(url + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    if (!res.ok) throw new Error(`bridge ${path} ${res.status}`)
    return res.json()
  }
}

export function apply(ctx) {
  const call = bridge()
  if (!call) return
  const botId = process.env.AMB_BOT_ID ?? ''

  ctx.tools.register(defineTool({
    name: 'steward_fleet',
    description:
      'Query /ops + edge status, TASKS.md, roadmap, owner portrait, Atlas/chat recall, Think Tank, Avatar Studio, WeChat envoy, goals, concierge messages, authorized files, airtoken_ops, model_routing, search_web_brief, todos, decision_hub, or dispatch_coding.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['overview', 'read_doc', 'panoramic_portrait', 'recall_memory', 'recall_chat_history', 'curate_historical_memory', 'dispatch_coding', 'delegate_local_task', 'upsert_todo', 'list_todos', 'complete_todo', 'director_synergy', 'think_tank', 'decision_hub', 'avatar_studio', 'wechat_envoy', 'manage_goals', 'concierge_messages', 'read_authorized_file', 'connected_folders', 'airtoken_ops', 'model_routing', 'search_web_brief'],
        description: 'Operation to perform.',
      },
      projectQuery: {
        type: 'string',
        description: 'Project name/slug filter or target.',
      },
      additionalProjects: {
        type: 'array',
        items: { type: 'string' },
        description: 'Extra repo keys for multi-repo dispatch_coding.',
      },
      subAction: {
        type: 'string',
        description: 'Sub-action for director_synergy, think_tank, decision_hub, or avatar_studio (list|generate|import|activate|customize|delete).',
      },
      sparkId: { type: 'string', description: 'Spark ID (SPK-...) for think_tank.' },
      targetKind: { type: 'string', description: 'think_tank genre or avatar_studio layout (grid_3x3|grid_3x2|single).' },
      sourceKind: { type: 'string', description: 'Spark source kind: sugent_chat, gemini_drop, public_signal, or manual.' },
      counterIntuitiveHook: { type: 'string', description: 'Counter-intuitive insight angle for think_tank capture_spark.' },
      evidenceAnchor: { type: 'string', description: 'Evidence or ledger excerpt for think_tank capture_spark.' },
      ownerTake: { type: 'string', description: 'Owner first-hand verdict/notes for think_tank select_spark.' },
      markdownBody: { type: 'string', description: 'Full markdown body for think_tank propose_draft.' },
      carbonVerdict: { type: 'string', description: 'Carbon verdict for think_tank propose_draft.' },
      siliconAnalysis: { type: 'string', description: 'Silicon analysis summary for think_tank propose_draft.' },
      slug: { type: 'string', description: 'URL slug for think_tank propose_draft / publish_confirmed.' },
      ownerConfirmedHash: { type: 'string', description: 'Owner confirmation hash required for think_tank publish_confirmed.' },
      pauseId: { type: 'string', description: 'Optional pauseId for director_synergy respond_pause.' },
      releaseId: { type: 'string', description: 'Optional releaseId for director_synergy approve_release.' },
      replyText: { type: 'string', description: 'Owner reply or proxy correction text for director_synergy.' },
      topicKey: { type: 'string', description: 'Optional topicKey for director_synergy correct_proxy.' },
      query: {
        type: 'string',
        description: 'Search query for recall_memory or recall_chat_history across StereoscopicAtlas, 5D ledger, Duo space, and cross-year chat transcripts.',
      },
      channel: {
        type: 'string',
        enum: ['all', 'weixin', 'web', 'feishu', 'gemini_app', 'footprint'],
        description: "Optional channel filter for recall_chat_history (default 'all'; use 'footprint' for cold YouTube/Search activity footprints).",
      },
      daysBack: {
        type: 'number',
        description: 'Optional lookback days window for recall_chat_history (omit to search all cross-year history when query is provided).',
      },
      limit: {
        type: 'number',
        description: 'Optional result limit for recall_chat_history or think_tank list_sparks.',
      },
      docPath: {
        type: 'string',
        description: 'Relative path for read_doc (ROADMAP.md/TASKS.md/STATUS.md) or workspace image path (inbox/xxx.jpg) for avatar_studio.',
      },
      todoQuery: {
        type: 'string',
        description: 'Todo id, roadmap code (e.g. P3.5), or unique substring for complete_todo.',
      },
      summary: {
        type: 'string',
        description: 'Todo description for upsert_todo.',
      },
      dueAt: {
        type: 'string',
        description: 'Due/wakeup time for upsert_todo: relative (e.g. "in 3m", "3分钟后") or "YYYY-MM-DD HH:MM" / ISO.',
      },
      snoozeUntil: {
        type: 'string',
        description: 'Optional snooze-until wakeup time for upsert_todo (marks todo snoozed until this exact time/date).',
      },
      counterparty: {
        type: 'string',
        description: 'Optional counterparty name for upsert_todo (defaults to 主理人).',
      },
      direction: {
        type: 'string',
        enum: ['i_owe', 'waiting_for', 'expiring', 'inbound', 'outbound', 'mutual'],
        description: 'Optional direction for upsert_todo (defaults to i_owe).',
      },
      title: {
        type: 'string',
        description: 'Short task title for dispatch_coding.',
      },
      prompt: {
        type: 'string',
        description: 'Full coding task instructions for dispatch_coding.',
      },
      targetNodeId: {
        type: 'string',
        description: 'Optional target node id for dispatch_coding (e.g. local-mac for local Antigravity, cloud-hub or antigravity-remote for cloud Antigravity Remote sandbox).',
      },
      executionTarget: {
        type: 'string',
        enum: ['auto', 'local', 'cloud'],
        description: 'Optional explicit execution target for dispatch_coding: local (local Antigravity), cloud (Antigravity Remote cloud sandbox), or auto.',
      },
      remoteProject: {
        type: 'string',
        description: 'Optional exact Antigravity Cloud project Name or UUID for cloud dispatch_coding (prevents falling back into a blank CLI Project).',
      },
      decisionId: {
        type: 'string',
        description: 'Decision ID from Needs you (for decision_hub inspect/act).',
      },
      decisionAction: {
        type: 'string',
        description: 'Action ID to execute for decision_hub act (e.g. approve, deny, send_a, send_b, opt_1, confirmed).',
      },
      customText: {
        type: 'string',
        description: 'Optional custom answer or reply draft for decision_hub act or concierge_messages.',
      },
      peerQuery: { type: 'string', description: 'Peer filter for wechat_envoy or concierge_messages.' },
      directive: { type: 'string', description: 'Standing directive for wechat_envoy steer_peer or model_routing.' },
      immediateMessage: { type: 'string', description: 'Immediate reply text for wechat_envoy steer_peer.' },
      groupId: { type: 'string', description: 'Group chat ID for wechat_envoy.' },
      groupName: { type: 'string', description: 'Group chat name for wechat_envoy.' },
      digestId: { type: 'string', description: 'Group digest ID for wechat_envoy approve/dismiss.' },
      filePath: { type: 'string', description: 'File path for read_authorized_file.' },
      fileQuery: { type: 'string', description: 'File search query for read_authorized_file.' },
      offsetChars: { type: 'number', description: 'Char offset for read_authorized_file.' },
      maxChars: { type: 'number', description: 'Max chars for read_authorized_file.' },
      strategy: { type: 'string', description: 'Routing strategy (quota_saver|balanced|quality_first) or airtoken mode.' },
      mode: { type: 'string', description: 'Model routing mode or AirToken mode.' },
      overridePushback: { type: 'boolean', description: 'Owner consciously overrides earnest pushback on dispatch_coding.' },
      instruction: { type: 'string', description: 'Detailed execution instructions for delegate_local_task.' },
      requireDesktopGui: { type: 'boolean', description: 'Whether delegate_local_task needs macOS GUI access.' },
      folderId: { type: 'string', description: 'Connected Folder ID for connected_folders (list|read_file|write_doc|undo_snapshot).' },
      relativePath: { type: 'string', description: 'Relative file path within the Connected Folder.' },
      content: { type: 'string', description: 'Document content for connected_folders write_doc.' },
      snapshotId: { type: 'string', description: 'Snapshot ID for connected_folders undo_snapshot.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    execute: async (args, exec) => {
      const sessionId = String(exec.agent?.session?.id ?? '')
      const r = await call('/dsh/steward-fleet', { botId, sessionId, op: args.action, args }, exec.signal)
      return { text: JSON.stringify(r, null, 2) }
    },
  }))
}
