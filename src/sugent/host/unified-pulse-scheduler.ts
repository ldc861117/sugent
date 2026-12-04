/**
 * Unified single-flight pulse & wakeup scheduler for Sugent Host (`src/sugent/host/unified-pulse-scheduler.ts`).
 *
 * Replaces overlapping `stewardPulseTimer`, `commitmentWakeupTimer`, and `startupPulseTimer` timers
 * with one coalescing timeout loop and serialized async execution so ticks never overlap on slow I/O.
 */

export type PulseRunReason = "startup" | "interval" | "wakeup";

export interface UnifiedPulseSchedulerOptions {
  intervalMs: number;
  startupDelayMs?: number;
  minWakeupDelayMs?: number;
  nowMs?: () => number;
  nextWakeupAtMs: (nowMs: number) => number | undefined;
  runTick: (reason: PulseRunReason) => Promise<unknown>;
  onError?: (err: Error, reason: PulseRunReason) => void;
}

export class UnifiedPulseScheduler {
  private readonly intervalMs: number;
  private readonly startupDelayMs: number;
  private readonly minWakeupDelayMs: number;
  private readonly nowMs: () => number;
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private inflight: Promise<void> | undefined;
  private pendingReschedule = false;
  private lastTickAtMs = 0;
  private nextScheduledAtMs: number | undefined;
  private nextScheduledReason: PulseRunReason | undefined;

  constructor(private readonly opts: UnifiedPulseSchedulerOptions) {
    this.intervalMs = Math.max(50, Math.trunc(opts.intervalMs));
    this.startupDelayMs = Math.max(0, Math.trunc(opts.startupDelayMs ?? 1500));
    this.minWakeupDelayMs = Math.max(10, Math.trunc(opts.minWakeupDelayMs ?? 500));
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  isActive(): boolean {
    return this.running;
  }

  isBusy(): boolean {
    return Boolean(this.inflight);
  }

  getStatusSnapshot(): {
    running: boolean;
    inFlight: boolean;
    pendingReschedule: boolean;
    intervalMs: number;
    lastTickAtMs: number;
    nextWakeupAtMs?: number;
    nextWakeupReason?: PulseRunReason;
  } {
    return {
      running: this.running,
      inFlight: Boolean(this.inflight),
      pendingReschedule: this.pendingReschedule,
      intervalMs: this.intervalMs,
      lastTickAtMs: this.lastTickAtMs,
      ...(this.nextScheduledAtMs !== undefined ? { nextWakeupAtMs: this.nextScheduledAtMs } : {}),
      ...(this.nextScheduledReason ? { nextWakeupReason: this.nextScheduledReason } : {}),
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.armTimer(this.startupDelayMs, "startup");
  }

  notifyWakeupChanged(): void {
    if (!this.running) return;
    if (this.inflight) {
      this.pendingReschedule = true;
      return;
    }
    this.scheduleNextFrom(this.nowMs());
  }

  async stop(): Promise<void> {
    this.running = false;
    this.pendingReschedule = false;
    this.nextScheduledAtMs = undefined;
    this.nextScheduledReason = undefined;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.inflight) {
      await this.inflight.catch(() => undefined);
    }
  }

  private scheduleNextFrom(now: number): void {
    if (!this.running) return;
    const elapsedSinceLast = this.lastTickAtMs > 0 ? Math.max(0, now - this.lastTickAtMs) : 0;
    const nextIntervalDelay = Math.max(this.minWakeupDelayMs, this.intervalMs - elapsedSinceLast);
    let delayMs = nextIntervalDelay;
    let reason: PulseRunReason = "interval";

    const wakeupAt = this.opts.nextWakeupAtMs(now);
    if (typeof wakeupAt === "number" && Number.isFinite(wakeupAt)) {
      const wakeupDelay = Math.max(this.minWakeupDelayMs, wakeupAt - now + 250);
      if (wakeupDelay < delayMs) {
        delayMs = wakeupDelay;
        reason = "wakeup";
      }
    }
    this.armTimer(delayMs, reason);
  }

  private armTimer(delayMs: number, reason: PulseRunReason): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (!this.running) return;
    const clampedDelay = Math.max(0, Math.trunc(delayMs));
    this.nextScheduledAtMs = this.nowMs() + clampedDelay;
    this.nextScheduledReason = reason;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.nextScheduledAtMs = undefined;
      this.nextScheduledReason = undefined;
      void this.executeTick(reason);
    }, clampedDelay);
    this.timer.unref?.();
  }

  private async executeTick(reason: PulseRunReason): Promise<void> {
    if (!this.running) return;
    if (this.inflight) {
      this.pendingReschedule = true;
      return;
    }
    this.pendingReschedule = false;
    const job = (async () => {
      try {
        await this.opts.runTick(reason);
      } catch (err) {
        this.opts.onError?.(err instanceof Error ? err : new Error(String(err)), reason);
      } finally {
        this.lastTickAtMs = this.nowMs();
      }
    })();
    this.inflight = job;
    try {
      await job;
    } finally {
      if (this.inflight === job) this.inflight = undefined;
      if (this.running) {
        this.pendingReschedule = false;
        this.scheduleNextFrom(this.nowMs());
      }
    }
  }
}
