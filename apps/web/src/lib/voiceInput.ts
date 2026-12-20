// Voice activity is optional. Stop and the hard limit also work without Web Audio.
function watchPause(stream: MediaStream, stop: () => void) {
  let context: AudioContext | undefined;
  let timer: number | undefined;
  try {
    context = new AudioContext();
    const meter = context.createAnalyser();
    meter.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(meter);
    const samples = new Float32Array(meter.fftSize);
    let voiced = 0;
    let lastVoice = 0;
    timer = window.setInterval(() => {
      meter.getFloatTimeDomainData(samples);
      const power = samples.reduce((sum, x) => sum + x*x, 0) / samples.length;
      if (power > 0.00025) {
        voiced++;
        lastVoice = Date.now();
      } else if (voiced >= 3 && Date.now() - lastVoice >= 1500) {
        stop();
      }
    }, 100);
  } catch { /* Manual stop remains available. */ }
  return () => {
    clearInterval(timer);
    void context?.close().catch(() => {});
  };
}

export function recordSpeech(stream: MediaStream, signal: AbortSignal) {
  const chunks: Blob[] = [];
  const mimeType = ["audio/webm;codecs=opus","audio/mp4","audio/webm"]
    .find(type => MediaRecorder.isTypeSupported?.(type));
  const recorder = new MediaRecorder(stream, mimeType ? {mimeType} : undefined);
  const stop = () => {
    if (recorder.state === "recording") recorder.stop();
  };
  const audio = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => resolve(new Blob(chunks, {
      type: recorder.mimeType || chunks[0]?.type || mimeType || "audio/webm"
    }));
    recorder.onerror = () => reject(new Error("Recording failed"));
    recorder.start();
  });
  signal.addEventListener("abort", stop, {once:true});
  const limit = window.setTimeout(stop, 20000);
  const release = watchPause(stream, stop);
  return {stop, audio: audio.finally(() => {
    signal.removeEventListener("abort", stop);
    clearTimeout(limit);
    release();
    stream.getTracks().forEach(t => t.stop());
  })};
}
