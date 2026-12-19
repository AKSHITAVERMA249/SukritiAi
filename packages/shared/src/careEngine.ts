import type { Clock } from "./clock.js";
import type { MedicineCriticality } from "./database.types.js";
import type { ReminderState, Severity } from "./types.js";

/** Fixed IST offset (UTC+05:30). India has no DST. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

export const RETRY1_MINUTES = 10;
export const RETRY2_MINUTES = 20;
export const CRITICAL_GRACE_MINUTES = 30;
export const ROUTINE_GRACE_MINUTES = 60;
export const MAX_SNOOZE_MINUTES = 20;

export interface ISTParts {
  dateKey: string; // YYYY-MM-DD in IST
  hhmm: string; // HH:MM in IST
  minutesOfDay: number;
  dayOfWeek: number; // 0 = Sun ... 6 = Sat
}

export function getISTParts(utcDate: Date): ISTParts {
  const ist = new Date(utcDate.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  return {
    dateKey: `${year}-${month}-${day}`,
    hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    minutesOfDay: hour * 60 + minute,
    dayOfWeek: ist.getUTCDay()
  };
}

export function parseHHMM(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error(`Invalid HH:MM time: ${hhmm}`);
  }
  return h * 60 + m;
}

/** Handles wrap-around quiet hours like 22:00 -> 06:30. */
export function isWithinQuietHours(
  nowUtc: Date,
  quietHoursStart: string,
  quietHoursEnd: string
): boolean {
  const nowMin = getISTParts(nowUtc).minutesOfDay;
  const startMin = parseHHMM(quietHoursStart);
  const endMin = parseHHMM(quietHoursEnd);
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  // Wraps midnight
  return nowMin >= startMin || nowMin < endMin;
}

export function buildReminderIdempotencyKey(
  elderId: string,
  scheduleId: string,
  dateKeyIST: string,
  hhmm: string
): string {
  return `${elderId}:${scheduleId}:${dateKeyIST}:${hhmm}`;
}

export function graceMinutesFor(criticality: MedicineCriticality, override?: number): number {
  if (override && override >= 10) return override;
  return criticality === "critical" ? CRITICAL_GRACE_MINUTES : ROUTINE_GRACE_MINUTES;
}

export function isIntakeTakenState(state: ReminderState): boolean {
  return state === "verified" || state === "guardian_confirmed" || state === "self_reported";
}

export type ReminderEventInput =
  | { type: "SEND" }
  | { type: "OPEN" }
  | { type: "ACKNOWLEDGE" }
  | { type: "START_VERIFY" }
  | { type: "VERIFY_MATCH" }
  | { type: "VERIFY_MISMATCH" }
  | { type: "VERIFY_UNSURE" }
  | { type: "SELF_REPORT" }
  | { type: "GUARDIAN_CONFIRM" }
  | { type: "TICK"; elapsedMinutes: number; criticality: MedicineCriticality; graceMinutes?: number };

export interface ReminderTransitionResult {
  nextState: ReminderState;
  changed: boolean;
  /** True ONLY when intake is confirmed (never on ACKNOWLEDGE alone, SPEC R-6.2/R-6.10). */
  shouldDecrementStock: boolean;
  alertSeverity: Severity | null;
  stopCurrentSound: boolean;
}

/** Pure reminder state machine (SPEC §6.2). */
export function transitionReminderState(
  current: ReminderState,
  event: ReminderEventInput
): ReminderTransitionResult {
  const unchanged: ReminderTransitionResult = {
    nextState: current,
    changed: false,
    shouldDecrementStock: false,
    alertSeverity: null,
    stopCurrentSound: false
  };

  if (isIntakeTakenState(current)) {
    return unchanged;
  }

  switch (event.type) {
    case "SEND":
      return current === "scheduled"
        ? { ...unchanged, nextState: "sent", changed: true }
        : unchanged;
    case "OPEN":
      return current === "sent" || current === "retry1" || current === "retry2"
        ? { ...unchanged, nextState: "opened", changed: true }
        : unchanged;
    case "ACKNOWLEDGE":
      // Pressing OK stops sound ONLY; NEVER marks taken or decrements stock!
      return ["sent", "opened", "retry1", "retry2"].includes(current)
        ? {
            nextState: "acknowledged",
            changed: true,
            shouldDecrementStock: false,
            alertSeverity: null,
            stopCurrentSound: true
          }
        : unchanged;
    case "START_VERIFY":
      return ["acknowledged", "opened", "unsure"].includes(current)
        ? { ...unchanged, nextState: "verifying", changed: true }
        : unchanged;
    case "VERIFY_MATCH":
      return {
        nextState: "verified",
        changed: true,
        shouldDecrementStock: true,
        alertSeverity: null,
        stopCurrentSound: true
      };
    case "VERIFY_MISMATCH":
      return {
        nextState: "mismatch",
        changed: true,
        shouldDecrementStock: false,
        alertSeverity: "S3",
        stopCurrentSound: true
      };
    case "VERIFY_UNSURE":
      return {
        nextState: "unsure",
        changed: true,
        shouldDecrementStock: false,
        alertSeverity: current === "unsure" ? "S2" : null,
        stopCurrentSound: true
      };
    case "SELF_REPORT":
      return {
        nextState: "self_reported",
        changed: true,
        shouldDecrementStock: true,
        alertSeverity: null,
        stopCurrentSound: true
      };
    case "GUARDIAN_CONFIRM":
      return {
        nextState: "guardian_confirmed",
        changed: true,
        shouldDecrementStock: true,
        alertSeverity: null,
        stopCurrentSound: true
      };
    case "TICK": {
      if (current === "missed" || current === "mismatch") return unchanged;
      const grace = graceMinutesFor(event.criticality, event.graceMinutes);
      if (event.elapsedMinutes >= grace) {
        return {
          nextState: "missed",
          changed: true,
          shouldDecrementStock: false,
          alertSeverity: event.criticality === "critical" ? "S2" : "S1",
          stopCurrentSound: false
        };
      }
      if (event.elapsedMinutes >= RETRY2_MINUTES && current !== "retry2") {
        return { ...unchanged, nextState: "retry2", changed: true };
      }
      if (
        event.elapsedMinutes >= RETRY1_MINUTES &&
        current !== "retry1" &&
        current !== "retry2"
      ) {
        return { ...unchanged, nextState: "retry1", changed: true };
      }
      return unchanged;
    }
  }
}

export interface ScheduleRule {
  scheduleId: string;
  elderId: string;
  medicineId?: string;
  kind: "medicine" | "meal" | "hydration" | "walk" | "checkin" | "appointment";
  title: string;
  timeOfDay: string; // HH:MM IST
  daysOfWeek: number[];
  criticality: MedicineCriticality;
  graceMinutes?: number;
}

export interface ExistingReminderRef {
  id: string;
  idempotencyKey: string;
  state: ReminderState;
  scheduledForUtc: string;
  criticality: MedicineCriticality;
  graceMinutes?: number;
}

export interface CareTickAction {
  type:
    | "create_reminder"
    | "defer_quiet_hours"
    | "transition_reminder"
    | "inactivity_alert"
    | "trigger_restock_check"
    | "trigger_purge_check";
  idempotencyKey: string;
  severity?: Severity;
  reminderId?: string;
  nextState?: ReminderState;
  reason?: string;
  scheduledForUtc?: string;
}

export interface CareTickInput {
  elderId: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  inactivityHours: number;
  lastInteractionUtc: string | null;
  schedules: ScheduleRule[];
  activeReminders: ExistingReminderRef[];
  existingKeys: Set<string>;
}

/**
 * Pure care-tick evaluator (SPEC §5). Deterministic & idempotent; zero LLM calls.
 */
export function evaluateCareTick(clock: Clock, input: CareTickInput): CareTickAction[] {
  const nowUtc = clock.now();
  const ist = getISTParts(nowUtc);
  const inQuietHours = isWithinQuietHours(nowUtc, input.quietHoursStart, input.quietHoursEnd);
  const actions: CareTickAction[] = [];

  // 1. Due schedules
  for (const rule of input.schedules) {
    if (!rule.daysOfWeek.includes(ist.dayOfWeek)) continue;
    if (rule.timeOfDay !== ist.hhmm) continue;

    const key = buildReminderIdempotencyKey(rule.elderId, rule.scheduleId, ist.dateKey, ist.hhmm);
    if (input.existingKeys.has(key)) continue;

    // Quiet-hours deferral for non-critical items (R-5.3)
    if (inQuietHours && rule.criticality !== "critical") {
      actions.push({
        type: "defer_quiet_hours",
        idempotencyKey: key,
        reason: `Deferred past quiet hours (${input.quietHoursStart}-${input.quietHoursEnd})`,
        scheduledForUtc: nowUtc.toISOString()
      });
      continue;
    }

    actions.push({
      type: "create_reminder",
      idempotencyKey: key,
      scheduledForUtc: nowUtc.toISOString(),
      nextState: "sent",
      reason: inQuietHours ? "critical_gentle_wake" : "scheduled_due"
    });
  }

  // 2. Active reminder retries & missed escalation
  for (const rem of input.activeReminders) {
    const elapsedMinutes = Math.floor((nowUtc.getTime() - Date.parse(rem.scheduledForUtc)) / 60_000);
    const result = transitionReminderState(rem.state, {
      type: "TICK",
      elapsedMinutes,
      criticality: rem.criticality,
      graceMinutes: rem.graceMinutes
    });
    if (result.changed) {
      actions.push({
        type: "transition_reminder",
        reminderId: rem.id,
        idempotencyKey: `${rem.idempotencyKey}:${result.nextState}`,
        nextState: result.nextState,
        severity: result.alertSeverity ?? undefined
      });
    }
  }

  // 3. Inactivity watchdog (R-5.4): awake hours only
  if (!inQuietHours && input.lastInteractionUtc) {
    const silentHours = (nowUtc.getTime() - Date.parse(input.lastInteractionUtc)) / 3_600_000;
    if (silentHours >= input.inactivityHours) {
      actions.push({
        type: "inactivity_alert",
        idempotencyKey: `${input.elderId}:inactivity:${ist.dateKey}:${ist.hhmm.slice(0, 2)}`,
        severity: "S2",
        reason: `No elder interaction for ${Math.floor(silentHours)}h`
      });
    }
  }

  // 4. Daily restock & purge trigger stubs (09:00 IST / 03:15 IST)
  if (ist.hhmm === "09:00") {
    actions.push({
      type: "trigger_restock_check",
      idempotencyKey: `${input.elderId}:restock:${ist.dateKey}`
    });
  }
  if (ist.hhmm === "03:15") {
    actions.push({
      type: "trigger_purge_check",
      idempotencyKey: `${input.elderId}:purge:${ist.dateKey}`
    });
  }

  return actions;
}
