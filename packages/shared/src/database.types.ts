/**
 * Generated database types mirroring supabase/migrations/ (M2).
 * Re-run `supabase gen types typescript --local` once Supabase CLI is installed to refresh.
 */
import type { GuardianRole, Locale, ReminderState, Severity } from "./types.js";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type IntakeDecision = "verified" | "mismatch" | "unsure";
export type IntakeVerifier = "camera" | "self" | "guardian" | "assisted";
export type IdentityResult = "match" | "no_match" | "poor_quality" | "not_checked" | "assisted";
export type WithFoodTiming = "before" | "after" | "any";
export type MedicineCriticality = "critical" | "routine";
export type SignalCategory =
  | "routine_health"
  | "serious_symptom"
  | "mental_health_concern"
  | "medicine_query"
  | "other";
export type AlertStatus = "open" | "acked" | "resolved" | "downgraded";
export type EscalationState =
  | "detected"
  | "confirming_with_elder"
  | "notify_g1"
  | "wait_ack_t1"
  | "notify_g2"
  | "wait_ack_t2"
  | "notify_all"
  | "emergency_prompt"
  | "closed";
export type ConsentType =
  | "elder_notice_ack"
  | "camera_verification"
  | "face_recognition"
  | "activity_monitoring"
  | "browser_extension"
  | "location_sharing"
  | "whatsapp_alerts";

export interface Database {
  public: {
    Enums: {
      guardian_role: GuardianRole;
      severity_level: Severity;
      reminder_state: ReminderState;
      intake_decision: IntakeDecision;
      intake_verifier: IntakeVerifier;
      identity_result: IdentityResult;
      with_food_timing: WithFoodTiming;
      medicine_criticality: MedicineCriticality;
      signal_category: SignalCategory;
      alert_status: AlertStatus;
      escalation_state: EscalationState;
      consent_type: ConsentType;
    };
    Tables: {
      profiles: {
        Row: {
          user_id: string;
          full_name: string;
          phone: string | null;
          email: string | null;
          role_hint: string;
          preferred_locale: Locale;
          created_at: string;
          updated_at: string;
        };
      };
      elders: {
        Row: {
          id: string;
          display_name: string;
          age: number | null;
          language: Locale;
          dialect: string | null;
          city: string | null;
          profile_photo_path: string | null;
          timezone: string;
          onboarding_completed: boolean;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
      };
      elder_guardians: {
        Row: {
          id: string;
          elder_id: string;
          user_id: string;
          role: GuardianRole;
          relation: string | null;
          escalation_order: number;
          created_at: string;
        };
      };
      device_sessions: {
        Row: {
          id: string;
          elder_id: string;
          device_label: string | null;
          token_hash: string;
          last_synced_at: string | null;
          schedule_version: number;
          revoked_at: string | null;
          created_by: string;
          created_at: string;
        };
      };
      elder_profiles: {
        Row: {
          elder_id: string;
          profile_version: number;
          conditions: Json;
          allergies: Json;
          doctor_name: string | null;
          doctor_phone: string | null;
          emergency_contacts: Json;
          notes: string | null;
          updated_at: string;
        };
      };
      saathi_profiles: {
        Row: {
          elder_id: string;
          address_style: "aap" | "tum";
          humour_level: string;
          likes: Json;
          dislikes: Json;
          hobbies: Json;
          media_favorites: Json;
          family_members: Json;
          pets: Json;
          past_stories: Json;
          topics_to_avoid: Json;
          updated_at: string;
        };
      };
      routines: {
        Row: {
          id: string;
          elder_id: string;
          wake_time: string;
          sleep_time: string;
          quiet_hours_start: string;
          quiet_hours_end: string;
          meals: Json;
          hydration_times: Json;
          walk_times: Json;
          appointments: Json;
          inactivity_hours: number;
          updated_at: string;
        };
      };
      medicines: {
        Row: {
          id: string;
          elder_id: string;
          name: string;
          strength: string | null;
          form: string;
          dose_units: number;
          with_food: WithFoodTiming;
          criticality: MedicineCriticality;
          instructions: string | null;
          reference_photos: Json;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
      };
      medicine_schedules: {
        Row: {
          id: string;
          elder_id: string;
          medicine_id: string;
          time_of_day: string;
          days_of_week: number[];
          grace_minutes: number;
          active: boolean;
          created_at: string;
        };
      };
      medicine_stock: {
        Row: {
          medicine_id: string;
          elder_id: string;
          units_per_pack: number;
          units_remaining: number;
          lead_days: number;
          purchase_date: string | null;
          planned_restock_date: string | null;
          expiry_date: string | null;
          updated_at: string;
        };
      };
      stock_purchases: {
        Row: {
          id: string;
          elder_id: string;
          medicine_id: string;
          quantity: number;
          purchased_on: string;
          expiry_date: string | null;
          logged_by: string | null;
          notes: string | null;
          created_at: string;
        };
      };
      reminders: {
        Row: {
          id: string;
          elder_id: string;
          medicine_id: string | null;
          schedule_id: string | null;
          kind: "medicine" | "meal" | "hydration" | "walk" | "checkin" | "appointment";
          title: string;
          scheduled_for: string;
          grace_ends_at: string;
          state: ReminderState;
          retry_count: number;
          snoozed_until: string | null;
          idempotency_key: string;
          received_late: boolean;
          created_at: string;
          updated_at: string;
        };
      };
      intake_events: {
        Row: {
          id: string;
          elder_id: string;
          reminder_id: string;
          medicine_id: string | null;
          decision: IntakeDecision | null;
          verifier: IntakeVerifier;
          confidences: Json;
          reasons: Json;
          assisted_by_name: string | null;
          clip_id: string | null;
          client_event_id: string | null;
          recorded_at: string;
          received_late: boolean;
        };
      };
      media_clips: {
        Row: {
          id: string;
          elder_id: string;
          reminder_id: string | null;
          storage_path: string;
          face_redacted: true;
          captured_at: string;
          expires_at: string;
          purged_at: string | null;
        };
      };
      consents: {
        Row: {
          id: string;
          elder_id: string;
          consent_type: ConsentType;
          granted: boolean;
          granted_by: string | null;
          granted_at: string | null;
          withdrawn_at: string | null;
          explanation_version: string;
          updated_at: string;
        };
      };
      face_enrollments: {
        Row: {
          id: string;
          elder_id: string;
          embedding: number[];
          model_version: string;
          consent_id: string;
          created_at: string;
        };
      };
      identity_checks: {
        Row: {
          id: string;
          elder_id: string;
          reminder_id: string;
          result: IdentityResult;
          similarity: number | null;
          liveness: boolean | null;
          ts: string;
        };
      };
      events: {
        Row: {
          id: string;
          elder_id: string;
          type: string;
          severity: Severity | null;
          payload: Json;
          trace_id: string | null;
          ts: string;
        };
      };
      alerts: {
        Row: {
          id: string;
          elder_id: string;
          type: string;
          severity: Severity;
          status: AlertStatus;
          title: string;
          summary_hi: string | null;
          summary_en: string | null;
          payload: Json;
          idempotency_key: string;
          acked_by: string | null;
          acked_at: string | null;
          resolved_at: string | null;
          created_at: string;
        };
      };
      escalation_config: {
        Row: {
          elder_id: string;
          t1_s3_seconds: number;
          t2_s3_seconds: number;
          s2_retry_seconds: number;
          s2_secondary_seconds: number;
          confirm_window_seconds: number;
          updated_at: string;
        };
      };
      escalations: {
        Row: {
          id: string;
          elder_id: string;
          alert_id: string;
          state: EscalationState;
          next_action_at: string | null;
          closed_reason: string | null;
          created_at: string;
          updated_at: string;
        };
      };
      escalation_steps: {
        Row: {
          id: string;
          elder_id: string;
          escalation_id: string;
          step_name: string;
          channel: string | null;
          target_user_id: string | null;
          status: string;
          idempotency_key: string;
          ts: string;
        };
      };
      activity_signals: {
        Row: {
          id: string;
          elder_id: string;
          source: "saathi" | "in_app" | "extension";
          category: Exclude<SignalCategory, "other">;
          severity: Severity;
          coarse_topic: string;
          ts: string;
        };
      };
      conversations: {
        Row: {
          id: string;
          elder_id: string;
          channel: "saathi" | "guardian_ask";
          created_by: string | null;
          started_at: string;
          ended_at: string | null;
        };
      };
      messages: {
        Row: {
          id: string;
          elder_id: string;
          conversation_id: string;
          role: "elder" | "guardian" | "assistant" | "system";
          content: string;
          trace_id: string | null;
          ts: string;
        };
      };
      memory_items: {
        Row: {
          id: string;
          elder_id: string;
          fact: string;
          confidence: number;
          source: string;
          embedding: number[] | null;
          created_at: string;
          updated_at: string;
        };
      };
      mood_records: {
        Row: {
          id: string;
          elder_id: string;
          score: -2 | -1 | 0 | 1 | 2;
          topics: Json;
          flags: Json;
          ts: string;
        };
      };
      notes_tasks: {
        Row: {
          id: string;
          elder_id: string;
          kind: "note" | "task";
          title: string;
          body: string | null;
          done: boolean;
          due_at: string | null;
          created_by: string;
          assigned_to: string | null;
          created_at: string;
          updated_at: string;
        };
      };
      audit_log: {
        Row: {
          id: string;
          elder_id: string | null;
          actor_user_id: string | null;
          action: string;
          resource_type: string;
          resource_id: string | null;
          metadata: Json;
          ts: string;
        };
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string | null;
          elder_id: string | null;
          platform: "web_push" | "fcm";
          endpoint: string;
          keys: Json;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
      };
    };
  };
}
