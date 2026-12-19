import { getSupabaseClient } from "./supabase";

export interface LiveAlertRow {
  id: string;
  severity: "S1" | "S2" | "S3" | "S4";
  status: "open" | "acked" | "resolved" | "downgraded";
  title: string;
  summary_en: string | null;
  acked_by: string | null;
  created_at: string;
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

export interface GuardianLiveSnapshot {
  connected: boolean;
  elderName: string | null;
  alerts: LiveAlertRow[];
  stock: LiveStockRow[];
  memories: LiveMemoryRow[];
  events: LiveEventRow[];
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
    const [elderRes, alertsRes, stockRes, memRes, eventsRes] = await Promise.all([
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
        .limit(10)
    ]);

    const firstErr =
      elderRes.error ?? alertsRes.error ?? stockRes.error ?? memRes.error ?? eventsRes.error;

    return {
      connected: true,
      elderName: (elderRes.data as { display_name?: string } | null)?.display_name ?? null,
      alerts: (alertsRes.data as LiveAlertRow[] | null) ?? [],
      stock: (stockRes.data as LiveStockRow[] | null) ?? [],
      memories: (memRes.data as LiveMemoryRow[] | null) ?? [],
      events: (eventsRes.data as LiveEventRow[] | null) ?? [],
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
  const nextUnits = Number((currentUnits + quantity).toFixed(2));
  if (!client) return { ok: false, nextUnits, error: "Supabase not configured" };

  const pErr = (
    await client.from("stock_purchases").insert({
      elder_id: elderId,
      medicine_id: medicineId,
      quantity,
      logged_by: userId
    })
  ).error;
  if (pErr) return { ok: false, nextUnits: currentUnits, error: pErr.message };

  const sErr = (
    await client
      .from("medicine_stock")
      .update({ units_remaining: nextUnits, updated_at: new Date().toISOString() })
      .eq("medicine_id", medicineId)
  ).error;
  if (sErr) return { ok: false, nextUnits: currentUnits, error: sErr.message };
  return { ok: true, nextUnits };
}

export async function deleteMemoryLive(memoryId: string): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: "Supabase not configured" };
  const { error } = await client.from("memory_items").delete().eq("id", memoryId);
  return error ? { ok: false, error: error.message } : { ok: true };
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
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
