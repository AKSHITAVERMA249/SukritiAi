import { useEffect, useRef, useState } from "react";

export function CameraPreview({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState("कैमरा खुल रहा है…");

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    function stop() {
      stopped = true;
      stream?.getTracks().forEach(track => track.stop());
    }
    function close() {
      stop();
      onClose();
    }
    function checkVisibility() {
      if (document.hidden) close();
    }
    async function start() {
      if (stopped) return;
      if (document.hidden) return close();
      try {
        const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        stream = media;
        if (stopped || document.hidden || !video.current) return stop();
        video.current.srcObject = media;
        setMessage("कैमरा चालू है। दवाई दिखाएँ।");
      } catch {
        if (!stopped) setMessage("कैमरा नहीं खुला। परिवार से पुष्टि करें।");
      }
    }
    queueMicrotask(() => void start());
    const timer = window.setTimeout(close, 120000);
    document.addEventListener("visibilitychange", checkVisibility);
    window.addEventListener("pagehide", close);
    return () => {
      stop();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkVisibility);
      window.removeEventListener("pagehide", close);
    };
  }, [onClose]);

  return (
    <div className="space-y-3">
      <p role="status" className="text-xl font-bold">{message}</p>
      <video autoPlay muted playsInline ref={video} className="w-full max-h-[38vh] rounded-xl bg-stone-900" />
      <p className="text-lg">सिर्फ़ प्रीव्यू • दवाई की पुष्टि बाकी है</p>
      <button className="min-h-14 w-full rounded-xl border-2 border-teal-800 text-xl" onClick={onClose}>बंद करें</button>
    </div>
  );
}
