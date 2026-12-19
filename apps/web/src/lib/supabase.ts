import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { loadPublicWebConfig } from "@smriti/shared";

/**
 * Browser-safe Supabase client (uses VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY only).
 * Service role keys are NEVER loaded or referenced in apps/web (AGENTS.md rule 6).
 */
export function isSupabaseConfigured(env: Record<string, string | undefined> = import.meta.env): boolean {
  const url = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return false;
  if (key.includes("replace-with") || key === "mock-anon-key") return false;
  if (url.includes("127.0.0.1")) return false;
  return true;
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (cachedClient) return cachedClient;

  const cfg = loadPublicWebConfig(import.meta.env);
  cachedClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true
    }
  });
  return cachedClient;
}
