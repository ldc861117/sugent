/**
 * 本地纯声明式领域包加载器与单包外科隔离注册表（src/sugent/domain-packs.ts）
 *
 * 设计铁律：
 * 1. 纯声明式静态 JSON（单文件硬上限 `<= 8192` 字节）+ 尾部按需披露 `skillTailMarkdown`（保护 System Prompt Cache）；
 * 2. 加载时强制通过 `validatePackPolicyTightening` 单调收紧校验（只许更严、严禁扩权、严禁可执行钩子）；
 * 3. 支持 `<repoRoot>/config/packs/*.json` 内置包与 `<dataDir>/packs/*.json` 本地私有覆盖，并联动 `SugentSIMStore` 支持单包一键隔离回滚。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  containsHighCoverageSecret,
  RIGID_MEMBRANE_OPERATOR_IDS,
  validatePackPolicyTightening,
  type DeclarativePackPolicyConstraints,
  type RigidMembraneOperatorId,
} from "./policy-and-preflight-kernel.js";
import { registerDynamicSynonymProvider } from "./stereoscopic-atlas.js";

export const MAX_DOMAIN_PACK_BYTES = 8_192;

export type ProjectExistentialFacet =
  | "sovereign_fleet"
  | "creative_brand"
  | "capital_risk"
  | "general_venture";

export interface DomainPackProjectRoleRule {
  keywords: string[];
  roleDescription: string;
  facet?: ProjectExistentialFacet;
  underSpecifiedWhenInit?: boolean;
}

export interface DomainPackRelationalDefaults {
  defaultSpaceId?: string;
  participantLabels?: Record<string, string>;
  orbitalAliases?: Record<string, string>;
  deidentifyTokens?: string[];
}

export interface DomainPackManifestV1 {
  packVersion: 1;
  packId: string;
  title: string;
  planeScope: string[];
  membraneOperators: RigidMembraneOperatorId[];
  policyConstraints?: DeclarativePackPolicyConstraints;
  projectAliasGroups?: string[][];
  repoRiskRules?: {
    publicSurfaceKeywords?: string[];
    coreBaseKeywords?: string[];
  };
  projectRoleRules?: DomainPackProjectRoleRule[];
  relationalDefaults?: DomainPackRelationalDefaults;
  synonymGroups?: string[][];
  skillTailMarkdown?: string;
}

export class DomainPackValidationError extends Error {
  readonly code:
    | "PACK_SIZE_EXCEEDED"
    | "PACK_SCHEMA_INVALID"
    | "PACK_EXECUTABLE_FORBIDDEN"
    | "PACK_SECRET_REJECTED";

  constructor(
    code:
      | "PACK_SIZE_EXCEEDED"
      | "PACK_SCHEMA_INVALID"
      | "PACK_EXECUTABLE_FORBIDDEN"
      | "PACK_SECRET_REJECTED",
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "DomainPackValidationError";
    this.code = code;
  }
}

const FORBIDDEN_PACK_KEYS = new Set([
  "script",
  "scripts",
  "eval",
  "code",
  "handler",
  "command",
  "exec",
  "entrypoint",
  "pluginPath",
]);

const ALLOWED_SCHEMA_KEYS = new Set(["allowExecutableHooks"]);

function hasForbiddenExecutableKeyToken(key: string): boolean {
  if (ALLOWED_SCHEMA_KEYS.has(key)) return false;
  if (FORBIDDEN_PACK_KEYS.has(key)) return true;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return words.some((w) => FORBIDDEN_PACK_KEYS.has(w) || w === "hook" || w === "hooks");
}

function assertNoExecutableOrSecretValues(obj: unknown, pathLabel: string): void {
  if (typeof obj === "string") {
    if (containsHighCoverageSecret(obj)) {
      throw new DomainPackValidationError(
        "PACK_SECRET_REJECTED",
        `Secret-like string literal rejected at ${pathLabel}`,
      );
    }
    return;
  }
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertNoExecutableOrSecretValues(item, `${pathLabel}[${idx}]`));
    return;
  }
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof val === "function" || hasForbiddenExecutableKeyToken(key)) {
      throw new DomainPackValidationError(
        "PACK_EXECUTABLE_FORBIDDEN",
        `Forbidden executable key '${key}' at ${pathLabel}`,
      );
    }
    assertNoExecutableOrSecretValues(val, `${pathLabel}.${key}`);
  }
}

export function parseAndValidateDomainPackJson(rawJson: string, sourceLabel = "pack.json"): DomainPackManifestV1 {
  const byteLen = Buffer.byteLength(rawJson, "utf8");
  if (byteLen > MAX_DOMAIN_PACK_BYTES) {
    throw new DomainPackValidationError(
      "PACK_SIZE_EXCEEDED",
      `${sourceLabel} exceeds ${MAX_DOMAIN_PACK_BYTES} bytes (${byteLen} bytes)`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new DomainPackValidationError(
      "PACK_SCHEMA_INVALID",
      `Invalid JSON in ${sourceLabel}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new DomainPackValidationError("PACK_SCHEMA_INVALID", `${sourceLabel} must be a JSON object`);
  }
  assertNoExecutableOrSecretValues(parsed, sourceLabel);

  const rec = parsed as Record<string, unknown>;
  if (rec.packVersion !== 1) {
    throw new DomainPackValidationError("PACK_SCHEMA_INVALID", `${sourceLabel} packVersion must be 1`);
  }
  const packId = typeof rec.packId === "string" ? rec.packId.trim() : "";
  if (!/^[a-z0-9][a-z0-9_-]{1,48}$/.test(packId)) {
    throw new DomainPackValidationError("PACK_SCHEMA_INVALID", `${sourceLabel} has invalid packId '${packId}'`);
  }
  const title = typeof rec.title === "string" ? rec.title.trim() : "";
  if (!title) {
    throw new DomainPackValidationError("PACK_SCHEMA_INVALID", `${sourceLabel} missing non-empty title`);
  }
  if (!Array.isArray(rec.planeScope) || rec.planeScope.length === 0) {
    throw new DomainPackValidationError("PACK_SCHEMA_INVALID", `${sourceLabel} missing planeScope[]`);
  }
  if (!Array.isArray(rec.membraneOperators)) {
    throw new DomainPackValidationError("PACK_SCHEMA_INVALID", `${sourceLabel} missing membraneOperators[]`);
  }
  for (const op of rec.membraneOperators) {
    if (typeof op !== "string" || !RIGID_MEMBRANE_OPERATOR_IDS.has(op as RigidMembraneOperatorId)) {
      throw new DomainPackValidationError(
        "PACK_SCHEMA_INVALID",
        `${sourceLabel} references unknown membrane operator '${String(op)}'`,
      );
    }
  }

  const constraints = rec.policyConstraints as DeclarativePackPolicyConstraints | undefined;
  validatePackPolicyTightening(packId, constraints);

  return parsed as DomainPackManifestV1;
}

function resolveBuiltinPacksDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../config/packs"),
    path.resolve(here, "../../../config/packs"),
    path.resolve(process.cwd(), "config/packs"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0]!;
}

export interface DomainPackRegistryOptions {
  builtinPacksDir?: string;
  overridePacksDir?: string;
  isPackQuarantined?: (packId: string) => boolean;
}

export class DomainPackRegistry {
  private readonly packs = new Map<string, DomainPackManifestV1>();
  private readonly loadErrors: Array<{ filePath: string; error: string }> = [];
  private readonly builtinDir: string;
  private readonly overrideDir?: string;
  private isPackQuarantinedFn?: (packId: string) => boolean;

  constructor(opts: DomainPackRegistryOptions = {}) {
    this.builtinDir = opts.builtinPacksDir ?? resolveBuiltinPacksDir();
    this.overrideDir = opts.overridePacksDir;
    this.isPackQuarantinedFn = opts.isPackQuarantined;
    this.reload();
  }

  attachQuarantineCheck(fn: (packId: string) => boolean): void {
    this.isPackQuarantinedFn = fn;
  }

  reload(): void {
    this.packs.clear();
    this.loadErrors.length = 0;
    for (const dir of [this.builtinDir, this.overrideDir]) {
      if (!dir || !fs.existsSync(dir)) continue;
      let entries: string[] = [];
      try {
        entries = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
      } catch {
        continue;
      }
      for (const fileName of entries) {
        const fullPath = path.join(dir, fileName);
        try {
          const raw = fs.readFileSync(fullPath, "utf8");
          const pack = parseAndValidateDomainPackJson(raw, fullPath);
          this.packs.set(pack.packId, pack);
        } catch (err) {
          this.loadErrors.push({
            filePath: fullPath,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }

  listActivePacks(): DomainPackManifestV1[] {
    const out: DomainPackManifestV1[] = [];
    for (const pack of this.packs.values()) {
      if (this.isPackQuarantinedFn?.(pack.packId)) continue;
      out.push(pack);
    }
    return out;
  }

  getPack(packId: string): DomainPackManifestV1 | undefined {
    if (this.isPackQuarantinedFn?.(packId)) return undefined;
    return this.packs.get(packId);
  }

  getLoadErrors(): ReadonlyArray<{ filePath: string; error: string }> {
    return this.loadErrors;
  }

  resolveProjectAliases(query: string): string[] {
    const q = String(query ?? "").trim().toLowerCase();
    if (!q) return [];
    const out = new Set<string>([q]);
    for (const pack of this.listActivePacks()) {
      for (const group of pack.projectAliasGroups ?? []) {
        const lowerGroup = group.map((x) => x.trim().toLowerCase()).filter(Boolean);
        if (lowerGroup.includes(q)) {
          for (const alias of lowerGroup) out.add(alias);
        }
      }
    }
    return Array.from(out);
  }

  classifyRepoRisk(projectKeyOrName: string): { isPublicSurface: boolean; isCoreBase: boolean } {
    const lower = String(projectKeyOrName ?? "").toLowerCase();
    let isPublicSurface = /\b(?:website|portal|landing|blog)\b/i.test(lower);
    let isCoreBase = /\b(?:sugent|quant|trading)\b/i.test(lower);
    for (const pack of this.listActivePacks()) {
      for (const kw of pack.repoRiskRules?.publicSurfaceKeywords ?? []) {
        if (kw && lower.includes(kw.toLowerCase())) isPublicSurface = true;
      }
      for (const kw of pack.repoRiskRules?.coreBaseKeywords ?? []) {
        if (kw && lower.includes(kw.toLowerCase())) isCoreBase = true;
      }
    }
    return { isPublicSurface, isCoreBase };
  }

  inferProjectRole(
    projectKeyOrName: string,
    stageGoal: string,
    isInitStage: boolean,
  ): { role: string; underSpecified: boolean; facet: ProjectExistentialFacet } | undefined {
    const lower = String(projectKeyOrName ?? "").toLowerCase();
    for (const pack of this.listActivePacks()) {
      for (const rule of pack.projectRoleRules ?? []) {
        if (rule.keywords.some((kw) => kw && lower.includes(kw.toLowerCase()))) {
          const underSpecified = Boolean(rule.underSpecifiedWhenInit && isInitStage);
          const role =
            rule.underSpecifiedWhenInit && !isInitStage && stageGoal
              ? `${rule.roleDescription}（当前聚焦：${stageGoal}）`
              : rule.underSpecifiedWhenInit && isInitStage
                ? `${rule.roleDescription}（目前尚在早期留白态，具体表达方向待展开）`
                : rule.roleDescription;
          return {
            role,
            underSpecified,
            facet: rule.facet ?? "general_venture",
          };
        }
      }
    }
    return undefined;
  }

  getRelationalDefaults(): Required<DomainPackRelationalDefaults> {
    const relPack = this.getPack("rel-duo");
    const defs = relPack?.relationalDefaults;
    return {
      defaultSpaceId: defs?.defaultSpaceId?.trim() || "duo-default",
      participantLabels: {
        M: defs?.participantLabels?.M?.trim() || "主理人",
        W: defs?.participantLabels?.W?.trim() || "伴侣",
        ...(defs?.participantLabels ?? {}),
      },
      orbitalAliases: {
        M: defs?.orbitalAliases?.M?.trim() || "Pluto",
        W: defs?.orbitalAliases?.W?.trim() || "Charon",
        ...(defs?.orbitalAliases ?? {}),
      },
      deidentifyTokens: Array.from(new Set(["Pluto", "Charon", ...(defs?.deidentifyTokens ?? [])])),
    };
  }

  getMergedSynonymGroups(): string[][] {
    const groups: string[][] = [];
    for (const pack of this.listActivePacks()) {
      for (const g of pack.synonymGroups ?? []) {
        if (Array.isArray(g) && g.length >= 2) {
          groups.push(g.map((s) => s.trim()).filter(Boolean));
        }
      }
    }
    return groups;
  }

  /**
   * 尾部按需渐进式披露（Progressive Disclosure Tail Context）：
   * 仅将匹配当前查询平面/关键词的领域包 `skillTailMarkdown` 追加在上下文末尾，绝不污染静态 System Prompt 前缀。
   */
  buildProgressiveTailMarkdown(params: {
    planes?: readonly string[];
    queryText?: string;
    explicitPackIds?: readonly string[];
  }): string {
    const matched = new Map<string, DomainPackManifestV1>();
    const activePacks = this.listActivePacks();
    const explicitSet = new Set(params.explicitPackIds ?? []);
    const lowerQuery = String(params.queryText ?? "").toLowerCase();

    for (const pack of activePacks) {
      if (!pack.skillTailMarkdown?.trim()) continue;
      if (explicitSet.has(pack.packId)) {
        matched.set(pack.packId, pack);
        continue;
      }
      if (
        params.planes?.some((pl) =>
          pack.planeScope.some((scope) => pl === scope || pl.startsWith(`${scope}:`)),
        )
      ) {
        matched.set(pack.packId, pack);
        continue;
      }
      if (lowerQuery) {
        const hitSyn = (pack.synonymGroups ?? []).some((g) =>
          g.some((term) => term.length >= 2 && lowerQuery.includes(term.toLowerCase())),
        );
        if (hitSyn) matched.set(pack.packId, pack);
      }
    }

    return Array.from(matched.values())
      .map((p) => p.skillTailMarkdown!.trim())
      .join("\n\n");
  }
}

let defaultSingletonRegistry: DomainPackRegistry | undefined;

export function getDefaultDomainPackRegistry(): DomainPackRegistry {
  if (!defaultSingletonRegistry) {
    defaultSingletonRegistry = new DomainPackRegistry();
  }
  return defaultSingletonRegistry;
}

registerDynamicSynonymProvider(() => getDefaultDomainPackRegistry().getMergedSynonymGroups());
