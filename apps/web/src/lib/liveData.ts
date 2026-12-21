import { getSupabaseClient } from "./supabase";

export interface DeliveryReceipt {
  contactName: string;
  relation?: string;
  role?: "owner" | "secondary" | "viewer";
  channel: "push" | "whatsapp" | "sms" | "call";
  status: "delivered" | "sent" | "failed" | "pending" | "skipped";
  at: string;
  error?: string;
  ackedAt?: string;
}

export interface LiveAlertRow {
  id: string;
  severity: "S1" | "S2" | "S3" | "S4";
  status: "open" | "acked" | "resolved" | "downgraded";
  title: string;
  summary_en: string | null;
  acked_by: string | null;
  created_at: string;
  receipts?: DeliveryReceipt[];
}

export interface LiveStockRow {
  medicine_id: string;
  units_remaining: number;
  lead_days: number;
  expiry_date: string | null;
}

export interface LiveMemoryRow {
  id: string;
  fact: string;
  confidence: number;
}

export interface LiveEventRow {
  id: string;
  type: string;
  severity: string | null;
  ts: string;
}

export interface LiveDoseReviewHistory {
  status: "pending" | "confirmed" | "uncertain" | "incorrect";
  by: string;
  at: string;
  note?: string;
}

export interface LiveDoseObservation {
  id: string;
  medicineLabel: string;
  scheduledTime: string;
  cameraNote: string;
  reviewStatus: "pending" | "confirmed" | "uncertain" | "incorrect";
  reviewedBy: string | null;
  reviewedAt: string | null;
  history: LiveDoseReviewHistory[];
}

export interface GuardianLiveSnapshot {
  connected: boolean;
  elderName: string | null;
  alerts: LiveAlertRow[];
  stock: LiveStockRow[];
  memories: LiveMemoryRow[];
  events: LiveEventRow[];
  doseObservations?: LiveDoseObservation[];
  lastPhoneHeardAt?: string | null;
  lastPhoneLabel?: string | null;
  error: string | null;
}

export async function fetchGuardianSnapshot(elderId: string): Promise<GuardianLiveSnapshot> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      connected: false,
      elderName: null,
      alerts: [],
      stock: [],
      memories: [],
      events: [],
      error: null
    };
  }

  try {
    const [elderRes, alertsRes, stockRes, memRes, eventsRes, deviceRes, stepsRes, reviewsRes] = await Promise.all([
      client.from("elders").select("display_name").eq("id", elderId).maybeSingle(),
      client
        .from("alerts")
        .select("id, severity, status, title, summary_en, acked_by, created_at")
        .eq("elder_id", elderId)
        .order("created_at", { ascending: false }),
      client
        .from("medicine_stock")
        .select("medicine_id, units_remaining, lead_days, expiry_date")
        .eq("elder_id", elderId)
        .limit(20),
      client
        .from("memory_items")
        .select("id, fact, confidence")
        .eq("elder_id", elderId)
        .order("created_at", { ascending: false })
        .limit(20),
      client
        .from("events")
        .select("id, type, severity, ts")
        .eq("elder_id", elderId)
        .order("ts", { ascending: false })
        .limit(10),
      client
        .from("device_sessions")
        .select("device_label, last_synced_at")
        .eq("elder_id", elderId)
        .is("revoked_at", null)
        .order("last_synced_at", { ascending: false, nullsFirst: false })
        .limit(1),
      client
        .from("escalation_steps")
        .select("channel, status, target_user_id, ts, escalations(alert_id)")
        .eq("elder_id", elderId)
        .order("ts", { ascending: true })
        .limit(50),
      client
        .from("dose_reviews")
        .select("slot_key, medicine_label, scheduled_time, camera_note, review_status, reviewed_by_name, note, created_at")
        .eq("elder_id", elderId)
        .order("created_at", { ascending: true })
        .limit(60)
    ]);

    const firstErr =
      elderRes.error ?? alertsRes.error ?? stockRes.error ?? memRes.error ?? eventsRes.error;
    const deviceRow = ((deviceRes.data as Array<{ device_label?: string | null; last_synced_at?: string | null }> | null) ?? [])[0];
    const stepRows = (stepsRes.data as Array<{
      channel?: string | null;
      status?: string | null;
      target_user_id?: string | null;
      ts?: string | null;
      escalations?: { alert_id?: string | null } | null;
    }> | null) ?? [];
    const receiptsByAlert = new Map<string, DeliveryReceipt[]>();
    for (const s of stepRows) {
      const aid = s.escalations?.alert_id;
      if (!aid || !s.ts) continue;
      const list = receiptsByAlert.get(aid) ?? [];
      const ch = s.channel === "whatsapp" || s.channel === "sms" || s.channel === "call" ? s.channel : "push";
      const st = s.status === "delivered" || s.status === "failed" || s.status === "pending" || s.status === "skipped" ? s.status : "sent";
      list.push({
        contactName: s.target_user_id ? `Guardian ${s.target_user_id.slice(0, 6)}` : "Family contact",
        channel: ch,
        status: st,
        at: s.ts
      });
      receiptsByAlert.set(aid, list);
    }
    const alerts = ((alertsRes.data as LiveAlertRow[] | null) ?? []).map((a) => {
      const r = receiptsByAlert.get(a.id);
      return r?.length ? { ...a, receipts: r } : a;
    });

    const reviewRows = (reviewsRes.data as Array<{
      slot_key: string;
      medicine_label: string;
      scheduled_time: string;
      camera_note: string;
      review_status: "pending" | "confirmed" | "uncertain" | "incorrect";
      reviewed_by_name: string;
      note?: string | null;
      created_at: string;
    }> | null) ?? [];
    const obsMap = new Map<string, LiveDoseObservation>();
    for (const row of reviewRows) {
      const existing = obsMap.get(row.slot_key);
      const entry: LiveDoseReviewHistory = {
        status: row.review_status,
        by: row.reviewed_by_name,
        at: row.created_at,
        ...(row.note ? { note: row.note } : {})
      };
      if (existing) {
        existing.reviewStatus = row.review_status;
        existing.reviewedBy = row.reviewed_by_name;
        existing.reviewedAt = row.created_at;
        if (row.camera_note) existing.cameraNote = row.camera_note;
        existing.history.push(entry);
      } else {
        obsMap.set(row.slot_key, {
          id: row.slot_key,
          medicineLabel: row.medicine_label,
          scheduledTime: row.scheduled_time,
          cameraNote: row.camera_note,
          reviewStatus: row.review_status,
          reviewedBy: row.reviewed_by_name,
          reviewedAt: row.created_at,
          history: [entry]
        });
      }
    }

    return {
      connected: true,
      elderName: (elderRes.data as { display_name?: string } | null)?.display_name ?? null,
      alerts,
      stock: (stockRes.data as LiveStockRow[] | null) ?? [],
      memories: (memRes.data as LiveMemoryRow[] | null) ?? [],
      events: (eventsRes.data as LiveEventRow[] | null) ?? [],
      doseObservations: [...obsMap.values()],
      lastPhoneHeardAt: deviceRow?.last_synced_at ?? null,
      lastPhoneLabel: deviceRow?.device_label ?? null,
      error: firstErr ? firstErr.message : null
    };
  } catch (err) {
    return {
      connected: true,
      elderName: null,
      alerts: [],
      stock: [],
      memories: [],
      events: [],
      error: err instanceof Error ? err.message : "Failed to query Supabase"
    };
  }
}

export async function ackAlertLive(
  alertId: string,
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: "Supabase not configured" };
  const { error } = await client
    .from("alerts")
    .update({ status: "acked", acked_by: userId, acked_at: new Date().toISOString() })
    .eq("id", alertId)
    .eq("status", "open")
    .select("id")
    .single();
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function logPurchaseLive(
  elderId: string,
  medicineId: string,
  currentUnits: number,
  quantity: number,
  userId: string
): Promise<{ ok: boolean; nextUnits: number; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, nextUnits: currentUnits, error: "Supabase not configured" };

  // Atomic Postgres RPC avoids concurrent read-modify-write lost updates
  const { data, error } = await client.rpc("log_stock_purchase", {
    p_elder_id: elderId,
    p_medicine_id: medicineId,
    p_quantity: quantity,
    p_logged_by: userId
  });
  if (error) return { ok: false, nextUnits: currentUnits, error: error.message };
  return { ok: true, nextUnits: Number(data ?? currentUnits + quantity) };
}

export async function deleteMemoryLive(memoryId: string): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: "Supabase not configured" };
  const { error } = await client.from("memory_items").delete().eq("id", memoryId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function touchDeviceHeartbeatLive(deviceToken: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client || deviceToken.length < 40 || deviceToken.length > 100) return;
  try {
    await client.rpc("touch_device_heartbeat", { p_device_token: deviceToken });
  } catch {
    // Heartbeat failures must never interrupt the elder UI.
  }
}

export async function submitDoseReviewLive(input: {
  elderId: string;
  slotKey: string;
  medicineLabel: string;
  scheduledTime: string;
  cameraNote: string;
  reviewStatus: "pending" | "confirmed" | "uncertain" | "incorrect";
  reviewedBy: string;
  reviewedByName: string;
  note?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: "Supabase not configured" };
  const { error } = await client.from("dose_reviews").insert({
    elder_id: input.elderId,
    slot_key: input.slotKey,
    medicine_label: input.medicineLabel,
    scheduled_time: input.scheduledTime,
    camera_note: input.cameraNote,
    review_status: input.reviewStatus,
    reviewed_by: input.reviewedBy,
    reviewed_by_name: input.reviewedByName,
    note: input.note || null
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function uploadOnboardingPhotoLive(
  bucket: "elder-photos" | "medicine-photos",
  elderId: string,
  file: File
): Promise<{ ok: boolean; path?: string; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: "Supabase not configured" };
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "photo.jpg";
  const path = `${elderId}/${Date.now()}-${cleanName}`;
  const { error } = await client.storage.from(bucket).upload(path, file, {
    contentType: file.type || "image/jpeg",
    upsert: false
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, path: `${bucket}/${path}` };
}

/** Supabase Realtime subscription for <2s guardian dashboard updates (SPEC R-10.1). */
export function subscribeGuardianRealtime(elderId: string, onChange: () => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel = client
    .channel(`guardian-${elderId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "alerts", filter: `elder_id=eq.${elderId}` },
      onChange
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "events", filter: `elder_id=eq.${elderId}` },
      onChange
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "reminders", filter: `elder_id=eq.${elderId}` },
      onChange
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "dose_reviews", filter: `elder_id=eq.${elderId}` },
      onChange
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
