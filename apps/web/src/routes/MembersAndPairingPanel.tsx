import { useState, type FormEvent } from "react";
import { buildElderPairingUrl, type GuardianRole } from "@smriti/shared";
import { useAuth } from "../auth/AuthContext";

export function MembersAndPairingPanel() {
  const {
    members,
    deviceSessions,
    auditLog,
    inviteMember,
    updateMemberRole,
    removeMember,
    createDeviceSession,
    revokeDeviceSession
  } = useAuth();

  const [fullName, setFullName] = useState("");
  const [emailOrPhone, setEmailOrPhone] = useState("");
  const [relation, setRelation] = useState("");
  const [role, setRole] = useState<GuardianRole>("secondary");
  const [escalationOrder, setEscalationOrder] = useState(2);
  const [deviceLabel, setDeviceLabel] = useState("Dadi's Phone");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";

  const handleInvite = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const res = inviteMember({ fullName, emailOrPhone, relation, role, escalationOrder });
    if (!res.ok) {
      setError(res.error ?? "Invite failed");
      return;
    }
    setFullName("");
    setEmailOrPhone("");
    setRelation("");
    setStatus("Guardian invited and logged to audit_log.");
  };

  const handleCreateDevice = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const res = createDeviceSession(deviceLabel);
    if (!res.ok) {
      setError(res.error ?? "Could not create device session");
      return;
    }
    setStatus("Elder pairing link generated.");
  };

  return (
    <div className="space-y-6">
      {status && <p className="text-sm rounded-lg bg-teal-50 text-teal-900 p-3">{status}</p>}
      {error && (
        <p role="alert" className="text-sm rounded-lg bg-red-50 text-red-900 p-3">
          {error}
        </p>
      )}

      {/* Invite Guardian */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
        <h2 className="text-lg font-semibold text-stone-900">Invite Guardian (Owner only)</h2>
        <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            aria-label="Guardian name"
            required
            placeholder="Full name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            aria-label="Guardian email or phone"
            required
            placeholder="Email or phone"
            value={emailOrPhone}
            onChange={(e) => setEmailOrPhone(e.target.value)}
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            aria-label="Relation"
            placeholder="Relation (e.g. Son, Daughter)"
            value={relation}
            onChange={(e) => setRelation(e.target.value)}
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <select
              aria-label="Role"
              value={role}
              onChange={(e) => setRole(e.target.value as GuardianRole)}
              className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="secondary">secondary</option>
              <option value="viewer">viewer</option>
            </select>
            <input
              aria-label="Escalation order"
              type="number"
              min={1}
              max={20}
              value={escalationOrder}
              onChange={(e) => setEscalationOrder(Number(e.target.value))}
              className="w-20 rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="sm:col-span-2 min-h-[44px] rounded-lg bg-teal-700 text-white font-semibold text-sm hover:bg-teal-800"
          >
            Invite Guardian
          </button>
        </form>
      </section>

      {/* Current Guardians */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-3">
        <h2 className="text-lg font-semibold text-stone-900">Guardians & Escalation Order</h2>
        <div className="divide-y divide-stone-100">
          {[...members]
            .sort((a, b) => a.escalationOrder - b.escalationOrder)
            .map((m) => (
              <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-stone-900">
                    {m.fullName} <span className="text-xs text-stone-500">({m.emailOrPhone})</span>
                  </p>
                  <p className="text-xs text-stone-600">
                    Order #{m.escalationOrder} · Role: <strong>{m.role}</strong>
                    {m.relation ? ` · ${m.relation}` : ""}
                  </p>
                </div>
                {m.role !== "owner" && (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Change role for ${m.fullName}`}
                      value={m.role}
                      onChange={(e) =>
                        updateMemberRole(m.id, e.target.value as GuardianRole, m.escalationOrder)
                      }
                      className="rounded border border-stone-300 px-2 py-1 text-xs"
                    >
                      <option value="secondary">secondary</option>
                      <option value="viewer">viewer</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeMember(m.id)}
                      className="text-xs px-2.5 py-1 rounded border border-red-300 text-red-700 hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ))}
        </div>
      </section>

      {/* Elder Device QR/Link Pairing */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
        <h2 className="text-lg font-semibold text-stone-900">Elder Device Pairing (R-2.2)</h2>
        <form onSubmit={handleCreateDevice} className="flex flex-col sm:flex-row gap-2">
          <input
            aria-label="Device label"
            value={deviceLabel}
            onChange={(e) => setDeviceLabel(e.target.value)}
            className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm"
            placeholder="e.g. Dadi's Redmi Phone"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
          >
            Generate Pairing Link
          </button>
        </form>
        <ul className="divide-y divide-stone-100 text-sm">
          {deviceSessions.map((s) => (
            <li key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-stone-900">
                  {s.deviceLabel}{" "}
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full ${
                      s.revokedAt ? "bg-stone-200 text-stone-600" : "bg-emerald-100 text-emerald-900"
                    }`}
                  >
                    {s.revokedAt ? "Revoked" : "Active"}
                  </span>
                </p>
                {!s.revokedAt && (
                  <p className="text-xs text-teal-800 break-all">
                    {buildElderPairingUrl(origin, s.pairingToken)}
                  </p>
                )}
              </div>
              {!s.revokedAt && (
                <button
                  type="button"
                  onClick={() => revokeDeviceSession(s.id)}
                  className="text-xs px-2.5 py-1 rounded border border-red-300 text-red-700 hover:bg-red-50"
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Audit Log */}
      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">Member & Device Audit Log</h2>
        {auditLog.length === 0 ? (
          <p className="text-sm text-stone-500">No changes logged yet.</p>
        ) : (
          <ul className="text-xs text-stone-700 space-y-1">
            {auditLog.slice(0, 10).map((a) => (
              <li key={a.id}>
                <code>{a.ts}</code> · <strong>{a.action}</strong> · {a.resourceType}:{a.resourceId}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
