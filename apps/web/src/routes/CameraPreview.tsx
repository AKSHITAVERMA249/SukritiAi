import { android } from "../lib/android";
import { guide, observe } from "../lib/intake";
import { useSetup } from "../lib/demoProfile";
import { useEffect, useRef, useState } from "react";
import { forgetFace, hasFace, scanFace } from "../lib/faceCheck";
import { readPackage } from "../lib/packageCheck";
import { send } from "../lib/rehearsal";

interface CameraProps {
  onClose: () => void;
  label: string;
  doseId: string;
}

export function CameraPreview({ onClose, label, doseId }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const task = useRef<AbortController | null>(null);
  const setup = useSetup();
  const allowFace = !setup || setup.face === true;
  const [front, setFront] = useState(allowFace);
  const [phase,setPhase] = useState<"scan"|"observe">("scan");
  const matched = useRef(false);
  const [ready, setReady] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("कैमरा खुल रहा है…");
  const [result, setResult] = useState("");
  const [readout, setReadout] = useState("");

  useEffect(() => {
    void hasFace().then(setEnrolled).catch(() => setResult("Face storage unavailable"));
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
          video:{facingMode:{ideal:front ? "user" : "environment"},width:{ideal:1280}},audio:false
        });
        if (stopped || document.hidden || !video.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        video.current.srcObject = stream;
        setMessage(front ? "कैमरा चालू है • चेहरा दिखाएँ" : "कैमरा चालू है • दवाई का नाम और मात्रा दिखाएँ");
        guide(phase === "observe" ? "observe" : front ? "face" : "pack");
        setReady(true);
      } catch {
        if (!stopped) setMessage("कैमरा नहीं खुला। परिवार से पुष्टि करें।");
      }
    }
    queueMicrotask(() => void start());
    return () => {
      stopped = true;
      stream?.getTracks().forEach(track => track.stop());
    };
  }, [front]);

  useEffect(() => {
    if (!ready) return;
    if (phase === "observe" && front && video.current) {
      const controller = new AbortController();
      task.current = controller;
      setMessage("चेहरा और हाथ दिखाएँ। लेने के बाद नीचे पुष्टि करें।");
      setResult("कैमरा हाथ की हरकत देख रहा है।");
      const finish = (seen:boolean) => {
        if (controller.signal.aborted) return;
        send(seen ? "motion_seen" : "motion_unclear",doseId);
        onClose();
        if (seen && matched.current) android?.requestReport(doseId);
      };
      void observe(video.current,controller.signal).then(finish,()=>finish(false));
      return () => controller.abort();
    }
    if (phase === "scan" && (!front || enrolled)) {
      const timer = window.setTimeout(() => void check(), front ? 2500 : 4200);
      return () => clearTimeout(timer);
    }
  },[ready,front,enrolled,phase]);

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
      if (front) {
        if (!allowFace || (!enrolled && !consent)) return;
        let previous = "";
        const decision = await scanFace(video.current,!enrolled, instruction => {
          setResult(instruction);
          if (instruction === previous) return;
          previous = instruction;
          if (instruction.includes("Turn left")) guide("left");
          if (instruction.includes("Turn right")) guide("right");
          if (instruction.includes("forward again")) guide("center");
        },signal);
        if (signal.aborted) return;
        if (decision === "enrolled") {
          setEnrolled(true);
          setConsent(false);
          setResult("चेहरा सेव हुआ। अब जाँच करें।");
        } else if (decision === "retry") {
          setResult("जाँच अधूरी है। रोशनी में दोबारा कोशिश करें।");
        } else {
          send(decision,doseId);
          matched.current = decision === "face_same";
          if (decision === "face_same") {
            setReady(false);
            setFront(false);
          } else {
            onClose();
          }
          setResult(decision === "face_same" ? "चेहरा मिला • Face matched" : "चेहरा नहीं मिला • Check with family");
        }
      } else {
        const check = await readPackage(video.current,label,signal,setup?.medicines.map(m => m.label));
        if (signal.aborted) return;
        send(check.result,doseId);
        if (check.result === "package_match") {
          if (allowFace) {
            setPhase("observe");
            setReady(false);
            setFront(true);
          } else onClose();
        } else if (check.result === "package_unclear") guide("unclear");
        setReadout(check.text);
        setResult({
          package_match:"नाम और मात्रा मिले • Label matches",
          package_conflict:"रुकिए। दवाई या मात्रा अलग है। परिवार से जाँच करवाएँ।",
          package_unclear:"मिलान नहीं हुआ। नाम और मात्रा साफ़ दिखाएँ।"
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
      <video autoPlay muted playsInline ref={video}
        className={`w-full max-h-[33vh] rounded-xl bg-stone-900 ${front ? "-scale-x-100" : ""}`} />
      <p aria-live="polite" className="font-bold text-teal-950">{result}</p>
      {readout && <p className="break-words bg-stone-100 p-2">{readout}</p>}
      {phase === "scan" && <>
      {front && !enrolled && <label className="block text-left">
        <input className="size-6 mr-2" type="checkbox" checked={consent} disabled={busy}
          onChange={e => setConsent(e.target.checked)} />
        मैं पहचान की जाँच के लिए इसी फ़ोन पर अपने चेहरे का कोड सेव करने की अनुमति देता/देती हूँ। इसे कभी भी मिटा सकते हैं।
      </label>}
      <button className="w-full rounded-xl bg-teal-800 text-white p-4 font-bold disabled:opacity-50"
        disabled={!ready || busy || (front && !enrolled && !consent)} onClick={check}>
        {front ? enrolled ? "चेहरा जाँचें • Verify face" : "चेहरा सेव करें • Enroll" : "पैकेट पढ़ें • Scan label"}
      </button>
      <button className="w-full min-h-14 rounded-xl border-2 border-teal-800" hidden={!allowFace} disabled={busy}
        onClick={() => {setFront(!front);setResult("");setReadout("");setReady(false);}}>
        {front ? "दवाई दिखाएँ • Scan medicine" : "चेहरा दिखाएँ • Face check"}
      </button>
      </>}
      {enrolled && phase === "scan" && <button className="min-h-12 underline text-red-800" onClick={async () => {
        task.current?.abort();
        setBusy(false);
        await forgetFace();
        setEnrolled(false);
        setConsent(false);
        setResult("चेहरे का कोड मिटा दिया गया।");
      }}>चेहरा हटाएँ • Delete face</button>}
      <p>दवाई की पुष्टि बाकी है। पैकेट की जाँच से गोली लेने की पुष्टि नहीं होती।</p>
      <button className="min-h-14 w-full rounded-xl border-2 border-teal-800 text-xl" onClick={onClose}>बंद करें</button>
    </div>
  );
}
