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
      } else if (voiced >= 3 && Date.now() - lastVoice >= 1200) {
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

/** Estimate a speaking pace from the last few seconds of a hummed tune. */
export async function estimateHummingPace(blob: Blob): Promise<number | undefined> {
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const samples = decoded.getChannelData(0);
    const sampleRate = decoded.sampleRate;
    const frame = 2048;
    const hop = 1024;
    const start = Math.max(0, samples.length - sampleRate * 4);
    const pitches: number[] = [];
    for (let offset = start; offset + frame < samples.length; offset += hop) {
      let bestLag = 0;
      let best = 0;
      const minLag = Math.floor(sampleRate / 500);
      const maxLag = Math.min(Math.floor(sampleRate / 80), frame / 2);
      for (let lag = minLag; lag <= maxLag; lag += 2) {
        let corr = 0;
        for (let i = 0; i < frame - lag; i += 8) corr += (samples[offset + i] ?? 0) * (samples[offset + i + lag] ?? 0);
        if (corr > best) { best = corr; bestLag = lag; }
      }
      pitches.push(bestLag ? sampleRate / bestLag : 0);
    }
    const changes: number[] = [];
    for (let i = 1; i < pitches.length; i++) {
      const prev = pitches[i - 1] ?? 0;
      const next = pitches[i] ?? 0;
      if (prev > 0 && next > 0 && Math.abs(12 * Math.log2(next / prev)) > 2) {
        changes.push((i * hop) / sampleRate);
      }
    }
    const intervals = changes.slice(1).map((time, i) => time - (changes[i] ?? time)).filter(x => x > 0.18 && x < 1.5);
    if (intervals.length < 2) return undefined;
    intervals.sort((a, b) => a - b);
    const beat = intervals[Math.floor(intervals.length / 2)];
    if (!beat) return undefined;
    return Math.max(0.82, Math.min(1.18, 1.04 * 0.48 / beat));
  } catch {
    return undefined;
  } finally {
    await context?.close().catch(() => {});
  }
}
