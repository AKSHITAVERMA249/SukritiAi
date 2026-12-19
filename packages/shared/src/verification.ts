import type { VerificationResult } from "./types.js";

/** Tunable decision thresholds (SPEC R-6.8). */
export const DUE_MATCH_THRESHOLD = 0.85;
export const OTHER_MED_MISMATCH_THRESHOLD = 0.7;
export const INGESTION_THRESHOLD = 0.7;
export const CLIP_RETENTION_DAYS = 30;

export interface VerificationDecisionInput {
  dueMedicineId: string;
  identityResult: VerificationResult["identity"]["result"];
  identitySimilarity?: number | null;
  identityLiveness?: boolean | null;
  matchedMedicineId: string | null;
  matchedConfidence: number;
  observedCount: number;
  expectedCount: number;
  countConfidence: number;
  ingestionObserved: boolean;
  ingestionConfidence: number;
  isLookAlikeAmbiguous?: boolean;
}

/**
 * Pure verification decision rules (SPEC R-6.8 / R-6.9).
 * - Never auto-verifies look-alike pills, weak count/ingestion evidence, or identity no_match.
 * - Mismatch emits S3 stop warning and marks nothing taken.
 */
export function evaluateMedicineVerification(
  input: VerificationDecisionInput
): VerificationResult {
  const reasons: string[] = [];
  const overall = Number(
    (
      (input.matchedConfidence + input.countConfidence + input.ingestionConfidence) /
      3
    ).toFixed(4)
  );

  // Mismatch rules first (wrong medicine or overdose count)
  const wrongMedicine =
    input.matchedMedicineId !== null &&
    input.matchedMedicineId !== input.dueMedicineId &&
    input.matchedConfidence >= OTHER_MED_MISMATCH_THRESHOLD;
  if (wrongMedicine) {
    reasons.push("wrong_medicine_detected");
  }
  if (input.observedCount > input.expectedCount) {
    reasons.push("dose_count_exceeds_expected");
  }
  if (wrongMedicine || input.observedCount > input.expectedCount) {
    return {
      identity: {
        result: input.identityResult,
        similarity: input.identitySimilarity ?? null,
        liveness: input.identityLiveness ?? null
      },
      medicine_match: {
        medicine_id: input.matchedMedicineId,
        confidence: input.matchedConfidence
      },
      dose_count: {
        observed: input.observedCount,
        expected: input.expectedCount,
        confidence: input.countConfidence
      },
      ingestion_observed: {
        value: input.ingestionObserved,
        confidence: input.ingestionConfidence
      },
      overall_confidence: overall,
      decision: "mismatch",
      reasons
    };
  }

  const identityAllowed =
    input.identityResult === "match" ||
    input.identityResult === "not_checked" ||
    input.identityResult === "assisted";

  const canVerify =
    identityAllowed &&
    !input.isLookAlikeAmbiguous &&
    input.matchedMedicineId === input.dueMedicineId &&
    input.matchedConfidence >= DUE_MATCH_THRESHOLD &&
    input.countConfidence >= DUE_MATCH_THRESHOLD &&
    input.observedCount === input.expectedCount &&
    input.ingestionObserved &&
    input.ingestionConfidence >= INGESTION_THRESHOLD;

  if (!identityAllowed) reasons.push(`identity_${input.identityResult}`);
  if (input.isLookAlikeAmbiguous) reasons.push("look_alike_ambiguous");
  if (input.matchedConfidence < DUE_MATCH_THRESHOLD) reasons.push("low_medicine_confidence");
  if (input.countConfidence < DUE_MATCH_THRESHOLD) reasons.push("weak_count_evidence");
  if (input.observedCount !== input.expectedCount) reasons.push("dose_count_mismatch");
  if (!input.ingestionObserved || input.ingestionConfidence < INGESTION_THRESHOLD) {
    reasons.push("weak_ingestion_evidence");
  }

  return {
    identity: {
      result: input.identityResult,
      similarity: input.identitySimilarity ?? null,
      liveness: input.identityLiveness ?? null
    },
    medicine_match: {
      medicine_id: input.matchedMedicineId,
      confidence: input.matchedConfidence
    },
    dose_count: {
      observed: input.observedCount,
      expected: input.expectedCount,
      confidence: input.countConfidence
    },
    ingestion_observed: {
      value: input.ingestionObserved,
      confidence: input.ingestionConfidence
    },
    overall_confidence: overall,
    decision: canVerify ? "verified" : "unsure",
    reasons: canVerify ? ["all_gates_passed"] : reasons
  };
}

/**
 * On-device face-redaction upload gate (SPEC R-6.6, R-11.6).
 * Raw face frames MUST be discarded if redaction fails or camera consent is missing.
 */
export function gateRedactedEvidence(
  redactionSucceeded: boolean,
  cameraConsentGranted: boolean
): { allowUpload: boolean; fallback: "none" | "self_report_or_guardian_confirm" } {
  if (redactionSucceeded && cameraConsentGranted) {
    return { allowUpload: true, fallback: "none" };
  }
  return { allowUpload: false, fallback: "self_report_or_guardian_confirm" };
}

export function computeClipExpiresAt(capturedAtUtc: Date): string {
  const expires = new Date(capturedAtUtc.getTime() + CLIP_RETENTION_DAYS * 86_400_000);
  return expires.toISOString();
}
