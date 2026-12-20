import { syncDaily, syncEmergencyContacts } from "./android";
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
    guardian_contacts: draft.consents.whatsappAlerts ? [
      { user_id: "primary-guardian", name: draft.guardian.fullName, phone: draft.guardian.phone, escalation_order: 1 },
      { user_id: "emergency-contact", name: draft.elder.emergencyContactName, phone: draft.elder.emergencyContactPhone, escalation_order: 2 }
    ] : [],
    medicines: draft.medicines.map(m => ({
      label: [m.name,m.strength].filter(Boolean).join(" "), times: m.times
    }))
  };
  if (!profile.face || !profile.camera || previousName() !== profile.name) void forgetFace().catch(() => {});
  localStorage.setItem(key, JSON.stringify(profile));
  syncDaily(profile.medicines);
  syncEmergencyContacts(profile.guardian_contacts);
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
    const profile = JSON.parse(raw) as {
      name: string; face?: boolean; camera: boolean; guardian_contacts?: {user_id:string;name:string;phone:string;escalation_order:number}[];
      medicines: {label: string; times: string[]}[];
    };
    if (!profile.guardian_contacts) {
      const draft = JSON.parse(localStorage.getItem("smriti_onboarding_draft_v1") ?? "null") as OnboardingDraft | null;
      if (draft?.completedAt && draft.consents.whatsappAlerts) profile.guardian_contacts = [
        { user_id: "primary-guardian", name: draft.guardian.fullName, phone: draft.guardian.phone, escalation_order: 1 },
        { user_id: "emergency-contact", name: draft.elder.emergencyContactName, phone: draft.elder.emergencyContactPhone, escalation_order: 2 }
      ];
    }
    return profile;
  } catch {
    return null;
  }
}
