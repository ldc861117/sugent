/**
 * Direct `atlas.db` host storage adapter & edge queries (`src/sugent/host/atlas-host-store.ts`).
 *
 * Replaces 6 loose host sidecar JSON files with `atlas_kv_store` (namespace `steward_host`),
 * with transparent one-time read-only migration if legacy JSON files already exist on disk,
 * and queries `atlas_edges` directly instead of maintaining parallel KG read bridges.
 */
import fs from "node:fs";
import type { KGEdge, SugentKnowledgeGraph } from "../knowledge-graph.js";
import type { OpsStewardPendingSnapshot } from "../ops-bridge-client.js";
import type { CadenceBudgetState, CadenceBudgetStoragePort } from "../proactive-cadence.js";
import type { StereoscopicAtlas } from "../stereoscopic-atlas.js";

const HOST_KV_NAMESPACE = "steward_host";

export interface HostPrefsState {
  quietHoursActive?: boolean;
}

export interface HostPulseState {
  lastMorningDateKey?: string;
  lastGardenerAtMs?: number;
  prevSurpriseMomentum?: number;
  notifiedExactWakeups?: string[];
}

export interface OpsCommitmentMetaEntry {
  updatedAt: string;
  projectKey?: string;
  projectName?: string;
  roadmapItemId?: string;
  nextAiHint?: string;
  status: string;
}

function readLegacyJson<T>(filePath: string | undefined): T | undefined {
  if (!filePath) return undefined;
  try {
    if (!fs.existsSync(filePath)) return undefined;
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (!raw) return undefined;
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export class AtlasHostStateStore {
  constructor(
    private readonly atlas: StereoscopicAtlas,
    private readonly nowIsoFn: () => string,
  ) {}

  private loadWithLegacyFallback<T>(key: string, legacyFilePath?: string): T | undefined {
    const rec = this.atlas.getKvRecord<T>(HOST_KV_NAMESPACE, key);
    if (rec?.payload !== undefined) return rec.payload;
    const legacy = readLegacyJson<T>(legacyFilePath);
    if (legacy !== undefined) {
      try {
        this.atlas.upsertKvRecord(HOST_KV_NAMESPACE, key, legacy, this.nowIsoFn(), false);
      } catch {
        /* ignore fallback persist errors */
      }
    }
    return legacy;
  }

  private saveKv(key: string, payload: unknown): void {
    this.atlas.upsertKvRecord(HOST_KV_NAMESPACE, key, payload, this.nowIsoFn(), false);
  }

  getJson<T>(key: string): T | undefined {
    try {
      return this.atlas.getKvRecord<T>(HOST_KV_NAMESPACE, key)?.payload;
    } catch {
      return undefined;
    }
  }

  setJson(key: string, payload: unknown): void {
    try {
      this.saveKv(key, payload);
    } catch {
      /* ignore db closed during teardown */
    }
  }

  createCadenceBudgetPort(legacyFilePath?: string): CadenceBudgetStoragePort {
    return {
      load: () => this.loadWithLegacyFallback<CadenceBudgetState>("cadence_budget", legacyFilePath),
      save: (state) => {
        try {
          this.saveKv("cadence_budget", state);
        } catch {
          /* ignore db closed during teardown */
        }
      },
    };
  }

  loadViewedWatermarks(legacyFilePath?: string): Record<string, number> {
    const parsed = this.loadWithLegacyFallback<Record<string, unknown>>("viewed_sessions", legacyFilePath);
    const out: Record<string, number> = {};
    if (!parsed || typeof parsed !== "object") return out;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
    return out;
  }

  saveViewedWatermarks(watermarks: Record<string, number>): void {
    this.saveKv("viewed_sessions", watermarks);
  }

  loadPrefs(legacyFilePath?: string): HostPrefsState {
    const parsed = this.loadWithLegacyFallback<HostPrefsState>("steward_prefs", legacyFilePath);
    return parsed && typeof parsed === "object" ? parsed : {};
  }

  savePrefs(prefs: HostPrefsState): void {
    this.saveKv("steward_prefs", prefs);
  }

  loadPulseState(legacyFilePath?: string): HostPulseState {
    const raw = this.loadWithLegacyFallback<Record<string, unknown>>("pulse_state", legacyFilePath);
    if (!raw || typeof raw !== "object") return {};
    const notifiedExactWakeups = Array.isArray(raw.notifiedExactWakeups)
      ? raw.notifiedExactWakeups.filter((x): x is string => typeof x === "string" && x.length > 0).slice(-100)
      : undefined;
    return {
      ...(typeof raw.lastMorningDateKey === "string" ? { lastMorningDateKey: raw.lastMorningDateKey } : {}),
      ...(typeof raw.lastGardenerAtMs === "number" ? { lastGardenerAtMs: raw.lastGardenerAtMs } : {}),
      ...(typeof raw.prevSurpriseMomentum === "number" ? { prevSurpriseMomentum: raw.prevSurpriseMomentum } : {}),
      ...(notifiedExactWakeups && notifiedExactWakeups.length > 0 ? { notifiedExactWakeups } : {}),
    };
  }

  savePulseState(state: HostPulseState): void {
    this.saveKv("pulse_state", state);
  }

  loadOpsCommitmentsMeta(legacyFilePath?: string): Record<string, OpsCommitmentMetaEntry> {
    const parsed = this.loadWithLegacyFallback<Record<string, OpsCommitmentMetaEntry>>("ops_commitments_meta", legacyFilePath);
    return parsed && typeof parsed === "object" ? parsed : {};
  }

  saveOpsCommitmentsMeta(meta: Record<string, OpsCommitmentMetaEntry>): void {
    this.saveKv("ops_commitments_meta", meta);
  }

  loadRemoteOpsSnapshot(legacyFilePath?: string): OpsStewardPendingSnapshot | undefined {
    const parsed = this.loadWithLegacyFallback<OpsStewardPendingSnapshot>("ops_remote_snapshot", legacyFilePath);
    return parsed && Array.isArray(parsed.projects) ? parsed : undefined;
  }

  saveRemoteOpsSnapshot(snapshot: OpsStewardPendingSnapshot): void {
    this.saveKv("ops_remote_snapshot", snapshot);
  }

  clearRemoteOpsSnapshot(): void {
    this.atlas.deleteKvRecord(HOST_KV_NAMESPACE, "ops_remote_snapshot");
  }
}

export function readTrustTierStatsFromAtlas(
  atlas: StereoscopicAtlas,
  fallbackKg?: SugentKnowledgeGraph,
): { activeTierEdges: number; supersededTierEdges: number } {
  let activeTierEdges = 0;
  let supersededTierEdges = 0;
  try {
    const db = atlas.getDatabaseHandle();
    const row = db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN superseded_at IS NULL THEN 1 ELSE 0 END), 0) AS active_count,
           COALESCE(SUM(CASE WHEN superseded_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS superseded_count
         FROM atlas_edges
         WHERE relation = 'has_trust_tier'`,
      )
      .get() as { active_count?: number; superseded_count?: number } | undefined;
    activeTierEdges = Number(row?.active_count ?? 0);
    supersededTierEdges = Number(row?.superseded_count ?? 0);
  } catch {
    activeTierEdges = 0;
    supersededTierEdges = 0;
  }
  if (activeTierEdges === 0 && supersededTierEdges === 0 && fallbackKg) {
    const legacy = fallbackKg.allEdges().filter((e) => e.relation === "has_trust_tier");
    activeTierEdges = legacy.filter((e) => !e.supersededAt).length;
    supersededTierEdges = legacy.filter((e) => Boolean(e.supersededAt)).length;
  }
  return { activeTierEdges, supersededTierEdges };
}

export function readActiveKgEdgesFromAtlas(
  atlas: StereoscopicAtlas,
  fallbackKg?: SugentKnowledgeGraph,
): KGEdge[] {
  const byId = new Map<string, KGEdge>();
  try {
    const db = atlas.getDatabaseHandle();
    const rows = db
      .prepare(
        `SELECT id, from_id, relation, to_id, weight, source, valid_from, updated_at
         FROM atlas_edges
         WHERE superseded_at IS NULL
         ORDER BY updated_at DESC`,
      )
      .all() as Array<{
      id: string;
      from_id: string;
      relation: string;
      to_id: string;
      weight: number;
      source: string;
      valid_from: string;
      updated_at: string;
    }>;
    for (const r of rows) {
      byId.set(r.id, {
        id: r.id,
        from: r.from_id,
        relation: r.relation,
        to: r.to_id,
        weight: r.weight,
        source: r.source,
        validFrom: r.valid_from,
        updatedAt: r.updated_at,
      });
    }
  } catch {
    /* ignore closed atlas handle */
  }
  if (fallbackKg) {
    for (const edge of fallbackKg.activeEdges()) {
      if (!byId.has(edge.id)) byId.set(edge.id, edge);
    }
  }
  return Array.from(byId.values());
}
