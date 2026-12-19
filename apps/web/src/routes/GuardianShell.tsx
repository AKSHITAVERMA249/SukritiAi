import { useCallback, useEffect, useState } from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import {
  canEditCareSetup,
  canViewAlerts,
  evaluateRestock,
  logStockPurchase
} from "@smriti/shared";
import { useAuth } from "../auth/AuthContext";
import { RequireGuardianAuth, RequireGuardianRole } from "../auth/RouteGuards";
import {
  ackAlertLive,
  deleteMemoryLive,
  fetchGuardianSnapshot,
  logPurchaseLive,
  subscribeGuardianRealtime,
  type GuardianLiveSnapshot
} from "../lib/liveData";
import { isSupabaseConfigured } from "../lib/supabase";
import { MembersAndPairingPanel } from "./MembersAndPairingPanel";
import { OnboardingWizard } from "./OnboardingWizard";

const LIMITATION_NOTE =
  "Assistive check; look-alike pills may be missed. Camera evidence cannot guarantee that medicine was swallowed.";

function GuardianOverview({
  snapshot,
  onRefresh
}: {
  snapshot: GuardianLiveSnapshot | null;
  onRefresh: () => void;
}) {
  const { currentRole, currentUser, elderId } = useAuth();
  const [bpUnits, setBpUnits] = useState(6);
  const [askReply, setAskReply] = useState<string | null>(null);
  const [memories, setMemories] = useState([
    "Likes morning tea and gardening",
    "Enjoys Hanuman Chalisa in the evening"
  ]);
  const [lang, setLang] = useState<"en" | "hi">("en");
  const [liveStatusMsg, setLiveStatusMsg] = useState<string | null>(null);

  const liveStock = snapshot?.stock[0];
  const effectiveUnits = liveStock ? Number(liveStock.units_remaining) : bpUnits;
  const effectiveMedId = liveStock?.medicine_id ?? "med-bp-1";
  const effectiveMemories =
    snapshot && snapshot.memories.length > 0
      ? snapshot.memories.map((m) => ({ id: m.id, fact: m.fact }))
      : memories.map((fact, idx) => ({ id: `demo-${idx}`, fact }));

  const restock = evaluateRestock(
    {
      medicineId: effectiveMedId,
      elderId,
      unitsRemaining: effectiveUnits,
      unitsPerDay: 1,
      criticality: "critical",
      leadDays: liveStock?.lead_days
    },
    new Date("2026-12-19T00:00:00.000Z")
  );

  const handleLogPurchase = async () => {
    if (snapshot?.connected && liveStock && currentUser) {
      const res = await logPurchaseLive(elderId, liveStock.medicine_id, effectiveUnits, 30, currentUser.userId);
      setLiveStatusMsg(res.ok ? "Purchase saved to Supabase." : `Supabase error: ${res.error}`);
      if (res.ok) onRefresh();
      return;
    }
    setBpUnits((u) => logStockPurchase(u, 30));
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
    if (snapshot && snapshot.events.length > 0) {
      const lines = snapshot.events.map((e) => `- [${e.id.slice(0, 8)} @ ${e.ts}] ${e.type}`);
      setAskReply("Recorded Supabase events:\n" + lines.join("\n"));
      return;
    }
    setAskReply(
      "Recorded events:\n- [ev-1 @ 08:30 IST] Amlodipine camera-verified\n- [ev-2 @ 13:00 IST] Lunch check-in"
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-stone-900">
          {lang === "en" ? "Live Status" : "लाइव स्थिति"}
          {snapshot?.elderName ? ` — ${snapshot.elderName}` : ""}
        </h2>
        <button
          type="button"
          onClick={() => setLang((v) => (v === "en" ? "hi" : "en"))}
          className="px-3 py-1 rounded-lg border border-stone-300 bg-white text-xs font-medium"
        >
          {lang === "en" ? "हिंदी" : "English"}
        </button>
      </div>

      {snapshot?.error && (
        <p role="alert" className="text-xs rounded-lg bg-amber-50 border border-amber-300 text-amber-950 p-3">
          Supabase notice (falling back to demo view): {snapshot.error}
        </p>
      )}
      {liveStatusMsg && (
        <p className="text-xs rounded-lg bg-teal-50 text-teal-900 p-2">{liveStatusMsg}</p>
      )}

      {/* Live Status + Weekly Summary cards (M11) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-xs font-semibold uppercase text-emerald-900">Status</p>
          <p className="text-2xl font-bold text-emerald-950 mt-1">
            {snapshot?.alerts.some((a) => a.status === "open") ? "Needs Attention" : "Safe"}
          </p>
          <p className="text-xs text-emerald-800 mt-1">
            {snapshot?.connected ? `${snapshot.events.length} recent events loaded` : "Last interaction: 10 min ago"}
          </p>
        </section>
        <section className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-stone-500">Today&apos;s Meds</p>
          <p className="text-2xl font-bold text-stone-900 mt-1">1 / 2</p>
          <p className="text-xs text-stone-600 mt-1">Amlodipine: Verified · Vit D: Upcoming</p>
        </section>
        <section className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-stone-500">Weekly Summary</p>
          <p className="text-2xl font-bold text-teal-800 mt-1">92% Adherence</p>
          <p className="text-xs text-stone-600 mt-1">Mood avg: +1.2 (Positive)</p>
        </section>
      </div>

      {/* Medicines & Stock (M10 / D4) */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-stone-900">Medicines & Stock</h3>
            <p className="text-sm text-stone-600">
              {liveStock ? `Medicine ${liveStock.medicine_id.slice(0, 8)}` : "Amlodipine 5 mg"} ·{" "}
              <strong>{effectiveUnits} units left</strong> ({restock.daysLeft} days)
              {restock.needsRestockAlert ? " · Restock alert active!" : " · Stock healthy"}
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

      {/* Saathi Memory (M12) */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
        <h3 className="font-semibold text-stone-900">Saathi Memory</h3>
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
        <h3 className="font-semibold text-stone-900">Ask (Guardian Agent — Read-only)</h3>
        <button
          type="button"
          onClick={handleAsk}
          className="px-3 py-1.5 rounded-lg border border-teal-700 text-teal-800 text-xs font-semibold"
        >
          Ask: &quot;Kal dopahar se Dadi ne kya kiya?&quot;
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
  const { currentUser, currentRole, elderId, signOutGuardian } = useAuth();
  const location = useLocation();
  const [acked, setAcked] = useState(false);
  const [snapshot, setSnapshot] = useState<GuardianLiveSnapshot | null>(null);
  const supabaseReady = isSupabaseConfigured();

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
    await ackAlertLive(alertId, currentUser.userId);
    void refreshLive();
  };

  return (
    <RequireGuardianAuth>
      <div className="min-h-screen bg-stone-50 text-stone-900">
        <header className="border-b border-stone-200 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-teal-800">Smriti AI — Guardian Dashboard</h1>
            <p className="text-sm text-stone-600">
              Assistive tool, not a medical device. Emergency mein 112.
            </p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span
              className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                supabaseReady ? "bg-emerald-100 text-emerald-900" : "bg-stone-200 text-stone-700"
              }`}
            >
              {supabaseReady ? "Live Supabase" : "Demo Local"}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-900 font-medium">
              {currentUser?.fullName} · {currentRole}
            </span>
            <Link to="/demo" className="text-xs px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900">
              /demo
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
          className="border-b border-stone-200 bg-white px-6 flex gap-4 text-sm overflow-x-auto"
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
        </nav>

        <main className="max-w-5xl mx-auto p-6">
          <Routes>
            <Route
              index
              element={<GuardianOverview snapshot={snapshot} onRefresh={() => void refreshLive()} />}
            />
            <Route
              path="alerts"
              element={
                <RequireGuardianRole minRole="secondary" featureLabel="Alerts & Emergency Center">
                  <section className="rounded-xl border border-stone-200 bg-white p-6 space-y-3">
                    <h2 className="text-lg font-semibold">Alerts & Emergency Center</h2>
                    {snapshot && snapshot.alerts.length > 0 ? (
                      snapshot.alerts.map((a) => (
                        <div
                          key={a.id}
                          className="rounded-lg border border-red-200 bg-red-50 p-4 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div>
                            <p className="font-semibold text-red-900">
                              {a.severity} · {a.title} ({a.status})
                            </p>
                            <p className="text-xs text-red-800">{a.summary_en ?? a.created_at}</p>
                          </div>
                          {a.status === "open" && (
                            <button
                              type="button"
                              onClick={() => void handleAckLive(a.id)}
                              className="px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold"
                            >
                              Ack / I&apos;m on it
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="rounded-lg border border-red-200 bg-red-50 p-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-red-900">S2 · Missed Critical Medicine</p>
                          <p className="text-xs text-red-800">
                            {acked
                              ? `${currentUser?.fullName ?? "Guardian"} is handling this alert.`
                              : "Amlodipine 5 mg unacknowledged past 30 min grace window."}
                          </p>
                        </div>
                        {!acked && (
                          <button
                            type="button"
                            onClick={() => setAcked(true)}
                            className="px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold"
                          >
                            Ack / I&apos;m on it
                          </button>
                        )}
                      </div>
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
        </main>
      </div>
    </RequireGuardianAuth>
  );
}
