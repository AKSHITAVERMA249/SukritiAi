import type { IdentityResult } from "./database.types.js";

/** Pinned on-device embedding model version (SPEC R-6.24). */
export const FACE_MODEL_VERSION = "mobilefacenet-onnx-v1" as const;
export const FACE_MATCH_T = 0.6;
export const MIN_AGREEING_FRAMES = 3;
export const CAMERA_SESSION_MAX_SECONDS = 120;

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const ai = a[i] ?? 0;
    const bi = b[i] ?? 0;
    dot += ai * bi;
    normA += ai * ai;
    normB += bi * bi;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function computeCentroid(embeddings: number[][]): number[] {
  const first = embeddings[0];
  if (!first || first.length === 0) return [];
  const dim = first.length;
  const out = new Array<number>(dim).fill(0);
  for (const vec of embeddings) {
    if (vec.length !== dim) continue;
    for (let i = 0; i < dim; i += 1) {
      out[i] = (out[i] ?? 0) + (vec[i] ?? 0);
    }
  }
  return out.map((v) => v / embeddings.length);
}

export interface IdentityEvalInput {
  centroid: number[];
  frameEmbeddings: number[][];
  frameQualityOk: boolean;
  livenessPassed: boolean;
  biometricConsentGranted: boolean;
  assistedIntakeConfirmed?: boolean;
  threshold?: number;
}

export interface IdentityEvalOutput {
  result: IdentityResult;
  similarity: number | null;
  liveness: boolean | null;
  agreeingFrames: number;
  alertSeverity: "S2" | null;
  reason: string;
}

/**
 * Pure 1:1 identity decision (SPEC §6.3b, R-6.19 / R-6.20).
 * Never blocks medicine-taking or SOS on failure (R-6.21).
 */
export function evaluateIdentityFrames(input: IdentityEvalInput): IdentityEvalOutput {
  if (!input.biometricConsentGranted) {
    return {
      result: "not_checked",
      similarity: null,
      liveness: null,
      agreeingFrames: 0,
      alertSeverity: null,
      reason: "biometric_consent_disabled"
    };
  }
  if (!input.frameQualityOk || input.frameEmbeddings.length === 0) {
    return {
      result: "poor_quality",
      similarity: null,
      liveness: null,
      agreeingFrames: 0,
      alertSeverity: null,
      reason: "poor_frame_quality"
    };
  }
  if (!input.livenessPassed) {
    return {
      result: "no_match",
      similarity: 0,
      liveness: false,
      agreeingFrames: 0,
      alertSeverity: "S2",
      reason: "liveness_failed_spoof_rejected"
    };
  }

  const threshold = input.threshold ?? FACE_MATCH_T;
  const sims = input.frameEmbeddings.map((emb) => cosineSimilarity(input.centroid, emb));
  const agreeing = sims.filter((s) => s >= threshold).length;
  const avgSim = sims.reduce((a, b) => a + b, 0) / sims.length;

  if (agreeing >= MIN_AGREEING_FRAMES) {
    return {
      result: "match",
      similarity: Number(avgSim.toFixed(4)),
      liveness: true,
      agreeingFrames: agreeing,
      alertSeverity: null,
      reason: "identity_matched"
    };
  }

  if (input.assistedIntakeConfirmed) {
    return {
      result: "assisted",
      similarity: Number(avgSim.toFixed(4)),
      liveness: true,
      agreeingFrames: agreeing,
      alertSeverity: null,
      reason: "caregiver_assisted_intake"
    };
  }

  return {
    result: "no_match",
    similarity: Number(avgSim.toFixed(4)),
    liveness: true,
    agreeingFrames: agreeing,
    alertSeverity: "S2",
    reason: "identity_no_match"
  };
}

export interface CameraGuardState {
  explicitOkTapped: boolean;
  visibilityState: "visible" | "hidden";
  cameraConsentGranted: boolean;
  cameraPermissionGranted: boolean;
}

/** Explicit tap-to-camera guard (SPEC R-6.5a). Camera stops immediately when hidden/revoked. */
export function canStartCamera(state: CameraGuardState): boolean {
  return (
    state.explicitOkTapped &&
    state.visibilityState === "visible" &&
    state.cameraConsentGranted &&
    state.cameraPermissionGranted
  );
}
