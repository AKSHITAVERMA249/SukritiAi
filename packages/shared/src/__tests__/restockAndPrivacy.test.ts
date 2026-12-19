import { describe, expect, it } from "vitest";
import {
  decrementStockOnTaken,
  evaluateRestock,
  logStockPurchase
} from "../restock.js";
import {
  ELDER_DATA_TABLES,
  buildDeleteElderPlan,
  isFeatureAllowed,
  redactPII
} from "../privacy.js";

describe("M10: Restock math & alerts (SPEC §6.4, D4)", () => {
  it("computes days_left, lead-time alerts, expiry, and purchase reset", () => {
    const today = new Date("2026-12-19T00:00:00.000Z");
    const afterTake = decrementStockOnTaken(10, 1);
    expect(afterTake).toBe(9);

    const low = evaluateRestock(
      {
        medicineId: "med-bp",
        elderId: "e1",
        unitsRemaining: afterTake,
        unitsPerDay: 1,
        criticality: "critical",
        expiryDateIso: "2026-12-28",
        unackedAlertDays: 2
      },
      today
    );
    expect(low.daysLeft).toBe(9);
    expect(low.needsRestockAlert).toBe(true);
    expect(low.needsExpiryAlert).toBe(true);
    expect(low.escalateToSecondary).toBe(true);
    expect(low.dailyAlertKey).toBe("e1:restock:med-bp:2026-12-19");

    const refilled = logStockPurchase(afterTake, 30);
    expect(refilled).toBe(39);
    const resolved = evaluateRestock(
      {
        medicineId: "med-bp",
        elderId: "e1",
        unitsRemaining: refilled,
        unitsPerDay: 1,
        criticality: "critical"
      },
      today
    );
    expect(resolved.needsRestockAlert).toBe(false);
    expect(resolved.dailyAlertKey).toBeNull();
  });
});

describe("M14: Privacy, consent, PII redaction, and delete-all plan (SPEC §11)", () => {
  it("redacts phone numbers and emails from logs", () => {
    const out = redactPII("Call +919876543210 or email akshita@example.com");
    expect(out).not.toContain("9876543210");
    expect(out).not.toContain("akshita@example.com");
    expect(out).toContain("[PHONE]");
    expect(out).toContain("[EMAIL]");
  });

  it("enforces consent toggles and builds full delete-all plan incl. face_enrollments", () => {
    expect(isFeatureAllowed({ activity_monitoring: false }, "activity_monitoring")).toBe(false);
    const plan = buildDeleteElderPlan("e1");
    expect(plan.deletesFaceEmbeddings).toBe(true);
    expect(plan.tables).toContain("face_enrollments");
    expect(plan.tables).toContain("memory_items");
    expect(plan.tables.length).toBe(ELDER_DATA_TABLES.length);
    expect(plan.storagePrefixes).toEqual(["clips/e1/", "elder-photos/e1/", "medicine-photos/e1/"]);
  });
});
