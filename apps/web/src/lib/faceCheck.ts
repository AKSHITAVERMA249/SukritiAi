import { computeCentroid } from "@smriti/shared";
import type { NormalizedBox } from "./opencv";

const database = "saathi-face-v1";
function store(mode: IDBTransactionMode, op: (table: IDBObjectStore) => IDBRequest) {
  return new Promise<unknown>((resolve,reject) => {
    const req = indexedDB.open(database,1);
    req.onupgradeneeded = () => req.result.createObjectStore("enrollment");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("enrollment",mode);
      const result = op(tx.objectStore("enrollment"));
      tx.oncomplete = () => { db.close(); resolve(result.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
export async function hasFace() {
  return Boolean(await store("readonly", table => table.count("elder")));
}
export async function forgetFace() {
  await store("readwrite", table => table.clear());
}
async function saveFace(vector: number[], signal: AbortSignal) {
  const key = await crypto.subtle.generateKey({name:"AES-GCM", length:256},false,["encrypt","decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new Float32Array(vector));
  signal.throwIfAborted();
  await store("readwrite", table => table.put({data,key,iv,consentedAt:Date.now()},"elder"));
}
async function loadFace() {
  const record = await store("readonly", table => table.get("elder")) as {
    key: CryptoKey; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer;
  };
  const plain = await crypto.subtle.decrypt({name:"AES-GCM",iv:record.iv},record.key,record.data);
  return Array.from(new Float32Array(plain));
}

export function agrees(frames: number[][], reference: number[]) {
  return frames.filter(frame => frame.length === 128 && reference.length === 128 &&
    Math.hypot(...frame.map((x,i) => x - reference[i]!)) <= 0.48).length >= 3;
}

export async function scanFace(
  video: HTMLVideoElement,
  enroll: boolean,
  status: (s: string) => void,
  signal: AbortSignal,
  onBox?: (box: NormalizedBox | null) => void
) {
  const [api] = await Promise.all([
    import("@vladmandic/face-api"),
    import("./opencv")
      .then(({ analyzeFaceFrameWithOpenCv }) => analyzeFaceFrameWithOpenCv(video))
      .catch(() => null)
  ]);
  signal.throwIfAborted();
  const nets = [api.nets.tinyFaceDetector,api.nets.faceLandmark68TinyNet,api.nets.faceRecognitionNet];
  await Promise.all(nets.map(net => net.isLoaded ? undefined : net.loadFromUri("/checks/runtime")));
  const options = new api.TinyFaceDetectorOptions({inputSize:320,scoreThreshold:0.65});
  const frames: number[][] = [];
  const deadline = Date.now() + 30000;
  status("सीधे कैमरे की ओर देखें • बस एक पल स्थिर रहें");
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const faces = await api.detectAllFaces(video, options).withFaceLandmarks(true).withFaceDescriptors();
    signal.throwIfAborted();
    const face = faces[0];
    if (faces.length !== 1 || !face || face.detection.box.width < video.videoWidth * 0.16) {
      onBox?.(null);
      status("एक चेहरा पास से दिखाएँ • One face in good light");
      continue;
    }
    const { x, y, width, height } = face.detection.box;
    onBox?.({
      x: Math.max(0, Math.min(1, x / video.videoWidth)),
      y: Math.max(0, Math.min(1, y / video.videoHeight)),
      width: Math.max(0, Math.min(1, width / video.videoWidth)),
      height: Math.max(0, Math.min(1, height / video.videoHeight))
    });
    const left = face.landmarks.getLeftEye()[0]!.x;
    const right = face.landmarks.getRightEye()[3]!.x;
    const eyeSpan = right - left;
    const pose = eyeSpan > 0 ? (face.landmarks.getNose()[3]!.x - left) / eyeSpan : 0.5;
    if (Math.abs(pose - 0.5) > 0.22) {
      status("सीधे कैमरे की ओर देखें • Look straight");
      continue;
    }
    status(`चेहरा स्कैन हो रहा है (${frames.length + 1}/5)…`);
    frames.push(Array.from(face.descriptor));
    if (frames.length === 5) {
      const reference = enroll ? computeCentroid(frames) : await loadFace();
      signal.throwIfAborted();
      if (!agrees(frames, reference)) return enroll ? "retry" : "face_different";
      if (enroll) await saveFace(reference, signal);
      return enroll ? "enrolled" : "face_same";
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  onBox?.(null);
  return "retry";
}
