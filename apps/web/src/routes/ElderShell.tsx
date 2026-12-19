import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Route, Routes, useNavigate } from "react-router-dom";
import {
  MockLLMAdapter,
  MockSttTtsAdapter,
  transitionReminderState,
  type ReminderState
} from "@smriti/shared";
import { RequireElderDevice } from "../auth/RouteGuards";

function ElderHome({ reminderState }: { reminderState: ReminderState }) {
  return (
    <main className="my-6 space-y-5">
      <section
        aria-label="Aaj ki dawai"
        className="rounded-2xl bg-white border-2 border-teal-700 p-6 shadow-sm space-y-3"
      >
        <p className="text-lg font-semibold text-teal-900">Agli dawai · 08:30 AM</p>
        <p className="text-2xl font-bold text-stone-950">Amlodipine 5 mg (BP)</p>
        <p className="text-lg text-stone-700">
          Status: <strong>{reminderState}</strong>
        </p>
        <Link
          to="/elder/reminder"
          className="inline-flex items-center justify-center w-full min-h-[56px] rounded-xl bg-teal-700 text-white text-xl font-bold hover:bg-teal-800"
        >
          Reminder dekhein
        </Link>
      </section>

      <Link
        to="/elder/chat"
        className="flex items-center justify-center w-full min-h-[56px] rounded-2xl bg-white border-2 border-stone-300 text-stone-900 text-xl font-semibold hover:bg-stone-50"
      >
        Saathi se baat karein / Poochiye
      </Link>
    </main>
  );
}

function ElderReminderScreen({
  reminderState,
  onOpen,
  onAcknowledge
}: {
  reminderState: ReminderState;
  onOpen: () => void;
  onAcknowledge: () => void;
}) {
  useEffect(() => {
    onOpen();
  }, [onOpen]);

  return (
    <main className="my-6 space-y-5">
      <section
        aria-label="Medicine reminder"
        className="rounded-2xl bg-white border-2 border-amber-500 p-6 shadow-sm text-center space-y-4"
      >
        <p className="text-lg font-semibold text-amber-900">Dawai ka samay ho gaya hai</p>
        <h2 className="text-3xl font-bold text-stone-950">Amlodipine 5 mg</h2>
        <p className="text-lg text-stone-700">1 goli · Naashte ke baad · State: {reminderState}</p>

        {/* Single primary action per screen (SPEC R-6.5a, R-10.2) */}
        <button
          type="button"
          onClick={onAcknowledge}
          className="w-full min-h-[68px] rounded-2xl bg-teal-700 text-white text-2xl font-bold hover:bg-teal-800 focus:outline-none focus:ring-4 focus:ring-teal-300"
        >
          ठीक है / OK
        </button>

        {reminderState === "acknowledged" && (
          <p className="text-lg text-teal-900 bg-teal-50 rounded-xl p-3">
            Alarm band hua. Dawai abhi &quot;taken&quot; mark nahi hui hai — camera sirf aapki
            sahamiati se khulega (M9A/M9).
          </p>
        )}
      </section>
      <Link to="/elder" className="block text-center text-lg text-teal-900 underline min-h-[48px]">
        Home par wapas jayein
      </Link>
    </main>
  );
}

function ElderConversationScreen({
  lastReply,
  showTranscript,
  onToggleTranscript,
  transcript
}: {
  lastReply: string;
  showTranscript: boolean;
  onToggleTranscript: () => void;
  transcript: Array<{ role: "elder" | "saathi"; text: string }>;
}) {
  return (
    <main className="my-6 space-y-4">
      <section className="rounded-2xl bg-white border-2 border-teal-700 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-2xl font-bold text-teal-900">Saathi</h2>
          <button
            type="button"
            onClick={onToggleTranscript}
            className="min-h-[48px] px-4 rounded-xl border border-stone-300 text-lg font-medium"
          >
            {showTranscript ? "Transcript chhupayein" : "Transcript dikhayein"}
          </button>
        </div>

        <p className="text-xl text-stone-900 bg-amber-50 rounded-xl p-4">{lastReply}</p>

        {showTranscript && (
          <ul className="space-y-2 text-lg" aria-label="Conversation transcript">
            {transcript.length === 0 ? (
              <li className="text-stone-600">Neeche &quot;Boliye&quot; dabayein.</li>
            ) : (
              transcript.map((item, i) => (
                <li key={i} className="rounded-lg bg-stone-100 p-3">
                  <strong>{item.role === "elder" ? "Aap: " : "Saathi: "}</strong>
                  {item.text}
                </li>
              ))
            )}
          </ul>
        )}
      </section>
      <Link to="/elder" className="block text-center text-lg text-teal-900 underline min-h-[48px]">
        Home par wapas jayein
      </Link>
    </main>
  );
}

export function ElderShell() {
  const navigate = useNavigate();
  const llm = useMemo(() => new MockLLMAdapter(), []);
  const stt = useMemo(() => new MockSttTtsAdapter(), []);

  const [reminderState, setReminderState] = useState<ReminderState>("sent");
  const [online, setOnline] = useState<boolean>(
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [listening, setListening] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [lastReply, setLastReply] = useState("Namaste! Main Saathi hoon. Boliye, kya madad karoon?");
  const [transcript, setTranscript] = useState<Array<{ role: "elder" | "saathi"; text: string }>>([]);

  // SOS 2-second hold-to-cancel countdown (SPEC R-7.6)
  const [sosPending, setSosPending] = useState(false);
  const [sosSent, setSosSent] = useState(false);
  const sosTimer = useRef<number | null>(null);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const handleOpenReminder = () => {
    setReminderState((prev) => transitionReminderState(prev, { type: "OPEN" }).nextState);
  };

  const handleAckReminder = () => {
    setReminderState((prev) => transitionReminderState(prev, { type: "ACKNOWLEDGE" }).nextState);
  };

  const handleMicPress = async () => {
    setListening(true);
    const spoken = await stt.transcribe(new Uint8Array([1, 2, 3]), "hi");
    const reply = await llm.generate({
      systemPrompt: "saathi",
      userMessage: spoken.text,
      locale: "hi"
    });
    await stt.synthesize(reply.text, "hi");
    setLastReply(reply.text);
    setTranscript((prev) => [
      ...prev,
      { role: "elder", text: spoken.text },
      { role: "saathi", text: reply.text }
    ]);
    setListening(false);
    navigate("/elder/chat");
  };

  const handleSosTap = () => {
    setSosSent(false);
    setSosPending(true);
    if (sosTimer.current) window.clearTimeout(sosTimer.current);
    sosTimer.current = window.setTimeout(() => {
      setSosPending(false);
      setSosSent(true);
    }, 2000);
  };

  const handleCancelSos = () => {
    if (sosTimer.current) {
      window.clearTimeout(sosTimer.current);
      sosTimer.current = null;
    }
    setSosPending(false);
  };

  return (
    <RequireElderDevice>
      <div className="min-h-screen bg-amber-50 text-stone-950 flex flex-col justify-between p-5 pb-36">
        <header className="space-y-2">
          {!online && (
            <div
              role="status"
              className="rounded-xl bg-amber-200 text-amber-950 px-4 py-2 text-lg font-semibold"
            >
              Offline mode — local reminders chalu hain; sync baad mein hoga.
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-2xl font-bold text-teal-900">Namaste, Amma</h1>
              <p className="text-lg text-stone-700">Main Saathi hoon — aapki madad ke liye.</p>
            </div>
            <span className="text-base font-medium bg-emerald-100 text-emerald-900 px-3 py-1 rounded-full">
              {online ? "Connected" : "Offline"}
            </span>
          </div>
        </header>

        {sosPending && (
          <div
            role="alert"
            className="mt-4 rounded-2xl bg-red-700 text-white p-5 text-center space-y-3"
          >
            <p className="text-xl font-bold">Emergency SOS 2 second mein bheja jayega!</p>
            <button
              type="button"
              onClick={handleCancelSos}
              className="min-h-[56px] px-6 rounded-xl bg-white text-red-800 text-xl font-bold"
            >
              Rokein / Cancel
            </button>
          </div>
        )}

        {sosSent && (
          <div
            role="alert"
            className="mt-4 rounded-2xl bg-red-100 border-2 border-red-700 text-red-950 p-5 space-y-2"
          >
            <p className="text-xl font-bold">S4 Emergency Alert bhej diya gaya!</p>
            <p className="text-lg">
              Sabhi family members ko soochit kar diya hai. Emergency mein <strong>112</strong> call
              kijiye.
            </p>
          </div>
        )}

        <Routes>
          <Route index element={<ElderHome reminderState={reminderState} />} />
          <Route
            path="reminder"
            element={
              <ElderReminderScreen
                reminderState={reminderState}
                onOpen={handleOpenReminder}
                onAcknowledge={handleAckReminder}
              />
            }
          />
          <Route
            path="chat"
            element={
              <ElderConversationScreen
                lastReply={lastReply}
                showTranscript={showTranscript}
                onToggleTranscript={() => setShowTranscript((v) => !v)}
                transcript={transcript}
              />
            }
          />
        </Routes>

        <footer className="text-center text-lg text-stone-700">
          Assistive tool, not a medical device. Emergency mein 112.
        </footer>

        {/* Persistent mic + SOS on EVERY /elder screen (SPEC R-10.3 & R-7.6). Zero settings UI. */}
        <nav
          aria-label="Quick voice and emergency controls"
          className="fixed bottom-0 inset-x-0 bg-white/95 border-t border-stone-300 px-5 py-3 flex items-center justify-center gap-6"
        >
          <button
            type="button"
            onClick={handleMicPress}
            className={`h-[72px] min-w-[150px] px-6 rounded-full text-white text-xl font-bold shadow-md focus:outline-none focus:ring-4 focus:ring-teal-300 ${
              listening ? "bg-amber-600" : "bg-teal-700 hover:bg-teal-800"
            }`}
          >
            {listening ? "Sun raha..." : "Boliye"}
          </button>
          <button
            type="button"
            onClick={handleSosTap}
            className="h-[72px] min-w-[100px] px-5 rounded-full bg-red-700 text-white text-xl font-bold shadow-md hover:bg-red-800 focus:outline-none focus:ring-4 focus:ring-red-300"
          >
            SOS
          </button>
        </nav>
      </div>
    </RequireElderDevice>
  );
}
