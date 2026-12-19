import { describe, expect, it } from "vitest";
import {
  OnboardingMedicineSchema,
  buildOnboardingCompletionBundle,
  createDefaultOnboardingDraft,
  deriveQuietHours
} from "../onboarding.js";

describe("Onboarding schemas & helpers (SPEC §3, R-3.1, R-6.1)", () => {
  it("derives quiet hours from sleepTime -> wakeTime", () => {
    expect(deriveQuietHours("06:30", "22:00")).toEqual({
      quietHoursStart: "22:00",
      quietHoursEnd: "06:30"
    });
  });

  it("enforces R-6.1 photos for critical medicines", () => {
    const res = OnboardingMedicineSchema.safeParse({
      id: "m1",
      name: "Metformin",
      form: "tablet",
      doseUnits: 1,
      times: ["09:00"],
      withFood: "after",
      criticality: "critical",
      unitsPerPack: 30,
      unitsRemaining: 20
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      const msgs = res.error.issues.map((i) => i.message).join(" ");
      expect(msgs).toMatch(/pill close-up photo/i);
      expect(msgs).toMatch(/strip\/box photo/i);
    }
  });

  it("builds completion bundle with onboarding_completed event and stock lead days", () => {
    const draft = createDefaultOnboardingDraft();
    const bundle = buildOnboardingCompletionBundle(
      "20000000-0000-0000-0000-000000000001",
      draft,
      "2026-12-19T10:00:00.000Z"
    );
    expect(bundle.profileVersion).toBe(1);
    expect(bundle.event.type).toBe("onboarding_completed");
    expect(bundle.scheduleCount).toBe(2);
    expect(bundle.stockRows.find((s) => s.medicineId === "med-bp-1")?.leadDays).toBe(10);
    expect(bundle.stockRows.find((s) => s.medicineId === "med-vit-2")?.leadDays).toBe(7);
    expect(bundle.consentRows.find((c) => c.consentType === "location_sharing")?.granted).toBe(
      false
    );
  });
});
