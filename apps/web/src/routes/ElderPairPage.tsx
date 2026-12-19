import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export function ElderPairPage() {
  const { token } = useParams<{ token: string }>();
  const { pairElderDevice } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError("Missing pairing token.");
      return;
    }
    const res = pairElderDevice(token);
    if (!res.ok) {
      setError(res.error ?? "Pairing failed.");
      return;
    }
    navigate("/elder", { replace: true });
  }, [navigate, pairElderDevice, token]);

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-6 bg-amber-50 text-center">
      {error ? (
        <div role="alert" className="max-w-md rounded-2xl bg-white border border-red-200 p-6">
          <h1 className="text-xl font-bold text-red-800">Pairing failed</h1>
          <p className="mt-2 text-stone-700">{error}</p>
        </div>
      ) : (
        <p className="text-lg font-medium text-teal-900">Device pair ho raha hai...</p>
      )}
    </main>
  );
}
