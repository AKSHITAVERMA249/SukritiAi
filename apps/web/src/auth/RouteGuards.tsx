import type { ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";
import { hasMinRole, type GuardianRole } from "@smriti/shared";
import { useAuth } from "./AuthContext";

export function RequireGuardianAuth({ children }: { children: ReactNode }) {
  const { currentUser, authReady } = useAuth();
  if (!authReady) return <main className="min-h-screen grid place-items-center">Loading guardian account…</main>;
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function RequireGuardianRole({
  minRole,
  featureLabel,
  children
}: {
  minRole: GuardianRole;
  featureLabel: string;
  children: ReactNode;
}) {
  const { currentRole } = useAuth();
  if (!hasMinRole(currentRole, minRole)) {
    return (
      <section
        role="alert"
        className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-900 space-y-2"
      >
        <h2 className="text-lg font-semibold">Access restricted</h2>
        <p className="text-sm">
          Your current role (<strong>{currentRole ?? "none"}</strong>) does not have permission to
          access <strong>{featureLabel}</strong>. Required role: <strong>{minRole}</strong>.
        </p>
        <Link
          to="/guardian"
          className="inline-block mt-2 text-sm font-medium text-teal-800 underline"
        >
          Back to Live Status
        </Link>
      </section>
    );
  }
  return <>{children}</>;
}

export function RequireElderDevice({ children }: { children: ReactNode }) {
  const { activeDeviceSession, authReady } = useAuth();
  if (!authReady) return <main className="min-h-screen grid place-items-center">Connecting this phone…</main>;
  if (!activeDeviceSession) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-amber-50 text-stone-900">
        <h1 className="text-2xl font-bold text-teal-900">Device Not Paired</h1>
        <p className="mt-2 max-w-md text-lg text-stone-700">
          Is phone ko jodne ke liye family member se naya QR/link maangein.
        </p>
        <p className="mt-6 text-sm text-stone-600">
          Assistive tool, not a medical device. Emergency mein 112.
        </p>
      </main>
    );
  }
  return <>{children}</>;
}
