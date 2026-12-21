export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OpenCvFaceStats {
  brightness: number;
  sharpness: number;
  ok: boolean;
  engine: "opencv.js";
}

export interface OpenCvMedicinePreprocess {
  canvas: HTMLCanvasElement;
  brightness: number;
  labelBox: NormalizedBox | null;
  engine: "opencv.js";
}

type OpenCvModule = typeof import("@techstark/opencv-js");
let cvPromise: Promise<OpenCvModule> | null = null;

async function getCv(): Promise<OpenCvModule> {
  if (!cvPromise) {
    cvPromise = import("@techstark/opencv-js")
      .then(async (mod) => {
        const candidate = (mod as unknown as { default?: unknown }).default ?? mod;
        if (candidate instanceof Promise) {
          return (await candidate) as OpenCvModule;
        }
        const obj = candidate as Record<string, unknown>;
        if (typeof obj.Mat === "function") {
          return candidate as OpenCvModule;
        }
        return await new Promise<OpenCvModule>((resolve, reject) => {
          const timer = window.setTimeout(
            () => reject(new Error("opencv_init_timeout")),
            12000
          );
          obj.onRuntimeInitialized = () => {
            window.clearTimeout(timer);
            resolve(candidate as OpenCvModule);
          };
        });
      })
      .catch((err) => {
        cvPromise = null;
        throw err;
      });
  }
  return cvPromise;
}

export function isOpenCvLoaded(): boolean {
  return cvPromise !== null;
}

export async function analyzeFaceFrameWithOpenCv(
  video: HTMLVideoElement
): Promise<OpenCvFaceStats | null> {
  if (!video.videoWidth || !video.videoHeight) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = Math.max(180, Math.round((320 * video.videoHeight) / video.videoWidth));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  try {
    const cv = await getCv();
    const src = cv.imread(canvas);
    const gray = new cv.Mat();
    const eq = new cv.Mat();
    const lap = new cv.Mat();
    const meanMat = new cv.Mat();
    const stdMat = new cv.Mat();
    try {
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
      cv.equalizeHist(gray, eq);
      const brightness = Number(cv.mean(gray)[0] ?? 128);
      cv.Laplacian(eq, lap, cv.CV_64F);
      cv.meanStdDev(lap, meanMat, stdMat);
      const stdVal = Number(stdMat.doubleAt(0, 0));
      const sharpness = stdVal * stdVal;
      return {
        brightness,
        sharpness,
        ok: brightness >= 40 && brightness <= 235 && sharpness >= 20,
        engine: "opencv.js"
      };
    } finally {
      src.delete();
      gray.delete();
      eq.delete();
      lap.delete();
      meanMat.delete();
      stdMat.delete();
      canvas.width = 0;
    }
  } catch {
    canvas.width = 0;
    return null;
  }
}

export async function preprocessMedicineWithOpenCv(
  sourceCanvas: HTMLCanvasElement
): Promise<OpenCvMedicinePreprocess | null> {
  if (!sourceCanvas.width || !sourceCanvas.height) return null;
  try {
    const cv = await getCv();
    const src = cv.imread(sourceCanvas);
    const gray = new cv.Mat();
    const blur = new cv.Mat();
    const thresh = new cv.Mat();
    const inv = new cv.Mat();
    const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(15, 7));
    const morphed = new cv.Mat();
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();
    try {
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
      const brightness = Number(cv.mean(gray)[0] ?? 128);
      cv.GaussianBlur(gray, blur, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);
      cv.adaptiveThreshold(
        blur,
        thresh,
        255,
        cv.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv.THRESH_BINARY,
        21,
        9
      );

      // Locate largest text/label region contour for the live bounding box overlay.
      cv.bitwise_not(thresh, inv);
      cv.dilate(inv, morphed, kernel);
      cv.findContours(morphed, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      const frameArea = sourceCanvas.width * sourceCanvas.height;
      let bestArea = 0;
      let labelBox: NormalizedBox | null = null;
      for (let i = 0; i < contours.size(); i++) {
        const contour = contours.get(i);
        const rect = cv.boundingRect(contour);
        contour.delete();
        const area = rect.width * rect.height;
        if (area > frameArea * 0.04 && area < frameArea * 0.92 && area > bestArea) {
          bestArea = area;
          labelBox = {
            x: rect.x / sourceCanvas.width,
            y: rect.y / sourceCanvas.height,
            width: rect.width / sourceCanvas.width,
            height: rect.height / sourceCanvas.height
          };
        }
      }

      const outCanvas = document.createElement("canvas");
      outCanvas.width = sourceCanvas.width;
      outCanvas.height = sourceCanvas.height;
      cv.imshow(outCanvas, thresh);

      return {
        canvas: outCanvas,
        brightness,
        labelBox,
        engine: "opencv.js"
      };
    } finally {
      src.delete();
      gray.delete();
      blur.delete();
      thresh.delete();
      inv.delete();
      kernel.delete();
      morphed.delete();
      contours.delete();
      hierarchy.delete();
    }
  } catch {
    return null;
  }
}
