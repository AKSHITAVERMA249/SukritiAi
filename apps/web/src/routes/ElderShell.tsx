import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Route, Routes, useNavigate } from "react-router-dom";
import {
  MockLLMAdapter,
  MockSttTtsAdapter,
  transitionReminderState,
  type ReminderState
} from "@smriti/shared";
import { RequireElderDevice } from "../auth/RouteGuards";

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function getAgentsBaseUrl(): string {
  const raw = (import.meta.env.VITE_AGENTS_BASE_URL as string | undefined)?.trim();
  if (raw) return raw.replace(/\/+$/, "");
  // Same-origin Vercel /api default in production; local FastAPI in dev
  return import.meta.env.PROD ? "/api" : "http://127.0.0.1:8000";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("audio_read_failed"));
    reader.readAsDataURL(blob);
  });
}

async function playSarvamTts(text: string): Promise<boolean> {
  try {
    const res = await fetch(`${getAgentsBaseUrl()}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, locale: "hi" })
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { audio_base64?: string; mime_type?: string; provider?: string };
    if (!data.audio_base64 || data.provider === "mock") return false;
    const audio = new Audio(`data:${data.mime_type ?? "audio/wav"};base64,${data.audio_base64}`);
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

function speakReply(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "hi-IN";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore TTS errors on restricted browsers
  }
}

/** Synthesizes a loud two-tone medicine alarm chime via Web Audio API (works offline, zero MP3 needed). */
function playAlarmChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.25);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.5);
    gain.gain.setValueAtTime(0.35, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.85);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.9);
    window.setTimeout(() => void ctx.close(), 1000);
  } catch {
    // AudioContext may require a prior user gesture
  }
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([400, 200, 400]);
    }
  } catch {
    // Vibration not supported on desktop
  }
}

function ElderHome({
  reminderState,
  alarmCountdown,
  onStartDemoAlarm
}: {
  reminderState: ReminderState;
  alarmCountdown: number | null;
  onStartDemoAlarm: (seconds: number, label: string) => void;
}) {
  const [medLabel, setMedLabel] = useState("Amlodipine 5 mg (BP)");
  const [secondsInput, setSecondsInput] = useState(5);

  return (
    <main className="my-6 space-y-5">
      <section
        aria-label="Aaj ki dawai"
        className="rounded-2xl bg-white border-2 border-teal-700 p-6 shadow-sm space-y-3"
      >
        <p className="text-lg font-semibold text-teal-900">Agli dawai · 08:30 AM</p>
        <p className="text-2xl font-bold text-stone-950">{medLabel}</p>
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

      <section
        aria-label="Live Alarm Test"
        className="rounded-2xl bg-white border-2 border-amber-500 p-5 shadow-sm space-y-3"
      >
        <p className="text-lg font-bold text-amber-900">Live Alarm Demo</p>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Medicine name"
            value={medLabel}
            onChange={(e) => setMedLabel(e.target.value)}
            className="flex-1 min-w-[160px] min-h-[48px] rounded-xl border border-stone-300 px-3 text-lg"
          />
          <input
            aria-label="Alarm seconds"
            type="number"
            min={1}
            max={300}
            value={secondsInput}
            onChange={(e) => setSecondsInput(Math.max(1, Number(e.target.value) || 5))}
            className="w-24 min-h-[48px] rounded-xl border border-stone-300 px-3 text-lg"
          />
        </div>
        <button
          type="button"
          onClick={() => onStartDemoAlarm(secondsInput, medLabel)}
          className="w-full min-h-[56px] rounded-xl bg-amber-600 text-white text-xl font-bold hover:bg-amber-700"
        >
          {alarmCountdown !== null
            ? `Alarm bajne mein ${alarmCountdown}s...`
            : `Test Alarm (${secondsInput}s)`}
        </button>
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
  transcript,
  onSendText,
  sttNotice
}: {
  lastReply: string;
  showTranscript: boolean;
  onToggleTranscript: () => void;
  transcript: Array<{ role: "elder" | "saathi"; text: string }>;
  onSendText: (text: string) => void;
  sttNotice: string | null;
}) {
  const [typed, setTyped] = useState("");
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

        {sttNotice && (
          <p role="status" className="text-base text-amber-950 bg-amber-100 rounded-xl p-3">
            {sttNotice}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!typed.trim()) return;
            onSendText(typed.trim());
            setTyped("");
          }}
          className="flex gap-2"
        >
          <input
            aria-label="Poochiye ya likhein"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Yahan likhein (e.g. seene mein dard)"
            className="flex-1 min-h-[52px] rounded-xl border border-stone-300 px-3 text-lg"
          />
          <button
            type="submit"
            className="min-h-[52px] px-5 rounded-xl bg-teal-700 text-white text-lg font-bold"
          >
            Bhejein
          </button>
        </form>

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
  const [sttNotice, setSttNotice] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [lastReply, setLastReply] = useState("Namaste! Main Saathi hoon. Boliye, kya madad karoon?");
  const [transcript, setTranscript] = useState<Array<{ role: "elder" | "saathi"; text: string }>>([]);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // SOS 2-second hold-to-cancel countdown (SPEC R-7.6)
  const [sosPending, setSosPending] = useState(false);
  const [sosSent, setSosSent] = useState(false);
  const sosTimer = useRef<number | null>(null);

  // Live repeating medicine alarm (countdown -> chime + vibration + Hindi voice until OK)
  const [alarmCountdown, setAlarmCountdown] = useState<number | null>(null);
  const [alarmRinging, setAlarmRinging] = useState(false);
  const [activeAlarmLabel, setActiveAlarmLabel] = useState("Amlodipine 5 mg (BP)");
  const alarmTickRef = useRef<number | null>(null);
  const alarmRepeatRef = useRef<number | null>(null);

  const stopAlarmLoop = () => {
    if (alarmRepeatRef.current) {
      window.clearInterval(alarmRepeatRef.current);
      alarmRepeatRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setAlarmRinging(false);
  };

  const triggerRingingAlarm = (label: string) => {
    setActiveAlarmLabel(label);
    setReminderState("sent");
    setAlarmRinging(true);
    const prompt = `Amma, ${label} lene ka time ho gaya hai!`;
    playAlarmChime();
    speakReply(prompt);
    void playSarvamTts(prompt);
    if (alarmRepeatRef.current) window.clearInterval(alarmRepeatRef.current);
    alarmRepeatRef.current = window.setInterval(() => {
      playAlarmChime();
      speakReply(prompt);
    }, 4500);
  };

  const startDemoAlarm = (seconds: number, label: string) => {
    if (alarmTickRef.current) window.clearInterval(alarmTickRef.current);
    stopAlarmLoop();
    setActiveAlarmLabel(label);
    setAlarmCountdown(seconds);
    // Unlock audio on user gesture
    playAlarmChime();
    let left = seconds;
    alarmTickRef.current = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        if (alarmTickRef.current) {
          window.clearInterval(alarmTickRef.current);
          alarmTickRef.current = null;
        }
        setAlarmCountdown(null);
        triggerRingingAlarm(label);
      } else {
        setAlarmCountdown(left);
      }
    }, 1000);
  };

  useEffect(() => {
    return () => {
      if (alarmTickRef.current) window.clearInterval(alarmTickRef.current);
      if (alarmRepeatRef.current) window.clearInterval(alarmRepeatRef.current);
    };
  }, []);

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
    stopAlarmLoop();
    setReminderState((prev) => transitionReminderState(prev, { type: "ACKNOWLEDGE" }).nextState);
  };

  const handleUtterance = async (text: string) => {
    let replyText = "";
    const agentsUrl = (import.meta.env.VITE_AGENTS_BASE_URL as string | undefined)?.trim();
    if (agentsUrl && typeof fetch !== "undefined") {
      try {
        const res = await fetch(`${agentsUrl.replace(/\/+$/, "")}/orchestrate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            elder_id: "20000000-0000-0000-0000-000000000001",
            trigger: "elder_utterance",
            text,
            locale: "hi"
          })
        });
        if (res.ok) {
          const data = (await res.json()) as {
            reply_text?: string;
            interrupted_by_safety?: boolean;
            safety_verdict?: { severity?: string };
          };
          replyText = data.reply_text ?? "";
          if (data.interrupted_by_safety && data.safety_verdict?.severity === "S4") {
            setSosSent(true);
          }
        }
      } catch {
        // Backend offline -> fall back to local mock reply
      }
    }
    if (!replyText) {
      const reply = await llm.generate({
        systemPrompt: "saathi",
        userMessage: text,
        locale: "hi"
      });
      replyText = reply.text;
    }
    const playedSarvam = await playSarvamTts(replyText);
    if (!playedSarvam) {
      speakReply(replyText);
    }
    setLastReply(replyText);
    setTranscript((prev) => [
      ...prev,
      { role: "elder", text },
      { role: "saathi", text: replyText }
    ]);
    navigate("/elder/chat");
  };

  const handleMicPress = async () => {
    // Stop active MediaRecorder -> send recorded audio to backend Gemini /stt
    if (listening && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setListening(false);
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    // Primary path: MediaRecorder -> FastAPI /stt (Gemini) -> /orchestrate -> /tts (Sarvam)
    if (
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof MediaRecorder !== "undefined"
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];
        mediaRecorderRef.current = recorder;
        setSttNotice("Record ho raha hai... bolkar dobara 'Sun raha...' dabayein.");
        setListening(true);
        navigate("/elder/chat");

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          void (async () => {
            try {
              const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
              const audioBase64 = await blobToBase64(blob);
              setSttNotice("Gemini STT se transcript ban raha hai...");
              const res = await fetch(`${getAgentsBaseUrl()}/stt`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  audio_base64: audioBase64,
                  mime_type: blob.type || "audio/webm",
                  locale: "hi"
                })
              });
              if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
              }
              const data = (await res.json()) as { transcript?: string };
              const text = data.transcript?.trim() ?? "";
              if (!text) {
                setSttNotice("Awaaz clear nahi aayi. Dobara try karein ya neeche likhein.");
                return;
              }
              setSttNotice(null);
              await handleUtterance(text);
            } catch {
              setSttNotice("Backend /stt reachable nahi hai. Neeche likh kar bhej sakte hain.");
            }
          })();
        };
        recorder.start();
        return;
      } catch {
        setSttNotice("Mic permission denied. Neeche likh kar bhej sakte hain.");
        setListening(false);
        return;
      }
    }

    // Fallback for browsers without MediaRecorder (e.g., jsdom tests)
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setListening(true);
      setSttNotice("Browser mic STT unavailable — fallback demo voice input used.");
      const spoken = await stt.transcribe(new Uint8Array([1, 2, 3]), "hi");
      await handleUtterance(spoken.text);
      setListening(false);
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = "hi-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;
      setSttNotice("Sun raha hoon... Hindi ya English mein bolein.");
      setListening(true);
      rec.onresult = (event) => {
        const spokenText = event.results[0]?.[0]?.transcript?.trim() ?? "";
        if (spokenText) {
          setSttNotice(null);
          void handleUtterance(spokenText);
        }
      };
      rec.onerror = (event) => {
        setSttNotice(`Mic/STT error: ${event.error}. Neeche likh kar bhej sakte hain.`);
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
      };
      rec.start();
      navigate("/elder/chat");
    } catch {
      setSttNotice("Mic start nahi hua. Browser mic permission allow karein ya neeche likhein.");
      setListening(false);
    }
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

        {alarmRinging && (
          <div
            role="alertdialog"
            aria-label="Medicine alarm ringing"
            className="fixed inset-0 z-50 bg-amber-50 flex flex-col items-center justify-center p-6 text-center space-y-6"
          >
            <p className="text-2xl font-bold text-amber-800 animate-pulse">
              Alarm Baj Raha Hai!
            </p>
            <h2 className="text-4xl font-extrabold text-stone-950">{activeAlarmLabel}</h2>
            <p className="text-2xl text-stone-800">
              अम्मा, दवाई ले लो, टाइम हो गया है।
            </p>
            <button
              type="button"
              onClick={() => {
                handleAckReminder();
                navigate("/elder/reminder");
              }}
              className="w-full max-w-sm min-h-[76px] rounded-2xl bg-teal-700 text-white text-3xl font-bold shadow-lg hover:bg-teal-800"
            >
              ठीक है / OK
            </button>
          </div>
        )}

        <Routes>
          <Route
            index
            element={
              <ElderHome
                reminderState={reminderState}
                alarmCountdown={alarmCountdown}
                onStartDemoAlarm={startDemoAlarm}
              />
            }
          />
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
                onSendText={(txt) => void handleUtterance(txt)}
                sttNotice={sttNotice}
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
