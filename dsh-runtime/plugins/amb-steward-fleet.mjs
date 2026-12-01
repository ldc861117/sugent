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
      'Query real-time /ops + edge project status, gitSyncAlerts, TASKS.md queue, full roadmap stages/items, holistic owner portrait, Duo/Atlas memory, cross-channel/cross-year chat transcripts (recall_chat_history), and Topic Sparks / Think Tank publishing pipeline (think_tank); read sanitized governance docs; upsert/list/complete human todos with timed wakeup; or dispatch coding tasks.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['overview', 'read_doc', 'panoramic_portrait', 'recall_memory', 'recall_chat_history', 'dispatch_coding', 'upsert_todo', 'list_todos', 'complete_todo', 'director_synergy', 'think_tank', 'decision_hub'],
        description: 'Operation: overview, read_doc, panoramic_portrait, recall_memory, recall_chat_history, dispatch_coding, upsert_todo, list_todos, complete_todo, director_synergy, think_tank, or decision_hub.',
      },
      projectQuery: {
        type: 'string',
        description: 'Project name/slug filter or target (e.g. Andy-web, self-a-web, sugent, airtoken).',
      },
      additionalProjects: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional extra repo names/keys when dispatch_coding spans multiple coupled repositories.',
      },
      subAction: {
        type: 'string',
        description: 'Sub-action for director_synergy (status, respond_pause, respond_completion, approve_release, correct_proxy, audit_closeout) or think_tank (capture_spark, list_sparks, weekly_brief, select_spark, propose_draft, publish_confirmed).',
      },
      sparkId: { type: 'string', description: 'Topic spark ID (SPK-...) for think_tank select_spark.' },
      targetKind: { type: 'string', description: 'Target publication genre for think_tank: insight_essay, tombstone, or radio_log.' },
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
        enum: ['all', 'weixin', 'web', 'feishu', 'gemini_app'],
        description: 'Optional channel filter for recall_chat_history (default all).',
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
        description: 'Relative markdown path for read_doc (default ROADMAP.md; also TASKS.md, STATUS.md, AGENTS.md, docs/plans/<file>.md).',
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
        description: 'Optional custom answer or reply draft for decision_hub act.',
      },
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
