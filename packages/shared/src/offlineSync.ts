import type { ReminderState } from "./types.js";

/**
 * Offline schedule versioning & late intake reconciliation (SPEC R-5.5 / R-5.6).
 */
export interface OfflineAlarmEntry {
  stableAlarmId: string;
  medicineId: string;
  title: string;
  timeOfDay: string;
}

export interface OfflineScheduleSnapshot {
  scheduleVersion: number;
  syncedAtUtc: string;
  alarms: OfflineAlarmEntry[];
}

export interface ScheduleReconcileResult {
  applied: boolean;
  toCancel: string[];
  toRegister: OfflineAlarmEntry[];
}

export function reconcileOfflineSchedule(
  local: OfflineScheduleSnapshot | null,
  incoming: OfflineScheduleSnapshot
): ScheduleReconcileResult {
  if (local && incoming.scheduleVersion <= local.scheduleVersion) {
    return { applied: false, toCancel: [], toRegister: [] };
  }
  const incomingIds = new Set(incoming.alarms.map((a) => a.stableAlarmId));
  const toCancel = (local?.alarms ?? [])
    .map((a) => a.stableAlarmId)
    .filter((id) => !incomingIds.has(id));
  return {
    applied: true,
    toCancel,
    toRegister: incoming.alarms
  };
}

export interface QueuedOfflineIntakeEvent {
  clientEventId: string;
  reminderId: string;
  occurrenceTimeUtc: string;
  actionType: "acknowledge" | "self_report";
}

export interface ServerReminderRecord {
  id: string;
  state: ReminderState;
  receivedLate: boolean;
  missedAlertResolved: boolean;
  stockDecrementedForReminder: boolean;
}

export interface OfflineSyncResult {
  deduped: boolean;
  reminder: ServerReminderRecord;
  decrementStock: boolean;
  resolvedMissedAlert: boolean;
  keepAlertHistory: boolean;
}

/**
 * Applies a queued offline intake event idempotently on reconnect (SPEC R-5.6).
 * - Duplicate clientEventId is ignored.
 * - "acknowledge" NEVER marks intake taken or decrements stock.
 * - Late "self_report" updates timeline as receivedLate, resolves missed alert
 *   without erasing history, and decrements stock AT MOST ONCE.
 */
export function reconcileOfflineIntakeEvent(
  event: QueuedOfflineIntakeEvent,
  reminder: ServerReminderRecord,
  seenClientEventIds: Set<string>,
  graceEnded: boolean
): OfflineSyncResult {
  if (seenClientEventIds.has(event.clientEventId)) {
    return {
      deduped: true,
      reminder,
      decrementStock: false,
      resolvedMissedAlert: false,
      keepAlertHistory: true
    };
  }
  seenClientEventIds.add(event.clientEventId);

  if (event.actionType === "acknowledge") {
    return {
      deduped: false,
      reminder: {
        ...reminder,
        state: reminder.state === "missed" ? "missed" : "acknowledged"
      },
      decrementStock: false,
      resolvedMissedAlert: false,
      keepAlertHistory: true
    };
  }

  // self_report
  const shouldDecrement = !reminder.stockDecrementedForReminder;
  const wasMissed = reminder.state === "missed";
  return {
    deduped: false,
    reminder: {
      ...reminder,
      state: "self_reported",
      receivedLate: graceEnded || wasMissed,
      missedAlertResolved: wasMissed || reminder.missedAlertResolved,
      stockDecrementedForReminder: true
    },
    decrementStock: shouldDecrement,
    resolvedMissedAlert: wasMissed,
    keepAlertHistory: true
  };
}
