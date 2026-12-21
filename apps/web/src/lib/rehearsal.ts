import {paired,recordCare} from "./memory";
import { useSyncExternalStore } from "react";
import {
  evaluateIdentityFrames, evaluateMedicineVerification, isIntakeTakenState,
  transitionReminderState, type ReminderState
} from "@smriti/shared";
import type { GuardianLiveSnapshot, LiveAlertRow } from "./liveData";
import { getSupabaseClient } from "./supabase";

const kinds = ["spoken_report","camera_verified","motion_seen","motion_unclear","face_same", "face_different", "package_match", "package_conflict", "package_unclear", "reset", "due", "advance", "sos", "symptom", "urgent", "wrong", "match", "other",
  "photo", "refill", "report", "confirm", "ack", "ack_secondary", "resolve", "privacy",
  "signal", "ack_dose", "low", "uncertain"] as const;
type Kind = typeof kinds[number];
export type Action = { id: string; kind: Kind; at: number; target?: string };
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

export function project(actions: Action[]) {
  const alerts: LiveAlertRow[] = [];
  const events: GuardianLiveSnapshot["events"] = [];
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
    const { kind, id, target } = action;
    if (kind === "advance") offset += 10;
    const ts = new Date(action.at + offset * 60000).toISOString();
    function record(type: string, severity: LiveAlertRow["severity"] | null = null) {
      events.unshift({ id, type, ts, severity });
      if (severity) alerts.unshift({ id, title: type, severity, created_at: ts, status: "open",
        summary_en: null, acked_by: null });
    }
    switch (kind) {
      case "reset": record("Demo reset"); break;
      case "due":
        due = ring = id;
        medicine = target ?? "";
        dueAt = action.at;
        minutes = 0;
        dose = "sent";
        verification = "";
        identity = "Not checked";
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
          record(alert.summary_en);
        }
      }
    }
  }
  const snapshot: GuardianLiveSnapshot = {
    connected: false, elderName: "Amma", alerts, events, memories: [], stock: [], error: null
  };
  return {snapshot, units, dose, due, dueAt, minutes, monitoring, identity, ring, verification};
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
  if (!value || !uuid.test(value.id) || journal.has(value.id) || !kinds.includes(value.kind)
      || !Number.isSafeInteger(value.at) || Math.abs(Date.now() - value.at) > 172800000
      || (value.target && (value.kind === "due"
        ? typeof value.target !== "string" || value.target.length > 200
        : !uuid.test(value.target)))) return;
  const {id, kind, at, target} = value;
  const action = {id, kind, at, target};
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
export function send(kind: Kind, target?: string, alreadyLogged=false) {
  if (kind === "signal" && !state.monitoring) return;
  const at = Math.max(Date.now(), ...Array.from(journal.values(), action => action.at + 1));
  const id=crypto.randomUUID();
  const before=state.dose;
  accept({ id, kind, at, target });
  update();
  if(!alreadyLogged && (!["report","spoken_report"].includes(kind) || before!==state.dose)) {
    try { recordCare(kind,id); } catch { /* A local storage failure must not block SOS. */ }
  }
  broadcast();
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
