import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { getSupabaseClient } from "../lib/supabase";
import { saveSetup } from "../lib/demoProfile";
import type { DeviceSessionRecord, OnboardingDraft } from "@smriti/shared";

export function ElderPairPage() {
  const params = useParams<{ token: string }>();
  const { pairElderDevice, liveMode } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const token = window.location.hash.slice(1) || params.token;
    if (!token) {
      setError("Missing pairing token.");
      setBusy(false);
      return;
    }
    let active = true;
    const pair = async () => {
      try {
        if (liveMode) {
          const client = getSupabaseClient();
          if (!client) throw new Error("Pairing service is unavailable.");
          const deviceToken = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
            .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
          const { data, error: pairError } = await client.rpc("redeem_elder_pairing", {
            p_pair_token: token, p_device_token: deviceToken
          });
          if (pairError) throw new Error(pairError.message);
          const result = data as { elder_id: string; device_session_id: string; setup: OnboardingDraft };
          if (!result?.elder_id || !result.setup) throw new Error("This pairing link is invalid, expired or revoked.");
          const device: DeviceSessionRecord = {
            id: result.device_session_id, elderId: result.elder_id,
            deviceLabel: "Elder phone", pairingToken: token,
            createdBy: "guardian", createdAt: new Date().toISOString(), revokedAt: null
          };
          device.pairingToken = deviceToken;
          saveSetup(result.setup);
          localStorage.setItem("sukriti.paired_device.v1", JSON.stringify(device));
          window.history.replaceState(null, "", "/elder/pair");
          window.dispatchEvent(new Event("devicePaired"));
        } else {
          const res = pairElderDevice(token);
          if (!res.ok) throw new Error(res.error ?? "Pairing failed.");
        }
        if (active) navigate("/elder", { replace: true });
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Pairing failed.");
      } finally {
        if (active) setBusy(false);
      }
    };
    void pair();
    return () => { active = false; };
  }, [liveMode, navigate, pairElderDevice, params.token]);

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-6 bg-amber-50 text-center">
      {error ? (
        <div role="alert" className="max-w-md rounded-2xl bg-white border border-red-200 p-6">
          <h1 className="text-xl font-bold text-red-800">Pairing failed</h1>
          <p className="mt-2 text-stone-700">{error}</p>
        </div>
      ) : busy ? (
        <p className="text-lg font-medium text-teal-900">Device pair ho raha hai...</p>
      ) : (
        <p className="text-lg font-medium text-teal-900">Phone connected. Opening Sukriti…</p>
      )}
    </main>
  );
}
