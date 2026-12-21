import { android } from "../lib/android";
import { guide, observe, speakGuide } from "../lib/intake";
import { useSetup } from "../lib/demoProfile";
import { useEffect, useRef, useState } from "react";
import { forgetFace, hasFace, scanFace } from "../lib/faceCheck";
import { readPackage } from "../lib/packageCheck";
import { send } from "../lib/rehearsal";

interface CameraProps {
  onClose: () => void;
  label: string;
  doseId: string;
  step: number;
  total: number;
}

export function CameraPreview({ onClose, label, doseId, step, total }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const task = useRef<AbortController | null>(null);
  const setup = useSetup();
  const allowFace = setup?.face === true;
  const [checkingFace, setCheckingFace] = useState(allowFace);
  const [phase,setPhase] = useState<"scan"|"observe">("scan");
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
  resultRef.current = result;

  useEffect(() => {
    void hasFace().then(value => { setEnrolled(value); setFaceLoaded(true); })
      .catch(() => { setResult("Face storage unavailable"); setFaceLoaded(true); });
    function close() {
      task.current?.abort();
      onClose();
    }
    function checkVisibility() { if (document.hidden) close(); }
    const timer = window.setTimeout(close,120000);
    document.addEventListener("visibilitychange",checkVisibility);
    window.addEventListener("pagehide",close);
    return () => {
      guide();
      task.current?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange",checkVisibility);
      window.removeEventListener("pagehide",close);
    };
  },[onClose]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    setReady(false);
    async function start() {
      if (stopped || document.hidden) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video:{facingMode:{exact:"user"},width:{ideal:1280}},audio:false
        });
        if (stopped || document.hidden || !video.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        if (stopped || document.hidden) return;
        setReady(true);
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (!stopped) setMessage("सेल्फी कैमरा नहीं खुला। परिवार से मदद लें।");
      }
    }
    queueMicrotask(() => void start());
    return () => {
      stopped = true;
      stream?.getTracks().forEach(track => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!ready || phase !== "scan") return;
    const prompt = checkingFace ? "अपना चेहरा सामने रखें।" : `${label} का नाम और मात्रा कैमरे में दिखाएँ।`;
    setMessage(prompt);
    speakGuide(`दवाई ${step}, कुल ${total} में से। ${prompt}`);
  }, [ready, phase, checkingFace, label, step, total]);

  useEffect(() => {
    if (!ready) return;
    if (phase === "observe" && video.current) {
      const controller = new AbortController();
      task.current = controller;
      setMessage("कैमरा पूरी जाँच कर रहा है • चेहरा और हाथ सामने रखें।");
      setResult("जाँच के बाद हाँ या नहीं अपने आप दिखेगा…");
      speakGuide(`${label} का डिब्बा मिल गया। अब अम्मा, अपना चेहरा और हाथ कैमरे में रखें। मैं लेने की हरकत देखूँगी।`);
      const finish = (seen:boolean) => {
        if (controller.signal.aborted) return;
        send(seen ? "motion_seen" : "motion_unclear",doseId);
        if (seen) {
          send("camera_verified",doseId);
          speakGuide(`${label} कैमरा जाँच में पूरा दर्ज हुआ। अब अगली दवाई देखते हैं।`);
          onClose();
        } else {
          setResult("हरकत साफ़ नहीं दिखी। कैमरा चालू है—आराम से फिर कोशिश करें।");
          speakGuide("हरकत साफ़ नहीं दिखी। आराम से बैठकर हाथ और चेहरा कैमरे में रखें, फिर कोशिश करते हैं।");
          window.setTimeout(() => setObserveAttempt(value => value + 1), 1800);
        }
      };
      void observe(video.current,controller.signal).then(finish,()=>finish(false));
      return () => controller.abort();
    }
    if (phase === "scan" && (!checkingFace || (faceLoaded && (enrolled || (allowFace && !faceSkipped))))) {
      const first = window.setTimeout(() => void check(), checkingFace ? 1800 : 1500);
      const retry = window.setInterval(() => {
        if (!resultRef.current.startsWith("रुकिए")) void check();
      }, checkingFace ? 7000 : 5000);
      return () => { clearTimeout(first); clearInterval(retry); };
    }
  },[ready,checkingFace,enrolled,faceLoaded,faceSkipped,allowFace,phase,observeAttempt]);

  async function check() {
    if (!video.current || busy || !ready || document.hidden) return;
    if (task.current && !task.current.signal.aborted) return;
    const controller = new AbortController();
    task.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setReadout("");
    setResult("जाँच जारी है…");
    try {
      if (checkingFace) {
        if (!allowFace) return;
        let previous = "";
        const decision = await scanFace(video.current,!enrolled, instruction => {
          setResult(instruction);
          if (instruction === previous) return;
          previous = instruction;
          speakGuide("चेहरा कैमरे के सामने स्थिर रखें।");
        },signal);
        if (signal.aborted) return;
        if (decision === "enrolled") {
          setEnrolled(true);
          setResult("चेहरा सेव हुआ। अब जाँच करें।");
        } else if (decision === "retry") {
          setResult("जाँच अधूरी है। रोशनी में दोबारा कोशिश करें।");
        } else {
          send(decision,doseId);
          if (decision === "face_same") {
            setCheckingFace(false);
          } else {
            onClose();
          }
          setResult(decision === "face_same" ? "चेहरा मिला • Face matched" : "चेहरा नहीं मिला • Check with family");
        }
      } else {
        speakGuide(`${label} का लेबल पढ़ रही हूँ। इसे स्थिर रखिए।`);
        const check = await readPackage(video.current,label,signal,setup?.medicines.map(m => m.label));
        if (signal.aborted) return;
        send(check.result,doseId);
        if (check.result === "package_match") {
          if (allowFace && !faceSkipped) {
            setPhase("observe");
          } else onClose();
        } else if (check.result === "package_conflict") {
          guide("wrong");
          onClose();
        } else if (check.result === "package_unclear") {
          const now = Date.now();
          if (now - lastUnclearGuideAt.current >= 18000) {
            lastUnclearGuideAt.current = now;
            guide("unclear");
          }
        }
        setReadout(check.text);
        const lowLight = check.brightness < 65;
        setResult({
          package_match:"नाम और मात्रा मिले • Label matches",
          package_conflict:"रुकिए। दवाई या मात्रा अलग है। परिवार से जाँच करवाएँ।",
          package_unclear: lowLight
            ? "रोशनी कम है। दवाई को थोड़ी रोशनी में दिखाएँ।"
            : check.text
              ? "नाम पढ़ रहे हैं… दवाई का नाम थोड़ा पास और स्थिर रखें।"
              : "कोई साफ़ टेक्स्ट नहीं दिखा। लेबल वाला हिस्सा कैमरे के सामने रखें।"
        }[check.result]);
      }
    } catch {
      if (!signal.aborted) setResult("जाँच नहीं हो सकी। फिर कोशिश करें या परिवार से पूछें।");
    } finally {
      if (task.current === controller) task.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-lg">
      <p role="status" className="font-bold">{message}</p>
      <p className="text-base font-semibold text-teal-900">दवाई {step} / {total} · {label}</p>
      <video autoPlay muted playsInline ref={video}
        className="w-full max-h-[33vh] rounded-xl bg-stone-900 -scale-x-100" />
      <p aria-live="polite" className="font-bold text-teal-950">{result}</p>
      {!checkingFace && phase === "scan" && (
        <p className="text-base font-medium text-teal-900">खोज रहे हैं: {label}</p>
      )}
      {readout && <p className="break-words bg-stone-100 p-2 text-base">पढ़ा गया: {readout}</p>}
      {phase === "scan" && (!checkingFace || !enrolled) && (
        <p className="text-base text-stone-700">
          {checkingFace
            ? allowFace
              ? "पहचान की सहमति सेटअप में दी गई है। चेहरा अपने आप जाँचा जा रहा है।"
              : "पहचान सेटअप में चालू नहीं है। परिवार से मदद लें।"
            : "दवाई का नाम और मात्रा कैमरे में साफ़ दिखाएँ।"}
        </p>
      )}
      {phase === "scan" && (!checkingFace || enrolled) && !busy &&
        /अधूरी|नहीं हो सकी|रोशनी कम|नाम पढ़ रहे हैं|कोई साफ़ टेक्स्ट नहीं/.test(result) && (
        <button className="w-full rounded-xl bg-teal-800 text-white p-4 font-bold"
          disabled={!ready} onClick={check}>
          दोबारा जाँचें • Retry scan
        </button>
      )}
      {enrolled && phase === "scan" && <button className="min-h-12 underline text-red-800" onClick={async () => {
        task.current?.abort();
        setBusy(false);
        await forgetFace();
        setEnrolled(false);
        setFaceSkipped(true);
        setCheckingFace(false);
        setResult("चेहरे का कोड मिटा दिया गया।");
      }}>चेहरा हटाएँ • Delete face</button>}
      <p>दवाई की पुष्टि बाकी है। पूरी कैमरा जाँच के बाद ही परिणाम दिखेगा।</p>
      <button className="min-h-14 w-full rounded-xl border-2 border-teal-800 text-xl" onClick={onClose}>बंद करें</button>
    </div>
  );
}
