import { describe, expect, it } from "vitest";
import { FakeClock, SystemClock } from "../clock.js";

describe("Clock", () => {
  it("FakeClock advances deterministically and formats Asia/Kolkata", () => {
    const clock = new FakeClock("2026-12-19T02:30:00.000Z"); // 08:00:00 IST
    expect(clock.nowIsoUtc()).toBe("2026-12-19T02:30:00.000Z");
    expect(clock.formatIST()).toContain("08:00:00");

    clock.advanceMinutes(10);
    expect(clock.nowIsoUtc()).toBe("2026-12-19T02:40:00.000Z");
    expect(clock.formatIST()).toContain("08:10:00");

    clock.advanceSeconds(30);
    expect(clock.nowIsoUtc()).toBe("2026-12-19T02:40:30.000Z");
  });

  it("FakeClock rejects invalid timestamps", () => {
    expect(() => new FakeClock("not-a-date")).toThrow();
  });

  it("SystemClock returns current UTC ISO string", () => {
    const clock = new SystemClock();
    expect(clock.nowIsoUtc()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});
