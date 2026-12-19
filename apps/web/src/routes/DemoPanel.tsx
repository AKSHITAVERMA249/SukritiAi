import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { connectRoom, startRehearsal, room, send, useRoom } from "../lib/rehearsal";
import { isSupabaseConfigured } from "../lib/supabase";

const scenarios = [
  ["due", "Start medicine alarm"], ["advance", "+10 min"], ["sos", "SOS"],
  ["symptom", "Emergency symptom"], ["wrong", "Wrong pill"], ["uncertain", "Unclear pill"],
  ["low", "Low stock"], ["refill", "Restock +30"], ["signal", "Health question"],
  ["match", "Matching face"], ["other", "Different face"], ["photo", "Photo replay"]
] as const;

export function DemoPanel() {
  const data = useRoom();
  useEffect(startRehearsal, []);
  const [link, setLink] = useState("");
  function share() {
    localStorage.setItem("sukriti.share." + room, "yes");
    connectRoom();
    setLink(location.origin + "/#room=" + room);
  }
  return (
    <main className="max-w-3xl mx-auto space-y-5 p-5">
      <h1 className="text-3xl font-bold text-teal-900">Sukriti AI · Demo</h1>
      <p>Use fictional data. Alerts appear in the guardian dashboard only. Pill and face checks use synthetic inputs.</p>
      <nav className="flex flex-wrap gap-3">
        <Link className="bg-teal-800 text-white rounded-xl p-4" to="/elder" target="_blank">Open elder</Link>
        <Link className="bg-teal-800 text-white rounded-xl p-4" to="/guardian" target="_blank">Open guardian</Link>
        {isSupabaseConfigured() && <button className="underline" onClick={share}>Share demo room</button>}
      </nav>
      <p role="status">{data.connection} · Keep one joined tab open when adding devices.</p>
      {link && <label className="block">Anyone with this link can control the simulation.
        <input className="w-full p-3" readOnly value={link} onFocus={e => e.target.select()} />
      </label>}
      <section className="rounded-xl bg-white border p-4 space-y-2">
        <h2 className="font-bold">Dose +{data.minutes} min · {data.dose.replaceAll("_", " ")}</h2>
        <p>{data.units} units left · Identity simulation · {data.identity}</p>
        <p>Activity monitoring · {data.monitoring ? "On" : "Off"}</p>
      </section>
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {scenarios.map(([kind, label]) => (
          <button key={kind} className="rounded-xl p-3 border border-teal-800 bg-white text-teal-950 hover:bg-teal-50 disabled:opacity-50"
            disabled={(kind === "advance" && !data.due) || (kind === "signal" && !data.monitoring)}
            onClick={() => send(kind)}>{label}</button>
        ))}
        <button className="p-3 border rounded-xl" onClick={() => send("privacy")}>{data.monitoring ? "Withdraw monitoring" : "Enable monitoring"}</button>
        <button className="p-3 underline" onClick={() => send("reset")}>Reset demo</button>
      </section>
      <h2 className="text-xl font-bold">Event timeline</h2>
      <ol className="divide-y">{data.snapshot.events.map(event => (
        <li key={event.id} className="py-3">{new Date(event.ts).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata"})} IST · {event.type}</li>
      ))}</ol>
    </main>
  );
}
