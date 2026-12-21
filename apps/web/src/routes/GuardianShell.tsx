import { MemoryPanel } from "./MemoryPanel";
import { useSetup } from "../lib/demoProfile";
import { loadDemoDataset, reviewDoseObservation, send, useRoom, type DoseReviewStatus } from "../lib/rehearsal";
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import {
  canEditCareSetup,
  canViewAlerts,
  evaluateRestock,
} from "@smriti/shared";
import { useAuth } from "../auth/AuthContext";
import { RequireGuardianAuth, RequireGuardianRole } from "../auth/RouteGuards";
import {
  ackAlertLive,
  deleteMemoryLive,
  fetchGuardianSnapshot,
  logPurchaseLive,
  submitDoseReviewLive,
  subscribeGuardianRealtime,
  type DeliveryReceipt,
  type GuardianLiveSnapshot
} from "../lib/liveData";
import { isSupabaseConfigured } from "../lib/supabase";
import { MembersAndPairingPanel } from "./MembersAndPairingPanel";
import { OnboardingWizard } from "./OnboardingWizard";

const LIMITATION_NOTE =
  "Assistive check; look-alike pills may be missed. Camera evidence cannot guarantee that medicine was swallowed.";

function formatIstTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit"
  });
}

function formatAge(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m ago` : `${hrs}h ago`;
}

function phoneConnectionState(lastHeardAt: string | null | undefined): {
  tone: "ok" | "warn" | "bad" | "unknown";
  label: string;
} {
  if (!lastHeardAt) return { tone: "unknown", label: "Not yet reported" };
  const mins = Math.max(0, (Date.now() - new Date(lastHeardAt).getTime()) / 60000);
  if (mins <= 15) return { tone: "ok", label: "Connected · quiet is normal" };
  if (mins <= 60) return { tone: "warn", label: "Delayed check-in" };
  return { tone: "bad", label: "Disconnected · check phone or network" };
}

function ReceiptList({
  receipts,
  ackedBy
}: {
  receipts?: DeliveryReceipt[];
  ackedBy: string | null;
}) {
  if (!receipts?.length) return null;
  const responded = receipts.filter((r) => r.ackedAt);
  const failed = receipts.filter((r) => r.status === "failed");
  return (
    <div className="mt-3 w-full rounded-lg border border-stone-200 bg-white/90 p-3 space-y-2 text-xs text-stone-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-stone-900">Delivery receipts per contact</span>
        <span className={`px-2 py-0.5 rounded-full font-semibold ${
          ackedBy || responded.length > 0 ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"
        }`}>
          {ackedBy ? `Acknowledged by ${ackedBy}` : responded.length > 0 ? `Acknowledged by ${responded[0]!.contactName}` : "No one has responded yet"}
        </span>
      </div>
      {failed.length > 0 && (
        <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          {failed.length} failed {failed.length === 1 ? "delivery" : "deliveries"} — check fallback channel below.
        </p>
      )}
      <ul className="divide-y divide-stone-100">
        {receipts.map((r, i) => (
          <li key={`${r.contactName}-${r.channel}-${i}`} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-medium text-stone-900">{r.contactName}</span>
              {r.role && <span className="text-stone-500"> · {r.role}</span>}
              <span className="ml-1.5 uppercase tracking-wide text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-700">
                {r.channel}
              </span>
              {r.error && <span className="block text-amber-800">{r.error}</span>}
            </div>
            <div className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded-full font-semibold ${
                r.status === "delivered" ? "bg-emerald-100 text-emerald-900"
                : r.status === "failed" ? "bg-red-100 text-red-900"
                : r.status === "skipped" ? "bg-stone-200 text-stone-700"
                : "bg-sky-100 text-sky-900"
              }`}>
                {r.status}
              </span>
              {r.ackedAt && (
                <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 font-semibold">
                  acked {formatIstTime(r.ackedAt)}
                </span>
              )}
              <span className="text-stone-500">{formatIstTime(r.at)} IST</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const REVIEW_BADGE: Record<DoseReviewStatus, string> = {
  confirmed: "bg-emerald-100 text-emerald-900",
  uncertain: "bg-amber-100 text-amber-950",
  incorrect: "bg-red-100 text-red-900",
  pending: "bg-stone-200 text-stone-800"
};

function GuardianOverview({
  demo,
  snapshot,
  onRefresh
}: {
  demo: boolean;
  snapshot: GuardianLiveSnapshot | null;
  onRefresh: () => void;
}) {
  const { currentRole, currentUser, elderId } = useAuth();
  const data = useRoom();
  const setup = useSetup();
  const [question, setQuestion] = useState("");
  const [askReply, setAskReply] = useState<string | null>(null);
  const [memories, setMemories] = useState([
    "Likes morning tea and gardening",
    "Enjoys Hanuman Chalisa in the evening"
  ]);
  const [lang, setLang] = useState<"en" | "hi">("en");
  const [liveStatusMsg, setLiveStatusMsg] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});


  const hi = lang === "hi";
  const open = (snapshot?.alerts ?? []).filter(a => a.status === "open")
    .sort((a, b) => b.severity.localeCompare(a.severity));
  const top = open[0];
  const pending = Boolean(top);
  const unavailable = !demo && (!snapshot?.elderName || snapshot.error);
  const last = snapshot?.events[0];
  const lastPhoneHeardAt = demo ? data.lastPhoneHeardAt : (snapshot?.lastPhoneHeardAt ?? null);
  const phoneStatus = phoneConnectionState(lastPhoneHeardAt);
  const effectiveObservations = demo ? data.observations : (snapshot?.doseObservations ?? []);
  const status = {
    S4: hi ? "आपात स्थिति" : "Emergency",
    S3: hi ? "तुरंत ध्यान दें" : "Urgent",
    S2: hi ? "ध्यान दें" : "Needs attention",
    S1: hi ? "सूचना" : "Update"
  };
  const liveStock = snapshot?.stock[0];
  const effectiveUnits = liveStock ? Number(liveStock.units_remaining) : data.units;
  const effectiveMedId = liveStock?.medicine_id ?? "med-bp-1";
  const effectiveMemories =
    !demo
      ? (snapshot?.memories ?? []).map((m) => ({ id: m.id, fact: m.fact }))
      : (snapshot?.memories?.length ? snapshot.memories : memories.map((fact, idx) => ({ id: `demo-${idx}`, fact, confidence: 1 })))
          .map((m) => ({ id: m.id, fact: m.fact }));

  const restock = evaluateRestock(
    {
      medicineId: effectiveMedId,
      elderId,
      unitsRemaining: effectiveUnits,
      unitsPerDay: 1,
      criticality: "critical",
      leadDays: liveStock?.lead_days
    },
    new Date()
  );

  const handleLogPurchase = async () => {
    if (snapshot?.connected && liveStock && currentUser) {
      const res = await logPurchaseLive(elderId, liveStock.medicine_id, effectiveUnits, 30, currentUser.userId);
      setLiveStatusMsg(res.ok ? "Purchase saved to Supabase." : `Supabase error: ${res.error}`);
      if (res.ok) onRefresh();
      return;
    }
    if (demo) send("refill");
  };

  const handleDeleteMemory = async (id: string, idx: number) => {
    if (snapshot?.connected && !id.startsWith("demo-")) {
      const res = await deleteMemoryLive(id);
      setLiveStatusMsg(res.ok ? "Memory deleted from Supabase." : `Supabase error: ${res.error}`);
      if (res.ok) onRefresh();
      return;
    }
    setMemories((list) => list.filter((_, i) => i !== idx));
  };

  const handleAsk = () => {
    const query = question.trim().toLowerCase();
    const since = new Date();
    since.setUTCHours(6, 30, 0, 0);
    since.setUTCDate(since.getUTCDate() - 1);
    const matches = (snapshot?.events ?? []).filter(event => {
      if (/yesterday|kal|कल/.test(query) && new Date(event.ts) < since) return false;
      if (/medicine|dose|dawai|दवा/.test(query)) return /medicine|dose|intake|reminder|stock/i.test(event.type);
      if (/alert|emergency|sos/.test(query)) return Boolean(event.severity);
      return !query || /activity|what|kya|क्या|yesterday|कल|kal/.test(query);
    });
    setAskReply(matches.map(e => new Date(e.ts).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"})
      + " IST · " + e.type + " [" + e.id.slice(0,8) + "]").join("\n") || "No matching events available.");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-stone-900">
          {lang === "en" ? "Live Status" : "लाइव स्थिति"}
          {snapshot?.elderName ? ` — ${demo && setup ? setup.name : snapshot.elderName}` : ""}
        </h2>
        <button
          type="button"
          onClick={() => setLang((v) => (v === "en" ? "hi" : "en"))}
          className="px-3 py-1 rounded-lg border border-stone-300 bg-white text-xs font-medium"
        >
          {lang === "en" ? "हिंदी" : "English"}
        </button>
      </div>

      {demo && data.observations.length === 0 && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 flex flex-wrap items-center justify-between gap-2 text-sm text-teal-950">
          <span>Demo workspace is empty. Load realistic events, memories, phone status, SOS receipts, and a 3-medicine review slot.</span>
          <button
            type="button"
            onClick={loadDemoDataset}
            className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
          >
            Load demo dataset
          </button>
        </div>
      )}

      {snapshot?.error && (
        <p role="alert" className="text-xs rounded-lg bg-amber-50 border border-amber-300 text-amber-950 p-3">
          Some records could not be loaded. Check your connection and try again.
        </p>
      )}
      {liveStatusMsg && (
        <p className="text-xs rounded-lg bg-teal-50 text-teal-900 p-2">{liveStatusMsg}</p>
      )}

      <section aria-live="polite" className={`rounded-2xl border-l-8 p-5 sm:p-7 flex flex-wrap items-center justify-between gap-4 ${
        top?.severity === "S4" || top?.severity === "S3" ? "border-red-700 bg-red-50 text-red-950"
        : pending ? "border-amber-600 bg-amber-50 text-amber-950"
        : "border-slate-500 bg-slate-100 text-slate-900"
      }`}>
        <div className="min-w-0">
          <h3 className="text-3xl font-bold">
            {top ? status[top.severity] : pending ? status.S2
              : unavailable ? (hi ? "स्थिति उपलब्ध नहीं" : "Status unavailable")
              : hi ? "कोई खुला अलर्ट नहीं" : "No open alerts"}
          </h3>
          <p className="mt-2 text-lg break-words">
            {top ? top.title : demo ? (snapshot?.alerts.find(a => a.status === "acked")?.summary_en ?? "No pending demo alerts")
              : hi ? "कृपया हाल की गतिविधि जाँचें।" : "Check recent activity for the latest update."}
          </p>
          {top && <p>{new Date(top.created_at).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"})} IST</p>}
          {top?.receipts && top.receipts.length > 0 && (
            <p className="mt-1 text-xs font-semibold">
              {top.acked_by ? `Acknowledged by ${top.acked_by}` : "No one has responded yet"}
              {top.receipts.some((r) => r.status === "failed")
                ? ` · ${top.receipts.filter((r) => r.status === "failed").length} failed delivery (fallback sent)`
                : ""}
            </p>
          )}
        </div>
        {canViewAlerts(currentRole) && (
          <Link className="rounded-xl bg-slate-900 text-white font-semibold p-4" to="/guardian/alerts">
            {hi ? "अलर्ट देखें" : "Review alerts"} ({open.length}) →
          </Link>
        )}
      </section>
      <div className="grid sm:grid-cols-3 gap-4">
        <section className="rounded-xl border bg-white p-5">
          <h3 className="font-semibold text-stone-600">{hi ? "हाल की गतिविधि" : "Latest activity"}</h3>
          <p className="mt-2 text-lg font-bold">{last ? last.type.replaceAll("_", " ") : hi ? "जानकारी उपलब्ध नहीं" : "No recorded activity"}</p>
          {last && <p className="text-xs text-stone-600 mt-1">{new Date(last.ts).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"})} IST</p>}
        </section>
        <section className="rounded-xl border bg-white p-5" aria-label="Elder phone connection status">
          <h3 className="font-semibold text-stone-600">{hi ? "बुज़ुर्ग के फ़ोन की स्थिति" : "Elder's phone"}</h3>
          <p className="mt-2 text-lg font-bold">
            {lastPhoneHeardAt
              ? `${hi ? "आख़िरी संपर्क" : "Last heard at"} ${formatIstTime(lastPhoneHeardAt)} IST`
              : hi ? "संपर्क दर्ज नहीं" : "Not yet reported"}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className={`px-2 py-0.5 rounded-full font-semibold ${
              phoneStatus.tone === "ok" ? "bg-emerald-100 text-emerald-900"
              : phoneStatus.tone === "warn" ? "bg-amber-100 text-amber-950"
              : phoneStatus.tone === "bad" ? "bg-red-100 text-red-900"
              : "bg-stone-200 text-stone-700"
            }`}>
              {phoneStatus.label}
            </span>
            {lastPhoneHeardAt && <span className="text-stone-500">{formatAge(lastPhoneHeardAt)}</span>}
          </p>
        </section>
        <section className="rounded-xl border bg-white p-5">
          <h3 className="font-semibold text-stone-600">{hi ? "दवाई का स्टॉक" : "Medicine stock"}</h3>
          <p className="mt-2 text-lg font-bold">{demo ? (restock.needsRestockAlert ? "Refill needed" : "Stock replenished")
            : snapshot?.stock.length ? snapshot.stock.length + (hi ? " दवाइयाँ" : " medicines tracked") : hi ? "जानकारी उपलब्ध नहीं" : "No stock records"}</p>
        </section>
      </div>

      {(demo ? effectiveObservations.length > 0 : Boolean(snapshot?.elderName)) && (
        <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-stone-900">Dose-level review (scheduled together)</h3>
              <p className="text-xs text-stone-600">
                Review each medicine independently when multiple doses share one slot. Every correction is logged with timestamp & history.
              </p>
            </div>
          </div>
          {effectiveObservations.length === 0 ? (
            <p className="text-xs text-stone-600">No dose reviews recorded yet.</p>
          ) : (
          <div className="space-y-3">
            {effectiveObservations.map((obs) => (
              <div key={obs.id} className="rounded-lg border border-stone-200 p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-stone-900">
                      {obs.medicineLabel} <span className="text-xs font-normal text-stone-500">· {obs.scheduledTime}</span>
                    </p>
                    <p className="text-xs text-stone-700 mt-0.5">{obs.cameraNote}</p>
                    {obs.reviewedAt && obs.reviewedBy && (
                      <p className="text-[11px] text-stone-500 mt-0.5">
                        Last reviewed by {obs.reviewedBy} at {formatIstTime(obs.reviewedAt)} IST
                      </p>
                    )}
                  </div>
                  <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${REVIEW_BADGE[obs.reviewStatus]}`}>
                    {obs.reviewStatus}
                  </span>
                </div>
                {canViewAlerts(currentRole) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      aria-label={`Review note for ${obs.medicineLabel}`}
                      placeholder="Optional note (e.g. called Amma)"
                      value={reviewNotes[obs.id] ?? ""}
                      onChange={(e) => setReviewNotes((prev) => ({ ...prev, [obs.id]: e.target.value }))}
                      className="flex-1 min-w-[180px] rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                    />
                    {(["confirmed", "uncertain", "incorrect"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          const by = `${currentUser?.fullName ?? "Guardian"} (${currentRole ?? "guardian"})`;
                          const noteText = reviewNotes[obs.id] ?? "";
                          if (!demo && snapshot?.connected && currentUser) {
                            void submitDoseReviewLive({
                              elderId,
                              slotKey: obs.id,
                              medicineLabel: obs.medicineLabel,
                              scheduledTime: obs.scheduledTime,
                              cameraNote: obs.cameraNote,
                              reviewStatus: st,
                              reviewedBy: currentUser.userId,
                              reviewedByName: by,
                              note: noteText
                            }).then((res) => {
                              setLiveStatusMsg(res.ok ? `Dose review saved (${st}).` : `Supabase error: ${res.error}`);
                              if (res.ok) onRefresh();
                            });
                          } else {
                            reviewDoseObservation(obs.id, st, by, noteText);
                          }
                          setReviewNotes((prev) => ({ ...prev, [obs.id]: "" }));
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                          st === "confirmed" ? "border-emerald-700 text-emerald-900 hover:bg-emerald-50"
                          : st === "uncertain" ? "border-amber-600 text-amber-950 hover:bg-amber-50"
                          : "border-red-700 text-red-900 hover:bg-red-50"
                        }`}
                      >
                        {st === "confirmed" ? "Confirm" : st === "uncertain" ? "Uncertain" : "Incorrect"}
                      </button>
                    ))}
                  </div>
                )}
                <details className="text-xs text-stone-600">
                  <summary className="cursor-pointer font-medium text-teal-900">
                    History ({obs.history.length})
                  </summary>
                  <ul className="mt-1.5 space-y-1 pl-3 border-l-2 border-stone-200">
                    {obs.history.map((h, idx) => (
                      <li key={`${obs.id}-h-${idx}`}>
                        <strong>{h.status}</strong> · {h.by} · {formatIstTime(h.at)} IST
                        {h.note ? ` — ${h.note}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            ))}
          </div>
          )}
        </section>
      )}

      {demo && <section className="rounded-xl bg-white border p-5 space-y-3">
        <h3 className="font-semibold">Medicine · {data.dose.replaceAll("_", " ")}</h3>
        <p>Identity · {data.identity}</p>
        {data.verification && <p>Medicine check · {data.verification}</p>}
        {data.verification.includes("Hand-to-mouth") && <p className="rounded-xl p-3 bg-amber-50 text-amber-950">
          {data.dose === "self_reported" ? "Elder reported taking the dose." :
            data.dose === "guardian_confirmed" ? "Guardian confirmed intake." : "Awaiting intake confirmation."}
          {" "}Camera motion alone cannot confirm swallowing.
        </p>}
        {data.due && canViewAlerts(currentRole) && ["sent","acknowledged","unsure","missed","retry1","retry2"].includes(data.dose) &&
          <button className="p-3 rounded-lg border border-teal-800" onClick={() => send("confirm", data.due)}>Confirm intake as guardian</button>}
        {data.snapshot.events.slice(0,5).map(e => <p key={e.id}>{new Date(e.ts).toLocaleTimeString("en-IN", {timeZone:"Asia/Kolkata"})} IST · {e.type}</p>)}
      </section>}
      {(demo || liveStock) && (
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-stone-900">Medicines & Stock</h3>
            <p className="text-sm text-stone-600">
              {liveStock ? `Medicine ${liveStock.medicine_id.slice(0, 8)}` : "Amlodipine 5 mg"} ·{" "}
              <strong>{effectiveUnits} units left</strong> {demo && `(${restock.daysLeft} days)`}
              {demo && (restock.needsRestockAlert ? " · Restock alert active!" : " · Stock healthy")}
            </p>
          </div>
          {canEditCareSetup(currentRole) && (
            <button
              type="button"
              onClick={handleLogPurchase}
              className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
            >
              Log Purchase (+30)
            </button>
          )}
        </div>
        <p className="text-xs text-amber-900 bg-amber-50 rounded-lg p-2">{LIMITATION_NOTE}</p>
      </section>

      )}
      {/* Saathi Memory (M12) */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
        <h3 className="font-semibold text-stone-900">Saathi Memory</h3>
        {effectiveMemories.length === 0 && <p>No memories available.</p>}
        <ul className="space-y-1.5 text-sm">
          {effectiveMemories.map((m, idx) => (
            <li key={m.id} className="flex items-center justify-between gap-2">
              <span>{m.fact}</span>
              {canEditCareSetup(currentRole) && (
                <button
                  type="button"
                  onClick={() => handleDeleteMemory(m.id, idx)}
                  className="text-xs text-red-700 underline"
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Ask Guardian Agent (M13 / D5) */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
        <h3 className="font-semibold text-stone-900">Ask about recorded events</h3>
        <input className="w-full p-3 border rounded-xl" aria-label="Question" placeholder="Activity since yesterday noon, medicine or alerts"
          value={question} onChange={event => setQuestion(event.target.value)} />
        <button
          type="button"
          onClick={handleAsk}
          className="px-3 py-1.5 rounded-lg border border-teal-700 text-teal-800 text-xs font-semibold"
        >
          View event history
        </button>
        {askReply && (
          <pre className="text-xs bg-stone-50 border border-stone-200 rounded-lg p-3 whitespace-pre-wrap">
            {askReply}
          </pre>
        )}
      </section>

      {canViewAlerts(currentRole) && (
        <p className="text-xs text-stone-500">
          Open the <strong>Alerts</strong> tab to acknowledge active S2–S4 alerts.
        </p>
      )}
    </div>
  );
}

export function GuardianShell() {
  const { currentUser, currentRole, elderId, signOutGuardian, liveMode } = useAuth();
  const location = useLocation();
  const [ackError, setAckError] = useState(false);
  const data = useRoom();
  const [rehearsal, setRehearsal] = useState(() => Boolean(localStorage.getItem("sukriti.rehearsing")));
  useEffect(() => {
    const change = () => setRehearsal(Boolean(localStorage.getItem("sukriti.rehearsing")));
    window.addEventListener("storage", change);
    window.addEventListener("rehearsal", change);
    return () => {
      window.removeEventListener("storage", change);
      window.removeEventListener("rehearsal", change);
    };
  }, []);
  const [liveSnapshot, setSnapshot] = useState<GuardianLiveSnapshot | null>(null);
  const supabaseReady = !rehearsal && isSupabaseConfigured();
  const snapshot = supabaseReady ? liveSnapshot : data.snapshot;

  const refreshLive = useCallback(async () => {
    if (!supabaseReady) return;
    const data = await fetchGuardianSnapshot(elderId);
    setSnapshot(data);
  }, [elderId, supabaseReady]);

  useEffect(() => {
    if (!supabaseReady) return;
    void refreshLive();
    return subscribeGuardianRealtime(elderId, () => {
      void refreshLive();
    });
  }, [elderId, refreshLive, supabaseReady]);

  const handleAckLive = async (alertId: string) => {
    if (!currentUser) return;
    if (!supabaseReady) {
      send(currentRole === "secondary" ? "ack_secondary" : "ack", alertId);
      return;
    }
    const result = await ackAlertLive(alertId, currentUser.userId);
    setAckError(!result.ok);
    void refreshLive();
  };

  return (
    <RequireGuardianAuth>
      <div className="guardian min-h-screen bg-stone-50 text-stone-900">
        <header className="border-b border-stone-200 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/sukriti.svg" alt="" width="48" height="48" />
            <h1 className="text-lg font-bold text-teal-800">Sukriti AI · Guardian Dashboard</h1>

          </div>
          <div className="flex items-center gap-2 text-sm">
            <span
              className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                supabaseReady ? "bg-emerald-100 text-emerald-900" : "bg-stone-200 text-stone-700"
              }`}
            >
              {liveMode ? "Live dashboard · Connected" : "Demo · " + data.connection}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-900 font-medium">
              {currentUser?.fullName} · {currentRole}
            </span>
            {rehearsal && isSupabaseConfigured() && <button onClick={() => {
              localStorage.removeItem("sukriti.rehearsing");
              setRehearsal(false);
            }}>Exit demo</button>}
            <Link to="/demo" className="text-xs px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900">
              Demo controls
            </Link>
            <button
              type="button"
              onClick={signOutGuardian}
              className="text-xs px-3 py-1.5 rounded-lg border border-stone-300 hover:bg-stone-100"
            >
              Sign out
            </button>
          </div>
        </header>

        <nav
          aria-label="Guardian navigation"
          className="border-b border-stone-200 bg-white px-4 flex flex-wrap gap-x-5 text-base"
        >
          <Link
            to="/guardian"
            className={`py-3 border-b-2 ${
              location.pathname === "/guardian"
                ? "border-teal-700 font-semibold text-teal-900"
                : "border-transparent text-stone-600"
            }`}
          >
            Live Status
          </Link>
          {canViewAlerts(currentRole) && (
            <Link
              to="/guardian/alerts"
              className={`py-3 border-b-2 ${
                location.pathname.startsWith("/guardian/alerts")
                  ? "border-teal-700 font-semibold text-teal-900"
                  : "border-transparent text-stone-600"
              }`}
            >
              Alerts
            </Link>
          )}
          {canEditCareSetup(currentRole) && <>
          <Link
            to="/guardian/setup"
            className={`py-3 border-b-2 ${
              location.pathname.startsWith("/guardian/setup")
                ? "border-teal-700 font-semibold text-teal-900"
                : "border-transparent text-stone-600"
            }`}
          >
            Care Setup & Access
          </Link>
          <Link
            to="/guardian/onboarding"
            className={`py-3 border-b-2 ${
              location.pathname.startsWith("/guardian/onboarding")
                ? "border-teal-700 font-semibold text-teal-900"
                : "border-transparent text-stone-600"
            }`}
          >
            Onboarding
          </Link>
          </>}
          <Link className="py-3 text-teal-900 font-bold" to="/guardian/memory">Care memory</Link>
        </nav>

        <main className="max-w-5xl mx-auto p-4 sm:p-6">
          <Routes>
            <Route path="memory" element={<MemoryPanel/>}/>
            <Route
              index
              element={liveMode && currentUser && !elderId
                ? <Navigate to="/guardian/onboarding" replace />
                : <GuardianOverview key={String(supabaseReady)} demo={!supabaseReady} snapshot={snapshot} onRefresh={() => void refreshLive()} />}
            />
            <Route
              path="alerts"
              element={
                <RequireGuardianRole minRole="secondary" featureLabel="Alerts & Emergency Center">
                  <section className="rounded-xl border border-stone-200 bg-white p-6 space-y-3">
                    <h2 className="text-lg font-semibold">Alerts & Emergency Center</h2>
                    {ackError && <p role="alert">Could not acknowledge. Please retry.</p>}
                    {snapshot && snapshot.alerts.length > 0 ? (
                      snapshot.alerts.map((a) => (
                        <div
                          key={a.id}
                          className="rounded-lg border border-red-200 bg-red-50 p-4 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex-1 min-w-[200px]">
                            <p className="font-semibold text-red-900">
                              {a.severity} · {a.title} ({a.status})
                            </p>
                            <p className="text-xs text-red-800">{a.summary_en ?? new Date(a.created_at).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"}) + " IST"}</p>
                          </div>
                          {!supabaseReady && a.status === "acked" &&
                            <button className="underline" onClick={() => send("resolve",a.id)}>Resolve</button>}
                          {a.status === "open" && (
                            <button
                              type="button"
                              onClick={() => void handleAckLive(a.id)}
                              className="px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold"
                            >
                              Ack / I&apos;m on it
                            </button>
                          )}
                          <ReceiptList receipts={a.receipts} ackedBy={a.acked_by} />
                        </div>
                      ))
                    ) : (
                      <p>{snapshot?.error || !snapshot?.elderName ? "Alert status unavailable" : "No alerts recorded"}</p>
                    )}
                  </section>
                </RequireGuardianRole>
              }
            />
            <Route
              path="setup"
              element={
                <RequireGuardianRole minRole="owner" featureLabel="Care Setup & Member Management">
                  <MembersAndPairingPanel />
                </RequireGuardianRole>
              }
            />
            <Route
              path="onboarding"
              element={
                <RequireGuardianRole minRole="owner" featureLabel="Care Onboarding Wizard">
                  <OnboardingWizard />
                </RequireGuardianRole>
              }
            />
          </Routes>
          <footer className="mt-6 text-sm text-stone-700">Assistive tool, not a medical device. Emergency mein 112.</footer>
        </main>
      </div>
    </RequireGuardianAuth>
  );
}
