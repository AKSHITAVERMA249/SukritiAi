import {MemoryConsent} from "./MemoryConsent";
import {memoryHeaders} from "../lib/memory";
import { guide, speakGuide } from "../lib/intake";
import { estimateHummingPace, recordSpeech } from "../lib/voiceInput";
import { alarmMedicines, android, syncDaily, syncEmergencyContacts } from "../lib/android";
import { useSetup } from "../lib/demoProfile";
import { currentDose, send, startRehearsal, useRoom } from "../lib/rehearsal";
import { CameraPreview } from "./CameraPreview";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  transitionReminderState,
  type ReminderState
} from "@smriti/shared";
import { RequireElderDevice } from "../auth/RouteGuards";
import { useAuth } from "../auth/AuthContext";
import { touchDeviceHeartbeatLive } from "../lib/liveData";

interface BrowserSpeechRecognition {
  lang: string;
  continuous?: boolean;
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

function emergencyDeliveryMessage(alert: { database?: string; delivery?: string; contacts?: number }): string {
  if (alert.delivery === "sent") return "Emergency message sent to your family.";
  if (alert.delivery === "simulated") return "Emergency flow started. Family messaging is disabled on the live service.";
  if (alert.delivery === "no_contacts" || !alert.contacts) return "No emergency contacts are configured. Dial 112 if this is urgent.";
  if (alert.delivery === "pending") return "Emergency alert started. Family delivery is pending.";
  if (alert.database === "saved") return "Emergency alert saved, but family delivery failed.";
  return "Emergency flow started, but remote family delivery could not be confirmed.";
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

let activeTtsAudio: HTMLAudioElement | null = null;

function stopActiveSpeech(): void {
  if (activeTtsAudio) {
    try {
      activeTtsAudio.pause();
      activeTtsAudio.src = "";
    } catch {
      // Ignore cleanup errors
    }
    activeTtsAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore TTS cancel errors
    }
  }
}

async function playBase64Audio(audioBase64: string, mimeType = "audio/mpeg"): Promise<boolean> {
  try {
    stopActiveSpeech();
    const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
    activeTtsAudio = audio;
    audio.onended = () => {
      if (activeTtsAudio === audio) activeTtsAudio = null;
    };
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

async function playSarvamTts(text: string): Promise<boolean> {
  try {
    const res = await fetch(`${getAgentsBaseUrl()}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ text, locale: "hi" })
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { audio_base64?: string; mime_type?: string; provider?: string };
    if (!data.audio_base64 || data.provider === "mock") return false;
    return await playBase64Audio(data.audio_base64, data.mime_type ?? "audio/mpeg");
  } catch {
    return false;
  }
}

function speakReply(text: string): void {
  // Keep fallback replies on the same Sarvam Ritu voice as normal replies.
  void playSarvamTts(text);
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
  medLabel,
  setMedLabel,
  alarmCountdown,
  onStartDemoAlarm
}: {
  reminderState: ReminderState;
  medLabel: string;
  setMedLabel: (label: string) => void;
  alarmCountdown: number | null;
  onStartDemoAlarm: (seconds: number, label: string) => void;
}) {

  const setup = useSetup();
  const [secondsInput, setSecondsInput] = useState(5);

  return (
    <main className="my-6 space-y-5">
      <section
        aria-label="Aaj ki dawai"
        className="rounded-2xl bg-white border-2 border-teal-700 p-6 shadow-sm space-y-3"
      >
        <p className="text-lg font-semibold text-teal-900">दवाई का समय · {setup?.medicines.find(m => m.label === medLabel)?.times.join(", ") ?? "08:30 AM"}</p>
        <p className="text-2xl font-bold text-stone-950">{medLabel}</p>
        <p className="text-lg text-stone-700">
          {["self_reported","guardian_confirmed"].includes(reminderState) ? "दवाई दर्ज हो गई है" : "डेमो रिमाइंडर"}
        </p>
        <Link
          to="/elder/reminder"
          className="inline-flex items-center justify-center w-full min-h-[56px] rounded-xl bg-teal-700 text-white text-xl font-bold hover:bg-teal-800"
        >
          दवाई देखें
        </Link>
      </section>

      <Link
        to="/elder/chat"
        className="flex items-center justify-center w-full min-h-[56px] rounded-2xl bg-white border-2 border-stone-300 text-stone-900 text-xl font-semibold hover:bg-stone-50"
      >
        साथी से बात करें
      </Link>
      <details
        aria-label="Live Alarm Test"
        className="rounded-2xl bg-white border-2 border-amber-500 p-5 shadow-sm space-y-3"
      >
        <summary className="cursor-pointer text-lg font-bold text-amber-950 min-h-12 py-2">डेमो अलार्म / Test alarm settings</summary>
        {android && <nav className="flex flex-wrap gap-5 py-3 text-teal-900 underline">
          <Link to="/guardian/onboarding">Daily medicine setup</Link>
          <Link to="/demo">Share with guardian</Link>
        </nav>}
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
            onChange={(e) => setSecondsInput(Math.min(300, Math.max(1, Math.round(Number(e.target.value)) || 5)))}
            className="w-24 min-h-[48px] rounded-xl border border-stone-300 px-3 text-lg"
          />
        </div>
        <button
          type="button"
          disabled={!medLabel.trim() || alarmCountdown !== null}
          onClick={() => onStartDemoAlarm(secondsInput, medLabel)}
          className="w-full min-h-[56px] rounded-xl bg-amber-800 text-white text-xl font-bold hover:bg-amber-700"
        >
          {alarmCountdown !== null
            ? `Alarm bajne mein ${alarmCountdown}s...`
            : `Test Alarm (${secondsInput}s)`}
        </button>
      </details>

    </main>
  );
}

function ElderReminderScreen({
  label, camera, closeCamera,
  reminderState, step, total,
  onOpen,
  onAcknowledge
}: {
  reminderState: ReminderState;
  label: string;
  camera: boolean;
  closeCamera: () => void;
  onOpen: () => void;
  onAcknowledge: () => void;
  step: number;
  total: number;
}) {
  const data = useRoom();
  const setup = useSetup();
  useEffect(() => {
    if (data.dose === "mismatch") guide("wrong");
    else if (data.identity === "Face did not match") guide("nomatch");
    else if (data.dose === "self_reported" && data.verification.includes("Hand-to-mouth")) {
      speakGuide("अम्मा, मैंने आपके बेटे को बता दिया है कि आपने दवाई ले ली है।");
    } else if (data.dose === "self_reported" || data.dose === "guardian_confirmed") {
      guide("done");
    }
    return () => {
      if (!(data.dose === "self_reported" && data.verification.includes("Hand-to-mouth"))) {
        guide();
      }
    };
  }, [data.dose, data.identity, data.verification]);
  useEffect(() => {
    onOpen();
  }, [onOpen]);

  const cameraEnabled = setup?.camera !== false;
  const allowFace = setup?.face === true;
  const faceFailed = data.identity === "Face did not match";
  const labelMismatch = data.dose === "mismatch" || data.verification === "mismatch";
  const labelUnclear = data.verification === "Label unclear";
  const motionSeen = data.verification.includes("Hand-to-mouth");
  const motionUnclear = data.verification.includes("Motion unclear");
  const facePassed = !allowFace || data.identity === "Face matched on device";
  const labelPassed = data.verification.includes("Package label matched");
  const verificationDone =
    !camera && (
      faceFailed ||
      labelMismatch ||
      labelUnclear ||
      motionSeen ||
      motionUnclear ||
      (!allowFace && labelPassed)
    );
  const cameraVerifiedYes =
    verificationDone &&
    !faceFailed &&
    !labelMismatch &&
    !labelUnclear &&
    !motionUnclear &&
    facePassed &&
    (motionSeen || (!allowFace && labelPassed));
  const cameraVerifiedNo =
    verificationDone && (faceFailed || labelMismatch || labelUnclear || motionUnclear);
  const alreadyRecorded = ["self_reported","guardian_confirmed"].includes(data.dose);

  return (
    <main className="my-6 space-y-5">
      <section
        aria-label="Medicine reminder"
        className="rounded-2xl bg-white border-2 border-amber-500 p-6 shadow-sm text-center space-y-4"
      >
        <p className="text-lg font-semibold text-amber-900">दवाई {step} / {total}</p>
        <h2 className="text-3xl font-bold break-words">{label}</h2>
        {alreadyRecorded ? (
          <div role="status" className="rounded-2xl bg-emerald-50 border-2 border-emerald-600 p-5 text-left space-y-2">
            <p className="text-2xl font-extrabold text-emerald-900">
              ✓ अम्मा, मैंने आपके बेटे को बता दिया है कि आपने दवाई ले ली है।
            </p>
            <p className="text-base text-emerald-950">
              डेमो: परिवार के डैशबोर्ड में दर्ज हुआ। (निगलना कैमरे से पक्का नहीं किया जा सकता।)
            </p>
          </div>
        )
          : camera ? <CameraPreview key={data.due} doseId={data.due} label={label} step={step} total={total} onClose={closeCamera} />
          : cameraVerifiedYes ? (
            <div role="status" className="rounded-2xl bg-emerald-50 border-2 border-emerald-600 p-5 text-left space-y-2">
              <p className="text-2xl font-extrabold text-emerald-900">
                ✓ अम्मा, मैंने आपके बेटे को बता दिया है कि आपने दवाई ले ली है।
              </p>
              <p className="text-base text-emerald-950">
                {!allowFace
                  ? "दवाई का लेबल कैमरे से जाँचा गया। डेमो: परिवार के डैशबोर्ड में दर्ज हुआ।"
                  : "चेहरा, दवाई का लेबल और लेने की प्रक्रिया कैमरे से जाँची गई। (निगलना कैमरे से पक्का नहीं किया जा सकता।)"}
              </p>
            </div>
          )
          : cameraVerifiedNo ? (
            <div role="alert" className="rounded-2xl bg-red-50 border-2 border-red-700 p-5 space-y-2">
              <p className="text-2xl font-extrabold text-red-900">नहीं (No) • वेरिफिकेशन सफल नहीं हुआ</p>
              {faceFailed && <p className="text-lg text-red-950">चेहरा नहीं मिला। परिवार से जाँच करवाएँ।</p>}
              {labelMismatch && <p className="text-lg text-red-950">दवाई या मात्रा अलग है। परिवार से संपर्क करें।</p>}
              {labelUnclear && <p className="text-lg text-red-950">दवाई का लेबल साफ़ नहीं पढ़ा जा सका। दोबारा कैमरा खोलें।</p>}
              {motionUnclear && <p className="text-lg text-red-950">कैमरे से पुष्टि नहीं हुई। दोबारा दवा न लें।</p>}
              {(labelUnclear || motionUnclear) && !faceFailed && !labelMismatch && (
                <button type="button" onClick={onAcknowledge}
                  className="mt-2 w-full min-h-[56px] rounded-xl bg-teal-800 text-white text-xl font-bold">
                  दोबारा कैमरा जाँचें
                </button>
              )}
            </div>
          )
          : (
          <>
            <p className="text-lg">{!cameraEnabled ? "कैमरा बंद है।" : "OK दबाने पर कैमरा खुलेगा। पूरी जाँच के बाद हाँ या नहीं अपने आप दिखेगा। वीडियो सेव नहीं होगा।"}</p>
            <button type="button" onClick={onAcknowledge}
              className="w-full min-h-[68px] rounded-2xl bg-teal-800 text-white text-2xl font-bold">
              ठीक है / OK
            </button>
          </>
        )}
        {!camera && !alreadyRecorded && reminderState === "acknowledged" && (cameraVerifiedYes || !cameraEnabled) && (
          <button className="w-full min-h-14 text-xl font-bold text-teal-900 rounded-xl border-2 border-teal-800"
            onClick={() => { closeCamera(); send("report", data.due); }}>मैंने दवाई ले ली है</button>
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
  webSources,
  webSearchSuggestionHtml,
  showTranscript,
  onToggleTranscript,
  onClearChat,
  transcript,
  onSendText,
  sttNotice
}: {
  lastReply: string;
  webSources: Array<{title:string;url:string}>;
  webSearchSuggestionHtml: string | null;
  showTranscript: boolean;
  onToggleTranscript: () => void;
  onClearChat: () => void;
  transcript: Array<{ role: "elder" | "saathi"; text: string }>;
  onSendText: (text: string) => void;
  sttNotice: string | null;
}) {
  const [typed, setTyped] = useState("");
  return (
    <main className="my-6 space-y-4">
      <section className="rounded-2xl bg-white border-2 border-teal-700 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-2xl font-bold text-teal-900">Saathi</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClearChat}
              className="min-h-[48px] px-3 rounded-xl border border-teal-700 text-teal-900 text-base font-medium"
            >
              नई बातचीत
            </button>
            <button
              type="button"
              onClick={onToggleTranscript}
              className="min-h-[48px] px-3 rounded-xl border border-stone-300 text-base font-medium"
            >
              {showTranscript ? "Transcript chhupayein" : "Transcript dikhayein"}
            </button>
          </div>
        </div>

        <p className="text-xl text-stone-900 bg-amber-50 rounded-xl p-4">{lastReply}</p>

        {webSources.length > 0 && (
          <div className="rounded-xl border border-stone-300 bg-white p-3">
            <p className="font-bold text-stone-800">जानकारी के स्रोत</p>
            <ul className="list-disc pl-6 text-base">
              {webSources.map((source, i) => (
                <li key={source.url || i}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-teal-900 underline">
                    {source.title || source.url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {webSearchSuggestionHtml && (
          <iframe
            title="Google Search suggestion"
            sandbox="allow-popups"
            srcDoc={webSearchSuggestionHtml}
            className="w-full min-h-14 border-0"
          />
        )}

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
            className="min-w-0 flex-1 min-h-[52px] rounded-xl border border-stone-300 px-3 text-lg"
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
  const { elderId } = useAuth();
  const data = useRoom();
  const setup = useSetup();
  const navigate = useNavigate();
  const location = useLocation();


  const [reminderState, setReminderState] = useState<ReminderState>("sent");
  const [online, setOnline] = useState<boolean>(
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [voice,setVoice] = useState("off");
  const handsFree = voice !== "off" && voice !== "error";
  useEffect(() => {
    if (!android) return;
    const refresh = () => {
      if (!android) return;
      setVoice(android.voiceState());
      const report = android.takeReport();
      if (report && currentDose() === report) send("spoken_report",report);
      const alert = android.pendingAlert();
      if (alert) {
        send(alert === "S4" ? "symptom" : "urgent",undefined,true);
        if (alert === "S4") {
          setSosStatus("Critical symptom detected. Tap the 112 dial button if you need emergency help.");
          setSosSent(true);
        }
      }
    };
    refresh();
    const timer = window.setInterval(refresh,750);
    return () => clearInterval(timer);
  },[]);
  const [listening, setListening] = useState(false);
  const [sttNotice, setSttNotice] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [lastReply, setLastReply] = useState("अरे नमस्ते अम्मा जी! मैं सुकृति हूँ। बताइए, आज क्या बात करें?");
  const [lastWebSources, setLastWebSources] = useState<Array<{title:string;url:string}>>([]);
  const [webSearchSuggestionHtml, setWebSearchSuggestionHtml] = useState<string | null>(null);
  const chatStorageKey = `sukriti.chat.${elderId}`;
  const [transcript, setTranscript] = useState<Array<{ role: "elder" | "saathi"; text: string }>>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = JSON.parse(window.localStorage.getItem(`sukriti.chat.${elderId}`) ?? "[]");
      if (!Array.isArray(saved)) return [];
      return saved
        .filter(
          (item): item is { role: "elder" | "saathi"; text: string } =>
            item &&
            (item.role === "elder" || item.role === "saathi") &&
            typeof item.text === "string"
        )
        .slice(-20);
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(chatStorageKey, JSON.stringify(transcript.slice(-20)));
    } catch {
      // Ignore storage quota errors
    }
  }, [chatStorageKey, transcript]);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const micSession = useRef<AbortController | null>(null);
  const stopRecording = useRef<(() => void) | null>(null);
  const [micBusy, setMicBusy] = useState(false);

  // SOS 2-second hold-to-cancel countdown (SPEC R-7.6)
  const [sosPending, setSosPending] = useState(false);
  const [sosSent, setSosSent] = useState(false);
  const [sosStatus, setSosStatus] = useState("");
  const sosTimer = useRef<number | null>(null);

  // Live repeating medicine alarm (countdown -> chime + vibration + Hindi voice until OK)
  const [alarmCountdown, setAlarmCountdown] = useState<number | null>(null);
  const [alarmRinging, setAlarmRinging] = useState(false);
  const [activeAlarmLabel, setActiveAlarmLabel] = useState(setup?.medicines[0]?.label ?? "Amlodipine 5 mg (BP)");
  const [activeMedicines, setActiveMedicines] = useState<string[]>([setup?.medicines[0]?.label ?? "Amlodipine 5 mg (BP)"]);
  const [medicineIndex, setMedicineIndex] = useState(0);
  const autoAdvancedDose = useRef("");
  const chooseAlarm = (label: string) => {
    const medicines = alarmMedicines(label);
    setActiveMedicines(medicines.length ? medicines : [label]);
    setMedicineIndex(0);
    autoAdvancedDose.current = "";
    setActiveAlarmLabel(medicines.join(" + ") || label);
  };
  const schedule = JSON.stringify(setup?.medicines ?? []);
  useEffect(() => {
    if (!setup?.camera) closeCamera();
  }, [setup?.camera]);
  useEffect(() => {
    if (android) {
      syncDaily(setup?.medicines ?? []);
      syncEmergencyContacts(setup?.guardian_contacts ?? []);
      return;
    }
    if (!setup?.medicines.length) return;
    function checkSchedule() {
      const now = new Date(Date.now() + 330 * 60000).toISOString();
      const time = now.slice(11,16);
      const labels = setup?.medicines.filter(m => m.times.includes(time)).map(m => m.label);
      if (!labels?.length || localStorage.getItem("sukriti.lastDue") === now.slice(0,16)) return;
      localStorage.setItem("sukriti.lastDue", now.slice(0,16));
      chooseAlarm(JSON.stringify(labels));
      send("due", labels[0]);
    }
    checkSchedule();
    const timer = window.setInterval(checkSchedule, 10000);
    return () => window.clearInterval(timer);
  }, [schedule]);
  useEffect(() => {
    if (!data.due || data.minutes >= 30 || ["missed","self_reported","guardian_confirmed","mismatch"].includes(data.dose)) return;
    const delay = data.dueAt + (data.minutes + 10) * 60000 - Date.now();
    const timer = window.setTimeout(() => send("advance"), Math.max(0,delay));
    return () => window.clearTimeout(timer);
  }, [data.dueAt, data.minutes, data.dose]);
  const [camera, setCamera] = useState(false);
  useEffect(() => {
    // Keep Saathi's hands-free mic available during camera guidance; only pause
    // it while the alarm itself is ringing to prevent its prompt from echoing.
    android?.medicine(Boolean(data.ring));
    return () => android?.medicine(false);
  },[data.ring]);
  const closeCamera = useCallback(() => setCamera(false), []);
  useEffect(() => {
    if (location.pathname.replace(/\/$/, "") !== "/elder/reminder") closeCamera();
  }, [location.pathname, closeCamera]);
  const nativeRinging = useRef(false);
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
    chooseAlarm(label);
    setReminderState("sent");
    setAlarmRinging(true);
    closeCamera();
    const prompt = "अम्मा, दवाई ले लो, टाइम हो गया है।";
    playAlarmChime();
    speakReply(prompt);

    if (alarmRepeatRef.current) window.clearInterval(alarmRepeatRef.current);
    alarmRepeatRef.current = window.setInterval(() => {
      playAlarmChime();
      speakReply(prompt);
    }, 4500);
  };

  useEffect(() => {
    if (data.ring && android && nativeRinging.current) setAlarmRinging(true);
    else if (data.ring) triggerRingingAlarm(activeAlarmLabel);
    else stopAlarmLoop();
    return stopAlarmLoop;
  }, [data.ring]);

  useEffect(() => {
    startRehearsal();
    send("heartbeat", undefined, true);
  }, []);

  const { activeDeviceSession, liveMode } = useAuth();
  useEffect(() => {
    const token = activeDeviceSession?.pairingToken;
    if (!liveMode || !token) return;
    void touchDeviceHeartbeatLive(token);
    const timer = window.setInterval(() => {
      void touchDeviceHeartbeatLive(token);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [activeDeviceSession?.pairingToken, liveMode]);

  useEffect(() => {
    if (data.verification === "mismatch" || ["self_reported", "guardian_confirmed", "missed"].includes(data.dose)) {
      closeCamera();
      if (nativeRinging.current) android?.stop();
      nativeRinging.current = false;
    }
    setReminderState(data.dose);
  }, [data.dose, data.verification, closeCamera]);

  useEffect(() => {
    if (data.dose !== "self_reported" || medicineIndex >= activeMedicines.length - 1 ||
        !data.due || autoAdvancedDose.current === data.due) return;
    autoAdvancedDose.current = data.due;
    const next = medicineIndex + 1;
    const timer = window.setTimeout(() => {
      speakReply(`${activeMedicines[medicineIndex]} की जाँच हो गई। अब दवाई ${next + 1}, कुल ${activeMedicines.length} में से: ${activeMedicines[next]}.`);
      setMedicineIndex(next);
      send("due", activeMedicines[next]);
      send("ack_dose", currentDose());
      setCamera(setup?.camera !== false);
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [data.dose, data.due, medicineIndex, activeMedicines, setup?.camera]);

  const startDemoAlarm = (seconds: number, label: string) => {
    if (alarmTickRef.current) window.clearInterval(alarmTickRef.current);
    stopAlarmLoop();
    chooseAlarm(label);
    setAlarmCountdown(seconds);
    if (android) {
      setAlarmCountdown(null);
      if (!android.test(seconds,label)) android.permissions();
      else {
        setAlarmCountdown(seconds);
        const until = Date.now() + seconds * 1000;
        alarmTickRef.current = window.setInterval(() => {
          const left = Math.ceil((until - Date.now()) / 1000);
          setAlarmCountdown(left > 0 ? left : null);
          if (left <= 0 && alarmTickRef.current) window.clearInterval(alarmTickRef.current);
        }, 500);
      }
      return;
    }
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
        send("due", activeMedicines[0]);
      } else {
        setAlarmCountdown(left);
      }
    }, 1000);
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      micSession.current?.abort();
      if (sosTimer.current) window.clearTimeout(sosTimer.current);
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

  const handleOpenReminder = useCallback(() => {
    setReminderState((prev) => transitionReminderState(prev, { type: "OPEN" }).nextState);
  }, []);

  const handleAckReminder = () => {
    android?.stop();
    nativeRinging.current = false;
    stopAlarmLoop();
    if (alarmTickRef.current) window.clearInterval(alarmTickRef.current);
    setAlarmCountdown(null);
    if (!data.due) send("due", activeMedicines[0]);
    send("ack_dose", currentDose());
    setCamera(setup?.camera !== false);
    setReminderState((prev) => transitionReminderState(prev, { type: "ACKNOWLEDGE" }).nextState);
  };
  const ackFromVoiceRef = useRef<() => void>(() => {});
  ackFromVoiceRef.current = () => {
    handleAckReminder();
    navigate("/elder/reminder");
  };

  useEffect(() => {
    if (!alarmRinging) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    let active = true;
    const ackRe =
      /हाँ|हां|ले\s*रही|ले\s*रहा|ले\s*लूंग|ठीक\s*है|ओके|\b(haan|han|yes|ok|okay|le\s*rahi|le\s*raha|dawai\s*le)\b/i;
    let rec: BrowserSpeechRecognition | null = null;
    try {
      rec = new Ctor();
      rec.lang = "hi-IN";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 2;
      rec.onresult = (event) => {
        if (!active) return;
        for (let i = 0; i < event.results.length; i++) {
          const phrase = event.results[i]?.[0]?.transcript?.trim() ?? "";
          if (ackRe.test(phrase)) {
            active = false;
            try { rec?.stop(); } catch { /* ignore */ }
            ackFromVoiceRef.current();
            return;
          }
        }
      };
      rec.onerror = () => { /* OK button remains available as fallback */ };
      rec.onend = () => {
        if (!active) return;
        try { rec?.start(); } catch { /* ignore */ }
      };
      rec.start();
    } catch {
      // OK button remains available if speech recognition is unavailable
    }
    return () => {
      active = false;
      try { rec?.stop(); } catch { /* ignore */ }
    };
  }, [alarmRinging]);

  useEffect(() => {
    if (!android) return;
    const handleNative = (event: Event) => {
      const {label,ok} = (event as CustomEvent<{label:string;ok:boolean}>).detail;
      if (label) chooseAlarm(label);
      if (!nativeRinging.current) {
        nativeRinging.current = true;
        send("due", activeMedicines[0]);
      }
      if (ok) {
        nativeRinging.current = false;
        send("ack_dose", currentDose());
        stopAlarmLoop();
        navigate("/elder/reminder");
        setCamera(setup?.camera !== false);
      }
    };
    window.addEventListener("nativeAlarm",handleNative);
    android.ready();
    return () => {
      window.removeEventListener("nativeAlarm",handleNative);
      android?.leave();
    };
  },[navigate,setup?.camera]);

  const dispatchManualSos = async () => {
    try {
      const response = await fetch(`${getAgentsBaseUrl().replace(/\/+$/, "")}/orchestrate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          elder_id: elderId,
          trigger: "sos",
          text: "Elder pressed the SOS button",
          guardian_contacts: setup?.guardian_contacts ?? [],
          locale: "hi"
        })
      });
      if (!response.ok) throw Error("emergency_route_failed");
      const result = await response.json() as { routine_now?: { emergency_alert?: { database?: string; delivery?: string; contacts?: number } } };
      const alert = result.routine_now?.emergency_alert;
      setSosStatus(alert ? emergencyDeliveryMessage(alert) : "Emergency flow started, but remote family delivery could not be confirmed.");
    } catch {
      setSosStatus("Could not reach family alert service. Use the 112 dial button now.");
    }
  };

  const handleUtterance = async (text: string, speechPace?: number) => {
    setTranscript(prev => [...prev, {role:"elder", text}]);
    let replyText = "";
    let inlineTts: { audio_base64?: string; mime_type?: string; provider?: string } | undefined;
    let backendFailed = false;
    const agentsUrl = getAgentsBaseUrl();
    if (data.monitoring && /health|दवा|दवाई|dawai|medicine/i.test(text)) {
      send("signal");
    }
    if (agentsUrl && typeof fetch !== "undefined") {
      setSttNotice(prev => prev?.startsWith("आपने कहा") ? prev : "जवाब तैयार हो रहा है…");
      try {
        const res = await fetch(`${agentsUrl.replace(/\/+$/, "")}/orchestrate`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...memoryHeaders() },
          signal: AbortSignal.timeout(23000),
          body: JSON.stringify({
            elder_id: elderId,
            trigger: "elder_utterance",
            text,
            locale: "hi",
            include_tts: true,
            guardian_contacts: setup?.guardian_contacts ?? [],
            routine_now: {
              recent_dialogue: transcript
                .filter(m => !/बातचीत की सेवा उपलब्ध नहीं|वेरिफाई नहीं कर पाई|सेवा से जवाब नहीं|जवाब नहीं मिल सका|माफ़ कीजिए, यह सवाल/.test(m.text))
                .slice(-4)
                .map(m => m.role + ": " + m.text),
              ...(speechPace ? { speech_pace: speechPace } : {}),
              ...(setup?.name ? { elder_name: setup.name } : {}),
              ...(setup?.medicines?.length
                ? { medicines: setup.medicines.slice(0, 10).map(m => ({ label: m.label, times: m.times })) }
                : {})
            }
          })
        });
        if (res.ok) {
          const data = (await res.json()) as {
            reply_text?: string;
            interrupted_by_safety?: boolean;
            safety_verdict?: { severity?: string };
            routine_now?: {
              emergency_alert?: { database?: string; delivery?: string; contacts?: number };
              tts?: { audio_base64?: string; mime_type?: string; provider?: string };
              web_sources?: Array<{title:string;url:string}>;
              web_search_suggestion_html?: string;
            };
          };
          replyText = (data.reply_text ?? "").trim();
          inlineTts = data.routine_now?.tts;
          setLastWebSources(data.routine_now?.web_sources ?? []);
          setWebSearchSuggestionHtml(data.routine_now?.web_search_suggestion_html ?? null);
          if (data.interrupted_by_safety && data.safety_verdict?.severity === "S4") {
            send("symptom",undefined,true);
            setSosSent(true);
          } else if (data.interrupted_by_safety && data.safety_verdict?.severity === "S3") {
            send("urgent",undefined,true);
          }
          if (data.routine_now?.emergency_alert) {
            const alert = data.routine_now.emergency_alert;
            setSosStatus(emergencyDeliveryMessage(alert));
            setSosSent(true);
          }
        } else {
          backendFailed = true;
        }
      } catch {
        backendFailed = true;
      }
    } else {
      backendFailed = true;
    }
    if (!replyText) {
      if (backendFailed) {
        replyText = /chest|सीने|छाती|saans|सांस|breath|fall|gir|बेहोश|stroke|heart attack|दौरा/i.test(text)
          ? "मैं परिवार की सेवा से नहीं जुड़ पाई। अगर अभी खतरा है, 112 डायल करें या SOS दबाएँ।"
          : "अभी बातचीत की सेवा से जवाब नहीं मिल सका। थोड़ी देर बाद फिर कोशिश करें।";
        setSttNotice(replyText);
      } else {
        replyText = "जी, मैं सुन रही हूँ। इस बारे में और क्या बात करना चाहते हैं?";
      }
    } else {
      setSttNotice(prev => prev === "जवाब तैयार हो रहा है…" ? null : prev);
    }
    setLastReply(replyText);
    setTranscript(prev => [...prev, {role:"saathi", text:replyText}]);
    const usedInline = Boolean(inlineTts?.audio_base64 && inlineTts.provider !== "mock");
    const playPromise = usedInline
      ? playBase64Audio(inlineTts!.audio_base64!, inlineTts!.mime_type ?? "audio/mpeg")
      : playSarvamTts(replyText);
    void playPromise.then(async played => {
      if (played) return;
      const retried = usedInline ? await playSarvamTts(replyText) : false;
      if (!retried) speakReply(replyText);
    });
    navigate("/elder/chat");
  };

  const handleMicPress = async () => {
    stopActiveSpeech();
    if (handsFree && android) {
      if (!camera) android.talk();
      return;
    }
    if (stopRecording.current) {
      stopRecording.current();
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    if (micSession.current) return;
    navigate("/elder/chat");
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      const session = new AbortController();
      micSession.current = session;
      const {signal} = session;
      setMicBusy(true);
      setSttNotice("माइक शुरू हो रहा है…");
      let stream: MediaStream | undefined;
      const cancelHidden = () => {
        if (document.hidden && stopRecording.current) {
          session.abort();
          setSttNotice("रिकॉर्डिंग बंद हो गई। फिर से बोलिए।");
        }
      };
      document.addEventListener("visibilitychange", cancelHidden);
      let uploading = false;
      let timeout: number | undefined;
      try {
        stream = await navigator.mediaDevices.getUserMedia({audio:true});
        if (signal.aborted || document.hidden) {
          setSttNotice("फिर से बोलिए।");
          return;
        }
        const recording = recordSpeech(stream,signal);
        stream = undefined; // recordSpeech releases its own tracks.
        stopRecording.current = recording.stop;
        setListening(true);
        setMicBusy(false);
        setSttNotice("बोलिए। थोड़ा रुकें या भेजें दबाएँ।");
        const blob = await recording.audio;
        if (signal.aborted) return;
        stopRecording.current = null;
        setListening(false);
        setMicBusy(true);
        if (!blob.size) {
          setSttNotice("आवाज़ नहीं मिली। फिर से बोलिए।");
          return;
        }
        uploading = true;
        setSttNotice("आपकी बात लिख रहे हैं…");
        timeout = window.setTimeout(() => session.abort(),25000);
        const res = await fetch(getAgentsBaseUrl() + "/stt", {
          method:"POST", headers:{"Content-Type":"application/json"}, signal,
          body:JSON.stringify({audio_base64:await blobToBase64(blob),mime_type:blob.type,locale:"hi"})
        });
        if (!res.ok) throw Error("STT unavailable");
        const result = await res.json();
        if (result.provider === "mock") throw Error("STT unavailable");
        const text = result.transcript?.trim();
        if (!text) {
          setSttNotice("आवाज़ साफ़ नहीं आई। फिर से बोलिए।");
          return;
        }
        clearTimeout(timeout);
        setSttNotice("आपने कहा • " + text);
        const wantsBhajanInTune = /bhajan|भजन|आरती|aarti|चालीसा|chalisa/i.test(text)
          && /dhun|धुन|lay|लय|humming|गुनगुना/i.test(text);
        const speechPace = wantsBhajanInTune ? await estimateHummingPace(blob) : undefined;
        await handleUtterance(text, speechPace);
      } catch (error) {
        setSttNotice(uploading
          ? "आवाज़ की सेवा नहीं मिली। इंटरनेट जाँचें या अपना सवाल लिखें।"
          : error instanceof Error && error.name === "NotAllowedError"
            ? "माइक की अनुमति दें। Settings → Permissions → Microphone → Allow"
            : "माइक शुरू नहीं हुआ। दूसरी कॉल बंद करें या अपना सवाल लिखें।");
      } finally {
        clearTimeout(timeout);
        document.removeEventListener("visibilitychange", cancelHidden);
        stream?.getTracks().forEach(t => t.stop());
        micSession.current = null;
        stopRecording.current = null;
        setListening(false);
        setMicBusy(false);
      }
      return;
    }

    // Older browsers may only expose built-in speech recognition.
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSttNotice("माइक उपलब्ध नहीं है। अपना सवाल लिखें।");
      navigate("/elder/chat");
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
    closeCamera();
    android?.stop();
    nativeRinging.current = false;
    stopAlarmLoop();
    if (alarmTickRef.current) window.clearInterval(alarmTickRef.current);
    setAlarmCountdown(null);
    setSosSent(false);
    setSosStatus("Starting emergency safety flow…");
    setSosPending(true);
    if (sosTimer.current) window.clearTimeout(sosTimer.current);
    sosTimer.current = window.setTimeout(() => {
      setSosPending(false);
      send("sos");
      setSosSent(true);
      void dispatchManualSos();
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
      <div className="elder min-h-screen max-w-xl mx-auto text-stone-950 p-4 pb-36">
        <header className="space-y-2">
          {!online && (
            <div
              role="status"
              className="rounded-xl bg-amber-200 text-amber-950 px-4 py-2 text-lg font-semibold"
            >
              इंटरनेट बंद है। डेमो अलार्म के लिए यह पेज खुला रखें।
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <img src="/sukriti.svg" alt="Sukriti AI" width="52" height="52" className="shrink-0" />
                <h1 className="text-2xl font-bold text-teal-900">Namaste, {setup?.name ?? "Amma"}</h1>
              </div>
              <p className="text-lg text-stone-700">मैं साथी हूँ। बात करने के लिए बोलिए दबाएँ।</p>
            </div>
            <span className="text-lg font-medium bg-teal-100 text-emerald-900 px-3 py-1 rounded-full">
              {online ? "Demo" : "Offline"}
            </span>
          </div>
          <MemoryConsent/>
          {android && <section className="mt-3 rounded-2xl border-2 border-teal-700 p-4 bg-teal-50 space-y-2">
            <p className="text-xl font-bold text-teal-950" role="status">
              {handsFree ? voice : voice === "error" ? "माइक और नोटिफिकेशन की अनुमति जाँचें।" : "“सुकृति बेटा” कहकर बात करें"}
            </p>
            <button className="rounded-xl bg-teal-800 text-white text-lg font-bold w-full min-h-14 p-2"
              disabled={listening || micBusy || camera}
              onClick={() => android?.voice(!handsFree)}>
              {handsFree ? "माइक बंद करें • Stop hands-free" : "चालू करें • Enable hands-free"}
            </button>
          </section>}
        </header>

        {sosPending && (
          <div
            role="alert"
            className="fixed bottom-28 inset-x-3 mx-auto max-w-lg z-[70] rounded-2xl bg-red-700 text-white p-5 text-center space-y-3"
          >
            <p className="text-xl font-bold">SOS डेमो • 2 सेकंड में शुरू होगा</p>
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
            className="fixed bottom-28 inset-x-3 mx-auto max-w-lg z-[70] rounded-2xl bg-red-100 border-2 border-red-700 text-red-950 p-5 space-y-2"
          >
            <button className="float-right min-h-12 px-3 underline" onClick={() => setSosSent(false)}>बंद करें</button>
            <p className="text-xl font-bold">SOS / सुरक्षा जाँच शुरू हुई</p>
            {sosStatus && <p className="text-lg">{sosStatus}</p>}
            <p className="text-lg">
              गंभीर खतरे में <a className="underline font-bold" href="tel:112">112 डायल करें</a>।
            </p>
          </div>
        )}

        {data.verification === "mismatch" && (
          <p role="alert" className="my-4 rounded-xl bg-red-800 text-white p-5 text-2xl font-bold">
            रुकिए। दवाई अलग लग रही है। परिवार से जाँच करवाएँ। (डेमो)
          </p>
        )}
        {data.verification === "unsure" && <p role="alert">दवाई साफ़ नहीं दिखी। परिवार से पुष्टि करें।</p>}
        {alarmRinging && (
          <div
            role="alertdialog"
            aria-label="Medicine alarm ringing"
            className="fixed inset-x-0 top-0 bottom-24 overflow-auto z-50 bg-amber-50 flex flex-col items-center justify-center p-6 text-center space-y-6"
          >
            <p className="text-2xl font-bold text-amber-800 animate-pulse">
              डेमो • दवाई का समय
            </p>
            <h2 className="text-4xl font-extrabold text-stone-950">{activeAlarmLabel}</h2>
            <p className="text-2xl text-stone-800">
              {setup?.camera === false
                ? "बोलिए: “हाँ, मैं दवाई ले रही हूँ”"
                : "बोलिए: “हाँ, मैं दवाई ले रही हूँ” — फिर कैमरा खुलेगा। वीडियो सेव नहीं होगा।"}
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
                medLabel={activeAlarmLabel}
                setMedLabel={setActiveAlarmLabel}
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
                step={medicineIndex + 1}
                total={activeMedicines.length}
                camera={camera}
                closeCamera={closeCamera}
                label={activeMedicines[medicineIndex] ?? activeAlarmLabel}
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
                webSources={lastWebSources}
                webSearchSuggestionHtml={webSearchSuggestionHtml}
                showTranscript={showTranscript}
                onToggleTranscript={() => setShowTranscript((v) => !v)}
                onClearChat={() => {
                  setTranscript([]);
                  setLastWebSources([]);
                  setWebSearchSuggestionHtml(null);
                  setSttNotice(null);
                  setLastReply("जी अम्मा जी, बताइए अब किस बारे में बात करें?");
                  try { window.localStorage.removeItem(chatStorageKey); } catch { /* ignore */ }
                }}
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
          className="fixed z-[60] bottom-0 inset-x-0 bg-white/95 border-t border-stone-300 px-5 py-3 flex items-center justify-center gap-3"
        >
          <button
            type="button"
            disabled={micBusy || camera}
            onClick={handleMicPress}
            className={`h-[72px] min-w-[150px] px-6 rounded-full text-white text-xl font-bold shadow-md focus:outline-none focus:ring-4 focus:ring-teal-300 ${
              listening ? "bg-amber-800" : "bg-teal-700 hover:bg-teal-800"
            }`}
          >
            {listening ? "भेजें / Send" : micBusy ? "रुकिए…" : "बोलिए / Boliye"}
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
