import {paired,recordCare} from "./memory";
import { useSyncExternalStore } from "react";
import {
  evaluateIdentityFrames, evaluateMedicineVerification, isIntakeTakenState,
  transitionReminderState, type ReminderState
} from "@smriti/shared";
import type { DeliveryReceipt, GuardianLiveSnapshot, LiveAlertRow, LiveMemoryRow } from "./liveData";
import { getSupabaseClient } from "./supabase";

export type DoseReviewStatus = "pending" | "confirmed" | "uncertain" | "incorrect";

export interface DoseReviewHistoryItem {
  status: DoseReviewStatus;
  by: string;
  at: string;
  note?: string;
}

export interface DoseObservation {
  id: string;
  medicineLabel: string;
  scheduledTime: string;
  cameraNote: string;
  reviewStatus: DoseReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  history: DoseReviewHistoryItem[];
}

const kinds = ["spoken_report","camera_verified","motion_seen","motion_unclear","face_same", "face_different", "package_match", "package_conflict", "package_unclear", "reset", "due", "advance", "sos", "symptom", "urgent", "wrong", "match", "other",
  "photo", "refill", "report", "confirm", "ack", "ack_secondary", "resolve", "privacy",
  "signal", "ack_dose", "low", "uncertain", "heartbeat", "disconnect_phone", "review_dose", "demo_seed"] as const;
type Kind = typeof kinds[number];
export type Action = { id: string; kind: Kind; at: number; target?: string; note?: string };
const storageKey = "sukriti.rehearsal.2.";
const roomKey = "sukriti.room" + (paired()?.id ?? "");
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const invite = paired() ? null : new URLSearchParams(location.hash.slice(1)).get("room");
if (invite && uuid.test(invite)) {
  localStorage.setItem(roomKey, invite);
  history.replaceState(null, "", location.pathname + location.search);
}
export const room = localStorage.getItem(roomKey) ?? crypto.randomUUID();
localStorage.setItem(roomKey, room);
const prefix = storageKey + room + ".";

function makeDemoReceipts(ts: string, severity: LiveAlertRow["severity"]): DeliveryReceipt[] {
  const out: DeliveryReceipt[] = [
    { contactName: "Akshita Verma", relation: "Daughter", role: "owner", channel: "push", status: "delivered", at: ts },
    { contactName: "Akshita Verma", relation: "Daughter", role: "owner", channel: "whatsapp", status: "delivered", at: ts },
    { contactName: "Prince Goswami", relation: "Son", role: "secondary", channel: "push", status: "failed", at: ts, error: "Push token expired — fell back to WhatsApp" },
    { contactName: "Prince Goswami", relation: "Son", role: "secondary", channel: "whatsapp", status: "delivered", at: ts }
  ];
  if (severity === "S4" || severity === "S3") {
    out.push({ contactName: "Prince Goswami", relation: "Son", role: "secondary", channel: "call", status: "sent", at: ts });
    out.push({ contactName: "Shriya Singh", relation: "Relative", role: "viewer", channel: "sms", status: "skipped", at: ts, error: "Viewer role does not receive alerts" });
  }
  return out;
}

export function project(actions: Action[]) {
  const alerts: LiveAlertRow[] = [];
  const events: GuardianLiveSnapshot["events"] = [];
  const memories: LiveMemoryRow[] = [];
  const observations: DoseObservation[] = [];
  let lastPhoneHeardAt: string | null = null;
  let units = 6;
  let minutes = 0;
  let dose: ReminderState = "sent";
  let monitoring = true;
  let identity = "Not checked";
  let medicine = "";
  let ring = "";
  let due = "";
  let dueAt = 0;
  let offset = 0;
  let verification = "";
  const start = actions.map(a => a.kind).lastIndexOf("reset");
  for (const action of actions.slice(Math.max(0, start))) {
    const { kind, id, target, note } = action;
    if (kind === "advance") offset += 10;
    const ts = new Date(action.at + offset * 60000).toISOString();
    function record(type: string, severity: LiveAlertRow["severity"] | null = null) {
      events.unshift({ id, type, ts, severity });
      if (severity) {
        alerts.unshift({
          id, title: type, severity, created_at: ts, status: "open",
          summary_en: null, acked_by: null,
          receipts: makeDemoReceipts(ts, severity)
        });
      }
    }
    switch (kind) {
      case "reset": record("Demo reset"); break;
      case "heartbeat":
        lastPhoneHeardAt = ts;
        break;
      case "disconnect_phone":
        lastPhoneHeardAt = new Date(action.at - 2 * 60 * 60000).toISOString();
        record("No recent heartbeat from elder's phone");
        break;
      case "demo_seed": {
        const minsAgo = (m: number) => new Date(action.at - m * 60000).toISOString();
        lastPhoneHeardAt = minsAgo(12);
        events.unshift(
          { id: id + "-e1", type: "Morning wake-up check-in · feeling rested", severity: null, ts: minsAgo(140) },
          { id: id + "-e2", type: "Medicine reminder slot · 3 medicines scheduled (08:30 AM)", severity: null, ts: minsAgo(90) },
          { id: id + "-e3", type: "Saathi chat · asked about evening bhajan & tulsi chai", severity: null, ts: minsAgo(45) },
          { id: id + "-e4", type: "Routine health question · water intake reminder", severity: null, ts: minsAgo(25) }
        );
        memories.push(
          { id: "seed-mem-1", fact: "Likes morning tulsi chai and watering marigolds", confidence: 0.94 },
          { id: "seed-mem-2", fact: "Enjoys Hanuman Chalisa at 6:00 PM", confidence: 0.92 },
          { id: "seed-mem-3", fact: "Prefers BP medicine right after breakfast", confidence: 0.88 },
          { id: "seed-mem-4", fact: "Avoids loud alarms after 9:30 PM", confidence: 0.9 }
        );
        observations.splice(
          0,
          observations.length,
          {
            id: "obs-amlodipine",
            medicineLabel: "Amlodipine 5 mg (BP)",
            scheduledTime: "08:30 AM",
            cameraNote: "Face matched · Strip label matched · Hand-to-mouth observed",
            reviewStatus: "confirmed",
            reviewedBy: "Akshita Verma (Owner)",
            reviewedAt: minsAgo(78),
            history: [
              { status: "pending", by: "Camera check", at: minsAgo(82), note: "Label OCR & motion captured" },
              { status: "confirmed", by: "Akshita Verma (Owner)", at: minsAgo(78), note: "Verified right strip & dose" }
            ]
          },
          {
            id: "obs-metformin",
            medicineLabel: "Metformin 500 mg (Sugar)",
            scheduledTime: "08:30 AM",
            cameraNote: "Glare on blister label · Motion partially blocked",
            reviewStatus: "uncertain",
            reviewedBy: "System",
            reviewedAt: minsAgo(80),
            history: [
              { status: "uncertain", by: "Camera check", at: minsAgo(80), note: "Glare prevented confident OCR" }
            ]
          },
          {
            id: "obs-vitd3",
            medicineLabel: "Vitamin D3 60k",
            scheduledTime: "08:30 AM",
            cameraNote: "Look-alike yellow strip held briefly · No swallowing confirmation",
            reviewStatus: "incorrect",
            reviewedBy: "Prince Goswami (Secondary)",
            reviewedAt: minsAgo(72),
            history: [
              { status: "pending", by: "Camera check", at: minsAgo(79), note: "Strip shape differed from enrolled photo" },
              { status: "incorrect", by: "Prince Goswami (Secondary)", at: minsAgo(72), note: "Called Amma — she picked wrong strip" }
            ]
          }
        );
        alerts.unshift({
          id: id + "-alert",
          severity: "S3",
          status: "open",
          title: "Urgent check · Disputed Vitamin D3 strip in 8:30 AM slot",
          summary_en: "Awaiting guardian response — push failed on secondary phone",
          acked_by: null,
          created_at: minsAgo(18),
          receipts: makeDemoReceipts(minsAgo(18), "S3")
        });
        events.unshift({
          id: id + "-e5",
          type: "Urgent check · Disputed Vitamin D3 strip in 8:30 AM slot",
          severity: "S3",
          ts: minsAgo(18)
        });
        break;
      }
      case "review_dose": {
        if (!target || !note) break;
        const [rawStatus, by = "Guardian", reason = ""] = note.split("|");
        const nextStatus: DoseReviewStatus | null =
          rawStatus === "confirmed" || rawStatus === "uncertain" || rawStatus === "incorrect" || rawStatus === "pending"
            ? rawStatus
            : null;
        if (!nextStatus) break;
        const obs = observations.find((o) => o.id === target);
        if (!obs) break;
        obs.reviewStatus = nextStatus;
        obs.reviewedBy = by;
        obs.reviewedAt = ts;
        obs.history.push({ status: nextStatus, by, at: ts, ...(reason ? { note: reason } : {}) });
        record(`Dose review · ${obs.medicineLabel} marked ${nextStatus} by ${by}`);
        break;
      }
      case "due":
        due = ring = id;
        medicine = target ?? "";
        dueAt = action.at;
        minutes = 0;
        dose = "sent";
        verification = "";
        identity = "Not checked";
        lastPhoneHeardAt = ts;
        record("Medicine reminder due" + (medicine ? " · " + medicine : ""));
        break;
      case "advance": {
        minutes += 10;
        if (!due || isIntakeTakenState(dose) || dose === "mismatch" || dose === "missed") break;
        const result = transitionReminderState(dose, { type: "TICK", elapsedMinutes: minutes, criticality: "critical" });
        dose = result.nextState;
        if (dose === "missed") {
          ring = "";
          record("Missed critical medicine", "S2");
        } else if (result.changed) {
          ring = id;
          record("Reminder retry at +" + minutes + " minutes");
        }
        break;
      }
      case "ack_dose":
        if (target !== due || !["sent","retry1","retry2"].includes(dose)) break;
        ring = "";
        dose = transitionReminderState(dose, {type:"ACKNOWLEDGE"}).nextState;
        record("Reminder acknowledged · intake pending");
        break;
      case "confirm":
      case "report":
      case "spoken_report":
        if (kind === "spoken_report" && (!due || identity === "Face did not match" ||
            !verification.includes("Hand-to-mouth") || dose !== "acknowledged")) break;
        if (target !== due || isIntakeTakenState(dose) || dose === "mismatch") break;
        if (dose === "missed") {
          const missed = alerts.find(a => a.title === "Missed critical medicine");
          if (missed) missed.status = "resolved";
        }
        dose = kind === "confirm" ? "guardian_confirmed" : "self_reported";
        ring = "";
        units = Math.max(0, units - 1);
        record((kind === "spoken_report" ? "Elder verbally reported intake · swallowing unverified" : kind === "confirm" ? "Intake confirmed by guardian" : "Intake reported by elder") + (medicine ? " · " + medicine : ""));
        break;
      case "camera_verified":
        if (target !== due || dose !== "acknowledged" || identity !== "Face matched on device" ||
            !verification.includes("Package label matched") || !verification.includes("Hand-to-mouth motion observed")) break;
        dose = "self_reported";
        ring = "";
        units = Math.max(0, units - 1);
        record("Camera-assisted dose complete · swallowing unverified" + (medicine ? " · " + medicine : ""));
        break;
      case "urgent": record("Urgent wellbeing check", "S3"); break;
      case "sos":
      case "symptom":
        ring = "";
        record(kind === "sos" ? "Emergency SOS" : "Emergency symptom reported", "S4");
        break;
      case "motion_seen":
      case "motion_unclear":
        if (!due || target !== due || isIntakeTakenState(dose) || verification !== "Package label matched") break;
        verification += kind === "motion_seen" ? " · Hand-to-mouth motion observed" : " · Motion unclear";
        record(verification + " · Intake unconfirmed" + (medicine ? " · " + medicine : ""),kind === "motion_seen" ? null : "S2");
        break;
      case "face_same":
      case "face_different":
        if (target !== due) break;
        identity = kind === "face_same" ? "Face matched on device" : "Face did not match";
        record(identity, kind === "face_same" ? null : "S2");
        break;
      case "package_match":
      case "package_unclear":
      case "package_conflict":
        if (target !== due || isIntakeTakenState(dose)) break;
        if (kind === "package_conflict") {
          verification = "mismatch";
          dose = "mismatch";
          record("Medicine or strength differs · check medicine", "S3");
        } else if (kind === "package_match") {
          verification = "Package label matched";
          record(verification + (medicine ? " · " + medicine : ""));
        } else {
          verification = "Label unclear";
          record(verification, "S2");
        }
        break;
      case "wrong":
      case "uncertain": {
        const check = evaluateMedicineVerification({
          dueMedicineId: "due", matchedMedicineId: kind === "wrong" ? "other" : "due",
          matchedConfidence: 0.94, observedCount: 1, expectedCount: 1, countConfidence: 0.9,
          identityResult: "not_checked", ingestionObserved: false, ingestionConfidence: 0,
          isLookAlikeAmbiguous: kind === "uncertain"
        });
        verification = check.decision;
        ring = "";
        if (!isIntakeTakenState(dose)) dose = check.decision;
        if (check.decision === "mismatch") record("Wrong medicine · stop and check", "S3");
        else record("Medicine unclear · manual confirmation needed", "S2");
        break;
      }
      case "match":
      case "photo":
      case "other": {
        const result = evaluateIdentityFrames({
          centroid: [1, 0], frameEmbeddings: Array(5).fill(kind === "other" ? [0, 1] : [1, 0]),
          frameQualityOk: true, livenessPassed: kind !== "photo", biometricConsentGranted: true
        });
        identity = kind === "photo" ? "Replay rejected" : result.result;
        record("Synthetic identity check · " + identity, result.alertSeverity);
        break;
      }
      case "low": units = 3; record("Medicine stock low", "S2"); break;
      case "refill":
        units += 30;
        for (const alert of alerts) if (alert.title === "Medicine stock low") alert.status = "resolved";
        record("Restocked · 30 units added");
        break;
      case "privacy": monitoring = !monitoring; record(monitoring ? "Monitoring enabled" : "Monitoring withdrawn"); break;
      case "signal": if (monitoring) record("Routine health question"); break;
      case "ack":
      case "ack_secondary":
      case "resolve": {
        const alert = alerts.find(a => a.id === target);
        if (!alert || alert.status === "resolved") break;
        if (kind === "resolve") {
          alert.status = "resolved";
          record("Resolved · " + alert.title);
          if (alert.title.startsWith("Wrong medicine")) verification = "";
        } else if (alert.status === "open") {
          alert.status = "acked";
          alert.acked_by = kind === "ack" ? "Owner" : "Secondary guardian";
          alert.summary_en = alert.acked_by + " is handling this alert";
          const targetRole = kind === "ack" ? "owner" : "secondary";
          if (alert.receipts) {
            for (const r of alert.receipts) {
              if (r.role === targetRole) r.ackedAt = ts;
            }
          }
          record(alert.summary_en);
        }
      }
    }
  }
  const snapshot: GuardianLiveSnapshot = {
    connected: false, elderName: "Amma", alerts, events, memories, stock: [], lastPhoneHeardAt, lastPhoneLabel: "Dadi's Android Phone", error: null
  };
  return {snapshot, units, dose, due, dueAt, minutes, monitoring, identity, ring, verification, lastPhoneHeardAt, observations};
}

const listeners = new Set<() => void>();
const journal = new Map<string, Action>();
let connection = "This browser";
let state = { ...project([]), connection };
function update() {
  const ordered = [...journal.values()].sort((a,b) => a.at - b.at || a.id.localeCompare(b.id));
  state = { ...project(ordered), connection };
  listeners.forEach(fn => fn());
}
function accept(value: Action) {
  const stringTargetOk = value.kind === "due" || value.kind === "review_dose";
  if (!value || !uuid.test(value.id) || journal.has(value.id) || !kinds.includes(value.kind)
      || !Number.isSafeInteger(value.at) || Math.abs(Date.now() - value.at) > 172800000
      || (value.target && (stringTargetOk
        ? typeof value.target !== "string" || value.target.length > 200
        : !uuid.test(value.target)))
      || (value.note !== undefined && (typeof value.note !== "string" || value.note.length > 240))) return;
  const {id, kind, at, target, note} = value;
  const action: Action = {id, kind, at, target, ...(note !== undefined ? { note } : {})};
  journal.set(id, action);
  localStorage.setItem(prefix + id, JSON.stringify(action));
}
function read(raw: string) {
  try { accept(JSON.parse(raw)); } catch { /* Ignore damaged demo records. */ }
}
for (const key of Object.keys(localStorage)) {
  if (!key.startsWith(prefix)) continue;
  read(localStorage.getItem(key) ?? "");
  if (!journal.has(key.slice(prefix.length))) localStorage.removeItem(key);
}
update();
window.addEventListener("storage", event => {
  if (event.key?.startsWith(prefix) && event.newValue) {
    read(event.newValue);
    update();
    broadcast();
  }
});
let channel: ReturnType<NonNullable<ReturnType<typeof getSupabaseClient>>["channel"]> | undefined;
function broadcast() {
  if (!paired() && channel && journal.size) void channel.send({
    type:"broadcast", event:"actions", payload:{ actions:[...journal.values()] }
  });
}
export function connectRoom() {
  if (paired() || channel || !localStorage.getItem("sukriti.share." + room)) return;
  const client = getSupabaseClient();
  if (!client) return;
  channel = client.channel("rehearsal-" + room)
    .on("broadcast", {event:"join"}, broadcast)
    .on("broadcast", {event:"actions"}, ({payload}) => {
      if (!Array.isArray(payload?.actions)) return;
      payload.actions.forEach(accept);
      update();
    });
  channel.subscribe(status => {
    connection = status === "SUBSCRIBED" ? "Room connected" : "Local · reconnecting";
    update();
    if (status === "SUBSCRIBED") {
      void channel?.send({type:"broadcast",event:"join",payload:{}});
      broadcast();
    }
  });
}
if (invite === room) localStorage.setItem("sukriti.share." + room, "yes");
export function send(kind: Kind, target?: string, alreadyLogged=false, note?: string) {
  if (kind === "signal" && !state.monitoring) return;
  const at = Math.max(Date.now(), ...Array.from(journal.values(), action => action.at + 1));
  const id=crypto.randomUUID();
  const before=state.dose;
  accept({ id, kind, at, target, ...(note !== undefined ? { note } : {}) });
  update();
  if(!alreadyLogged && (!["report","spoken_report"].includes(kind) || before!==state.dose)) {
    try { recordCare(kind,id); } catch { /* A local storage failure must not block SOS. */ }
  }
  broadcast();
}
export function loadDemoDataset() {
  send("reset");
  send("demo_seed");
}
export function reviewDoseObservation(
  observationId: string,
  status: DoseReviewStatus,
  reviewer: string,
  reason = ""
) {
  const safeReason = reason.replaceAll("|", " ").trim().slice(0, 120);
  send("review_dose", observationId, true, `${status}|${reviewer.replaceAll("|", " ").trim()}|${safeReason}`);
}
export function hasJournalEvents() {
  return journal.size > 0;
}
export function useRoom() {
  return useSyncExternalStore(subscribe, () => state);
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function startRehearsal() {
  localStorage.setItem("sukriti.rehearsing", "yes");
  window.dispatchEvent(new Event("rehearsal"));
}
if (invite === room) startRehearsal();

export function currentDose() { return state.due; }
