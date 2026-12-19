import { describe, expect, it } from "vitest";
import {
  canStartCamera,
  computeCentroid,
  cosineSimilarity,
  evaluateIdentityFrames
} from "../identity.js";
import {
  computeClipExpiresAt,
  evaluateMedicineVerification,
  gateRedactedEvidence
} from "../verification.js";

describe("M9A: 1:1 Face Identity & Camera Guard (SPEC §6.3b, R-6.5a)", () => {
  const enrolled = computeCentroid([
    [1, 0, 0, 0],
    [0.98, 0.02, 0, 0]
  ]);

  it("matches when >=3/5 frames meet FACE_MATCH_T and liveness passes (D7)", () => {
    expect(cosineSimilarity(enrolled, [1, 0, 0, 0])).toBeGreaterThan(0.99);
    const out = evaluateIdentityFrames({
      centroid: enrolled,
      frameEmbeddings: [
        [0.99, 0.01, 0, 0],
        [0.97, 0.03, 0, 0],
        [0.95, 0.05, 0, 0],
        [0, 1, 0, 0],
        [0, 1, 0, 0]
      ],
      frameQualityOk: true,
      livenessPassed: true,
      biometricConsentGranted: true
    });
    expect(out.result).toBe("match");
    expect(out.agreeingFrames).toBe(3);
    expect(out.alertSeverity).toBeNull();
  });

  it("rejects printed photo / spoof via liveness and flags S2 (D7)", () => {
    const out = evaluateIdentityFrames({
      centroid: enrolled,
      frameEmbeddings: [[1, 0, 0, 0]],
      frameQualityOk: true,
      livenessPassed: false,
      biometricConsentGranted: true
    });
    expect(out.result).toBe("no_match");
    expect(out.liveness).toBe(false);
    expect(out.alertSeverity).toBe("S2");
  });

  it("supports caregiver assisted intake and biometric consent withdrawal", () => {
    const assisted = evaluateIdentityFrames({
      centroid: enrolled,
      frameEmbeddings: [[0, 1, 0, 0], [0, 1, 0, 0], [0, 1, 0, 0]],
      frameQualityOk: true,
      livenessPassed: true,
      biometricConsentGranted: true,
      assistedIntakeConfirmed: true
    });
    expect(assisted.result).toBe("assisted");

    const disabled = evaluateIdentityFrames({
      centroid: enrolled,
      frameEmbeddings: [[1, 0, 0, 0]],
      frameQualityOk: true,
      livenessPassed: true,
      biometricConsentGranted: false
    });
    expect(disabled.result).toBe("not_checked");
  });

  it("blocks camera until explicit OK, visible foreground, consent, and permission (R-6.5a)", () => {
    expect(
      canStartCamera({
        explicitOkTapped: true,
        visibilityState: "visible",
        cameraConsentGranted: true,
        cameraPermissionGranted: true
      })
    ).toBe(true);
    expect(
      canStartCamera({
        explicitOkTapped: false,
        visibilityState: "visible",
        cameraConsentGranted: true,
        cameraPermissionGranted: true
      })
    ).toBe(false);
    expect(
      canStartCamera({
        explicitOkTapped: true,
        visibilityState: "hidden",
        cameraConsentGranted: true,
        cameraPermissionGranted: true
      })
    ).toBe(false);
  });
});

describe("M9: Medicine Verification Decision & Redaction Gate (SPEC R-6.6..R-6.11)", () => {
  it("verifies only when all gates pass", () => {
    const res = evaluateMedicineVerification({
      dueMedicineId: "med-bp",
      identityResult: "match",
      matchedMedicineId: "med-bp",
      matchedConfidence: 0.9,
      observedCount: 1,
      expectedCount: 1,
      countConfidence: 0.92,
      ingestionObserved: true,
      ingestionConfidence: 0.8
    });
    expect(res.decision).toBe("verified");
  });

  it("detects wrong pill mismatch (D3) and overdose count > expected", () => {
    const wrong = evaluateMedicineVerification({
      dueMedicineId: "med-bp",
      identityResult: "match",
      matchedMedicineId: "med-other",
      matchedConfidence: 0.78,
      observedCount: 1,
      expectedCount: 1,
      countConfidence: 0.9,
      ingestionObserved: false,
      ingestionConfidence: 0.5
    });
    expect(wrong.decision).toBe("mismatch");

    const overdose = evaluateMedicineVerification({
      dueMedicineId: "med-bp",
      identityResult: "match",
      matchedMedicineId: "med-bp",
      matchedConfidence: 0.95,
      observedCount: 2,
      expectedCount: 1,
      countConfidence: 0.9,
      ingestionObserved: true,
      ingestionConfidence: 0.9
    });
    expect(overdose.decision).toBe("mismatch");
  });

  it("never auto-verifies look-alikes, weak ingestion, or identity no_match", () => {
    const lookAlike = evaluateMedicineVerification({
      dueMedicineId: "med-bp",
      identityResult: "match",
      matchedMedicineId: "med-bp",
      matchedConfidence: 0.92,
      observedCount: 1,
      expectedCount: 1,
      countConfidence: 0.9,
      ingestionObserved: true,
      ingestionConfidence: 0.9,
      isLookAlikeAmbiguous: true
    });
    expect(lookAlike.decision).toBe("unsure");

    const weakIngestion = evaluateMedicineVerification({
      dueMedicineId: "med-bp",
      identityResult: "match",
      matchedMedicineId: "med-bp",
      matchedConfidence: 0.92,
      observedCount: 1,
      expectedCount: 1,
      countConfidence: 0.9,
      ingestionObserved: true,
      ingestionConfidence: 0.5
    });
    expect(weakIngestion.decision).toBe("unsure");

    const noMatch = evaluateMedicineVerification({
      dueMedicineId: "med-bp",
      identityResult: "no_match",
      matchedMedicineId: "med-bp",
      matchedConfidence: 0.95,
      observedCount: 1,
      expectedCount: 1,
      countConfidence: 0.95,
      ingestionObserved: true,
      ingestionConfidence: 0.95
    });
    expect(noMatch.decision).toBe("unsure");
  });

  it("discards unredacted evidence (R-6.6) and sets 30-day expiry (R-6.11)", () => {
    expect(gateRedactedEvidence(false, true)).toEqual({
      allowUpload: false,
      fallback: "self_report_or_guardian_confirm"
    });
    expect(gateRedactedEvidence(true, false).allowUpload).toBe(false);
    expect(gateRedactedEvidence(true, true).allowUpload).toBe(true);
    expect(computeClipExpiresAt(new Date("2026-12-01T00:00:00.000Z"))).toBe(
      "2026-12-31T00:00:00.000Z"
    );
  });
});
