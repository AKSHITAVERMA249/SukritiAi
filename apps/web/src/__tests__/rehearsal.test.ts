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
