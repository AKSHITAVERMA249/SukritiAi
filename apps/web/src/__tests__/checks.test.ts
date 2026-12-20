import { expect, it } from "vitest";
import { agrees } from "../lib/faceCheck";
import { comparePackage, evaluateOcrResult } from "../lib/packageCheck";
import { project, type Action } from "../lib/rehearsal";

it("requires a single readable name and strength", () => {
  const check = (text:string, score=95) => comparePackage("Amlodipine 5 mg (BP)",text,score,["Metformin 500 mg"]);
  expect(check("AMLODIPINE 5mg")).toBe("package_match");
  expect(check("Amlodipine 10 mg")).toBe("package_conflict");
  expect(check("Metformin 500 mg")).toBe("package_conflict");
  expect(check("Amlodipine 5 mg",60)).toBe("package_unclear");
  for (const label of ["Amlodipine","Amlodipine 5mg 10mg","Other 5 mg",""]) {
    expect(check(label)).toBe("package_unclear");
  }
});

it("requires at least three matching face descriptors", () => {
  const a = Array(128).fill(0);
  const b = Array(128).fill(0.1);
  expect(agrees([a,b,a,b,a],a)).toBe(true);
  expect(agrees([b,a,b,a,b],a)).toBe(false);
  expect(agrees([[],[],[]],[])).toBe(false);
});

it("keeps camera evidence separate from intake and blocks a conflicting report", () => {
  const run = (...kinds:Action["kind"][]) => project(kinds.map((kind,i) => ({
    kind, id:String(i), at:i+1, target:"0"
  })));
  const result = run("due","ack_dose","face_same","package_match");
  expect(result.identity).toContain("matched");
  expect(result.verification).toContain("matched");
  expect(result.units).toBe(6);
  expect(run("due","package_conflict","report").units).toBe(6);
  expect(run("due","package_match","report").units).toBe(5);
});

it("only accepts a spoken report for an acknowledged dose with face, package and motion", () => {
  function check(...steps: Action["kind"][]) {
    return project(steps.map((kind,i)=>({id:String(i),kind,at:i+1,target:"0"})));
  }
  const matched = ["due","ack_dose","face_same","package_match"] as const;
  expect(check(...matched,"motion_seen").units).toBe(6);
  expect(check(...matched,"motion_unclear","spoken_report").units).toBe(6);
  expect(check(...matched,"motion_seen","face_different","spoken_report").units).toBe(6);
  expect(check(...matched,"motion_seen","spoken_report","spoken_report").units).toBe(5);
  expect(check(...matched,"motion_seen","spoken_report").dose).toBe("self_reported");
});

it("handles OCR glyph noise, medicines saved without units, and noisy strip confidence", () => {
  expect(comparePackage("Amlodipine 5 mg (BP)", "AMLODlPINE 5 mq", 92)).toBe("package_match");
  expect(comparePackage("Metformin 500 mg", "METFORMIN 5OO mg", 92)).toBe("package_match");
  expect(comparePackage("Dolo 650", "DOLO 650 Tablet", 90)).toBe("package_match");
  expect(comparePackage("Dolo 650", "DOLO 500 Tablet", 90)).toBe("package_conflict");
  expect(comparePackage("Dolo 650", "Crocin 650", 90)).toBe("package_unclear");

  // Noisy background lowers page confidence to 48, but medicine name + strength words are high confidence.
  const matched = evaluateOcrResult("Amlodipine 5 mg (BP)", {
    text: "Batch AB12\nAMLODIPINE 5 mg\nNet Wt 10 g",
    confidence: 48,
    blocks: [{
      paragraphs: [{
        lines: [
          { text: "Batch AB12", words: [{ text: "Batch", confidence: 30 }, { text: "AB12", confidence: 20 }] },
          { text: "AMLODIPINE 5 mg", words: [{ text: "AMLODIPINE", confidence: 92 }, { text: "5", confidence: 90 }, { text: "mg", confidence: 88 }] },
          { text: "Net Wt 10 g", words: [{ text: "Net", confidence: 35 }, { text: "Wt", confidence: 30 }, { text: "10", confidence: 55 }, { text: "g", confidence: 50 }] }
        ]
      }]
    }]
  });
  expect(matched).toBe("package_match");

  const conflict = evaluateOcrResult("Amlodipine 5 mg (BP)", {
    text: "AMLODIPINE 10 mg\nNet Wt 10 g",
    confidence: 48,
    blocks: [{
      paragraphs: [{
        lines: [
          { text: "AMLODIPINE 10 mg", words: [{ text: "AMLODIPINE", confidence: 92 }, { text: "10", confidence: 91 }, { text: "mg", confidence: 90 }] },
          { text: "Net Wt 10 g", words: [{ text: "Net", confidence: 30 }, { text: "10", confidence: 40 }, { text: "g", confidence: 40 }] }
        ]
      }]
    }]
  });
  expect(conflict).toBe("package_conflict");
});
