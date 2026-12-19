import { z } from "zod";
import { LocaleSchema } from "./types.js";

export const Step1GuardianSchema = z.object({
  fullName: z.string().trim().min(2, "Guardian name is required"),
  phone: z.string().trim().min(8, "Valid phone number is required"),
  email: z.string().trim().email("Valid email is required"),
  relation: z.string().trim().min(2, "Relation is required")
});

export const Step2ElderSchema = z.object({
  displayName: z.string().trim().min(2, "Elder name is required"),
  age: z.number().int().min(1).max(125),
  language: LocaleSchema,
  dialect: z.string().trim().optional(),
  city: z.string().trim().min(2, "City is required"),
  photoPath: z.string().trim().optional(),
  conditions: z.array(z.string().trim().min(1)).default([]),
  allergies: z.array(z.string().trim().min(1)).default([]),
  doctorName: z.string().trim().optional(),
  doctorPhone: z.string().trim().optional(),
  emergencyContactName: z.string().trim().min(2, "Emergency contact name is required"),
  emergencyContactPhone: z.string().trim().min(8, "Emergency contact phone is required")
});

const TimeHHMM = z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format");

export const Step3RoutineSchema = z.object({
  wakeTime: TimeHHMM,
  sleepTime: TimeHHMM,
  meals: z.array(z.string().trim().min(1)).min(1, "Add at least one meal time"),
  hydrationTimes: z.array(TimeHHMM).default([]),
  walkTimes: z.array(TimeHHMM).default([]),
  inactivityHours: z.number().int().min(2).max(24).default(8)
});

export const OnboardingMedicineSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(2, "Medicine name is required"),
    strength: z.string().trim().optional(),
    form: z.string().trim().default("tablet"),
    doseUnits: z.number().positive(),
    times: z.array(TimeHHMM).min(1, "Add at least one dose time"),
    withFood: z.enum(["before", "after", "any"]),
    criticality: z.enum(["critical", "routine"]),
    instructions: z.string().trim().optional(),
    pillPhotoPath: z.string().trim().optional(),
    stripPhotoPath: z.string().trim().optional(),
    unitsPerPack: z.number().int().positive(),
    unitsRemaining: z.number().nonnegative(),
    expiryDate: z.string().trim().optional()
  })
  .superRefine((med, ctx) => {
    // SPEC R-6.1: Critical medicines require >=1 pill photo and >=1 strip/box photo
    if (med.criticality === "critical") {
      if (!med.pillPhotoPath) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pillPhotoPath"],
          message: "Critical medicine requires a pill close-up photo (R-6.1)"
        });
      }
      if (!med.stripPhotoPath) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["stripPhotoPath"],
          message: "Critical medicine requires a strip/box photo (R-6.1)"
        });
      }
    }
  });

export const Step4MedicinesSchema = z.object({
  medicines: z.array(OnboardingMedicineSchema).min(1, "Add at least one medicine")
});

export const Step5SaathiSchema = z.object({
  addressStyle: z.enum(["aap", "tum"]),
  humourLevel: z.enum(["none", "gentle", "playful"]),
  likes: z.array(z.string()).default([]),
  hobbies: z.array(z.string()).default([]),
  favorites: z.array(z.string()).default([]),
  familyMembers: z.array(z.string()).default([]),
  topicsToAvoid: z.array(z.string()).default([])
});

export const Step6ConsentsSchema = z.object({
  cameraVerification: z.boolean(),
  faceRecognition: z.boolean(),
  activityMonitoring: z.boolean(),
  locationSharing: z.boolean().default(false),
  whatsappAlerts: z.boolean(),
  retentionDays: z.number().int().min(7).max(90).default(30)
});

export const OnboardingDraftSchema = z.object({
  currentStep: z.number().int().min(1).max(6).default(1),
  profileVersion: z.number().int().min(0).default(0),
  completedAt: z.string().nullable().default(null),
  guardian: Step1GuardianSchema,
  elder: Step2ElderSchema,
  routine: Step3RoutineSchema,
  medicines: z.array(OnboardingMedicineSchema),
  saathi: Step5SaathiSchema,
  consents: Step6ConsentsSchema
});

export type OnboardingDraft = z.infer<typeof OnboardingDraftSchema>;
export type OnboardingMedicine = z.infer<typeof OnboardingMedicineSchema>;

/** Quiet hours derived directly from sleep -> wake (SPEC §3 step 3, R-5.3). */
export function deriveQuietHours(wakeTime: string, sleepTime: string): {
  quietHoursStart: string;
  quietHoursEnd: string;
} {
  return {
    quietHoursStart: sleepTime,
    quietHoursEnd: wakeTime
  };
}

export interface OnboardingCompletionBundle {
  profileVersion: number;
  quietHours: { quietHoursStart: string; quietHoursEnd: string };
  scheduleCount: number;
  stockRows: Array<{ medicineId: string; unitsRemaining: number; leadDays: number }>;
  consentRows: Array<{ consentType: string; granted: boolean }>;
  event: {
    type: "onboarding_completed";
    elderId: string;
    payload: Record<string, string | number | boolean>;
    ts: string;
  };
}

export function buildOnboardingCompletionBundle(
  elderId: string,
  draft: OnboardingDraft,
  nowIsoUtc: string
): OnboardingCompletionBundle {
  // Validate R-6.1 and required steps before building completion bundle
  Step1GuardianSchema.parse(draft.guardian);
  Step2ElderSchema.parse(draft.elder);
  Step3RoutineSchema.parse(draft.routine);
  Step4MedicinesSchema.parse({ medicines: draft.medicines });
  Step5SaathiSchema.parse(draft.saathi);
  Step6ConsentsSchema.parse(draft.consents);

  const quietHours = deriveQuietHours(draft.routine.wakeTime, draft.routine.sleepTime);
  const scheduleCount = draft.medicines.reduce((sum, m) => sum + m.times.length, 0);
  const nextVersion = Math.max(1, draft.profileVersion + 1);

  return {
    profileVersion: nextVersion,
    quietHours,
    scheduleCount,
    stockRows: draft.medicines.map((m) => ({
      medicineId: m.id,
      unitsRemaining: m.unitsRemaining,
      leadDays: m.criticality === "critical" ? 10 : 7
    })),
    consentRows: [
      { consentType: "camera_verification", granted: draft.consents.cameraVerification },
      { consentType: "face_recognition", granted: draft.consents.faceRecognition },
      { consentType: "activity_monitoring", granted: draft.consents.activityMonitoring },
      { consentType: "location_sharing", granted: draft.consents.locationSharing },
      { consentType: "whatsapp_alerts", granted: draft.consents.whatsappAlerts }
    ],
    event: {
      type: "onboarding_completed",
      elderId,
      payload: {
        profileVersion: nextVersion,
        medicineCount: draft.medicines.length,
        scheduleCount
      },
      ts: nowIsoUtc
    }
  };
}

export function createDefaultOnboardingDraft(): OnboardingDraft {
  return {
    currentStep: 1,
    profileVersion: 0,
    completedAt: null,
    guardian: {
      fullName: "Akshita Verma",
      phone: "+919876543210",
      email: "akshita@example.com",
      relation: "Daughter"
    },
    elder: {
      displayName: "Kamla Devi (Dadi)",
      age: 74,
      language: "hi",
      dialect: "Hindustani",
      city: "Jaipur",
      photoPath: "elder-photos/20000000-0000-0000-0000-000000000001/profile.jpg",
      conditions: ["Hypertension", "Diabetes"],
      allergies: [],
      doctorName: "Dr. Mehta",
      doctorPhone: "+919811112222",
      emergencyContactName: "Prince Goswami",
      emergencyContactPhone: "+919822223333"
    },
    routine: {
      wakeTime: "06:30",
      sleepTime: "22:00",
      meals: ["08:00 Breakfast", "13:00 Lunch", "20:00 Dinner"],
      hydrationTimes: ["10:00", "15:00", "17:30"],
      walkTimes: ["07:00"],
      inactivityHours: 8
    },
    medicines: [
      {
        id: "med-bp-1",
        name: "Amlodipine",
        strength: "5 mg",
        form: "tablet",
        doseUnits: 1,
        times: ["08:30"],
        withFood: "after",
        criticality: "critical",
        instructions: "Morning after breakfast",
        pillPhotoPath: "medicine-photos/20000000-0000-0000-0000-000000000001/amlodipine-pill.jpg",
        stripPhotoPath: "medicine-photos/20000000-0000-0000-0000-000000000001/amlodipine-strip.jpg",
        unitsPerPack: 30,
        unitsRemaining: 20,
        expiryDate: "2027-08-31"
      },
      {
        id: "med-vit-2",
        name: "Vitamin D3",
        strength: "60000 IU",
        form: "capsule",
        doseUnits: 1,
        times: ["13:30"],
        withFood: "after",
        criticality: "routine",
        instructions: "After lunch",
        unitsPerPack: 8,
        unitsRemaining: 6,
        expiryDate: "2027-11-30"
      }
    ],
    saathi: {
      addressStyle: "aap",
      humourLevel: "gentle",
      likes: ["Morning tea", "Gardening"],
      hobbies: ["Knitting", "Devotional music"],
      favorites: ["Hanuman Chalisa", "Ramayan"],
      familyMembers: ["Akshita (beti)", "Prince (beta)"],
      topicsToAvoid: ["Hospitalization memories"]
    },
    consents: {
      cameraVerification: true,
      faceRecognition: false,
      activityMonitoring: true,
      locationSharing: false,
      whatsappAlerts: true,
      retentionDays: 30
    }
  };
}
