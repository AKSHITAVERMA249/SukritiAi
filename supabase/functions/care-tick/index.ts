/**
 * Supabase Edge Function: care-tick (M5, SPEC §5).
 * Runs deterministically via pg_cron every minute (no LLM calls).
 * In production, reads active schedules/reminders from Postgres using SUPABASE_SERVICE_ROLE_KEY
 * and posts triggered actions to AGENTS_BASE_URL.
 */
import { SystemClock, evaluateCareTick, type CareTickInput } from "@smriti/shared";

export interface CareTickRequestBody {
  nowIsoUtc?: string;
  input: CareTickInput;
}

export function handleCareTick(body: CareTickRequestBody) {
  const clock = body.nowIsoUtc
    ? {
        now: () => new Date(body.nowIsoUtc as string),
        nowIsoUtc: () => body.nowIsoUtc as string,
        formatIST: () => body.nowIsoUtc as string
      }
    : new SystemClock();

  const actions = evaluateCareTick(clock, body.input);
  return {
    ok: true,
    checked_at_utc: clock.nowIsoUtc(),
    action_count: actions.length,
    actions
  };
}
