import { Link, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { DemoPanel } from "./routes/DemoPanel";
import { ElderPairPage } from "./routes/ElderPairPage";
import { ElderShell } from "./routes/ElderShell";
import { GuardianShell } from "./routes/GuardianShell";
import { LoginPage } from "./routes/LoginPage";

function Landing() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-stone-50">
      <h1 className="text-3xl font-bold text-teal-800">Smriti AI (SUKRIti AI)</h1>
      <p className="mt-2 max-w-md text-stone-700 text-lg">
        Dost jo health ka dhyaan rakhe aur emergency mein family ko bata de.
      </p>
      <div className="mt-8 flex flex-col sm:flex-row gap-4">
        <Link
          to="/elder"
          className="px-6 py-4 min-h-[48px] rounded-xl bg-teal-700 text-white font-semibold text-lg hover:bg-teal-800"
        >
          Elder App (/elder)
        </Link>
        <Link
          to="/guardian"
          className="px-6 py-4 min-h-[48px] rounded-xl border-2 border-teal-700 text-teal-800 font-semibold text-lg hover:bg-teal-50"
        >
          Guardian App (/guardian)
        </Link>
      </div>
      <p className="mt-10 text-xs text-stone-500">
        Assistive tool, not a medical device. Emergency mein 112.
      </p>
    </main>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/demo" element={<DemoPanel />} />
        <Route path="/elder/pair/:token" element={<ElderPairPage />} />
        <Route path="/elder/*" element={<ElderShell />} />
        <Route path="/guardian/*" element={<GuardianShell />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
