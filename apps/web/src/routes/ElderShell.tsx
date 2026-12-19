import { RequireElderDevice } from "../auth/RouteGuards";

export function ElderShell() {
  return (
    <RequireElderDevice>
      <div className="min-h-screen bg-amber-50 text-stone-950 flex flex-col justify-between p-5 pb-32">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-teal-900">Namaste, Amma</h1>
            <p className="text-lg text-stone-700">Main Saathi hoon — aapki madad ke liye.</p>
          </div>
          <span className="text-sm font-medium bg-emerald-100 text-emerald-900 px-3 py-1 rounded-full">
            Saathi Active
          </span>
        </header>

        <main className="my-8 space-y-4">
          <section
            aria-label="Aaj ka reminder"
            className="rounded-2xl bg-white border-2 border-teal-700 p-6 shadow-sm"
          >
            <p className="text-lg font-semibold text-teal-900">Agli dawai</p>
            <p className="mt-1 text-xl font-bold">Reminders connect in M5/M8</p>
            <p className="mt-2 text-lg text-stone-600">
              Camera sirf &quot;ठीक है / OK&quot; dabane ke baad khulta hai.
            </p>
          </section>
        </main>

        <footer className="text-center text-base text-stone-700">
          Assistive tool, not a medical device. Emergency mein 112.
        </footer>

        {/* Persistent mic + SOS controls (SPEC R-10.3 & R-7.6). Never show settings on /elder. */}
        <nav
          aria-label="Quick voice and emergency controls"
          className="fixed bottom-0 inset-x-0 bg-white/95 border-t border-stone-300 px-5 py-3 flex items-center justify-center gap-6"
        >
          <button
            type="button"
            className="h-[72px] min-w-[140px] px-6 rounded-full bg-teal-700 text-white text-xl font-bold shadow-md hover:bg-teal-800 focus:outline-none focus:ring-4 focus:ring-teal-300"
          >
            Boliye
          </button>
          <button
            type="button"
            className="h-[72px] min-w-[100px] px-5 rounded-full bg-red-700 text-white text-xl font-bold shadow-md hover:bg-red-800 focus:outline-none focus:ring-4 focus:ring-red-300"
          >
            SOS
          </button>
        </nav>
      </div>
    </RequireElderDevice>
  );
}
