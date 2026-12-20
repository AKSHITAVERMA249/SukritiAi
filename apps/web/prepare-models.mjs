import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { copyFileSync, mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const face = dirname(require.resolve("@vladmandic/face-api/package.json"));
const ocr = dirname(require.resolve("tesseract.js/package.json"));
const core = dirname(createRequire(require.resolve("tesseract.js")).resolve("tesseract.js-core"));
const output = "public/checks/runtime";
mkdirSync(output, {recursive:true});
for (const model of ["tiny_face_detector_model", "face_landmark_68_tiny_model", "face_recognition_model"]) {
  for (const suffix of [".bin", "-weights_manifest.json"]) {
    copyFileSync(join(face, "model", model + suffix), join(output, model + suffix));
  }
}
copyFileSync(join(ocr,"dist/worker.min.js"),join(output,"worker.min.js"));
copyFileSync(join(core,"tesseract-core-lstm.wasm.js"),join(output,"tesseract-core-lstm.wasm.js"));
for (const [name,path] of Object.entries({face,ocr,core})) {
  copyFileSync(join(path,name === "ocr" ? "LICENSE.md" : "LICENSE"),join(output,name+"-LICENSE.txt"));
}
const vision = dirname(require.resolve("@mediapipe/tasks-vision"));
for (const target of ["vision_wasm_internal","vision_wasm_nosimd_internal"]) {
  for (const ext of ["js","wasm"]) {
    const file = target+"."+ext;
    copyFileSync(join(vision,"wasm",file),join(output,file));
  }
}
