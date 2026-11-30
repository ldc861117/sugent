/**
 * 主理人时区与灵活唤醒时间解析工具（Owner Timezone & Flexible Wakeup Time）
 *
 * 解决容器默认 UTC 与主理人本地钟面时间错位问题，并支持相对时间（in 3m / 3分钟后）
 * 与精确时刻唤醒判定。
 */

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;

export function isValidIanaZone(tz: string): boolean {
  const clean = String(tz ?? "").trim();
  if (!clean) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean });
    return true;
  } catch {
    return false;
  }
}

export function resolveOwnerTimeZone(
  explicitTz?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  if (explicitTz && isValidIanaZone(explicitTz)) return explicitTz.trim();
  const envOwner = String(env.SUGENT_OWNER_TIMEZONE ?? "").trim();
  if (envOwner && isValidIanaZone(envOwner)) return envOwner;
  const envTz = String(env.TZ ?? "").trim();
  if (envTz && isValidIanaZone(envTz)) return envTz;
  let sys = "";
  try {
    sys = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    sys = "";
  }
  const isTest = Boolean(env.VITEST) || env.NODE_ENV === "test";
  if (!isTest && (!sys || sys === "UTC" || sys === "Etc/UTC")) {
    return "Asia/Shanghai";
  }
  return sys && isValidIanaZone(sys) ? sys : "UTC";
}

export interface OwnerWallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateKey: string;
  dateTimeText: string;
  offsetIso: string;
}

const wallFmtCache = new Map<string, Intl.DateTimeFormat>();
function getWallFmt(tz: string): Intl.DateTimeFormat {
  let f = wallFmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    wallFmtCache.set(tz, f);
  }
  return f;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

export function ownerWallClock(msOrIso: number | string, tz: string): OwnerWallClock {
  const zone = isValidIanaZone(tz) ? tz : "UTC";
  const rawMs = typeof msOrIso === "number" ? msOrIso : Date.parse(msOrIso);
  const ms = Number.isFinite(rawMs) ? rawMs : Date.now();
  const parts: Record<string, string> = {};
  for (const p of getWallFmt(zone).formatToParts(ms)) {
    parts[p.type] = p.value;
  }
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  const wallUtcSec = Date.UTC(year, month - 1, day, hour, minute, second);
  const actualSec = Math.floor(ms / 1000) * 1000;
  const offsetMin = Math.round((wallUtcSec - actualSec) / MIN_MS);
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const offsetStr =
    offsetMin === 0 ? "Z" : `${sign}${pad2(Math.floor(absMin / 60))}:${pad2(absMin % 60)}`;
  const dateKey = `${year}-${pad2(month)}-${pad2(day)}`;
  const dateTimeText = `${dateKey} ${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
  const offsetIso = `${dateKey}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}${offsetStr}`;
  return { year, month, day, hour, minute, second, dateKey, dateTimeText, offsetIso };
}

function offsetMsAt(ts: number, tz: string): number {
  const w = ownerWallClock(ts, tz);
  const wallUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((wallUtc - ts) / MIN_MS) * MIN_MS;
}

function localWallToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  tz: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const before = guess - offsetMsAt(guess - DAY_MS / 2, tz);
  const after = guess - offsetMsAt(guess + DAY_MS / 2, tz);
  const matches = (t: number) => {
    const w = ownerWallClock(t, tz);
    return w.year === year && w.month === month && w.day === day && w.hour === hour && w.minute === minute;
  };
  const valid = [before, after].filter(matches);
  return valid.length ? Math.min(...valid) : before;
}

export function resolveFlexibleDueAtIso(
  rawDueAt: string | undefined,
  tz: string,
  nowMs = Date.now(),
): string | undefined {
  const raw = String(rawDueAt ?? "").trim();
  if (!raw) return undefined;
  const zone = isValidIanaZone(tz) ? tz : "UTC";

  if (/^半(?:个)?小时(?:之?后)?$/.test(raw)) {
    return ownerWallClock(nowMs + 30 * MIN_MS, zone).offsetIso;
  }
  const relEn =
    /^(?:in\s+)?(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)(?:\s+later)?$/i.exec(
      raw,
    );
  if (relEn) {
    const num = Number(relEn[1]);
    const unit = relEn[2].toLowerCase();
    const mult = unit.startsWith("s") ? 1000 : unit.startsWith("m") ? MIN_MS : unit.startsWith("h") ? 3_600_000 : DAY_MS;
    if (Number.isFinite(num) && num > 0) {
      return ownerWallClock(nowMs + Math.round(num * mult), zone).offsetIso;
    }
  }
  const relZh = /^(\d+(?:\.\d+)?)\s*(秒|分钟|分|小时|个小时|天)(?:之?后)?$/.exec(raw);
  if (relZh) {
    const num = Number(relZh[1]);
    const u = relZh[2];
    const mult = u === "秒" ? 1000 : u === "分钟" || u === "分" ? MIN_MS : u === "小时" || u === "个小时" ? 3_600_000 : DAY_MS;
    if (Number.isFinite(num) && num > 0) {
      return ownerWallClock(nowMs + Math.round(num * mult), zone).offsetIso;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const localMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s](\d{1,2})[:：](\d{2})(?:[:：](\d{2}))?$/.exec(raw);
  if (localMatch) {
    const utcMs = localWallToUtcMs(
      Number(localMatch[1]),
      Number(localMatch[2]),
      Number(localMatch[3]),
      Number(localMatch[4]),
      Number(localMatch[5]),
      Number(localMatch[6] ?? 0),
      zone,
    );
    return ownerWallClock(utcMs, zone).offsetIso;
  }
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return raw;
  return undefined;
}

export function isCommitmentWakeupDue(
  dueAt: string | undefined,
  nowMs: number,
  targetDateKey: string,
): { due: boolean; exactTimestamp: boolean; dueMs?: number } {
  const raw = String(dueAt ?? "").trim();
  if (!raw) return { due: false, exactTimestamp: false };
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { due: raw <= targetDateKey, exactTimestamp: false };
  }
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}/.test(raw)) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
      return { due: nowMs >= parsed, exactTimestamp: true, dueMs: parsed };
    }
  }
  return { due: raw.slice(0, 10) <= targetDateKey, exactTimestamp: false };
}
