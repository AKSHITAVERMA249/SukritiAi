import { writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Generates an equivalent demo dataset matching the 6-step onboarding wizard (M4).
 * Uses mock/demo IDs only; no secrets required.
 */
const elderId = "20000000-0000-0000-0000-000000000001";
const now = new Date().toISOString();

const seed = {
  elder: {
    id: elderId,
    display_name: "Kamla Devi (Dadi)",
    age: 74,
    language: "hi",
    dialect: "Hindustani",
    city: "Jaipur",
    timezone: "Asia/Kolkata",
    onboarding_completed: true,
    example_location: {
      label: "Example Demo Location (Jaipur, Rajasthan)",
      latitude: 26.9124,
      longitude: 75.7873,
      accuracy_meters: 25,
      source: "demo_seed",
      is_example: true,
      note: "Replace with your presentation location before live demo",
      updated_at: now
    }
  },
  elder_profile: {
    elder_id: elderId,
    profile_version: 1,
    conditions: ["Hypertension", "Diabetes"],
    allergies: [],
    doctor_name: "Dr. Mehta",
    doctor_phone: "+919811112222"
  },
  routine: {
    elder_id: elderId,
    wake_time: "06:30",
    sleep_time: "22:00",
    quiet_hours_start: "22:00",
    quiet_hours_end: "06:30",
    meals: ["08:00 Breakfast", "13:00 Lunch", "20:00 Dinner"],
    hydration_times: ["10:00", "15:00", "17:30"],
    walk_times: ["07:00"],
    inactivity_hours: 8
  },
  medicines: [
    {
      id: "med-bp-1",
      name: "Amlodipine",
      strength: "5 mg",
      dose_units: 1,
      times: ["08:30"],
      with_food: "after",
      criticality: "critical",
      units_per_pack: 30,
      units_remaining: 20,
      reference_photos: [
        `medicine-photos/${elderId}/amlodipine-pill.jpg`,
        `medicine-photos/${elderId}/amlodipine-strip.jpg`
      ]
    },
    {
      id: "med-vit-2",
      name: "Vitamin D3",
      strength: "60000 IU",
      dose_units: 1,
      times: ["13:30"],
      with_food: "after",
      criticality: "routine",
      units_per_pack: 8,
      units_remaining: 6,
      reference_photos: []
    }
  ],
  saathi_profile: {
    elder_id: elderId,
    address_style: "aap",
    humour_level: "gentle",
    likes: ["Morning tea", "Gardening"],
    hobbies: ["Knitting", "Devotional music"],
    topics_to_avoid: ["Hospitalization memories"]
  },
  consents: [
    { consent_type: "camera_verification", granted: true },
    { consent_type: "face_recognition", granted: false },
    { consent_type: "activity_monitoring", granted: true },
    { consent_type: "location_sharing", granted: false },
    { consent_type: "whatsapp_alerts", granted: true }
  ],
  events: [
    {
      elder_id: elderId,
      type: "onboarding_completed",
      severity: null,
      payload: { profileVersion: 1, medicineCount: 2, scheduleCount: 2 },
      ts: now
    },
    {
      elder_id: elderId,
      type: "location_example",
      severity: null,
      payload: {
        label: "Example Demo Location (Jaipur, Rajasthan)",
        latitude: 26.9124,
        longitude: 75.7873,
        accuracy_meters: 25,
        is_example: true
      },
      ts: now
    }
  ]
};

const outPath = join(process.cwd(), "supabase", "seed.demo.json");
writeFileSync(outPath, JSON.stringify(seed, null, 2) + "\n", "utf8");
console.log(`Demo seed written to ${outPath} (elder=${seed.elder.display_name}, medicines=${seed.medicines.length}).`);
