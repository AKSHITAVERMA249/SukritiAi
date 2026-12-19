/** Privacy, consent enforcement, PII redaction, and export/delete contracts (SPEC §11). */

export const ELDER_DATA_TABLES = [
  "elders",
  "elder_guardians",
  "device_sessions",
  "elder_profiles",
  "saathi_profiles",
  "routines",
  "medicines",
  "medicine_schedules",
  "medicine_stock",
  "stock_purchases",
  "reminders",
  "intake_events",
  "media_clips",
  "consents",
  "face_enrollments",
  "identity_checks",
  "events",
  "alerts",
  "escalation_config",
  "escalations",
  "escalation_steps",
  "activity_signals",
  "conversations",
  "messages",
  "memory_items",
  "mood_records",
  "notes_tasks",
  "audit_log",
  "push_subscriptions"
] as const;

export const PRIVATE_STORAGE_BUCKETS = ["clips", "elder-photos", "medicine-photos"] as const;

const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

/** Strips phone numbers and emails from structured log strings (SPEC R-11.3). */
export function redactPII(input: string): string {
  return input.replace(PHONE_RE, "[PHONE]").replace(EMAIL_RE, "[EMAIL]");
}

export function isFeatureAllowed(
  consents: Record<string, boolean>,
  feature: "camera_verification" | "face_recognition" | "activity_monitoring" | "location_sharing"
): boolean {
  return consents[feature] === true;
}

export function buildDeleteElderPlan(elderId: string): {
  elderId: string;
  tables: readonly string[];
  storagePrefixes: string[];
  deletesFaceEmbeddings: true;
} {
  return {
    elderId,
    tables: ELDER_DATA_TABLES,
    storagePrefixes: PRIVATE_STORAGE_BUCKETS.map((b) => `${b}/${elderId}/`),
    deletesFaceEmbeddings: true
  };
}
