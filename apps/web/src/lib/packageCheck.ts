import type { NormalizedBox } from "./opencv";

export type PackageResult = "package_match" | "package_conflict" | "package_unclear";

interface OcrWord {
  text: string;
  confidence: number;
}

interface OcrLine {
  text: string;
  words?: OcrWord[];
}

interface OcrDataLike {
  text: string;
  confidence: number;
  blocks?: Array<{
    paragraphs: Array<{
      lines: OcrLine[];
    }>;
  }> | null;
}

const IGNORED_NAME_WORDS = new Set([
  "mcg", "mg", "ml", "g", "iu", "tablets", "tablet", "tab", "tabs",
  "capsule", "capsules", "cap", "caps", "syrup", "drops", "ip", "bp", "usp"
]);

function normalizeTextForParse(text: string): string {
  return text
    .toLowerCase()
    // Common OCR confusions right next to dosage units
    .replace(/(\d)\s*(?:mq|rng|rnq|m9)\b/g, "$1 mg")
    .replace(/(\d)[oO](?=[0-9oO]*\s*(?:mcg|mg|ml|g|iu)\b)/g, "$10")
    .replace(/(\d)[oO](?=[0-9oO]*\s*(?:mcg|mg|ml|g|iu)\b)/g, "$10")
    .replace(/(\d)\s*(mcg|mg|ml|g)\b/g, "$1 $2");
}

function parseLabel(text: string) {
  const normalized = normalizeTextForParse(text);
  const strengths = normalized.match(/\b\d+(?:\.\d+)? (?:mcg|mg|ml|g)\b/g) ?? [];
  const words: string[] = normalized.replace(/\([^)]*\)/g, " ").match(/[a-z0-9]+/g) ?? [];
  return { strengths: [...new Set(strengths)], words };
}

function ocrFold(word: string): string {
  return word.toLowerCase().replace(/0/g, "o").replace(/1/g, "l");
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++diffs > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

function tokenMatches(expectedWord: string, readWords: string[]): boolean {
  if (readWords.includes(expectedWord)) return true;
  if (!/^[a-z]+$/.test(expectedWord) || expectedWord.length < 6) return false;
  const foldedTarget = ocrFold(expectedWord);
  for (const raw of readWords) {
    if (raw.length < 5) continue;
    const folded = ocrFold(raw);
    if (folded === foldedTarget) return true;
    if (expectedWord.length >= 7 && editDistanceAtMostOne(foldedTarget, folded)) return true;
  }
  return false;
}

function extractExpectedParts(expected: string) {
  const due = parseLabel(expected);
  const names = due.words.filter(w => /[a-z]/.test(w) && !IGNORED_NAME_WORDS.has(w));
  const bareNumbers =
    due.strengths.length === 0 ? due.words.filter(w => /^\d+$/.test(w)) : [];
  return { due, names, bareNumbers };
}

export function comparePackage(
  expected: string,
  text: string,
  confidence: number,
  alternatives: string[] = []
): PackageResult {
  const { due, names, bareNumbers } = extractExpectedParts(expected);
  const read = parseLabel(text);
  const hasUsableName =
    names.some(w => w.length >= 4) || (bareNumbers.length > 0 && names.some(w => w.length >= 3));
  if (!(confidence >= 80) || !hasUsableName || expected.includes("+") || due.strengths.length > 1) {
    return "package_unclear";
  }

  // Medicine configured without a mg/mcg/ml/g unit (e.g., "Dolo 650" or "Crocin")
  if (due.strengths.length === 0) {
    const namesOk = names.every(w => tokenMatches(w, read.words));
    const numbersOk = bareNumbers.every(n => read.words.includes(n));
    const other = alternatives.some(
      label => label !== expected && comparePackage(label, text, confidence) === "package_match"
    );
    if (other && !(namesOk && numbersOk)) return "package_conflict";
    if (namesOk && !numbersOk && bareNumbers.length > 0 && read.words.some(w => /^\d{2,4}$/.test(w))) {
      return "package_conflict";
    }
    if (!namesOk || !numbersOk || other) return "package_unclear";
    return "package_match";
  }

  // Standard medicine with a single required strength (e.g., "Amlodipine 5 mg (BP)")
  if (read.strengths.length !== 1) return "package_unclear";
  const matches = names.every(w => tokenMatches(w, read.words));
  const other = alternatives.some(
    label => label !== expected && comparePackage(label, text, confidence) === "package_match"
  );
  if (other && !matches) return "package_conflict";
  if (!matches || (other && due.strengths[0] === read.strengths[0])) return "package_unclear";
  return due.strengths[0] === read.strengths[0] ? "package_match" : "package_conflict";
}

function collectLinesAndWords(data: OcrDataLike): { lines: OcrLine[]; words: OcrWord[] } {
  const lines: OcrLine[] = [];
  const words: OcrWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        lines.push(line);
        for (const word of line.words ?? []) {
          words.push(word);
        }
      }
    }
  }
  return { lines, words };
}

function matchedConfidence(expected: string, fallback: number, words: OcrWord[]): number {
  if (!words.length) return fallback;
  const { due, names, bareNumbers } = extractExpectedParts(expected);
  const strengthNums = due.strengths.map(s => s.split(" ")[0] ?? "").filter(Boolean);
  const scores: number[] = [];
  for (const word of words) {
    const parsed = parseLabel(word.text);
    const hit = parsed.words.some(
      tok =>
        names.some(n => tokenMatches(n, [tok])) ||
        strengthNums.includes(tok) ||
        bareNumbers.includes(tok)
    );
    if (hit && Number.isFinite(word.confidence)) scores.push(word.confidence);
  }
  if (!scores.length) return fallback;
  const avg = scores.reduce((sum, s) => sum + s, 0) / scores.length;
  return Math.max(fallback, avg);
}

export function evaluateOcrResult(
  expected: string,
  data: OcrDataLike,
  alternatives: string[] = []
): PackageResult {
  const { lines, words } = collectLinesAndWords(data);
  const fullConf = matchedConfidence(expected, data.confidence, words);
  const fullResult = comparePackage(expected, data.text, fullConf, alternatives);
  if (fullResult === "package_conflict" || fullResult === "package_match") {
    return fullResult;
  }

  // Fallback to local line windows around the medicine name so unrelated text
  // (e.g., "Net Wt 10 g" or foil glare far from the label) does not block matching.
  const { names } = extractExpectedParts(expected);
  if (!lines.length || !names.length) return fullResult;

  let sawMatch = false;
  for (let i = 0; i < lines.length; i++) {
    const current = lines[i];
    if (!current) continue;
    const lineWords = parseLabel(current.text).words;
    if (!names.some(n => tokenMatches(n, lineWords))) continue;
    const candidateGroups: OcrLine[][] = [[current]];
    if (lines[i + 1]) candidateGroups.push([current, lines[i + 1]!]);
    if (lines[i - 1]) candidateGroups.push([lines[i - 1]!, current]);
    const around = lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 2));
    if (around.length > 2) candidateGroups.push(around);
    for (const group of candidateGroups) {
      const windowText = group.map(l => l.text).join(" ");
      const windowWords = group.flatMap(l => l.words ?? []);
      const winConf = matchedConfidence(expected, data.confidence, windowWords);
      const winRes = comparePackage(expected, windowText, winConf, alternatives);
      if (winRes === "package_conflict") return "package_conflict";
      if (winRes === "package_match") {
        sawMatch = true;
        break;
      }
    }
  }
  if (sawMatch) return "package_match";

  // Also check if an alternative medicine cleanly appears on its own line.
  for (const alt of alternatives) {
    if (alt === expected) continue;
    const altRes = evaluateOcrResult(alt, data, []);
    if (altRes === "package_match") return "package_conflict";
  }
  return "package_unclear";
}

function preprocessCanvas(
  video: HTMLVideoElement,
  cropRatio?: { w: number; h: number }
): { canvas: HTMLCanvasElement; brightness: number } {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const sx = cropRatio ? Math.round((vw * (1 - cropRatio.w)) / 2) : 0;
  const sy = cropRatio ? Math.round((vh * (1 - cropRatio.h)) / 2) : 0;
  const sw = cropRatio ? Math.round(vw * cropRatio.w) : vw;
  const sh = cropRatio ? Math.round(vh * cropRatio.h) : vh;

  const canvas = document.createElement("canvas");
  canvas.width = Math.min(1600, Math.max(640, sw * 2));
  canvas.height = Math.round((canvas.width * sh) / Math.max(1, sw));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = img.data;
  const hist = new Uint32Array(256);
  const total = px.length / 4;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const lum = Math.round(0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!);
    px[i] = lum;
    hist[lum] = (hist[lum] ?? 0) + 1;
    sum += lum;
  }
  const brightness = sum / Math.max(1, total);

  // Percentile contrast stretch lifts ink off shiny foil and low-contrast boxes.
  let acc = 0;
  let low = 0;
  let high = 255;
  const lowTarget = total * 0.02;
  const highTarget = total * 0.98;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= lowTarget && low === 0) low = v;
    if (acc >= highTarget) {
      high = v;
      break;
    }
  }
  const span = Math.max(30, high - low);
  for (let i = 0; i < px.length; i += 4) {
    const val = Math.max(0, Math.min(255, Math.round(((px[i]! - low) * 255) / span)));
    px[i] = val;
    px[i + 1] = val;
    px[i + 2] = val;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas, brightness };
}

type TesseractWorker = Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>>;
let workerPromise: Promise<TesseractWorker> | null = null;

async function getOcrWorker(): Promise<TesseractWorker> {
  if (!workerPromise) {
    const base = location.origin + "/checks";
    workerPromise = import("tesseract.js").then(({ createWorker }) =>
      createWorker("eng", 1, {
        langPath: base,
        gzip: false,
        cacheMethod: "refresh",
        workerPath: base + "/runtime/worker.min.js",
        corePath: base + "/runtime/tesseract-core-lstm.wasm.js"
      })
    ).catch(err => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export function resetOcrWorker() {
  const current = workerPromise;
  workerPromise = null;
  if (current) {
    void current.then(w => w.terminate()).catch(() => {});
  }
}

export async function readPackage(
  video: HTMLVideoElement,
  label: string,
  signal: AbortSignal,
  alternatives?: string[]
) {
  if (!video.videoWidth || signal.aborted) throw Error("Camera unavailable");
  const { PSM } = await import("tesseract.js");
  const worker = await getOcrWorker();
  const onAbort = () => resetOcrWorker();
  signal.addEventListener("abort", onAbort, { once: true });

  let bestText = "";
  let brightness = 128;
  let labelBox: NormalizedBox | null = null;
  let usedOpenCv = false;
  try {
    signal.throwIfAborted();
    // Pass 1: OpenCV.js adaptive threshold + contour label localization with SPARSE_TEXT.
    const full = preprocessCanvas(video);
    brightness = full.brightness;
    let pass1Canvas = full.canvas;
    let cvCanvas: HTMLCanvasElement | null = null;
    try {
      const { preprocessMedicineWithOpenCv } = await import("./opencv");
      const cvRes = await preprocessMedicineWithOpenCv(full.canvas);
      signal.throwIfAborted();
      if (cvRes) {
        cvCanvas = cvRes.canvas;
        pass1Canvas = cvRes.canvas;
        brightness = cvRes.brightness;
        labelBox = cvRes.labelBox;
        usedOpenCv = true;
      }
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const first = await worker.recognize(pass1Canvas, {}, { text: true, blocks: true });
      signal.throwIfAborted();
      bestText = first.data.text.trim();
      const firstResult = evaluateOcrResult(label, first.data, alternatives);
      if (firstResult !== "package_unclear") {
        return { result: firstResult, text: bestText.slice(0, 200), brightness, labelBox, usedOpenCv };
      }
    } finally {
      full.canvas.width = 0;
      if (cvCanvas) cvCanvas.width = 0;
    }

    // Pass 2: center-cropped contrast-stretched frame with SINGLE_BLOCK for glossy close-ups.
    const zoomed = preprocessCanvas(video, { w: 0.78, h: 0.65 });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      const second = await worker.recognize(zoomed.canvas, {}, { text: true, blocks: true });
      signal.throwIfAborted();
      if (second.data.text.trim().length > bestText.length) bestText = second.data.text.trim();
      const secondResult = evaluateOcrResult(label, second.data, alternatives);
      return { result: secondResult, text: bestText.slice(0, 200), brightness, labelBox, usedOpenCv };
    } finally {
      zoomed.canvas.width = 0;
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
