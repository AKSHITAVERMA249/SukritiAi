import { syncDaily } from "./android";
import { forgetFace } from "./faceCheck";
import { useSyncExternalStore } from "react";
import type { OnboardingDraft } from "@smriti/shared";

const key = "sukriti.completedSetup";
function previousName() {
  try { return JSON.parse(localStorage.getItem(key) ?? "null")?.name; } catch { return null; }
}
export function saveSetup(draft: OnboardingDraft) {
  const profile = {
    name: draft.elder.displayName,
    face: draft.consents.faceRecognition,
    camera: draft.consents.cameraVerification,
    medicines: draft.medicines.map(m => ({
      label: [m.name,m.strength].filter(Boolean).join(" "), times: m.times
    }))
  };
  if (!profile.face || !profile.camera || previousName() !== profile.name) void forgetFace().catch(() => {});
  localStorage.setItem(key, JSON.stringify(profile));
  syncDaily(profile.medicines);
  window.dispatchEvent(new Event("setupSaved"));
}
function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("setupSaved", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("setupSaved", listener);
  };
}
export function useSetup() {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as {
      name: string; face?: boolean; camera: boolean; medicines: {label: string; times: string[]}[];
    };
  } catch {
    return null;
  }
}
