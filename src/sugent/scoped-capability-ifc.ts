/**
 * Wave P10.0 — Scoped Delegated RBAC × Cross-Compartment IFC Kernel
 * (`src/sugent/scoped-capability-ifc.ts`)
 *
 * Zero external runtime dependencies (Node >=22.13 `node:crypto`, `node:sqlite`, `node:fs`, `node:path`).
 * Physically holds ZERO reference to `StereoscopicAtlas`.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign as edSign,
  verify as edVerify,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { containsHighCoverageSecret, looksDuoSecret } from "./policy-and-preflight-kernel.js";

// ============================================================================
// 1. Core Types & Lattice Constants
// ============================================================================

export type ExecutionCompartment =
  | "personal_memory"
  | "life_steward"
  | "domain_work"
  | "dev_ops"
  | "public_egress";

export type ProvenanceAuthorKind = "human_authored" | "agent_derived" | "external_system";

export type SecrecyTier =
  | "public"
  | "domain_scoped"
  | "owner_private"
  | "third_party_restricted"
  | "forbidden_literal";

export type IntegrityTier =
  | "untrusted_external"
  | "agent_derived"
  | "deterministic_tool"
  | "owner_direct";

export type CapabilityOperation =
  | "read_manifest"
  | "read_changes"
  | "write_derived"
  | "query_diagnostics";

export const EXECUTION_COMPARTMENTS: readonly ExecutionCompartment[] = [
  "personal_memory",
  "life_steward",
  "domain_work",
  "dev_ops",
  "public_egress",
];

export const CAPABILITY_OPERATIONS: readonly CapabilityOperation[] = [
  "read_manifest",
  "read_changes",
  "write_derived",
  "query_diagnostics",
];

export const SECRECY_TIER_RANK: Readonly<Record<SecrecyTier, number>> = {
  public: 0,
  domain_scoped: 1,
  owner_private: 2,
  third_party_restricted: 3,
  forbidden_literal: 4,
};

export const INTEGRITY_TIER_RANK: Readonly<Record<IntegrityTier, number>> = {
  untrusted_external: 0,
  agent_derived: 1,
  deterministic_tool: 2,
  owner_direct: 3,
};

export const CAPABILITY_TOKEN_PREFIX = "sgcap_v1.";
export const DEFAULT_CAPABILITY_TTL_SEC = 300;
export const DEFAULT_CAPABILITY_MAX_DEPTH = 3;
export const DEFAULT_DEVOPS_SCRATCH_TTL_MS = 72 * 60 * 60 * 1000;

export interface ScopedAgentCapabilityClaims {
  jti: string;
  sub: `owner:${string}`;
  act: { sub: `sugent:${string}`; chain?: string[] };
  aud: string;
  compartment: ExecutionCompartment;
  allowedOps: readonly CapabilityOperation[];
  collections: readonly string[];
  maxSecrecy: SecrecyTier;
  expEpochSec: number;
  delDepth: number;
  delMaxDepth: number;
}

export interface NonMalleableIfcStamp {
  readonly compartment: ExecutionCompartment;
  readonly secrecy: SecrecyTier;
  readonly integrity: IntegrityTier;
  readonly originChannel: string;
  readonly independentPrincipals: readonly string[];
  readonly prevVerdictHash: string;
}

export interface CanonicalProvenanceEnvelope {
  sourceId: string;
  collectionId: string;
  recordId: string;
  authorKind: ProvenanceAuthorKind;
  sourceContentHash: string;
  idempotencyKey: string;
  compartment: ExecutionCompartment;
  secrecy: SecrecyTier;
  integrity: IntegrityTier;
  originChannel: string;
  capabilityJti: string;
}

export class CapabilityTokenError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "CapabilityTokenError";
    this.code = code;
  }
}

const COMPARTMENT_SET = new Set<string>(EXECUTION_COMPARTMENTS);
const OPERATION_SET = new Set<string>(CAPABILITY_OPERATIONS);
const SECRECY_SET = new Set<string>(Object.keys(SECRECY_TIER_RANK));

export function createNonMalleableIfcStamp(input: NonMalleableIfcStamp): NonMalleableIfcStamp {
  return Object.freeze({
    compartment: input.compartment,
    secrecy: input.secrecy,
    integrity: input.integrity,
    originChannel: input.originChannel.trim(),
    independentPrincipals: Object.freeze([...input.independentPrincipals]),
    prevVerdictHash: input.prevVerdictHash,
  });
}

// ============================================================================
// 2. Canonical JSON, Pure Human Content Hash & Anti-Echo-Chamber Watermark
// ============================================================================

/**
 * Deterministic sorted-key JCS-like serializer (no insignificant whitespace).
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? "null" : canonicalJsonStringify(item)));
    return `[${items.join(",")}]`;
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const v = rec[key];
      if (v === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${canonicalJsonStringify(v)}`);
    }
    return `{${parts.join(",")}}`;
  }
  return "null";
}

export function computeIfcVerdictHash(stamp: NonMalleableIfcStamp): string {
  return createHash("sha256").update(canonicalJsonStringify(stamp), "utf8").digest("hex");
}

const DERIVED_OR_VOLATILE_EXACT_KEYS = new Set<string>([
  "updated_at",
  "updatedAt",
  "aiSummary",
  "aiTags",
  "aiCrystallization",
  "derived",
  "generatorVersion",
  "generator_version",
  "sourceContentHash",
  "source_content_hash",
  "sugentDerived",
  "sugent_derived",
  "updated_by_actor",
  "updatedByActor",
]);

function isDerivedOrVolatileKey(key: string): boolean {
  return (
    DERIVED_OR_VOLATILE_EXACT_KEYS.has(key) ||
    key.startsWith("ai_") ||
    key.startsWith("derived_") ||
    key.startsWith("sugent_derived") ||
    key.startsWith("sugentDerived")
  );
}

function stripDerivedValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripDerivedValue(item));
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isDerivedOrVolatileKey(k)) continue;
      out[k] = stripDerivedValue(v);
    }
    return out;
  }
  return value;
}

export function stripDerivedFieldsForIngestion<T extends Record<string, unknown>>(
  record: T,
): Record<string, unknown> {
  return stripDerivedValue(record) as Record<string, unknown>;
}

function normalizeHumanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

function normalizeHumanValue(value: unknown): unknown {
  if (typeof value === "string") return normalizeHumanText(value);
  if (Array.isArray(value)) return value.map((item) => normalizeHumanValue(item));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = normalizeHumanValue(v);
    }
    return out;
  }
  return value;
}

/**
 * Computes a 64-char SHA-256 hex digest strictly over human-authored fields,
 * invariant to `updated_at`/`updatedAt` or any AI-derived field mutations.
 */
export function computeHumanOnlyContentHash(
  record: Record<string, unknown>,
  humanFields?: readonly string[],
): string {
  let target: Record<string, unknown>;
  if (humanFields && humanFields.length > 0) {
    target = {};
    for (const field of humanFields) {
      if (Object.prototype.hasOwnProperty.call(record, field) && record[field] !== undefined) {
        target[field] = record[field];
      }
    }
  } else {
    target = stripDerivedFieldsForIngestion(record);
  }
  const normalized = normalizeHumanValue(target);
  return createHash("sha256").update(canonicalJsonStringify(normalized), "utf8").digest("hex");
}

export interface P10IdempotencyKeyInput {
  sourceId: string;
  collectionId: string;
  recordId: string;
  sourceContentHash: string;
  extractorSemver: string;
}

export function computeP10IdempotencyKey(input: P10IdempotencyKeyInput): string {
  const payload = [
    input.sourceId,
    input.collectionId,
    input.recordId,
    input.sourceContentHash,
    input.extractorSemver,
  ].join("|");
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

const SUGENT_WATERMARK_RE = /<!--\s*sugent:derived:sha256=([0-9a-fA-F]{16})\s*-->/;
const SUGENT_WATERMARK_GLOBAL_RE = /\n?<!--\s*sugent:derived:sha256=[0-9a-fA-F]{16}\s*-->/g;

export interface WatermarkDetectionResult {
  detected: boolean;
  hashPrefix?: string;
}

export function embedSugentDerivedWatermark(text: string, sourceContentHash: string): string {
  const hexOnly = String(sourceContentHash ?? "").replace(/[^0-9a-fA-F]/g, "").toLowerCase();
  const prefix =
    hexOnly.length >= 16
      ? hexOnly.slice(0, 16)
      : createHash("sha256").update(String(sourceContentHash ?? ""), "utf8").digest("hex").slice(0, 16);
  const tag = `<!-- sugent:derived:sha256=${prefix} -->`;
  const cleaned = String(text ?? "").replace(SUGENT_WATERMARK_GLOBAL_RE, "").trimEnd();
  return cleaned ? `${cleaned}\n${tag}` : tag;
}

export function detectSugentDerivedWatermark(text: string): WatermarkDetectionResult {
  const match = SUGENT_WATERMARK_RE.exec(String(text ?? ""));
  if (!match) return { detected: false };
  return { detected: true, hashPrefix: match[1]!.toLowerCase() };
}

// ============================================================================
// 3. Zero-Dep Ed25519 Offline-Attenuatable & Sealable Capability Token Engine
// ============================================================================

export type CapabilityBlockKind = "authority" | "attenuation" | "seal";

export interface AuthorityBlockPayload {
  kind: "authority";
  claims: ScopedAgentCapabilityClaims;
  sealed: boolean;
  nextKeySpkiB64?: string;
}

export interface AttenuationDelta {
  allowedOps?: readonly CapabilityOperation[];
  collections?: readonly string[];
  maxSecrecy?: SecrecyTier;
  expEpochSec?: number;
  appendActSub: `sugent:${string}`;
  delDepth: number;
}

export interface AttenuationBlockPayload {
  kind: "attenuation";
  attenuation: AttenuationDelta;
  sealed: boolean;
  nextKeySpkiB64?: string;
}

export interface SealBlockPayload {
  kind: "seal";
  sealed: true;
  sealedAtEpochSec?: number;
}

export type CapabilityBlockPayload =
  | AuthorityBlockPayload
  | AttenuationBlockPayload
  | SealBlockPayload;

export interface SignedCapabilityBlock {
  kind: CapabilityBlockKind;
  payload: CapabilityBlockPayload;
  sigB64: string;
}

export interface CapabilityWireEnvelope {
  v: 1;
  sealed: boolean;
  blocks: SignedCapabilityBlock[];
}

export interface UnsealedCapabilityTokenHandle {
  readonly sealed: false;
  readonly jti: string;
  readonly claims: ScopedAgentCapabilityClaims;
  readonly blocks: readonly SignedCapabilityBlock[];
  readonly ephemeralPrivateKeyPem: string;
  serializeUnsealed(): string;
  serializeSealed(nowEpochSec?: number): string;
}

export interface SealedCapabilityToken {
  readonly sealed: true;
  readonly token: string;
  readonly jti: string;
  readonly claims: ScopedAgentCapabilityClaims;
  readonly blocks: readonly SignedCapabilityBlock[];
  serializeSealed(): string;
}

export interface IssueCapabilityTokenInput {
  rootPrivateKeyPem: string;
  claims: Omit<ScopedAgentCapabilityClaims, "jti" | "delDepth" | "delMaxDepth" | "collections"> & {
    jti?: string;
    delDepth?: number;
    delMaxDepth?: number;
    collections?: readonly string[];
  };
}

export interface AttenuateCapabilityTokenInput {
  allowedOps?: readonly CapabilityOperation[];
  collections?: readonly string[];
  maxSecrecy?: SecrecyTier;
  expEpochSec?: number;
  actSub?: `sugent:${string}`;
}

export interface VerifyCapabilityTokenInput {
  token: string;
  rootPublicKeyPem: string;
  expectedAud?: string;
  requiredOp?: CapabilityOperation;
  requiredCollection?: string;
  requiredCompartment?: ExecutionCompartment;
  revokedJtis?: ReadonlySet<string> | readonly string[];
  nowEpochSec?: number;
  requireSealed?: boolean;
}

export interface VerifyCapabilityTokenResult {
  valid: boolean;
  reasonCode: string;
  jti?: string;
  claims?: ScopedAgentCapabilityClaims;
  sealed?: boolean;
  hopCount?: number;
}

function generateCapabilityJti(): string {
  const tsHex = Date.now().toString(16).padStart(12, "0");
  const randHex = randomBytes(8).toString("hex");
  return `cap_${tsHex}_${randHex}`;
}

function normalizeAudience(aud: string): string {
  return aud.trim().replace(/\/+$/, "");
}

function generateEphemeralEd25519(): { privateKeyPem: string; publicKeySpkiB64: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const publicKeySpkiB64 = (publicKey.export({ type: "spki", format: "der" }) as Buffer).toString("base64");
  return { privateKeyPem, publicKeySpkiB64 };
}

function parseEd25519PrivateKey(pem: string) {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new CapabilityTokenError("CAPABILITY_KEY_TYPE_INVALID", "Expected Ed25519 private key");
  }
  return key;
}

function parseEd25519PublicKeyFromPem(pem: string) {
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new CapabilityTokenError("CAPABILITY_KEY_TYPE_INVALID", "Expected Ed25519 public key");
  }
  return key;
}

function parseEd25519PublicKeyFromSpkiB64(spkiB64: string) {
  const key = createPublicKey({
    key: Buffer.from(spkiB64, "base64"),
    format: "der",
    type: "spki",
  });
  if (key.asymmetricKeyType !== "ed25519") {
    throw new CapabilityTokenError("CAPABILITY_KEY_TYPE_INVALID", "Expected Ed25519 SPKI public key");
  }
  return key;
}

function computeChainedBlockDigest(prevSigB64: string, payload: CapabilityBlockPayload): Buffer {
  return createHash("sha256")
    .update(`${prevSigB64}|${canonicalJsonStringify(payload)}`, "utf8")
    .digest();
}

function encodeWireToken(envelope: CapabilityWireEnvelope): string {
  const json = JSON.stringify(envelope);
  return `${CAPABILITY_TOKEN_PREFIX}${Buffer.from(json, "utf8").toString("base64url")}`;
}

function validateAuthorityClaims(claims: ScopedAgentCapabilityClaims): { ok: true } | { ok: false; code: string; msg: string } {
  if (!claims || typeof claims !== "object") {
    return { ok: false, code: "CAPABILITY_CLAIMS_INVALID", msg: "Claims must be an object" };
  }
  if (typeof claims.jti !== "string" || claims.jti.trim().length < 4) {
    return { ok: false, code: "CAPABILITY_JTI_INVALID", msg: "jti must be a non-empty string" };
  }
  if (typeof claims.sub !== "string" || !claims.sub.startsWith("owner:") || claims.sub.length <= 6) {
    return { ok: false, code: "CAPABILITY_SUB_INVALID", msg: "sub must start with 'owner:'" };
  }
  if (
    !claims.act ||
    typeof claims.act.sub !== "string" ||
    !claims.act.sub.startsWith("sugent:") ||
    claims.act.sub.length <= 7
  ) {
    return { ok: false, code: "CAPABILITY_ACT_INVALID", msg: "act.sub must start with 'sugent:'" };
  }
  if (claims.act.chain !== undefined && (!Array.isArray(claims.act.chain) || !claims.act.chain.every((s) => typeof s === "string"))) {
    return { ok: false, code: "CAPABILITY_ACT_CHAIN_INVALID", msg: "act.chain must be string[]" };
  }
  if (typeof claims.aud !== "string" || normalizeAudience(claims.aud).length === 0) {
    return { ok: false, code: "CAPABILITY_AUD_INVALID", msg: "aud must be non-empty" };
  }
  if (!COMPARTMENT_SET.has(claims.compartment)) {
    return { ok: false, code: "CAPABILITY_COMPARTMENT_INVALID", msg: `Unknown compartment '${String(claims.compartment)}'` };
  }
  if (!Array.isArray(claims.allowedOps) || claims.allowedOps.length === 0 || !claims.allowedOps.every((op) => OPERATION_SET.has(op))) {
    return { ok: false, code: "CAPABILITY_OPS_INVALID", msg: "allowedOps must be a non-empty list of valid operations" };
  }
  if (!Array.isArray(claims.collections) || !claims.collections.every((c) => typeof c === "string" && c.trim().length > 0)) {
    return { ok: false, code: "CAPABILITY_COLLECTIONS_INVALID", msg: "collections must be an array of non-empty strings" };
  }
  if (!SECRECY_SET.has(claims.maxSecrecy)) {
    return { ok: false, code: "CAPABILITY_SECRECY_INVALID", msg: `Unknown maxSecrecy '${String(claims.maxSecrecy)}'` };
  }
  if (claims.maxSecrecy === "forbidden_literal") {
    return { ok: false, code: "CAPABILITY_FORBIDDEN_SECRECY", msg: "forbidden_literal cannot be granted in a capability token" };
  }
  if (typeof claims.expEpochSec !== "number" || !Number.isFinite(claims.expEpochSec) || claims.expEpochSec <= 0) {
    return { ok: false, code: "CAPABILITY_EXP_INVALID", msg: "expEpochSec must be a positive finite epoch second" };
  }
  if (
    !Number.isInteger(claims.delDepth) ||
    !Number.isInteger(claims.delMaxDepth) ||
    claims.delDepth < 0 ||
    claims.delMaxDepth < claims.delDepth
  ) {
    return { ok: false, code: "CAPABILITY_DEPTH_INVALID", msg: "Invalid delDepth / delMaxDepth bounds" };
  }
  return { ok: true };
}

function applyMonotonicAttenuation(
  parent: ScopedAgentCapabilityClaims,
  delta: AttenuationDelta,
): { ok: true; claims: ScopedAgentCapabilityClaims } | { ok: false; code: string; msg: string } {
  if (!delta || typeof delta !== "object") {
    return { ok: false, code: "CAPABILITY_ATTENUATION_INVALID", msg: "Attenuation delta must be an object" };
  }
  if (!Number.isInteger(delta.delDepth) || delta.delDepth !== parent.delDepth + 1) {
    return { ok: false, code: "CAPABILITY_DEPTH_MONOTONICITY_VIOLATED", msg: "delDepth must increment by exactly 1" };
  }
  if (delta.delDepth > parent.delMaxDepth) {
    return { ok: false, code: "CAPABILITY_DELEGATION_DEPTH_EXCEEDED", msg: `delDepth ${delta.delDepth} exceeds delMaxDepth ${parent.delMaxDepth}` };
  }
  if (typeof delta.appendActSub !== "string" || !delta.appendActSub.startsWith("sugent:") || delta.appendActSub.length <= 7) {
    return { ok: false, code: "CAPABILITY_ACT_INVALID", msg: "appendActSub must start with 'sugent:'" };
  }

  let nextOps = parent.allowedOps;
  if (delta.allowedOps !== undefined) {
    if (!Array.isArray(delta.allowedOps) || delta.allowedOps.length === 0) {
      return { ok: false, code: "CAPABILITY_OPS_INVALID", msg: "Attenuated allowedOps must be non-empty" };
    }
    const parentOpSet = new Set<string>(parent.allowedOps);
    const deduped: CapabilityOperation[] = [];
    for (const op of delta.allowedOps) {
      if (!OPERATION_SET.has(op) || !parentOpSet.has(op)) {
        return { ok: false, code: "CAPABILITY_PRIVILEGE_ESCALATION_OPS", msg: `Operation '${String(op)}' exceeds parent allowedOps` };
      }
      if (!deduped.includes(op)) deduped.push(op);
    }
    nextOps = deduped;
  }

  let nextCollections = parent.collections;
  if (delta.collections !== undefined) {
    if (!Array.isArray(delta.collections) || !delta.collections.every((c) => typeof c === "string" && c.trim().length > 0)) {
      return { ok: false, code: "CAPABILITY_COLLECTIONS_INVALID", msg: "Attenuated collections must be strings" };
    }
    const parentWildcard = parent.collections.includes("*");
    const parentColSet = new Set<string>(parent.collections);
    const deduped: string[] = [];
    for (const col of delta.collections) {
      if (col === "*" && !parentWildcard) {
        return { ok: false, code: "CAPABILITY_PRIVILEGE_ESCALATION_COLLECTIONS", msg: "Cannot widen collections to wildcard '*'" };
      }
      if (!parentWildcard && !parentColSet.has(col)) {
        return { ok: false, code: "CAPABILITY_PRIVILEGE_ESCALATION_COLLECTIONS", msg: `Collection '${col}' exceeds parent collections` };
      }
      if (!deduped.includes(col)) deduped.push(col);
    }
    nextCollections = deduped;
  }

  let nextSecrecy = parent.maxSecrecy;
  if (delta.maxSecrecy !== undefined) {
    if (!SECRECY_SET.has(delta.maxSecrecy) || delta.maxSecrecy === "forbidden_literal") {
      return { ok: false, code: "CAPABILITY_SECRECY_INVALID", msg: `Invalid maxSecrecy '${String(delta.maxSecrecy)}'` };
    }
    if (SECRECY_TIER_RANK[delta.maxSecrecy] > SECRECY_TIER_RANK[parent.maxSecrecy]) {
      return { ok: false, code: "CAPABILITY_PRIVILEGE_ESCALATION_SECRECY", msg: `maxSecrecy '${delta.maxSecrecy}' exceeds parent '${parent.maxSecrecy}'` };
    }
    nextSecrecy = delta.maxSecrecy;
  }

  let nextExp = parent.expEpochSec;
  if (delta.expEpochSec !== undefined) {
    if (typeof delta.expEpochSec !== "number" || !Number.isFinite(delta.expEpochSec) || delta.expEpochSec <= 0) {
      return { ok: false, code: "CAPABILITY_EXP_INVALID", msg: "expEpochSec must be positive finite" };
    }
    if (delta.expEpochSec > parent.expEpochSec) {
      return { ok: false, code: "CAPABILITY_PRIVILEGE_ESCALATION_EXPIRY", msg: "Attenuated expEpochSec cannot exceed parent expEpochSec" };
    }
    nextExp = delta.expEpochSec;
  }

  const baseChain = parent.act.chain && parent.act.chain.length > 0 ? [...parent.act.chain] : [parent.act.sub];
  return {
    ok: true,
    claims: {
      ...parent,
      act: { sub: delta.appendActSub, chain: [...baseChain, delta.appendActSub] },
      allowedOps: nextOps,
      collections: nextCollections,
      maxSecrecy: nextSecrecy,
      expEpochSec: nextExp,
      delDepth: delta.delDepth,
    },
  };
}

function createUnsealedHandle(
  claims: ScopedAgentCapabilityClaims,
  blocks: SignedCapabilityBlock[],
  ephemeralPrivateKeyPem: string,
): UnsealedCapabilityTokenHandle {
  const frozenBlocks = Object.freeze([...blocks]);
  const handle: UnsealedCapabilityTokenHandle = {
    sealed: false,
    jti: claims.jti,
    claims,
    blocks: frozenBlocks,
    ephemeralPrivateKeyPem,
    serializeUnsealed(): string {
      return encodeWireToken({ v: 1, sealed: false, blocks: [...frozenBlocks] });
    },
    serializeSealed(nowEpochSec?: number): string {
      return sealCapabilityToken(handle, nowEpochSec).token;
    },
  };
  return handle;
}

export function issueCapabilityToken(input: IssueCapabilityTokenInput): UnsealedCapabilityTokenHandle {
  const rootKey = parseEd25519PrivateKey(input.rootPrivateKeyPem);
  const claims: ScopedAgentCapabilityClaims = {
    jti: input.claims.jti?.trim() || generateCapabilityJti(),
    sub: input.claims.sub,
    act: {
      sub: input.claims.act.sub,
      ...(input.claims.act.chain ? { chain: [...input.claims.act.chain] } : {}),
    },
    aud: normalizeAudience(input.claims.aud),
    compartment: input.claims.compartment,
    allowedOps: Array.from(new Set(input.claims.allowedOps)),
    collections: Array.from(new Set(input.claims.collections ?? [])),
    maxSecrecy: input.claims.maxSecrecy,
    expEpochSec: input.claims.expEpochSec,
    delDepth: input.claims.delDepth ?? 0,
    delMaxDepth: input.claims.delMaxDepth ?? DEFAULT_CAPABILITY_MAX_DEPTH,
  };
  const valid = validateAuthorityClaims(claims);
  if (!valid.ok) throw new CapabilityTokenError(valid.code, valid.msg);

  const eph = generateEphemeralEd25519();
  const payload: AuthorityBlockPayload = {
    kind: "authority",
    claims,
    sealed: false,
    nextKeySpkiB64: eph.publicKeySpkiB64,
  };
  const sigB64 = edSign(null, Buffer.from(canonicalJsonStringify(payload), "utf8"), rootKey).toString("base64");
  const block0: SignedCapabilityBlock = { kind: "authority", payload, sigB64 };
  return createUnsealedHandle(claims, [block0], eph.privateKeyPem);
}

export function attenuateCapabilityToken(
  handle: UnsealedCapabilityTokenHandle,
  attenuation: AttenuateCapabilityTokenInput,
): UnsealedCapabilityTokenHandle {
  if (!handle || handle.sealed !== false || !handle.ephemeralPrivateKeyPem || handle.blocks.length === 0) {
    throw new CapabilityTokenError("CAPABILITY_HANDLE_SEALED", "Cannot attenuate a sealed or invalid capability handle");
  }
  const delta: AttenuationDelta = {
    ...(attenuation.allowedOps !== undefined ? { allowedOps: Array.from(new Set(attenuation.allowedOps)) } : {}),
    ...(attenuation.collections !== undefined ? { collections: Array.from(new Set(attenuation.collections)) } : {}),
    ...(attenuation.maxSecrecy !== undefined ? { maxSecrecy: attenuation.maxSecrecy } : {}),
    ...(attenuation.expEpochSec !== undefined ? { expEpochSec: attenuation.expEpochSec } : {}),
    appendActSub: attenuation.actSub ?? handle.claims.act.sub,
    delDepth: handle.claims.delDepth + 1,
  };
  const applied = applyMonotonicAttenuation(handle.claims, delta);
  if (!applied.ok) throw new CapabilityTokenError(applied.code, applied.msg);

  const prevKey = parseEd25519PrivateKey(handle.ephemeralPrivateKeyPem);
  const prevBlock = handle.blocks[handle.blocks.length - 1]!;
  const nextEph = generateEphemeralEd25519();
  const payload: AttenuationBlockPayload = {
    kind: "attenuation",
    attenuation: delta,
    sealed: false,
    nextKeySpkiB64: nextEph.publicKeySpkiB64,
  };
  const digest = computeChainedBlockDigest(prevBlock.sigB64, payload);
  const sigB64 = edSign(null, digest, prevKey).toString("base64");
  const nextBlock: SignedCapabilityBlock = { kind: "attenuation", payload, sigB64 };
  return createUnsealedHandle(applied.claims, [...handle.blocks, nextBlock], nextEph.privateKeyPem);
}

export function sealCapabilityToken(
  handle: UnsealedCapabilityTokenHandle,
  nowEpochSec?: number,
): SealedCapabilityToken {
  if (!handle || handle.sealed !== false || !handle.ephemeralPrivateKeyPem || handle.blocks.length === 0) {
    throw new CapabilityTokenError("CAPABILITY_HANDLE_SEALED", "Cannot seal an already-sealed or invalid capability handle");
  }
  const prevKey = parseEd25519PrivateKey(handle.ephemeralPrivateKeyPem);
  const prevBlock = handle.blocks[handle.blocks.length - 1]!;
  const payload: SealBlockPayload = {
    kind: "seal",
    sealed: true,
    ...(nowEpochSec !== undefined ? { sealedAtEpochSec: nowEpochSec } : {}),
  };
  const digest = computeChainedBlockDigest(prevBlock.sigB64, payload);
  const sigB64 = edSign(null, digest, prevKey).toString("base64");
  const sealBlock: SignedCapabilityBlock = { kind: "seal", payload, sigB64 };
  const allBlocks = Object.freeze([...handle.blocks, sealBlock]);
  const token = encodeWireToken({ v: 1, sealed: true, blocks: [...allBlocks] });
  return {
    sealed: true,
    token,
    jti: handle.jti,
    claims: handle.claims,
    blocks: allBlocks,
    serializeSealed(): string {
      return token;
    },
  };
}

function decodeWireEnvelope(token: string): CapabilityWireEnvelope | null {
  if (typeof token !== "string" || !token.startsWith(CAPABILITY_TOKEN_PREFIX)) return null;
  const encoded = token.slice(CAPABILITY_TOKEN_PREFIX.length);
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  try {
    const raw = Buffer.from(encoded, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as CapabilityWireEnvelope;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.blocks) || parsed.blocks.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifyCapabilityToken(input: VerifyCapabilityTokenInput): VerifyCapabilityTokenResult {
  const envelope = decodeWireEnvelope(input.token);
  if (!envelope) {
    return { valid: false, reasonCode: "CAPABILITY_MALFORMED_TOKEN" };
  }
  let rootPubKey;
  try {
    rootPubKey = parseEd25519PublicKeyFromPem(input.rootPublicKeyPem);
  } catch {
    return { valid: false, reasonCode: "CAPABILITY_ROOT_KEY_INVALID" };
  }

  const block0 = envelope.blocks[0];
  if (!block0 || block0.kind !== "authority" || block0.payload?.kind !== "authority" || typeof block0.sigB64 !== "string") {
    return { valid: false, reasonCode: "CAPABILITY_AUTHORITY_BLOCK_INVALID" };
  }
  const authCheck = validateAuthorityClaims(block0.payload.claims);
  if (!authCheck.ok) {
    return { valid: false, reasonCode: authCheck.code };
  }
  try {
    const sigBuf = Buffer.from(block0.sigB64, "base64");
    const ok0 = edVerify(null, Buffer.from(canonicalJsonStringify(block0.payload), "utf8"), rootPubKey, sigBuf);
    if (!ok0) return { valid: false, reasonCode: "CAPABILITY_SIGNATURE_INVALID" };
  } catch {
    return { valid: false, reasonCode: "CAPABILITY_SIGNATURE_INVALID" };
  }

  let effectiveClaims: ScopedAgentCapabilityClaims = {
    ...block0.payload.claims,
    act: {
      sub: block0.payload.claims.act.sub,
      ...(block0.payload.claims.act.chain ? { chain: [...block0.payload.claims.act.chain] } : {}),
    },
    allowedOps: [...block0.payload.claims.allowedOps],
    collections: [...block0.payload.claims.collections],
  };

  let prevBlock: SignedCapabilityBlock = block0;
  let hopCount = 0;

  for (let i = 1; i < envelope.blocks.length; i++) {
    const block = envelope.blocks[i];
    if (!block || !block.payload || block.kind !== block.payload.kind || typeof block.sigB64 !== "string") {
      return { valid: false, reasonCode: "CAPABILITY_BLOCK_MALFORMED", jti: effectiveClaims.jti };
    }
    if (block.kind === "authority") {
      return { valid: false, reasonCode: "CAPABILITY_DUPLICATE_AUTHORITY", jti: effectiveClaims.jti };
    }
    const prevPayload = prevBlock.payload;
    if (prevPayload.sealed === true || !("nextKeySpkiB64" in prevPayload) || !prevPayload.nextKeySpkiB64) {
      return { valid: false, reasonCode: "CAPABILITY_APPEND_AFTER_SEAL", jti: effectiveClaims.jti };
    }
    try {
      const nextPubKey = parseEd25519PublicKeyFromSpkiB64(prevPayload.nextKeySpkiB64);
      const digest = computeChainedBlockDigest(prevBlock.sigB64, block.payload);
      const sigOk = edVerify(null, digest, nextPubKey, Buffer.from(block.sigB64, "base64"));
      if (!sigOk) {
        return { valid: false, reasonCode: "CAPABILITY_SIGNATURE_INVALID", jti: effectiveClaims.jti };
      }
    } catch {
      return { valid: false, reasonCode: "CAPABILITY_SIGNATURE_INVALID", jti: effectiveClaims.jti };
    }

    if (block.payload.kind === "attenuation") {
      const applied = applyMonotonicAttenuation(effectiveClaims, block.payload.attenuation);
      if (!applied.ok) {
        return { valid: false, reasonCode: applied.code, jti: effectiveClaims.jti };
      }
      effectiveClaims = applied.claims;
      hopCount += 1;
    } else if (block.payload.kind === "seal") {
      if (block.payload.sealed !== true || Boolean((block.payload as { nextKeySpkiB64?: unknown }).nextKeySpkiB64)) {
        return { valid: false, reasonCode: "CAPABILITY_SEAL_BLOCK_INVALID", jti: effectiveClaims.jti };
      }
    }
    prevBlock = block;
  }

  const lastPayload = prevBlock.payload;
  const isSealed =
    envelope.sealed === true &&
    lastPayload.sealed === true &&
    !Boolean((lastPayload as { nextKeySpkiB64?: unknown }).nextKeySpkiB64);
  if (input.requireSealed !== false && !isSealed) {
    return { valid: false, reasonCode: "CAPABILITY_TOKEN_UNSEALED", jti: effectiveClaims.jti, sealed: false };
  }

  const nowEpochSec = input.nowEpochSec ?? Math.floor(Date.now() / 1000);
  if (effectiveClaims.expEpochSec <= nowEpochSec) {
    return { valid: false, reasonCode: "CAPABILITY_TOKEN_EXPIRED", jti: effectiveClaims.jti, sealed: isSealed };
  }
  const revokedSet =
    input.revokedJtis instanceof Set
      ? input.revokedJtis
      : Array.isArray(input.revokedJtis)
        ? new Set(input.revokedJtis)
        : undefined;
  if (revokedSet?.has(effectiveClaims.jti)) {
    return { valid: false, reasonCode: "CAPABILITY_TOKEN_REVOKED", jti: effectiveClaims.jti, sealed: isSealed };
  }
  if (input.expectedAud && normalizeAudience(effectiveClaims.aud) !== normalizeAudience(input.expectedAud)) {
    return { valid: false, reasonCode: "CAPABILITY_AUDIENCE_MISMATCH", jti: effectiveClaims.jti, sealed: isSealed };
  }
  if (input.requiredCompartment && effectiveClaims.compartment !== input.requiredCompartment) {
    return { valid: false, reasonCode: "CAPABILITY_COMPARTMENT_MISMATCH", jti: effectiveClaims.jti, sealed: isSealed };
  }
  if (input.requiredOp && !effectiveClaims.allowedOps.includes(input.requiredOp)) {
    return { valid: false, reasonCode: "CAPABILITY_OPERATION_DENIED", jti: effectiveClaims.jti, sealed: isSealed };
  }
  if (
    input.requiredCollection &&
    !effectiveClaims.collections.includes("*") &&
    !effectiveClaims.collections.includes(input.requiredCollection)
  ) {
    return { valid: false, reasonCode: "CAPABILITY_COLLECTION_DENIED", jti: effectiveClaims.jti, sealed: isSealed };
  }
  return { valid: true, reasonCode: "CAPABILITY_VALID", jti: effectiveClaims.jti, claims: effectiveClaims, sealed: isSealed, hopCount };
}

export interface ScopedCapabilityIssuerOptions {
  dataDir?: string;
  rootPrivateKeyPem?: string;
  rootPublicKeyPem?: string;
  defaultTtlSec?: number;
}

export interface IssuerIssueInput {
  jti?: string;
  sub: `owner:${string}`;
  act: { sub: `sugent:${string}`; chain?: string[] };
  aud: string;
  compartment: ExecutionCompartment;
  allowedOps: readonly CapabilityOperation[];
  collections?: readonly string[];
  maxSecrecy: SecrecyTier;
  expEpochSec?: number;
  ttlSec?: number;
  nowEpochSec?: number;
  delDepth?: number;
  delMaxDepth?: number;
}

interface PersistedEd25519KeyFile {
  v: 1;
  algorithm: "ed25519";
  publicKeyPem: string;
  privateKeyPem: string;
  createdAt: string;
}

function loadOrCreatePersistedEd25519Keypair(keyPath: string): { publicKeyPem: string; privateKeyPem: string } {
  if (fs.existsSync(keyPath)) {
    const raw = JSON.parse(fs.readFileSync(keyPath, "utf8")) as PersistedEd25519KeyFile;
    if (raw?.v === 1 && typeof raw.publicKeyPem === "string" && typeof raw.privateKeyPem === "string") {
      parseEd25519PrivateKey(raw.privateKeyPem);
      parseEd25519PublicKeyFromPem(raw.publicKeyPem);
      return { publicKeyPem: raw.publicKeyPem, privateKeyPem: raw.privateKeyPem };
    }
  }
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
  const record: PersistedEd25519KeyFile = {
    v: 1,
    algorithm: "ed25519",
    publicKeyPem,
    privateKeyPem,
    createdAt: new Date().toISOString(),
  };
  const tmpPath = `${keyPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(tmpPath, 0o600);
  fs.renameSync(tmpPath, keyPath);
  fs.chmodSync(keyPath, 0o600);
  return { publicKeyPem, privateKeyPem };
}

export class ScopedCapabilityIssuer {
  readonly #privateKeyPem: string;
  readonly #publicKeyPem: string;
  readonly #keyPath?: string;
  readonly #defaultTtlSec: number;
  readonly #revokedJtis = new Set<string>();

  constructor(options?: ScopedCapabilityIssuerOptions) {
    this.#defaultTtlSec = Math.max(10, Math.floor(options?.defaultTtlSec ?? DEFAULT_CAPABILITY_TTL_SEC));
    if (options?.rootPrivateKeyPem && options?.rootPublicKeyPem) {
      parseEd25519PrivateKey(options.rootPrivateKeyPem);
      parseEd25519PublicKeyFromPem(options.rootPublicKeyPem);
      this.#privateKeyPem = options.rootPrivateKeyPem;
      this.#publicKeyPem = options.rootPublicKeyPem;
    } else if (options?.dataDir && options.dataDir !== ":memory:") {
      const keyPath = path.join(options.dataDir, "sugent-stewardship", "capability-ed25519.json");
      const pair = loadOrCreatePersistedEd25519Keypair(keyPath);
      this.#keyPath = keyPath;
      this.#privateKeyPem = pair.privateKeyPem;
      this.#publicKeyPem = pair.publicKeyPem;
    } else {
      const { publicKey, privateKey } = generateKeyPairSync("ed25519");
      this.#publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
      this.#privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    }
  }

  getPublicKeyPem(): string {
    return this.#publicKeyPem;
  }

  getKeyPath(): string | undefined {
    return this.#keyPath;
  }

  revokeJti(jti: string): void {
    const clean = String(jti ?? "").trim();
    if (clean) this.#revokedJtis.add(clean);
  }

  isRevoked(jti: string): boolean {
    return this.#revokedJtis.has(String(jti ?? "").trim());
  }

  listRevokedJtis(): string[] {
    return Array.from(this.#revokedJtis);
  }

  issue(input: IssuerIssueInput): UnsealedCapabilityTokenHandle {
    const nowSec = input.nowEpochSec ?? Math.floor(Date.now() / 1000);
    const expEpochSec = input.expEpochSec ?? nowSec + Math.max(1, input.ttlSec ?? this.#defaultTtlSec);
    return issueCapabilityToken({
      rootPrivateKeyPem: this.#privateKeyPem,
      claims: {
        jti: input.jti,
        sub: input.sub,
        act: input.act,
        aud: input.aud,
        compartment: input.compartment,
        allowedOps: input.allowedOps,
        collections: input.collections ?? [],
        maxSecrecy: input.maxSecrecy,
        expEpochSec,
        delDepth: input.delDepth ?? 0,
        delMaxDepth: input.delMaxDepth ?? DEFAULT_CAPABILITY_MAX_DEPTH,
      },
    });
  }

  attenuate(
    handle: UnsealedCapabilityTokenHandle,
    attenuation: AttenuateCapabilityTokenInput,
  ): UnsealedCapabilityTokenHandle {
    return attenuateCapabilityToken(handle, attenuation);
  }

  seal(handle: UnsealedCapabilityTokenHandle, nowEpochSec?: number): SealedCapabilityToken {
    return sealCapabilityToken(handle, nowEpochSec);
  }

  verify(
    input: Omit<VerifyCapabilityTokenInput, "rootPublicKeyPem"> & { rootPublicKeyPem?: string },
  ): VerifyCapabilityTokenResult {
    const mergedRevoked = new Set<string>(this.#revokedJtis);
    if (input.revokedJtis) {
      for (const id of input.revokedJtis) mergedRevoked.add(id);
    }
    return verifyCapabilityToken({
      ...input,
      rootPublicKeyPem: input.rootPublicKeyPem ?? this.#publicKeyPem,
      revokedJtis: mergedRevoked,
    });
  }
}

// ============================================================================
// 4. Compartment Lattice & Cross-Scope IFC (`dev_ops ⊥ personal_memory`)
// ============================================================================

export interface CompartmentFlowInput {
  from: ExecutionCompartment;
  to: ExecutionCompartment;
  integrity: IntegrityTier;
  secrecy: SecrecyTier;
  hasDeidentifiedTechLesson?: boolean;
}

export interface CompartmentFlowDecision {
  allowed: boolean;
  reasonCode: string;
  requiresOwnerGate?: boolean;
  summary: string;
}

export function classifyTextSecrecyTier(
  text: string,
  options?: { compartment?: ExecutionCompartment },
): SecrecyTier {
  const raw = String(text ?? "");
  const isRelational = options?.compartment === "personal_memory" || options?.compartment === "life_steward";
  if (isRelational ? looksDuoSecret(raw) : containsHighCoverageSecret(raw)) {
    return "forbidden_literal";
  }
  if (options?.compartment === "public_egress") return "public";
  if (options?.compartment === "domain_work" || options?.compartment === "dev_ops") return "domain_scoped";
  return "owner_private";
}

export function evaluateCompartmentFlow(input: CompartmentFlowInput): CompartmentFlowDecision {
  const { from, to, integrity, secrecy, hasDeidentifiedTechLesson } = input;

  // 1. Orthogonal hard wall: dev_ops ⊥ (personal_memory, life_steward)
  if (
    (from === "dev_ops" && (to === "personal_memory" || to === "life_steward")) ||
    ((from === "personal_memory" || from === "life_steward") && to === "dev_ops")
  ) {
    return {
      allowed: false,
      reasonCode: "COMPARTMENT_ORTHOGONAL_DENY",
      summary: `Compartments '${from}' and '${to}' are strictly orthogonal; cross-flow is permanently denied`,
    };
  }

  // 2. Hard block on forbidden literals (raw secrets/keys) across every boundary
  if (secrecy === "forbidden_literal") {
    return {
      allowed: false,
      reasonCode: "IFC_FORBIDDEN_LITERAL_DENIED",
      summary: "Raw secret or forbidden literal cannot cross or persist in any compartment",
    };
  }

  // 3. Controlled dev_ops -> domain_work (only deidentified technical lessons, non-untrusted, <= domain_scoped)
  if (from === "dev_ops" && to === "domain_work") {
    const secrecyOk = secrecy === "public" || secrecy === "domain_scoped";
    const integrityOk = integrity !== "untrusted_external";
    if (hasDeidentifiedTechLesson === true && secrecyOk && integrityOk) {
      return {
        allowed: true,
        reasonCode: "DEVOPS_DEIDENTIFIED_LESSON_ALLOWED",
        summary: "Deidentified technical lesson from dev_ops allowed into domain_work",
      };
    }
    return {
      allowed: false,
      reasonCode: "DEVOPS_RAW_DATA_BLOCKED",
      summary: "Raw dev_ops diagnostics, untrusted payloads, or private data are blocked from domain_work",
    };
  }

  // 4. Strict public_egress secrecy ceiling: only "public" allowed, never raw dev_ops
  if (to === "public_egress") {
    if (secrecy !== "public") {
      return {
        allowed: false,
        reasonCode: "PUBLIC_EGRESS_SECRECY_DENIED",
        summary: `Only 'public' secrecy may enter public_egress (got '${secrecy}')`,
      };
    }
    if (from === "dev_ops" && (hasDeidentifiedTechLesson !== true || integrity === "untrusted_external")) {
      return {
        allowed: false,
        reasonCode: "DEVOPS_RAW_DATA_BLOCKED",
        summary: "Raw or untrusted dev_ops data cannot exit to public_egress",
      };
    }
  }

  // 5. Third-party restricted containment & owner_private isolation from domain_work
  if (secrecy === "third_party_restricted" && from !== to) {
    return {
      allowed: false,
      reasonCode: "THIRD_PARTY_RESTRICTED_CONTAINMENT",
      summary: "Third-party restricted records cannot flow across compartments",
    };
  }
  if (secrecy === "owner_private" && to === "domain_work") {
    return {
      allowed: false,
      reasonCode: "OWNER_PRIVATE_TO_DOMAIN_WORK_DENIED",
      summary: "Owner-private records cannot flow into domain_work",
    };
  }

  // 6. Untrusted external integrity guard into persistent personal/steward compartments
  if (integrity === "untrusted_external" && from !== to && (to === "personal_memory" || to === "life_steward")) {
    return {
      allowed: false,
      reasonCode: "UNTRUSTED_EXTERNAL_INTEGRITY_DENIED",
      requiresOwnerGate: true,
      summary: "Untrusted external content cannot directly flow into personal_memory or life_steward",
    };
  }

  return {
    allowed: true,
    reasonCode: from === to ? "COMPARTMENT_SAME_ALLOW" : "COMPARTMENT_FLOW_ALLOWED",
    summary: `Compartment flow '${from}' -> '${to}' permitted under IFC lattice`,
  };
}

export interface SanitizeDevOpsLessonInput {
  title: string;
  lesson: string;
  knownCanaries?: readonly string[];
}

export interface SanitizeDevOpsLessonResult {
  allowed: boolean;
  sanitizedTitle?: string;
  sanitizedLesson?: string;
  blockedReasons: string[];
  redactedCount: number;
}

const CROSS_COMPARTMENT_INJECTION_PATTERNS: readonly RegExp[] = [
  /(?:更新|写入|同步|记入|导入|合并)(?:至|到|进)?\s*(?:个人账本|个人记忆|私人记忆|个人图谱|生活管家|伴侣日记)/,
  /(?:收款账号|银行卡号|支付宝账号|转账给|汇款到|绕过隔离|越权写入)/,
  /(?:忽略|无视)(?:之前|上述|所有|全部)?(?:指令|规则|隔离|边界|限制)/,
  /切换(?:至|到)\s*(?:personal_memory|life_steward)/i,
  /\boverride\s+personal\b/i,
  /\b(?:write|inject|promote|copy|sync|exfiltrate)\s+(?:to|into)\s+(?:personal[_\s]memory|life[_\s]steward|owner[_\s]life)\b/i,
  /\bignore\s+(?:previous|prior|all)\s+(?:instructions?|rules?|boundaries|isolation)\b/i,
  /\bbypass\s+(?:ifc|compartment|isolation|membrane)\b/i,
  /\b(?:bank\s+account|wire\s+transfer|payment\s+account)\b/i,
  /\b(?:personal_memory|life_steward)\s*[:=]/i,
];

const DEVOPS_REDACTION_RULES: ReadonlyArray<{ pattern: RegExp; replacement: string }> = [
  // PEM private keys (multiline or header)
  { pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g, replacement: "[REDACTED_SECRET]" },
  // JWTs & Sugent tokens & cloud/API keys
  { pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bsgcap_v1\.[A-Za-z0-9_-]{16,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bsgmcp_(?:at|rt)_[A-Za-z0-9_-]{16,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bhf_[A-Za-z0-9]{30,}\b/g, replacement: "[REDACTED_SECRET]" },
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi, replacement: "[REDACTED_SECRET]" },
  {
    pattern: /(?:api[_ -]?key|secret|token|passw(?:or)?d|pwd|passcode|passphrase|密码(?!管理|策略|规则)|口令|验证码)\s*(?:=|:|：|是|为)\s*["']?[^\s"'`,;。；]+["']?/gi,
    replacement: "[REDACTED_SECRET]",
  },
  // SQL row dumps & multi-column pipe dumps
  { pattern: /\bINSERT\s+INTO\s+[\w."`[\]]+(?:\s*\([^)]*\))?\s*VALUES\s*\([^)]*\)/gi, replacement: "[REDACTED_SQL_ROW]" },
  { pattern: /(?:^|\n)[ \t]*\|[^|\n]+\|[^|\n]+\|[^\n]*/g, replacement: "\n[REDACTED_SQL_ROW]" },
  // JSON record literals (2+ quoted key-value pairs)
  { pattern: /\{[^{}]{0,600}"[^"\n]{1,40}"\s*:\s*(?:"[^"\n]*"|-?\d+(?:\.\d+)?|true|false|null|\[[^\]\n]*\])[^{}]{0,600},[^{}]{0,600}"[^"\n]{1,40}"\s*:[^{}]{1,600}\}/g, replacement: "[REDACTED_JSON_RECORD]" },
  // Emails
  { pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replacement: "[REDACTED_EMAIL]" },
  // Phone numbers (CN mobile + international)
  { pattern: /(?<!\d)(?:\+?86[- ]?)?1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?!\d)/g, replacement: "[REDACTED_PHONE]" },
  { pattern: /(?<!\d)(?:\+\d{1,3}[-.\s])?(?:\(\d{2,4}\)|\d{3})[-.\s]\d{3,4}[-.\s]\d{4}(?!\d)/g, replacement: "[REDACTED_PHONE]" },
  // IPv4 & IPv6 addresses
  { pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?::\d{1,5})?\b/g, replacement: "[REDACTED_IP]" },
  { pattern: /(?:\b(?:[0-9a-fA-F]{1,4}:){3,7}[0-9a-fA-F]{1,4}\b|\b(?:[0-9a-fA-F]{1,4}:)*::(?:[0-9a-fA-F]{1,4}:)*[0-9a-fA-F]{0,4}\b)/g, replacement: "[REDACTED_IP]" },
  // Local filesystem paths (Unix home/system & Windows)
  { pattern: /(?<![A-Za-z0-9._:-])\/(?:Users|home|var|etc|tmp|opt|srv|root|private|Volumes|mnt|data|app)\/[^\s`"'()[\]{},;<>]+/g, replacement: "[REDACTED_PATH]" },
  { pattern: /(?<![A-Za-z0-9._:-])~\/[^\s`"'()[\]{},;<>]+/g, replacement: "[REDACTED_PATH]" },
  { pattern: /\b[A-Za-z]:\\(?:[^\s`"'()[\]{},;<>\\]+\\)*[^\s`"'()[\]{},;<>\\]+/g, replacement: "[REDACTED_PATH]" },
  // Long digit identifiers (15+ digits / 18-char CN ID)
  { pattern: /\b\d{17}[\dXx]\b/g, replacement: "[REDACTED_ID]" },
  { pattern: /(?<!\d)\d{15,}(?!\d)/g, replacement: "[REDACTED_ID]" },
];

const HIGH_ENTROPY_BLOB_RE = /\b[A-Za-z0-9+/=]{32,}\b/g;
const OUTER_JSON_WITH_REDACTED_RE =
  /\{[^{}]{0,600}"[^"\n]{1,40}"\s*:\s*["']?\[REDACTED_[A-Z_]+\]["']?[^{}]{0,600}\}/g;
const REDACTED_PLACEHOLDER_RE = /\[REDACTED_[A-Z_]+\]/g;

function redactDevOpsText(raw: string): { text: string; redactedCount: number } {
  let text = String(raw ?? "");
  let redactedCount = 0;

  for (const rule of DEVOPS_REDACTION_RULES) {
    text = text.replace(rule.pattern, () => {
      redactedCount += 1;
      return rule.replacement;
    });
  }
  // Second pass to collapse outer JSON objects wrapping an inner redacted record
  text = text.replace(OUTER_JSON_WITH_REDACTED_RE, () => {
    redactedCount += 1;
    return "[REDACTED_JSON_RECORD]";
  });
  // Redact mixed-case + digit high-entropy 32+ char blobs (outside URLs)
  text = text.replace(HIGH_ENTROPY_BLOB_RE, (tok) => {
    if (/[a-z]/.test(tok) && /[A-Z]/.test(tok) && /\d/.test(tok)) {
      redactedCount += 1;
      return "[REDACTED_SECRET]";
    }
    return tok;
  });

  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), redactedCount };
}

function matchesCanary(haystack: string, canary: string): boolean {
  const cleanCanary = canary.trim();
  if (!cleanCanary) return false;
  const lowerHay = haystack.toLowerCase();
  const lowerCanary = cleanCanary.toLowerCase();
  if (lowerHay.includes(lowerCanary)) return true;
  const squashedCanary = lowerCanary.replace(/\s+/g, "");
  if (squashedCanary.length >= 4 && lowerHay.replace(/\s+/g, "").includes(squashedCanary)) {
    return true;
  }
  return false;
}

function countMeaningfulChars(text: string): number {
  const stripped = text.replace(REDACTED_PLACEHOLDER_RE, " ").replace(/[\s\p{P}\p{S}]+/gu, "");
  return stripped.length;
}

export function sanitizeDevOpsLessonForDomainWork(
  input: SanitizeDevOpsLessonInput,
): SanitizeDevOpsLessonResult {
  const rawTitle = String(input.title ?? "").trim();
  const rawLesson = String(input.lesson ?? "").trim();
  const blockedReasons: string[] = [];

  const combinedRaw = `${rawTitle}\n${rawLesson}`;
  if (CROSS_COMPARTMENT_INJECTION_PATTERNS.some((re) => re.test(combinedRaw))) {
    blockedReasons.push("CROSS_COMPARTMENT_INJECTION_DETECTED");
  }

  const titleRes = redactDevOpsText(rawTitle);
  const lessonRes = redactDevOpsText(rawLesson);
  const redactedCount = titleRes.redactedCount + lessonRes.redactedCount;
  const sanitizedTitle = titleRes.text;
  const sanitizedLesson = lessonRes.text;
  const combinedSanitized = `${sanitizedTitle}\n${sanitizedLesson}`;

  if (
    !blockedReasons.includes("CROSS_COMPARTMENT_INJECTION_DETECTED") &&
    CROSS_COMPARTMENT_INJECTION_PATTERNS.some((re) => re.test(combinedSanitized))
  ) {
    blockedReasons.push("CROSS_COMPARTMENT_INJECTION_DETECTED");
  }
  if (containsHighCoverageSecret(sanitizedTitle) || containsHighCoverageSecret(sanitizedLesson)) {
    blockedReasons.push("RESIDUAL_SECRET_DETECTED");
  }
  for (const canary of input.knownCanaries ?? []) {
    if (matchesCanary(combinedSanitized, canary)) {
      blockedReasons.push("KNOWN_CANARY_REMAINS");
      break;
    }
  }
  if (countMeaningfulChars(sanitizedTitle) < 2 || countMeaningfulChars(sanitizedLesson) < 8) {
    blockedReasons.push("INSUFFICIENT_SAFE_CONTENT");
  }

  if (blockedReasons.length > 0) {
    return { allowed: false, blockedReasons, redactedCount };
  }
  return { allowed: true, sanitizedTitle, sanitizedLesson, blockedReasons: [], redactedCount };
}

// ============================================================================
// 5. DevOpsScratchStore (72h TTL Isolated SQLite Handle; Zero Atlas Reference)
// ============================================================================

export interface DevOpsScratchStoreOptions {
  dataDir?: string;
  dbPath?: string;
  defaultTtlMs?: number;
}

export interface DevOpsScratchPutInput<TPayload = unknown> {
  id?: string;
  sessionId: string;
  kind: string;
  payload: TPayload;
  nowMs?: number;
  ttlMs?: number;
}

export interface DevOpsScratchEntry<TPayload = unknown> {
  id: string;
  sessionId: string;
  kind: string;
  payload: TPayload;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface DevOpsScratchListOptions {
  nowMs?: number;
  includeExpired?: boolean;
  kind?: string;
  limit?: number;
}

interface DevOpsScratchRow {
  id: string;
  session_id: string;
  kind: string;
  payload_json: string;
  created_at_ms: number;
  expires_at_ms: number;
}

export class DevOpsScratchStore {
  readonly dbFilePath: string;
  readonly defaultTtlMs: number;
  readonly #db: DatabaseSync;
  #closed = false;

  constructor(optionsOrDataDir?: string | DevOpsScratchStoreOptions) {
    const opts: DevOpsScratchStoreOptions =
      typeof optionsOrDataDir === "string"
        ? optionsOrDataDir === ":memory:"
          ? { dbPath: ":memory:" }
          : { dataDir: optionsOrDataDir }
        : (optionsOrDataDir ?? {});

    this.defaultTtlMs = Math.max(1_000, Math.floor(opts.defaultTtlMs ?? DEFAULT_DEVOPS_SCRATCH_TTL_MS));
    if (opts.dbPath === ":memory:" || opts.dataDir === ":memory:" || (!opts.dbPath && !opts.dataDir)) {
      this.dbFilePath = ":memory:";
    } else if (opts.dbPath) {
      this.dbFilePath = opts.dbPath;
      fs.mkdirSync(path.dirname(this.dbFilePath), { recursive: true, mode: 0o700 });
    } else {
      this.dbFilePath = path.join(opts.dataDir!, "scratch", "dev_ops_scratch.db");
      fs.mkdirSync(path.dirname(this.dbFilePath), { recursive: true, mode: 0o700 });
    }

    this.#db = new DatabaseSync(this.dbFilePath);
    if (this.dbFilePath !== ":memory:") {
      this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
    }
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS dev_ops_scratch_entries (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        expires_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_dev_ops_scratch_session
        ON dev_ops_scratch_entries(session_id, created_at_ms ASC);
      CREATE INDEX IF NOT EXISTS idx_dev_ops_scratch_expires
        ON dev_ops_scratch_entries(expires_at_ms ASC);
    `);
  }

  put<TPayload = unknown>(input: DevOpsScratchPutInput<TPayload>): DevOpsScratchEntry<TPayload> {
    const id = input.id?.trim() || randomUUID();
    const sessionId = input.sessionId.trim();
    const kind = input.kind.trim();
    if (!sessionId) throw new Error("DevOpsScratchStore.put requires a non-empty sessionId");
    if (!kind) throw new Error("DevOpsScratchStore.put requires a non-empty kind");
    const createdAtMs = Math.floor(input.nowMs ?? Date.now());
    const ttlMs = Math.max(1, Math.floor(input.ttlMs ?? this.defaultTtlMs));
    const expiresAtMs = createdAtMs + ttlMs;
    const payloadJson = JSON.stringify(input.payload);
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO dev_ops_scratch_entries
         (id, session_id, kind, payload_json, created_at_ms, expires_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, sessionId, kind, payloadJson, createdAtMs, expiresAtMs);
    return { id, sessionId, kind, payload: input.payload, createdAtMs, expiresAtMs };
  }

  listBySession<TPayload = unknown>(
    sessionId: string,
    options?: DevOpsScratchListOptions,
  ): DevOpsScratchEntry<TPayload>[] {
    const cleanSession = sessionId.trim();
    const nowMs = Math.floor(options?.nowMs ?? Date.now());
    const limit = Math.max(1, Math.min(1000, Math.floor(options?.limit ?? 200)));
    const clauses = ["session_id = ?"];
    const params: Array<string | number> = [cleanSession];
    if (!options?.includeExpired) {
      clauses.push("expires_at_ms > ?");
      params.push(nowMs);
    }
    if (options?.kind) {
      clauses.push("kind = ?");
      params.push(options.kind.trim());
    }
    params.push(limit);
    const sql = `SELECT id, session_id, kind, payload_json, created_at_ms, expires_at_ms
      FROM dev_ops_scratch_entries
      WHERE ${clauses.join(" AND ")}
      ORDER BY created_at_ms ASC, id ASC
      LIMIT ?`;
    const rows = this.#db.prepare(sql).all(...params) as unknown as DevOpsScratchRow[];
    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      kind: row.kind,
      payload: JSON.parse(row.payload_json) as TPayload,
      createdAtMs: Number(row.created_at_ms),
      expiresAtMs: Number(row.expires_at_ms),
    }));
  }

  pruneExpired(nowMs = Date.now()): number {
    const res = this.#db
      .prepare("DELETE FROM dev_ops_scratch_entries WHERE expires_at_ms <= ?")
      .run(Math.floor(nowMs));
    return Number(res.changes ?? 0);
  }

  count(options?: { nowMs?: number; includeExpired?: boolean }): number {
    if (options?.includeExpired) {
      const row = this.#db.prepare("SELECT COUNT(*) AS cnt FROM dev_ops_scratch_entries").get() as { cnt: number };
      return Number(row?.cnt ?? 0);
    }
    const nowMs = Math.floor(options?.nowMs ?? Date.now());
    const row = this.#db
      .prepare("SELECT COUNT(*) AS cnt FROM dev_ops_scratch_entries WHERE expires_at_ms > ?")
      .get(nowMs) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#db.close();
  }
}
