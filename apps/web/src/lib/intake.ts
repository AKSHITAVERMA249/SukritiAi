// Observational evidence only. A hand near the mouth cannot prove swallowing.
export function movement() {
  let away = false, near = 0, returned = 0;
  return (distance: number | null) => {
    if (distance === null) {
      away = false; near = returned = 0;
    } else if (distance > .42) {
      away = true;
      if (near >= 2) returned++;
      else near = 0;
    } else if (away && distance < .21) {
      near++;
      returned = 0;
    }
    return returned >= 2;
  };
}

export async function observe(video: HTMLVideoElement, signal: AbortSignal) {
  const [api, vision] = await Promise.all([import("@vladmandic/face-api"),import("@mediapipe/tasks-vision")]);
  const base = "/checks/runtime";
  await Promise.all([api.nets.tinyFaceDetector,api.nets.faceLandmark68TinyNet].map(
    net => net.isLoaded ? undefined : net.loadFromUri(base)));
  signal.throwIfAborted();
  const hands = await vision.HandLandmarker.createFromOptions(
    await vision.FilesetResolver.forVisionTasks(base), {
      baseOptions:{ modelAssetPath:"/checks/hand_landmarker.task" },
      runningMode:"VIDEO", numHands:2, minHandDetectionConfidence:.65
    });
  try {
    const update = movement();
    const until = Date.now()+45000;
    while (Date.now() < until) {
      signal.throwIfAborted();
      const faces = await api.detectAllFaces(video,new api.TinyFaceDetectorOptions({
        inputSize:320,scoreThreshold:.6
      })).withFaceLandmarks(true);
      signal.throwIfAborted();
      const face = faces[0];
      if (faces.length === 1 && face && face.detection.box.width > video.videoWidth*.16) {
        const mouth = face.landmarks.getMouth();
        const x = (mouth[0]!.x + mouth[6]!.x)/2, y = (mouth[0]!.y + mouth[6]!.y)/2;
        const tips = hands.detectForVideo(video,performance.now()).landmarks.flatMap(
          points => [points[4]!,points[8]!,points[12]!]);
        if (tips.length && update(Math.min(...tips.map(p =>
          Math.hypot(p.x*video.videoWidth-x,p.y*video.videoHeight-y)/face.detection.box.width)))) return true;
        if (!tips.length) update(null);
      } else update(null);
      await new Promise(resolve => setTimeout(resolve,100));
    }
    return false;
  } finally { hands.close(); }
}

let prompt: HTMLAudioElement | undefined;
let speechAudio: HTMLAudioElement | undefined;
let speechRequest: AbortController | undefined;
let currentSpeech = "";
export function guide(name?: string) {
  prompt?.pause();
  speechRequest?.abort();
  speechAudio?.pause();
  currentSpeech = "";
  if (!name) return;
  prompt = new Audio("/guide/"+name+".mp3");
  void prompt.play()?.catch(() => {});
}

export function speakGuide(text: string) {
  prompt?.pause();
  if (currentSpeech === text) return;
  currentSpeech = text;
  speechRequest?.abort();
  speechAudio?.pause();
  const base = (import.meta.env.VITE_AGENTS_BASE_URL as string | undefined)?.trim() ||
    (import.meta.env.PROD ? "/api" : "http://127.0.0.1:8000");
  const controller = new AbortController();
  speechRequest = controller;
  void fetch(`${base.replace(/\/+$/, "")}/tts`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    signal: controller.signal, body: JSON.stringify({ text, locale: "hi" })
  }).then(async response => {
    if (!response.ok) return;
    const result = await response.json() as { audio_base64?: string; mime_type?: string; provider?: string };
    if (controller.signal.aborted || result.provider !== "sarvam" || !result.audio_base64) return;
    speechAudio = new Audio(`data:${result.mime_type ?? "audio/mpeg"};base64,${result.audio_base64}`);
    await speechAudio.play();
  }).catch(() => {});
}
