import { useSyncExternalStore } from "react";
import type { OnboardingDraft } from "@smriti/shared";

const key = "sukriti.completedSetup";
export function saveSetup(draft: OnboardingDraft) {
  const profile = {
    name: draft.elder.displayName,
    camera: draft.consents.cameraVerification,
    medicines: draft.medicines.map(m => ({
      label: [m.name,m.strength].filter(Boolean).join(" "), times: m.times
    }))
  };
  localStorage.setItem(key, JSON.stringify(profile));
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
      name: string; camera: boolean; medicines: {label: string; times: string[]}[];
    };
  } catch {
    return null;
  }
}
