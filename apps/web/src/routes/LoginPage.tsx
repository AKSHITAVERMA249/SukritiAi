import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { hasJournalEvents, loadDemoDataset } from "../lib/rehearsal";
import { getSupabaseClient, isSupabaseConfigured } from "../lib/supabase";

export function LoginPage() {
  const { requestOtp, verifyOtp, members, switchDemoUser, enterDemoMode, refreshLiveMembership } = useAuth();
  const navigate = useNavigate();
  const liveMode = isSupabaseConfigured();
  const [contact, setContact] = useState(liveMode ? "" : "akshita@example.com");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleEnterDemo = () => {
    if (!hasJournalEvents()) loadDemoDataset();
    enterDemoMode();
    navigate("/guardian");
  };

  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (liveMode) {
      const client = getSupabaseClient();
      if (!client) { setError("Live sign-in is not configured."); return; }
      const { error: authError } = await client.auth.signInWithOtp({
        email: contact.trim().toLowerCase(), options: { shouldCreateUser: true }
      });
      if (authError) {
        const isRateLimit = /rate\s*limit/i.test(authError.message);
        setError(
          isRateLimit
            ? "Email rate limit reached on Supabase Auth. For today's demo, click \"Continue in Demo Mode\" below — no email OTP required."
            : authError.message
        );
        return;
      }
      setOtpSent(true);
      setInfo("A one-time sign-in code has been sent to your email.");
      return;
    }
    const res = requestOtp(contact);
    if (res.sent) {
      setOtpSent(true);
      setInfo(`OTP sent (demo code: ${res.demoCode})`);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (liveMode) {
      const client = getSupabaseClient();
      if (!client) { setError("Live sign-in is not configured."); return; }
      const { error: authError } = await client.auth.verifyOtp({
        email: contact.trim().toLowerCase(), token: otp.trim(), type: "email"
      });
      if (authError) { setError(authError.message); return; }
      await refreshLiveMembership();
      navigate("/guardian");
      return;
    }
    const res = verifyOtp(contact, otp);
    if (!res.ok) {
      setError(res.error ?? "Login failed");
      return;
    }
    navigate("/guardian");
  };

  return (
    <main className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-white border border-stone-200 p-6 shadow-sm space-y-5">
        <div>
          <img src="/sukriti.svg" alt="Sukriti AI" width="64" height="64" className="mb-3" />
          <h1 className="text-2xl font-bold text-teal-800">Guardian Sign In</h1>
          <p className="text-sm text-stone-600 mt-1">
            Sign in with email or phone OTP (Supabase Auth).
          </p>
        </div>

        {!otpSent ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <label className="block">
              <span className="text-sm font-medium text-stone-700">Email or Phone</span>
              <input
                type="text"
                required
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-stone-900"
                placeholder={liveMode ? "guardian@example.com" : "name@example.com"}
              />
            </label>
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800"
            >
              Send OTP
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <label className="block">
              <span className="text-sm font-medium text-stone-700">Enter the one-time code from your email</span>
              <input
                type="text"
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-stone-900"
                placeholder="8-digit code"
              />
            </label>
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800"
            >
              Verify & Sign In
            </button>
          </form>
        )}

        {info && <p className="text-sm text-teal-800 bg-teal-50 rounded-lg p-2">{info}</p>}
        {error && (
          <p role="alert" className="text-sm text-red-800 bg-red-50 rounded-lg p-2">
            {error}
          </p>
        )}

        <div className="pt-4 border-t border-stone-200 space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            Instant Demo Access (No Email OTP)
          </p>
          <button
            type="button"
            onClick={handleEnterDemo}
            className="w-full min-h-[44px] rounded-lg border-2 border-teal-700 bg-teal-50 text-teal-900 font-semibold hover:bg-teal-100"
          >
            Continue in Demo Mode
          </button>
          <p className="text-xs text-stone-500">
            Pre-fills fictional events, Saathi memories, phone heartbeat, SOS delivery receipts, and a 3-medicine review slot.
          </p>
          {!liveMode && (
            <div className="flex flex-wrap gap-2 pt-1">
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    switchDemoUser(m.userId);
                    navigate("/guardian");
                  }}
                  className="text-xs px-3 py-1.5 rounded-full border border-stone-300 hover:bg-stone-100"
                >
                  {m.fullName} ({m.role})
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
