export type PackageResult = "package_match" | "package_conflict" | "package_unclear";

function parseLabel(text: string) {
  const normalized = text.toLowerCase().replace(/(\d)\s*(mcg|mg|ml|g)\b/g, "$1 $2");
  const strengths = normalized.match(/\b\d+(?:\.\d+)? (?:mcg|mg|ml|g)\b/g) ?? [];
  const words: string[] = normalized.replace(/\([^)]*\)/g," ").match(/[a-z0-9]+/g) ?? [];
  return { strengths: [...new Set(strengths)], words };
}

export function comparePackage(expected: string, text: string, confidence: number, alternatives: string[] = []): PackageResult {
  const due = parseLabel(expected);
  const read = parseLabel(text);
  const names = due.words.filter(w => /[a-z]/.test(w) && !["mcg","mg","ml","g","tablets","tablet","capsule"].includes(w));
  if (!(confidence >= 80) || !names.some(w => w.length >= 4) ||
      due.strengths.length !== 1 || read.strengths.length !== 1 || expected.includes("+")) {
    return "package_unclear";
  }
  const matches = names.every(w => read.words.includes(w));
  const other = alternatives.some(label => label !== expected &&
    comparePackage(label, text, confidence) === "package_match");
  if (other && !matches) return "package_conflict";
  if (!matches || (other && due.strengths[0] === read.strengths[0])) return "package_unclear";
  return due.strengths[0] === read.strengths[0] ? "package_match" : "package_conflict";
}

export async function readPackage(video: HTMLVideoElement, label: string, signal: AbortSignal, alternatives?: string[]) {
  if (!video.videoWidth || signal.aborted) throw Error("Camera unavailable");
  const canvas = document.createElement("canvas");
  const width = video.videoWidth;
  const height = video.videoHeight;
  canvas.width = Math.min(1800, width * 2);
  canvas.height = Math.round(canvas.width * height / width);
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  const { createWorker } = await import("tesseract.js");
  const base = location.origin + "/checks";
  const worker = await createWorker("eng", 1, {
    langPath: base, gzip: false, cacheMethod: "none",
    workerPath: base + "/runtime/worker.min.js",
    corePath: base + "/runtime/tesseract-core-lstm.wasm.js"
  });
  const stop = () => { void worker.terminate(); canvas.width = 0; };
  signal.addEventListener("abort", stop, {once:true});
  try {
    signal.throwIfAborted();
    const { data } = await worker.recognize(canvas);
    return { result: comparePackage(label, data.text, data.confidence, alternatives), text: data.text.slice(0,200) };
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}
