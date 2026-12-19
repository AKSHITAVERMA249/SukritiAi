import { describe, expect, it } from "vitest";
import { FakeClock } from "../clock.js";
import {
  buildReminderIdempotencyKey,
  evaluateCareTick,
  getISTParts,
  isIntakeTakenState,
  isWithinQuietHours,
  transitionReminderState
} from "../careEngine.js";
import { reconcileOfflineIntakeEvent, reconcileOfflineSchedule } from "../offlineSync.js";

describe("M5: Care Engine state machine & scheduler (SPEC §5, §6.2)", () => {
  it("computes DST-free IST parts accurately across UTC midnight", () => {
    const parts = getISTParts(new Date("2026-12-19T18:30:00.000Z")); // 2026-12-20 00:00 IST
    expect(parts.dateKey).toBe("2026-12-20");
    expect(parts.hhmm).toBe("00:00");
  });

  it("handles wrap-around quiet hours (22:00 -> 06:30 IST)", () => {
    expect(isWithinQuietHours(new Date("2026-12-19T17:00:00.000Z"), "22:00", "06:30")).toBe(true); // 22:30 IST
    expect(isWithinQuietHours(new Date("2026-12-19T00:30:00.000Z"), "22:00", "06:30")).toBe(true); // 06:00 IST
    expect(isWithinQuietHours(new Date("2026-12-19T03:00:00.000Z"), "22:00", "06:30")).toBe(false); // 08:30 IST
  });

  it("fires reminders once with no duplicate on tick overlap", () => {
    const clock = new FakeClock("2026-12-19T03:00:00.000Z"); // 08:30 IST
    const baseInput = {
      elderId: "elder-1",
      quietHoursStart: "22:00",
      quietHoursEnd: "06:30",
      inactivityHours: 8,
      lastInteractionUtc: "2026-12-19T02:00:00.000Z",
      schedules: [
        {
          scheduleId: "sch-1",
          elderId: "elder-1",
          kind: "medicine" as const,
          title: "Amlodipine",
          timeOfDay: "08:30",
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          criticality: "critical" as const
        }
      ],
      activeReminders: [],
      existingKeys: new Set<string>()
    };

    const first = evaluateCareTick(clock, baseInput);
    expect(first).toHaveLength(1);
    expect(first[0]?.type).toBe("create_reminder");

    const key = buildReminderIdempotencyKey("elder-1", "sch-1", "2026-12-19", "08:30");
    const second = evaluateCareTick(clock, { ...baseInput, existingKeys: new Set([key]) });
    expect(second).toHaveLength(0);
  });

  it("defers non-critical reminders during quiet hours but allows critical with gentle wake", () => {
    const clock = new FakeClock("2026-12-19T17:30:00.000Z"); // 23:00 IST
    const actions = evaluateCareTick(clock, {
      elderId: "elder-1",
      quietHoursStart: "22:00",
      quietHoursEnd: "06:30",
      inactivityHours: 8,
      lastInteractionUtc: "2026-12-19T16:00:00.000Z",
      schedules: [
        {
          scheduleId: "sch-hyd",
          elderId: "elder-1",
          kind: "hydration",
          title: "Water",
          timeOfDay: "23:00",
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          criticality: "routine"
        },
        {
          scheduleId: "sch-crit",
          elderId: "elder-1",
          kind: "medicine",
          title: "Night Heart Med",
          timeOfDay: "23:00",
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          criticality: "critical"
        }
      ],
      activeReminders: [],
      existingKeys: new Set()
    });

    expect(actions.find((a) => a.idempotencyKey.includes("sch-hyd"))?.type).toBe(
      "defer_quiet_hours"
    );
    expect(actions.find((a) => a.idempotencyKey.includes("sch-crit"))?.reason).toBe(
      "critical_gentle_wake"
    );
  });

  it("retries at +10 / +20 and marks missed at grace end (critical 30m / routine 60m)", () => {
    const r1 = transitionReminderState("sent", {
      type: "TICK",
      elapsedMinutes: 10,
      criticality: "critical"
    });
    expect(r1.nextState).toBe("retry1");
    expect(r1.shouldDecrementStock).toBe(false);

    const r2 = transitionReminderState("retry1", {
      type: "TICK",
      elapsedMinutes: 20,
      criticality: "critical"
    });
    expect(r2.nextState).toBe("retry2");

    const missedCrit = transitionReminderState("retry2", {
      type: "TICK",
      elapsedMinutes: 30,
      criticality: "critical"
    });
    expect(missedCrit.nextState).toBe("missed");
    expect(missedCrit.alertSeverity).toBe("S2");

    const stillOpenRoutine = transitionReminderState("retry2", {
      type: "TICK",
      elapsedMinutes: 45,
      criticality: "routine"
    });
    expect(stillOpenRoutine.changed).toBe(false);

    const missedRoutine = transitionReminderState("retry2", {
      type: "TICK",
      elapsedMinutes: 60,
      criticality: "routine"
    });
    expect(missedRoutine.nextState).toBe("missed");
    expect(missedRoutine.alertSeverity).toBe("S1");
  });

  it("NEVER marks intake taken or decrements stock on ACKNOWLEDGE alone (R-6.2/R-6.10)", () => {
    const ack = transitionReminderState("sent", { type: "ACKNOWLEDGE" });
    expect(ack.nextState).toBe("acknowledged");
    expect(ack.stopCurrentSound).toBe(true);
    expect(ack.shouldDecrementStock).toBe(false);
    expect(isIntakeTakenState(ack.nextState)).toBe(false);
  });

  it("triggers S2 inactivity watchdog during awake hours only (R-5.4)", () => {
    const clock = new FakeClock("2026-12-19T10:30:00.000Z"); // 16:00 IST
    const actions = evaluateCareTick(clock, {
      elderId: "elder-1",
      quietHoursStart: "22:00",
      quietHoursEnd: "06:30",
      inactivityHours: 8,
      lastInteractionUtc: "2026-12-19T02:00:00.000Z", // 8.5h ago
      schedules: [],
      activeReminders: [],
      existingKeys: new Set()
    });
    const alert = actions.find((a) => a.type === "inactivity_alert");
    expect(alert?.severity).toBe("S2");
  });

  it("reconciles offline schedule versions and cancels removed alarms (R-5.5)", () => {
    const local = {
      scheduleVersion: 1,
      syncedAtUtc: "2026-12-19T00:00:00.000Z",
      alarms: [
        { stableAlarmId: "a1", medicineId: "m1", title: "Old", timeOfDay: "08:00" },
        { stableAlarmId: "a2", medicineId: "m2", title: "Keep", timeOfDay: "13:00" }
      ]
    };
    const stale = reconcileOfflineSchedule(local, { ...local, scheduleVersion: 1 });
    expect(stale.applied).toBe(false);

    const updated = reconcileOfflineSchedule(local, {
      scheduleVersion: 2,
      syncedAtUtc: "2026-12-19T01:00:00.000Z",
      alarms: [{ stableAlarmId: "a2", medicineId: "m2", title: "Keep", timeOfDay: "13:00" }]
    });
    expect(updated.applied).toBe(true);
    expect(updated.toCancel).toEqual(["a1"]);
  });

  it("D1 offline late & duplicate sync: resolves missed alert without erasing history or double-decrementing", () => {
    const seen = new Set<string>();
    const initial = {
      id: "rem-1",
      state: "missed" as const,
      receivedLate: false,
      missedAlertResolved: false,
      stockDecrementedForReminder: false
    };

    // Offline acknowledge must NOT mark taken or decrement stock
    const ackRes = reconcileOfflineIntakeEvent(
      {
        clientEventId: "evt-ack",
        reminderId: "rem-1",
        occurrenceTimeUtc: "2026-12-19T03:05:00.000Z",
        actionType: "acknowledge"
      },
      initial,
      seen,
      true
    );
    expect(ackRes.decrementStock).toBe(false);
    expect(ackRes.reminder.state).toBe("missed");

    // Late self-report updates state, flags receivedLate, resolves alert, decrements ONCE
    const selfReport = {
      clientEventId: "evt-self-1",
      reminderId: "rem-1",
      occurrenceTimeUtc: "2026-12-19T03:20:00.000Z",
      actionType: "self_report" as const
    };
    const res1 = reconcileOfflineIntakeEvent(selfReport, ackRes.reminder, seen, true);
    expect(res1.deduped).toBe(false);
    expect(res1.reminder.state).toBe("self_reported");
    expect(res1.reminder.receivedLate).toBe(true);
    expect(res1.resolvedMissedAlert).toBe(true);
    expect(res1.keepAlertHistory).toBe(true);
    expect(res1.decrementStock).toBe(true);

    // Duplicate replay on reconnect is deduped and NEVER double-decrements
    const res2 = reconcileOfflineIntakeEvent(selfReport, res1.reminder, seen, true);
    expect(res2.deduped).toBe(true);
    expect(res2.decrementStock).toBe(false);
  });
});
