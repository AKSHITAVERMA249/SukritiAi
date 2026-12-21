import { expect, it } from "vitest";
import { project, type Action } from "../lib/rehearsal";

function run(...kinds: Action["kind"][]) {
  return project(kinds.map((kind, i) => ({
    id: String(i), kind, at: Date.UTC(2026, 11, 20, 3, 0, i), target: "0"
  })));
}

it("escalates one missed dose after two retries and respects a single acknowledgment", () => {
  const result = run("due","advance","advance","advance","advance");
  expect(result.snapshot.events.filter(e => e.type.includes("retry"))).toHaveLength(2);
  expect(result.snapshot.alerts.map(a => a.severity)).toEqual(["S2"]);
  expect(run("sos","ack_secondary","ack").snapshot.alerts[0]?.acked_by).toBe("Secondary guardian");
  expect(run("symptom").snapshot.alerts[0]?.severity).toBe("S4");
});

it("requires intake evidence, stops retries and deducts only once", () => {
  expect(run("due","ack_dose").units).toBe(6);
  const result = run("due","ack_dose","report","confirm","advance","advance","advance");
  expect(result.units).toBe(5);
  expect(result.snapshot.alerts).toHaveLength(0);
  expect(run("due","wrong","report").units).toBe(6);
  expect(run("due","wrong").snapshot.alerts[0]?.severity).toBe("S3");
  expect(run("low","refill").snapshot.alerts[0]?.status).toBe("resolved");
});

it("filters withdrawn signals, handles identity fixtures and resets cleanly", () => {
  expect(run("privacy","signal").snapshot.events).toHaveLength(1);
  expect(run("match").identity).toBe("match");
  expect(run("other").identity).toBe("no_match");
  expect(run("photo").snapshot.alerts[0]?.severity).toBe("S2");
  expect(run("sos","reset").snapshot.alerts).toHaveLength(0);
});

it("tracks phone heartbeat, SOS receipts per contact, and dose-level review history", () => {
  const base = Date.UTC(2026, 11, 21, 3, 0, 0);
  const res = project([
    { id: "seed-1", kind: "demo_seed", at: base },
    { id: "rev-1", kind: "review_dose", at: base + 60000, target: "obs-metformin", note: "confirmed|Akshita|Called Amma" },
    { id: "off-1", kind: "disconnect_phone", at: base + 120000 }
  ]);

  expect(res.snapshot.memories).toHaveLength(4);
  expect(res.observations).toHaveLength(3);
  const metformin = res.observations.find((o) => o.id === "obs-metformin");
  const vitd = res.observations.find((o) => o.id === "obs-vitd3");
  expect(metformin?.reviewStatus).toBe("confirmed");
  expect(metformin?.history).toHaveLength(2);
  expect(metformin?.history[1]?.note).toBe("Called Amma");
  // Other medicines in the same slot remain unchanged
  expect(vitd?.reviewStatus).toBe("incorrect");

  const receipts = res.snapshot.alerts[0]?.receipts ?? [];
  expect(receipts.some((r) => r.channel === "push" && r.status === "failed")).toBe(true);
  expect(receipts.some((r) => r.channel === "whatsapp" && r.status === "delivered")).toBe(true);
  expect(res.lastPhoneHeardAt).toBe(new Date(base + 120000 - 2 * 60 * 60000).toISOString());
});

it("marks the acknowledging contact on SOS delivery receipts", () => {
  const base = Date.UTC(2026, 11, 21, 3, 0, 0);
  const res = project([
    { id: "a1", kind: "sos", at: base },
    { id: "a2", kind: "ack_secondary", at: base + 30000, target: "a1" }
  ]);
  const alert = res.snapshot.alerts[0];
  expect(alert?.acked_by).toBe("Secondary guardian");
  expect(alert?.receipts?.some((r) => r.role === "secondary" && Boolean(r.ackedAt))).toBe(true);
  expect(alert?.receipts?.some((r) => r.role === "owner" && Boolean(r.ackedAt))).toBe(false);
});
