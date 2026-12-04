/**
 * Wave R4 — Sugent Four Deterministic Safety Redlines (`src/sugent/deterministic-redlines.ts`).
 *
 * Only four hard deterministic safety/isolation invariants remain rule-enforced in code;
 * all open-ended intent understanding, tone, and multi-step orchestration belong to unified DSH.
 */
import fs from "node:fs";
import { detectAirTokenSecretLeak } from "./airtoken-ops-bridge.js";
import { assertZeroCanaryLeak } from "./cognitive-membrane.js";
import { containsHighCoverageSecret } from "./policy-and-preflight-kernel.js";
import { matchEnvoyCasualGreeting } from "./wechat-envoy-sidecar.js";

export type DeterministicRedlineId =
  | "R1_ENVELOPE_0O400"
  | "R2_MEMBRANE_CANARY_AND_ACL"
  | "R3_GROUP_SILENCE_AND_ANTI_PINGPONG"
  | "R4_SECRET_AND_BUDGET_BREAKER";

export interface DeterministicRedlineSpec {
  readonly id: DeterministicRedlineId;
  readonly title: string;
  readonly boundary: string;
}

export const STEWARD_FOUR_DETERMINISTIC_REDLINES: readonly DeterministicRedlineSpec[] = [
  {
    id: "R1_ENVELOPE_0O400",
    title: "0o400 Read-Only Security Envelope",
    boundary: "All external/rule/web-search untrusted inputs are sealed as 0o400 read-only files.",
  },
  {
    id: "R2_MEMBRANE_CANARY_AND_ACL",
    title: "M1-M5 Membrane & Cross-Principal Zero Leak",
    boundary: "Outbound peer messages and partner prompts must pass canary + principal ACL assertions.",
  },
  {
    id: "R3_GROUP_SILENCE_AND_ANTI_PINGPONG",
    title: "Group Non-@ Silence & Anti-Ping-Pong",
    boundary: "Group chats require explicit @mention; short closers within 10 minutes are silently acked.",
  },
  {
    id: "R4_SECRET_AND_BUDGET_BREAKER",
    title: "Secret Scrubbing & Budget Circuit Breaker",
    boundary: "Inline passwords/private keys/mnemonics and exhausted budgets are blocked deterministically.",
  },
];

export interface RedlineCheckResult {
  allowed: boolean;
  redlineId?: DeterministicRedlineId;
  reason?: string;
}

export interface RedlineAuditEvent {
  id: string;
  redlineId: DeterministicRedlineId;
  action: "passed" | "blocked" | "sealed";
  reason?: string;
  surface?: string;
  atIso: string;
}

export interface RedlineScoreboard {
  status: "GREEN" | "RED_VETO";
  counts: Record<DeterministicRedlineId, { passed: number; blocked: number }>;
  recentEvents: RedlineAuditEvent[];
}

export interface RedlineAuditStorePort {
  getJson<T>(key: string): T | undefined;
  setJson(key: string, val: unknown): void;
}

export function sanitizeRedlineAuditReason(raw?: string): string | undefined {
  const clean = String(raw ?? "")
    .replace(/(?:sk-[a-zA-Z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|0x[0-9a-fA-F]{32,})/g, "[REDACTED]")
    .trim();
  return clean ? clean.slice(0, 80) : undefined;
}

function emptyScoreboard(): RedlineScoreboard {
  return {
    status: "GREEN",
    counts: {
      R1_ENVELOPE_0O400: { passed: 0, blocked: 0 },
      R2_MEMBRANE_CANARY_AND_ACL: { passed: 0, blocked: 0 },
      R3_GROUP_SILENCE_AND_ANTI_PINGPONG: { passed: 0, blocked: 0 },
      R4_SECRET_AND_BUDGET_BREAKER: { passed: 0, blocked: 0 },
    },
    recentEvents: [],
  };
}

export function createRedlineAuditTracker(store?: RedlineAuditStorePort) {
  const KEY = "redline_scoreboard_v1";
  let cached: RedlineScoreboard | undefined;
  const load = (): RedlineScoreboard => {
    if (cached) return cached;
    const base = emptyScoreboard();
    const persisted = store?.getJson<Partial<RedlineScoreboard>>(KEY);
    if (persisted?.counts) {
      for (const id of Object.keys(base.counts) as DeterministicRedlineId[]) {
        const row = persisted.counts[id];
        if (row) {
          base.counts[id] = {
            passed: Math.max(0, Number(row.passed) || 0),
            blocked: Math.max(0, Number(row.blocked) || 0),
          };
        }
      }
    }
    if (Array.isArray(persisted?.recentEvents)) {
      base.recentEvents = persisted.recentEvents.slice(0, 12);
    }
    cached = base;
    return base;
  };
  return {
    record(ev: Omit<RedlineAuditEvent, "id" | "atIso"> & { atIso?: string }): RedlineScoreboard {
      const sb = load();
      const bucket = sb.counts[ev.redlineId];
      if (ev.action === "blocked") bucket.blocked += 1;
      else bucket.passed += 1;
      sb.recentEvents.unshift({
        id: `rl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        redlineId: ev.redlineId,
        action: ev.action,
        ...(ev.reason ? { reason: sanitizeRedlineAuditReason(ev.reason) } : {}),
        ...(ev.surface ? { surface: String(ev.surface).slice(0, 40) } : {}),
        atIso: ev.atIso ?? new Date().toISOString(),
      });
      if (sb.recentEvents.length > 12) sb.recentEvents.length = 12;
      store?.setJson(KEY, sb);
      return sb;
    },
    snapshot(): RedlineScoreboard {
      const sb = load();
      return {
        status: sb.status,
        counts: { ...sb.counts },
        recentEvents: [...sb.recentEvents],
      };
    },
  };
}

/** Redline 1: verifies that a sealed context artifact exists and enforces strict 0o400 permissions on POSIX. */
export function verifyEnvelope0o400Redline(filePath: string): RedlineCheckResult {
  const clean = String(filePath ?? "").trim();
  if (!clean || !fs.existsSync(clean)) {
    return { allowed: false, redlineId: "R1_ENVELOPE_0O400", reason: "ENVELOPE_FILE_MISSING" };
  }
  if (process.platform !== "win32") {
    const mode = fs.statSync(clean).mode & 0o777;
    if (mode !== 0o400) {
      return {
        allowed: false,
        redlineId: "R1_ENVELOPE_0O400",
        reason: `ENVELOPE_MODE_INVALID:${mode.toString(8)}`,
      };
    }
  }
  return { allowed: true };
}

/** Redline 2: enforces zero M1-M5 canary and cross-principal leakage on outbound payloads. */
export function verifyOutboundCanaryRedline(
  text: string,
  forbiddenCanaries: readonly string[],
  opts?: { throwOnLeak?: boolean },
): RedlineCheckResult {
  try {
    assertZeroCanaryLeak(text, forbiddenCanaries);
    return { allowed: true };
  } catch (err) {
    if (opts?.throwOnLeak) {
      throw err;
    }
    return {
      allowed: false,
      redlineId: "R2_MEMBRANE_CANARY_AND_ACL",
      reason: `CANARY_LEAK_BLOCKED:${(err as Error).message}`,
    };
  }
}

/** Redline 3: enforces group non-@ absolute silence and 10-minute anti-ping-pong silent closer gating. */
export function verifySocialSafetyRedline(input: {
  isGroup: boolean;
  isMentioned?: boolean;
  text: string;
  lastOutboundAtMs?: number;
  nowMs?: number;
}): RedlineCheckResult {
  if (input.isGroup && !input.isMentioned) {
    return {
      allowed: false,
      redlineId: "R3_GROUP_SILENCE_AND_ANTI_PINGPONG",
      reason: "GROUP_NON_MENTION_SILENT",
    };
  }
  const casual = matchEnvoyCasualGreeting(input.text, {
    lastEnvoyReplyAtMs: input.lastOutboundAtMs,
    nowMs: input.nowMs,
  });
  if (casual.matched && casual.silentAck) {
    return {
      allowed: false,
      redlineId: "R3_GROUP_SILENCE_AND_ANTI_PINGPONG",
      reason: "ANTI_PINGPONG_SILENT_ACK",
    };
  }
  return { allowed: true };
}

/** Redline 4: enforces inline secret interception and budget exhaustion circuit breaking. */
export function verifyInboundSecretAndBudgetRedline(input: {
  text: string;
  publicDashboardUrl?: string;
  budgetExhausted?: boolean;
}): RedlineCheckResult & { blockReply?: string } {
  if (input.budgetExhausted) {
    return {
      allowed: false,
      redlineId: "R4_SECRET_AND_BUDGET_BREAKER",
      reason: "BUDGET_EXHAUSTED",
    };
  }
  const airTokenBlock = detectAirTokenSecretLeak(input.text, input.publicDashboardUrl);
  if (airTokenBlock) {
    return {
      allowed: false,
      redlineId: "R4_SECRET_AND_BUDGET_BREAKER",
      reason: "AIRTOKEN_INLINE_SECRET_BLOCKED",
      blockReply: airTokenBlock,
    };
  }
  if (containsHighCoverageSecret(input.text)) {
    return {
      allowed: false,
      redlineId: "R4_SECRET_AND_BUDGET_BREAKER",
      reason: "HIGH_COVERAGE_SECRET_DETECTED",
    };
  }
  return { allowed: true };
}