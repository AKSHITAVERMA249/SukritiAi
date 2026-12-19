import { z } from "zod";

export const GuardianRoleSchema = z.enum(["owner", "secondary", "viewer"]);
export type GuardianRole = z.infer<typeof GuardianRoleSchema>;

export const SeveritySchema = z.enum(["S1", "S2", "S3", "S4"]);
export type Severity = z.infer<typeof SeveritySchema>;

export const ReminderStateSchema = z.enum([
  "scheduled",
  "sent",
  "opened",
  "acknowledged",
  "verifying",
  "verified",
  "mismatch",
  "unsure",
  "guardian_confirmed",
  "self_reported",
  "retry1",
  "retry2",
  "missed"
]);
export type ReminderState = z.infer<typeof ReminderStateSchema>;

export const VerificationResultSchema = z.object({
  identity: z.object({
    result: z.enum(["match", "no_match", "poor_quality", "not_checked", "assisted"]),
    similarity: z.number().nullable(),
    liveness: z.boolean().nullable()
  }),
  medicine_match: z.object({
    medicine_id: z.string().uuid().nullable(),
    confidence: z.number().min(0).max(1)
  }),
  dose_count: z.object({
    observed: z.number().int().nonnegative(),
    expected: z.number().int().nonnegative(),
    confidence: z.number().min(0).max(1)
  }),
  ingestion_observed: z.object({
    value: z.boolean(),
    confidence: z.number().min(0).max(1)
  }),
  overall_confidence: z.number().min(0).max(1),
  decision: z.enum(["verified", "mismatch", "unsure"]),
  reasons: z.array(z.string())
});
export type VerificationResult = z.infer<typeof VerificationResultSchema>;

export const LocaleSchema = z.enum(["hi", "hinglish", "en"]);
export type Locale = z.infer<typeof LocaleSchema>;
