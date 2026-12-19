import { Link, Route, Routes, useLocation } from "react-router-dom";
import { canEditCareSetup, canViewAlerts } from "@smriti/shared";
import { useAuth } from "../auth/AuthContext";
import { RequireGuardianAuth, RequireGuardianRole } from "../auth/RouteGuards";
import { MembersAndPairingPanel } from "./MembersAndPairingPanel";
import { OnboardingWizard } from "./OnboardingWizard";

function GuardianOverview() {
  const { currentRole } = useAuth();
  const sections = [
    { title: "Live Status", show: true },
    { title: "Timeline", show: true },
    { title: "Alerts & Emergency Center", show: canViewAlerts(currentRole) },
    { title: "Health Trends", show: true },
    { title: "Medicines & Stock", show: true },
    { title: "Care Setup", show: canEditCareSetup(currentRole) },
    { title: "Notes & Tasks", show: true },
    { title: "Saathi Memory", show: true },
    { title: "Ask (Guardian Agent)", show: true },
    { title: "Weekly Summary", show: true }
  ].filter((s) => s.show);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {sections.map((section) => (
        <section
          key={section.title}
          className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm"
        >
          <h2 className="font-semibold text-stone-900">{section.title}</h2>
          <p className="mt-1 text-sm text-stone-500">Scheduled per docs/milestones.md</p>
        </section>
      ))}
    </div>
  );
}

export function GuardianShell() {
  const { currentUser, currentRole, signOutGuardian } = useAuth();
  const location = useLocation();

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
            <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-900 font-medium">
              {currentUser?.fullName} · {currentRole}
            </span>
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
            <Route index element={<GuardianOverview />} />
            <Route
              path="alerts"
              element={
                <RequireGuardianRole minRole="secondary" featureLabel="Alerts & Emergency Center">
                  <section className="rounded-xl border border-stone-200 bg-white p-6">
                    <h2 className="text-lg font-semibold">Alerts & Emergency Center</h2>
                    <p className="text-sm text-stone-600 mt-1">
                      Full-screen S1–S4 alerts connect in M7/M11.
                    </p>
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
