import { guide, observe, speakGuide } from "../lib/intake";
import { useSetup } from "../lib/demoProfile";
import { useEffect, useRef, useState } from "react";
import { forgetFace, hasFace, scanFace } from "../lib/faceCheck";
import { readPackage } from "../lib/packageCheck";
import type { NormalizedBox } from "../lib/opencv";
import { send } from "../lib/rehearsal";

const COMPLETION_SPEECH = "अम्मा, मैंने आपके बेटे को बता दिया है कि आपने दवाई ले ली है।";

type StepStatus = "pending" | "scanning" | "passed" | "failed";
type BoxState = "idle" | "scanning" | "passed" | "failed";

interface CameraProps {
  onClose: () => void;
  label: string;
  doseId: string;
  step: number;
  total: number;
}

function StepPill({ index, text, status }: { index: number; text: string; status: StepStatus }) {
  const styles =
    status === "passed"
      ? "bg-emerald-600 text-white border-emerald-700"
      : status === "failed"
        ? "bg-red-600 text-white border-red-700"
        : status === "scanning"
          ? "bg-teal-100 text-teal-950 border-teal-700"
          : "bg-stone-100 text-stone-600 border-stone-300";
  return (
    <div
      className={`flex-1 rounded-xl border-2 px-2 py-2 text-center text-sm font-bold leading-tight transition-colors ${styles}`}
      aria-label={`${text}: ${status}`}
    >
      <span className="block text-base">{status === "passed" ? "✓" : status === "failed" ? "✕" : index}</span>
      <span>{text}</span>
    </div>
  );
}

export function CameraPreview({ onClose, label, doseId, step, total }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const task = useRef<AbortController | null>(null);
  const holdTimer = useRef<number | null>(null);
  const transitioningRef = useRef(false);
  const completedRef = useRef(false);
  const unmountedRef = useRef(false);
  const setup = useSetup();
  const allowFace = setup?.face === true;
  const [checkingFace, setCheckingFace] = useState(allowFace);
  const [phase, setPhase] = useState<"scan" | "observe">("scan");
  const [observeAttempt, setObserveAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [faceLoaded, setFaceLoaded] = useState(false);
  const [faceSkipped, setFaceSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("कैमरा खुल रहा है…");
  const [result, setResult] = useState("");
  const resultRef = useRef("");
  const lastUnclearGuideAt = useRef(0);
  const [readout, setReadout] = useState("");
  const [faceStatus, setFaceStatus] = useState<StepStatus>(allowFace ? "scanning" : "passed");
  const [medStatus, setMedStatus] = useState<StepStatus>(allowFace ? "pending" : "scanning");
  const [doneStatus, setDoneStatus] = useState<StepStatus>("pending");
  const [activeBox, setActiveBox] = useState<NormalizedBox | null>(null);
  const [boxState, setBoxState] = useState<BoxState>("idle");
  const [usingOpenCv, setUsingOpenCv] = useState(false);
  resultRef.current = result;

  useEffect(() => {
    unmountedRef.current = false;
    void hasFace()
      .then((value) => {
        setEnrolled(value);
        setFaceLoaded(true);
      })
      .catch(() => {
        setResult("Face storage unavailable");
        setFaceLoaded(true);
      });
    function close() {
      task.current?.abort();
      if (holdTimer.current) {
        window.clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
      onClose();
    }
    function checkVisibility() {
      if (document.hidden) close();
    }
    const timer = window.setTimeout(close, 120000);
    document.addEventListener("visibilitychange", checkVisibility);
    window.addEventListener("pagehide", close);
    return () => {
      unmountedRef.current = true;
      if (holdTimer.current) {
        window.clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
      // Keep the completion announcement playing smoothly after auto-close.
      if (!completedRef.current) guide();
      task.current?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkVisibility);
      window.removeEventListener("pagehide", close);
    };
  }, [onClose]);

  useEffect(() => {
    const canvas = overlay.current;
    if (!canvas) return;
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || 240;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    const drawBox =
      activeBox ??
      (boxState === "passed"
        ? { x: 0.14, y: 0.12, width: 0.72, height: 0.76 }
        : null);
    if (!drawBox || boxState === "idle") return;

    // Mirror X coordinate to match the -scale-x-100 selfie video element.
    const mx = (1 - drawBox.x - drawBox.width) * width;
    const my = drawBox.y * height;
    const mw = drawBox.width * width;
    const mh = drawBox.height * height;

    const stroke =
      boxState === "passed"
        ? "#10b981"
        : boxState === "failed"
          ? "#dc2626"
          : "#0f766e";

    ctx.lineWidth = boxState === "passed" ? 6 : 4;
    ctx.strokeStyle = stroke;
    ctx.strokeRect(mx, my, mw, mh);

    if (boxState === "passed") {
      const cx = Math.min(width - 20, Math.max(20, mx + mw - 18));
      const cy = Math.min(height - 20, Math.max(20, my + 18));
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy + 1);
      ctx.lineTo(cx - 2, cy + 6);
      ctx.lineTo(cx + 7, cy - 5);
      ctx.stroke();
    }
  }, [activeBox, boxState, ready]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    setReady(false);
    async function start() {
      if (stopped || document.hidden) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: "user" }, width: { ideal: 1280 } },
          audio: false
        });
        if (stopped || document.hidden || !video.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        if (stopped || document.hidden) return;
        setReady(true);
      } catch {
        stream?.getTracks().forEach((track) => track.stop());
        if (!stopped) setMessage("सेल्फी कैमरा नहीं खुला। परिवार से मदद लें।");
      }
    }
    queueMicrotask(() => void start());
    return () => {
      stopped = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!ready || phase !== "scan") return;
    const prompt = checkingFace
      ? "अपना चेहरा सामने रखें।"
      : `${label} का नाम और मात्रा कैमरे में दिखाएँ।`;
    setMessage(prompt);
    if (checkingFace) setFaceStatus("scanning");
    else setMedStatus("scanning");
    speakGuide(`दवाई ${step}, कुल ${total} में से। ${prompt}`);
  }, [ready, phase, checkingFace, label, step, total]);

  useEffect(() => {
    if (!ready) return;
    if (phase === "observe" && video.current) {
      const controller = new AbortController();
      task.current = controller;
      setDoneStatus("scanning");
      setActiveBox(null);
      setBoxState("scanning");
      setMessage("कैमरा पूरी जाँच कर रहा है • चेहरा और हाथ सामने रखें।");
      setResult("जाँच के बाद हाँ या नहीं अपने आप दिखेगा…");
      speakGuide(
        `${label} का डिब्बा मिल गया। अब अम्मा, अपना चेहरा और हाथ कैमरे में रखें। मैं लेने की हरकत देखूँगी।`
      );
      const finish = (seen: boolean) => {
        if (controller.signal.aborted || unmountedRef.current) return;
        send(seen ? "motion_seen" : "motion_unclear", doseId);
        if (seen) {
          transitioningRef.current = true;
          completedRef.current = true;
          setDoneStatus("passed");
          setActiveBox(null);
          setBoxState("passed");
          setMessage("दवाई की जाँच पूरी हुई।");
          setResult(COMPLETION_SPEECH);
          speakGuide(COMPLETION_SPEECH);
          holdTimer.current = window.setTimeout(() => {
            if (unmountedRef.current) return;
            send("camera_verified", doseId);
            onClose();
          }, 2600);
        } else {
          setDoneStatus("scanning");
          setResult("हरकत साफ़ नहीं दिखी। कैमरा चालू है—आराम से फिर कोशिश करें।");
          speakGuide(
            "हरकत साफ़ नहीं दिखी। आराम से बैठकर हाथ और चेहरा कैमरे में रखें, फिर कोशिश करते हैं।"
          );
          holdTimer.current = window.setTimeout(() => {
            if (!unmountedRef.current) setObserveAttempt((value) => value + 1);
          }, 1800);
        }
      };
      void observe(video.current, controller.signal).then(finish, () => finish(false));
      return () => controller.abort();
    }
    if (
      phase === "scan" &&
      (!checkingFace || (faceLoaded && (enrolled || (allowFace && !faceSkipped))))
    ) {
      const first = window.setTimeout(() => {
        if (!transitioningRef.current) void check();
      }, checkingFace ? 1500 : 1400);
      const retry = window.setInterval(() => {
        if (!transitioningRef.current && !resultRef.current.startsWith("रुकिए")) {
          void check();
        }
      }, checkingFace ? 6500 : 4800);
      return () => {
        clearTimeout(first);
        clearInterval(retry);
      };
    }
  }, [ready, checkingFace, enrolled, faceLoaded, faceSkipped, allowFace, phase, observeAttempt]);

  async function check() {
    if (!video.current || busy || !ready || document.hidden || transitioningRef.current) return;
    if (task.current && !task.current.signal.aborted) return;
    const controller = new AbortController();
    task.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setReadout("");
    setResult("जाँच जारी है…");
    setBoxState("scanning");
    try {
      if (checkingFace) {
        if (!allowFace) return;
        let previous = "";
        const decision = await scanFace(
          video.current,
          !enrolled,
          (instruction) => {
            setResult(instruction);
            if (instruction === previous) return;
            previous = instruction;
            speakGuide("चेहरा कैमरे के सामने स्थिर रखें।");
          },
          signal,
          (box) => {
            if (!signal.aborted && !transitioningRef.current) {
              setActiveBox(box);
              setBoxState(box ? "scanning" : "idle");
            }
          }
        );
        if (signal.aborted || unmountedRef.current) return;
        if (decision === "enrolled") {
          setEnrolled(true);
          setResult("चेहरा सेव हुआ। अब जाँच जारी है।");
        } else if (decision === "retry") {
          setBoxState("idle");
          setResult("जाँच अधूरी है। रोशनी में दोबारा कोशिश करें।");
        } else {
          send(decision, doseId);
          if (decision === "face_same") {
            transitioningRef.current = true;
            setFaceStatus("passed");
            setBoxState("passed");
            setResult("✓ चेहरा मिल गया • Face matched");
            speakGuide("चेहरा मिल गया है। अब दवाई का नाम दिखाइए।");
            holdTimer.current = window.setTimeout(() => {
              if (unmountedRef.current) return;
              transitioningRef.current = false;
              setActiveBox(null);
              setBoxState("idle");
              setMedStatus("scanning");
              setCheckingFace(false);
            }, 1200);
          } else {
            setFaceStatus("failed");
            setBoxState("failed");
            setResult("चेहरा नहीं मिला • Check with family");
            onClose();
          }
        }
      } else {
        speakGuide(`${label} का लेबल पढ़ रही हूँ। इसे स्थिर रखिए।`);
        const checkRes = await readPackage(
          video.current,
          label,
          signal,
          setup?.medicines.map((m) => m.label)
        );
        if (signal.aborted || unmountedRef.current) return;
        if (checkRes.usedOpenCv) setUsingOpenCv(true);
        setActiveBox(checkRes.labelBox);
        send(checkRes.result, doseId);
        setReadout(checkRes.text);
        if (checkRes.result === "package_match") {
          transitioningRef.current = true;
          setMedStatus("passed");
          setBoxState("passed");
          if (allowFace && !faceSkipped) {
            setResult(`✓ दवाई मिल गई: ${label}`);
            speakGuide(`हाँ, ${label} मिल गई। अब दवाई लेते हुए दिखाइए।`);
            holdTimer.current = window.setTimeout(() => {
              if (unmountedRef.current) return;
              transitioningRef.current = false;
              setActiveBox(null);
              setBoxState("idle");
              setPhase("observe");
            }, 1200);
          } else {
            completedRef.current = true;
            setDoneStatus("passed");
            setMessage("दवाई की जाँच पूरी हुई।");
            setResult(COMPLETION_SPEECH);
            speakGuide(COMPLETION_SPEECH);
            holdTimer.current = window.setTimeout(() => {
              if (!unmountedRef.current) onClose();
            }, 2600);
          }
        } else if (checkRes.result === "package_conflict") {
          setMedStatus("failed");
          setBoxState("failed");
          setResult("रुकिए। दवाई या मात्रा अलग है। परिवार से जाँच करवाएँ।");
          guide("wrong");
          onClose();
        } else if (checkRes.result === "package_unclear") {
          setBoxState(checkRes.labelBox ? "scanning" : "idle");
          const now = Date.now();
          if (now - lastUnclearGuideAt.current >= 18000) {
            lastUnclearGuideAt.current = now;
            guide("unclear");
          }
          const lowLight = checkRes.brightness < 65;
          setResult(
            lowLight
              ? "रोशनी कम है। दवाई को थोड़ी रोशनी में दिखाएँ।"
              : checkRes.text
                ? "नाम पढ़ रहे हैं… दवाई का नाम थोड़ा पास और स्थिर रखें।"
                : "कोई साफ़ टेक्स्ट नहीं दिखा। लेबल वाला हिस्सा कैमरे के सामने रखें।"
          );
        }
      }
    } catch {
      if (!signal.aborted && !unmountedRef.current) {
        setBoxState("idle");
        setResult("जाँच नहीं हो सकी। फिर कोशिश करें या परिवार से पूछें।");
      }
    } finally {
      if (task.current === controller) task.current = null;
      if (!signal.aborted && !unmountedRef.current) setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-lg">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-teal-900">
        <span>दवाई {step} / {total} · {label}</span>
        <span className="rounded-full bg-teal-50 border border-teal-300 px-2 py-0.5 text-teal-900">
          {usingOpenCv ? "OpenCV.js सक्रिय" : "OpenCV.js • On-device"}
        </span>
      </div>

      <div className="flex items-stretch gap-2" role="group" aria-label="Verification steps">
        <StepPill index={1} text="चेहरा" status={faceStatus} />
        <StepPill index={2} text="दवाई का नाम" status={medStatus} />
        <StepPill index={3} text="दवाई पूरी" status={doneStatus} />
      </div>

      <p role="status" className="font-bold">{message}</p>

      <div
        className={`relative overflow-hidden rounded-xl bg-stone-900 border-4 transition-colors ${
          boxState === "passed"
            ? "border-emerald-500"
            : boxState === "failed"
              ? "border-red-500"
              : "border-transparent"
        }`}
      >
        <video
          autoPlay
          muted
          playsInline
          ref={video}
          className="w-full max-h-[33vh] rounded-lg bg-stone-900 -scale-x-100"
        />
        <canvas
          ref={overlay}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        {boxState === "passed" && (
          <div className="pointer-events-none absolute top-2 right-2 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500 text-2xl font-extrabold text-white shadow-md">
            ✓
          </div>
        )}
      </div>

      {doneStatus === "passed" ? (
        <div
          role="status"
          className="rounded-2xl bg-emerald-50 border-2 border-emerald-600 p-4 text-left space-y-1"
        >
          <p className="text-xl font-extrabold text-emerald-900">✓ {COMPLETION_SPEECH}</p>
          <p className="text-sm text-emerald-950">
            डेमो: परिवार के डैशबोर्ड में दर्ज हुआ। (निगलना कैमरे से पक्का नहीं किया जा सकता।)
          </p>
        </div>
      ) : (
        <p
          aria-live="polite"
          className={`font-bold ${
            boxState === "passed"
              ? "rounded-xl bg-emerald-50 border border-emerald-600 px-3 py-2 text-emerald-900"
              : "text-teal-950"
          }`}
        >
          {result}
        </p>
      )}

      {!checkingFace && phase === "scan" && medStatus !== "passed" && (
        <p className="text-base font-medium text-teal-900">खोज रहे हैं: {label}</p>
      )}
      {readout && doneStatus !== "passed" && (
        <p className="break-words bg-stone-100 p-2 text-base">पढ़ा गया: {readout}</p>
      )}
      {phase === "scan" && (!checkingFace || !enrolled) && doneStatus !== "passed" && (
        <p className="text-base text-stone-700">
          {checkingFace
            ? allowFace
              ? "पहचान की सहमति सेटअप में दी गई है। चेहरा अपने आप जाँचा जा रहा है।"
              : "पहचान सेटअप में चालू नहीं है। परिवार से मदद लें।"
            : "दवाई का नाम और मात्रा कैमरे में साफ़ दिखाएँ।"}
        </p>
      )}
      {phase === "scan" &&
        (!checkingFace || enrolled) &&
        !busy &&
        !transitioningRef.current &&
        /अधूरी|नहीं हो सकी|रोशनी कम|नाम पढ़ रहे हैं|कोई साफ़ टेक्स्ट नहीं/.test(result) && (
          <button
            className="w-full rounded-xl bg-teal-800 text-white p-4 font-bold"
            disabled={!ready}
            onClick={check}
          >
            दोबारा जाँचें • Retry scan
          </button>
        )}
      {enrolled && phase === "scan" && doneStatus !== "passed" && (
        <button
          className="min-h-12 underline text-red-800"
          onClick={async () => {
            task.current?.abort();
            if (holdTimer.current) {
              window.clearTimeout(holdTimer.current);
              holdTimer.current = null;
            }
            transitioningRef.current = false;
            setBusy(false);
            await forgetFace();
            setEnrolled(false);
            setFaceSkipped(true);
            setFaceStatus("passed");
            setMedStatus("scanning");
            setCheckingFace(false);
            setResult("चेहरे का कोड मिटा दिया गया।");
          }}
        >
          चेहरा हटाएँ • Delete face
        </button>
      )}
      {doneStatus !== "passed" && (
        <p>दवाई की पुष्टि बाकी है। पूरी कैमरा जाँच के बाद ही परिणाम दिखेगा।</p>
      )}
      <button
        className="min-h-14 w-full rounded-xl border-2 border-teal-800 text-xl"
        onClick={onClose}
      >
        बंद करें
      </button>
    </div>
  );
}
