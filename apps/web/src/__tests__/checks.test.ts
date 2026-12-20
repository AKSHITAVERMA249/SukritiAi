import { expect, it } from "vitest";
import { agrees } from "../lib/faceCheck";
import { comparePackage } from "../lib/packageCheck";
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
