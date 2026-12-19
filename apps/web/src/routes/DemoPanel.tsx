import { useState } from "react";
import { Link } from "react-router-dom";
import { FakeClock } from "@smriti/shared";

/** M15: /demo control panel for viva & evaluation (DEMO=1). */
export function DemoPanel() {
  const [clock] = useState(() => new FakeClock("2026-12-19T03:00:00.000Z"));
  const [istText, setIstText] = useState(() => clock.formatIST());
  const [log, setLog] = useState<string[]>(["Demo clock initialized (08:30 IST)."]);

  const pushLog = (msg: string) => setLog((prev) => [`[${clock.formatIST()}] ${msg}`, ...prev]);

  return (
    <main className="min-h-screen bg-stone-50 p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-teal-800">Smriti AI — Demo Panel (/demo)</h1>
            <p className="text-sm text-stone-600">Current Fake Clock: {istText}</p>
          </div>
          <Link to="/guardian" className="text-sm text-teal-800 underline">
            Back to Guardian
          </Link>
        </header>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              clock.advanceMinutes(10);
              setIstText(clock.formatIST());
              pushLog("Advanced fake clock +10 min (Care Engine retry check)");
            }}
            className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold"
          >
            +10 min
          </button>
          <button
            type="button"
            onClick={() => pushLog("Injected utterance: 'seene mein dard ho raha hai' -> Safety S4 (D2)")}
            className="px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold"
          >
            Inject D2 Emergency
          </button>
          <button
            type="button"
            onClick={() => pushLog("Injected wrong pill -> Verification mismatch S3 (D3)")}
            className="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-semibold"
          >
            Inject D3 Wrong Pill
          </button>
          <button
            type="button"
            onClick={() => {
              clock.set("2026-12-19T03:00:00.000Z");
              setIstText(clock.formatIST());
              setLog(["Demo state reset."]);
            }}
            className="px-4 py-2 rounded-lg border border-stone-300 bg-white text-sm"
          >
            Reset
          </button>
        </div>

        <section className="rounded-xl border border-stone-200 bg-white p-4">
          <h2 className="font-semibold text-stone-900 mb-2">Event Trace</h2>
          <ul className="text-xs font-mono text-stone-700 space-y-1">
            {log.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
