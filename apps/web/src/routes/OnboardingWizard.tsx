import { saveSetup } from "../lib/demoProfile";
import { useEffect, useState } from "react";
import {
  Step4MedicinesSchema,
  SystemClock,
  buildOnboardingCompletionBundle,
  createDefaultOnboardingDraft,
  deriveQuietHours,
  type OnboardingDraft,
  type OnboardingMedicine
} from "@smriti/shared";
import { useAuth } from "../auth/AuthContext";
import { uploadOnboardingPhotoLive } from "../lib/liveData";
import { getSupabaseClient, isSupabaseConfigured } from "../lib/supabase";

const DRAFT_KEY = "smriti_onboarding_draft_v1";

const LABELS = {
  en: {
    title: "Care Onboarding Wizard",
    subtitle: "Resumable 6-step setup. Every change saves automatically as a draft.",
    steps: [
      "1. Guardian",
      "2. Elder Profile",
      "3. Routine & Quiet Hours",
      "4. Medicines (R-6.1)",
      "5. Saathi Profile",
      "6. Consents & Controls"
    ],
    next: "Next step",
    back: "Back",
    complete: "Complete Onboarding",
    saveEdit: "Save Edit (Bump Version)",
    faceStubTitle: "Face Enrollment (M9A Stub)",
    faceStubBody:
      "5-capture on-device face enrollment and separate biometric consent (SPEC §6.3b, R-6.22) will activate in Milestone M9A. No raw face images are uploaded."
  },
  hi: {
    title: "केयर ऑनबोर्डिंग विज़ार्ड",
    subtitle: "6 चरणों का आसान सेटअप। हर बदलाव अपने-आप ड्राफ्ट में सेव होता है।",
    steps: [
      "1. अभिभावक",
      "2. बुज़ुर्ग प्रोफ़ाइल",
      "3. दिनचर्या और शांत समय",
      "4. दवाइयाँ (R-6.1)",
      "5. साथी प्रोफ़ाइल",
      "6. सहमति और नियंत्रण"
    ],
    next: "अगला चरण",
    back: "पीछे",
    complete: "ऑनबोर्डिंग पूरा करें",
    saveEdit: "बदलाव सेव करें",
    faceStubTitle: "चेहरा नामांकन (M9A स्टब)",
    faceStubBody:
      "5-कैप्चर ऑन-डिवाइस चेहरा नामांकन और अलग बायोमेट्रिक सहमति (SPEC §6.3b, R-6.22) Milestone M9A में चालू होगा।"
  }
} as const;

export function OnboardingWizard({ persist = true, initial, onPrivateSave }: { persist?: boolean; initial?: OnboardingDraft | undefined; onPrivateSave?:(draft:OnboardingDraft)=>void }) {
  const { elderId, liveMode, refreshLiveMembership } = useAuth();
  const [lang, setLang] = useState<"en" | "hi">("en");
  const t = LABELS[lang];

  const [draft, setDraft] = useState<OnboardingDraft>(() => {
    if(initial)return {...initial,currentStep:1};
    if (persist && typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(DRAFT_KEY);
        if (raw) {
          return JSON.parse(raw) as OnboardingDraft;
        }
      } catch {
        // fall through to default
      }
    }
    return createDefaultOnboardingDraft();
  });

  const [error, setError] = useState<string | null>(null);
  const [completionMessage, setCompletionMessage] = useState<string | null>(null);
  const [pairUrl, setPairUrl] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const handlePhotoFile = async (
    bucket: "elder-photos" | "medicine-photos",
    file: File | undefined,
    onPath: (path: string) => void
  ) => {
    if (!file) return;
    setError(null);
    if (liveMode && isSupabaseConfigured() && elderId) {
      setUploadNotice(`Uploading ${file.name}…`);
      const res = await uploadOnboardingPhotoLive(bucket, elderId, file);
      if (res.ok && res.path) {
        onPath(res.path);
        setUploadNotice(`Uploaded ${file.name} to private storage.`);
      } else {
        setUploadNotice(null);
        setError(res.error ?? "Photo upload failed.");
      }
      return;
    }
    const clean = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "photo.jpg";
    onPath(`${bucket}/demo-${clean}`);
    setUploadNotice(`Selected ${file.name} (local demo path set).`);
  };

  useEffect(() => {
    if (persist && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [draft, persist]);

  const quietHours = deriveQuietHours(draft.routine.wakeTime, draft.routine.sleepTime);

  const updateMedicine = (index: number, patch: Partial<OnboardingMedicine>) => {
    setDraft((prev) => ({
      ...prev,
      medicines: prev.medicines.map((m, i) => (i === index ? { ...m, ...patch } : m))
    }));
  };

  const handleComplete = async () => {
    setError(null);
    setCompletionMessage(null);
    setPairUrl(null);
    try {
      const clock = new SystemClock();
      const bundle = buildOnboardingCompletionBundle(elderId, draft, clock.nowIsoUtc());
      if (onPrivateSave) {
        const completed={...draft,profileVersion:bundle.profileVersion,completedAt:bundle.event.ts};
        setDraft(completed);
        setCompletionMessage("Profile ready to save to private care memory.");
        onPrivateSave(completed);
        return;
      }
      if (liveMode && isSupabaseConfigured()) {
        const client = getSupabaseClient();
        if (!client) throw new Error("Live database is not available.");
        const { data: { user } } = await client.auth.getUser();
        if (!user) throw new Error("Sign in to the guardian account before onboarding.");
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        const token = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
        const { data, error: saveError } = await client.rpc("complete_elder_onboarding", {
          p_draft: draft,
          p_pair_token: token,
          p_device_label: "Elder phone"
        });
        if (saveError) throw new Error(saveError.message);
        const result = data as { elder_id?: string } | null;
        if (!result?.elder_id) throw new Error("The elder profile was not created.");
        const pairLink = `${window.location.origin}/elder/pair#${token}`;
        setPairUrl(pairLink);
        const completed = { ...draft, profileVersion: bundle.profileVersion, completedAt: clock.nowIsoUtc() };
        setDraft(completed);
        setCompletionMessage("Elder profile saved securely. Share the pairing link with the elder phone within 24 hours.");
        await refreshLiveMembership();
        return;
      }
      if (persist) saveSetup(draft);
      setDraft((prev) => ({
        ...prev,
        profileVersion: bundle.profileVersion,
        completedAt: bundle.event.ts
      }));
      setCompletionMessage(
        `Onboarding saved! profile_version=${bundle.profileVersion}, event=${bundle.event.type}, schedules=${bundle.scheduleCount}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Validation failed. Please check inputs.");
    }
  };

  const goNext = () => {
    setError(null);
    if (draft.currentStep === 4) {
      const check = Step4MedicinesSchema.safeParse({ medicines: draft.medicines });
      if (!check.success) {
        setError(check.error.issues[0]?.message ?? "Check medicine fields.");
        return;
      }
    }
    setDraft((prev) => ({ ...prev, currentStep: Math.min(6, prev.currentStep + 1) }));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-900">{t.title}</h2>
          <p className="text-sm text-stone-600">{t.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const sample = createDefaultOnboardingDraft();
              setDraft({ ...sample, currentStep: draft.currentStep });
              setError(null);
            }}
            className="px-3 py-1.5 rounded-lg border border-teal-700 bg-teal-50 text-teal-900 text-xs font-semibold hover:bg-teal-100"
          >
            Fill sample data
          </button>
          <button
            type="button"
            onClick={() => setLang((prev) => (prev === "en" ? "hi" : "en"))}
            className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-sm font-medium hover:bg-stone-50"
          >
            {lang === "en" ? "हिंदी" : "English"}
          </button>
          <span className="text-xs px-2.5 py-1 rounded-full bg-stone-200 text-stone-800">
            v{draft.profileVersion}
          </span>
        </div>
      </div>

      {/* Stepper */}
      <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
        {t.steps.map((label, idx) => {
          const stepNum = idx + 1;
          const active = draft.currentStep === stepNum;
          return (
            <li key={label}>
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, currentStep: stepNum }))}
                className={`w-full text-left px-3 py-2 rounded-lg border ${
                  active
                    ? "border-teal-700 bg-teal-50 font-semibold text-teal-900"
                    : "border-stone-200 bg-white text-stone-600"
                }`}
              >
                {label}
              </button>
            </li>
          );
        })}
      </ol>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 border border-red-200 text-red-900 p-3 text-sm">
          {error}
        </p>
      )}
      {uploadNotice && (
        <p className="rounded-lg bg-teal-50 border border-teal-200 text-teal-900 p-2.5 text-xs">
          {uploadNotice}
        </p>
      )}
      {completionMessage && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 p-3 text-sm space-y-2">
          <p>{completionMessage}</p>
          <div className="flex flex-wrap gap-3 text-xs font-semibold">
            <a className="underline" href="/guardian">Open Guardian Dashboard →</a>
            <a className="underline" href="/elder">Open Elder App →</a>
            <a className="underline" href="/guardian/memory">Save to private care memory</a>
          </div>
        </div>
      )}
      {pairUrl && (
        <section className="rounded-xl border border-teal-300 bg-teal-50 p-4 space-y-2">
          <h3 className="font-semibold text-teal-950">Connect the elder phone</h3>
          <p className="text-sm text-teal-900">Share this link to the elder’s phone. It expires in 24 hours and does not sign the elder into the guardian account.</p>
          <input readOnly aria-label="Elder phone pairing link" value={pairUrl} className="w-full rounded-lg border bg-white p-2 text-xs" />
          <button type="button" onClick={() => void navigator.clipboard.writeText(pairUrl)} className="min-h-11 rounded-lg bg-teal-800 px-4 text-white font-semibold">Copy pairing link</button>
        </section>
      )}

      <section className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
        {draft.currentStep === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="font-medium">Guardian Name</span>
              <input
                value={draft.guardian.fullName}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, guardian: { ...p.guardian, fullName: e.target.value } }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              />
            </label>
            <label className="text-sm">
              <span className="font-medium">Phone</span>
              <input
                value={draft.guardian.phone}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, guardian: { ...p.guardian, phone: e.target.value } }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              />
            </label>
            <label className="text-sm">
              <span className="font-medium">Email</span>
              <input
                value={draft.guardian.email}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, guardian: { ...p.guardian, email: e.target.value } }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              />
            </label>
            <label className="text-sm">
              <span className="font-medium">Relation</span>
              <input
                value={draft.guardian.relation}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, guardian: { ...p.guardian, relation: e.target.value } }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              />
            </label>
          </div>
        )}

        {draft.currentStep === 2 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-sm">
                <span className="font-medium">Elder Display Name</span>
                <input
                  value={draft.elder.displayName}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, elder: { ...p.elder, displayName: e.target.value } }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="font-medium">Age</span>
                <input
                  type="number"
                  value={draft.elder.age}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      elder: { ...p.elder, age: Number(e.target.value) || 0 }
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="font-medium">City</span>
                <input
                  value={draft.elder.city}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, elder: { ...p.elder, city: e.target.value } }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="font-medium">Profile Photo Path (private bucket)</span>
                <input
                  value={draft.elder.photoPath ?? ""}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, elder: { ...p.elder, photoPath: e.target.value } }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
                />
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Upload elder profile photo"
                  onChange={(e) =>
                    void handlePhotoFile("elder-photos", e.target.files?.[0], (path) =>
                      setDraft((p) => ({ ...p, elder: { ...p.elder, photoPath: path } }))
                    )
                  }
                  className="mt-1.5 block w-full text-xs text-stone-600 file:mr-2 file:rounded file:border-0 file:bg-teal-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-teal-900"
                />
              </label>
            </div>
            <div className="rounded-lg border border-dashed border-teal-400 bg-teal-50 p-4 text-sm text-teal-950">
              <p className="font-semibold">{t.faceStubTitle}</p>
              <p className="mt-1 text-teal-900">{t.faceStubBody}</p>
            </div>
          </div>
        )}

        {draft.currentStep === 3 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-sm">
                <span className="font-medium">Wake Time</span>
                <input
                  value={draft.routine.wakeTime}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, routine: { ...p.routine, wakeTime: e.target.value } }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="font-medium">Sleep Time</span>
                <input
                  value={draft.routine.sleepTime}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      routine: { ...p.routine, sleepTime: e.target.value }
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="font-medium">Inactivity Watchdog (hours)</span>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={draft.routine.inactivityHours}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      routine: { ...p.routine, inactivityHours: Number(e.target.value) || 8 }
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
                />
              </label>
            </div>
            <p className="text-sm text-teal-900 bg-teal-50 rounded-lg p-3">
              Derived quiet hours (R-5.3):{" "}
              <strong>
                {quietHours.quietHoursStart} → {quietHours.quietHoursEnd}
              </strong>
            </p>
          </div>
        )}

        {draft.currentStep === 4 && (
          <div className="space-y-4">
            {draft.medicines.map((med, idx) => (
              <div key={med.id} className="rounded-lg border border-stone-200 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <label>
                    <span className="font-medium">Medicine Name</span>
                    <input
                      value={med.name}
                      onChange={(e) => updateMedicine(idx, { name: e.target.value })}
                      className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-medium">Strength (e.g. 5 mg)</span>
                    <input
                      aria-label={`Strength for ${med.name}`}
                      placeholder="e.g. 5 mg, 500 mg"
                      value={med.strength ?? ""}
                      onChange={(e) => updateMedicine(idx, { strength: e.target.value })}
                      className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-medium">Criticality</span>
                    <select
                      value={med.criticality}
                      onChange={(e) =>
                        updateMedicine(idx, {
                          criticality: e.target.value as "critical" | "routine"
                        })
                      }
                      className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5"
                    >
                      <option value="critical">critical</option>
                      <option value="routine">routine</option>
                    </select>
                  </label>
                  <label>
                    <span className="font-medium">Units Remaining</span>
                    <input
                      type="number"
                      value={med.unitsRemaining}
                      onChange={(e) =>
                        updateMedicine(idx, { unitsRemaining: Number(e.target.value) || 0 })
                      }
                      className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="font-medium">Pill Photo Path</span>
                    <input
                      aria-label={`Pill photo for ${med.name}`}
                      value={med.pillPhotoPath ?? ""}
                      onChange={(e) => updateMedicine(idx, { pillPhotoPath: e.target.value })}
                      className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5"
                    />
                    <input
                      type="file"
                      accept="image/*"
                      aria-label={`Upload pill photo for ${med.name}`}
                      onChange={(e) =>
                        void handlePhotoFile("medicine-photos", e.target.files?.[0], (path) =>
                          updateMedicine(idx, { pillPhotoPath: path })
                        )
                      }
                      className="mt-1 block w-full text-[11px] text-stone-600 file:mr-2 file:rounded file:border-0 file:bg-teal-50 file:px-2 file:py-0.5 file:text-[11px] file:font-semibold file:text-teal-900"
                    />
                  </label>
                  <label>
                    <span className="font-medium">Strip/Box Photo Path</span>
                    <input
                      aria-label={`Strip photo for ${med.name}`}
                      value={med.stripPhotoPath ?? ""}
                      onChange={(e) => updateMedicine(idx, { stripPhotoPath: e.target.value })}
                      className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5"
                    />
                    <input
                      type="file"
                      accept="image/*"
                      aria-label={`Upload strip photo for ${med.name}`}
                      onChange={(e) =>
                        void handlePhotoFile("medicine-photos", e.target.files?.[0], (path) =>
                          updateMedicine(idx, { stripPhotoPath: path })
                        )
                      }
                      className="mt-1 block w-full text-[11px] text-stone-600 file:mr-2 file:rounded file:border-0 file:bg-teal-50 file:px-2 file:py-0.5 file:text-[11px] file:font-semibold file:text-teal-900"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}

        {draft.currentStep === 5 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <label>
              <span className="font-medium">Address Style</span>
              <select
                value={draft.saathi.addressStyle}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    saathi: { ...p.saathi, addressStyle: e.target.value as "aap" | "tum" }
                  }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              >
                <option value="aap">Aap (respectful)</option>
                <option value="tum">Tum (warm/informal)</option>
              </select>
            </label>
            <label>
              <span className="font-medium">Humour Level</span>
              <select
                value={draft.saathi.humourLevel}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    saathi: {
                      ...p.saathi,
                      humourLevel: e.target.value as "none" | "gentle" | "playful"
                    }
                  }))
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              >
                <option value="none">None</option>
                <option value="gentle">Gentle</option>
                <option value="playful">Playful</option>
              </select>
            </label>
          </div>
        )}

        {draft.currentStep === 6 && (
          <div className="space-y-3 text-sm">
            {(
              [
                ["cameraVerification", "Camera medicine verification (after explicit OK)"],
                ["faceRecognition", "Face recognition 1:1 identity (separate biometric consent, R-6.22)"],
                ["activityMonitoring", "In-app health query signals (Saathi + Poochiye only)"],
                ["locationSharing", "Location sharing on SOS (off by default)"],
                ["whatsappAlerts", "WhatsApp emergency & missed-dose alerts"]
              ] as const
            ).map(([key, desc]) => (
              <label key={key} className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={draft.consents[key]}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      consents: { ...p.consents, [key]: e.target.checked }
                    }))
                  }
                  className="mt-1"
                />
                <span>{desc}</span>
              </label>
            ))}
          </div>
        )}
      </section>

      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={draft.currentStep === 1}
          onClick={() => setDraft((p) => ({ ...p, currentStep: Math.max(1, p.currentStep - 1) }))}
          className="px-4 py-2 rounded-lg border border-stone-300 bg-white text-sm font-medium disabled:opacity-40"
        >
          {t.back}
        </button>

        {draft.currentStep < 6 ? (
          <button
            type="button"
            onClick={goNext}
            className="px-5 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
          >
            {t.next}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleComplete}
            className="px-5 py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800"
          >
            {draft.completedAt ? t.saveEdit : t.complete}
          </button>
        )}
      </div>
    </div>
  );
}
