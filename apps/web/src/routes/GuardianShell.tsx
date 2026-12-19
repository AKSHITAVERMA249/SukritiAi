export function GuardianShell() {
  const sections = [
    "Live Status",
    "Timeline",
    "Alerts & Emergency Center",
    "Health Trends",
    "Medicines & Stock",
    "Care Setup",
    "Notes & Tasks",
    "Saathi Memory",
    "Ask (Guardian Agent)",
    "Weekly Summary"
  ];

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-teal-800">Smriti AI — Guardian Dashboard</h1>
          <p className="text-sm text-stone-600">
            Assistive tool, not a medical device. Emergency mein 112.
          </p>
        </div>
        <span className="text-xs font-medium bg-amber-100 text-amber-900 px-2.5 py-1 rounded-full">
          M1 Shell · DEMO=1
        </span>
      </header>

      <main className="max-w-5xl mx-auto p-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sections.map((title) => (
            <section
              key={title}
              className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <h2 className="font-semibold text-stone-900">{title}</h2>
              <p className="mt-1 text-sm text-stone-500">Scheduled per docs/milestones.md</p>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
