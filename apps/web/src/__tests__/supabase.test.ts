import { describe, expect, it } from "vitest";
import { isSupabaseConfigured } from "../lib/supabase";

describe("Supabase client config safety", () => {
  it("returns false for missing, placeholder, or localhost env values", () => {
    expect(isSupabaseConfigured({})).toBe(false);
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: "http://127.0.0.1:54321",
        VITE_SUPABASE_ANON_KEY: "sb_publishable_real_looking"
      })
    ).toBe(false);
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: "https://example.supabase.co",
        VITE_SUPABASE_ANON_KEY: "replace-with-local-anon-key"
      })
    ).toBe(false);
  });

  it("returns true only for a real remote URL and publishable key", () => {
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: "https://vwplohdktlmwbcfdofkl.supabase.co",
        VITE_SUPABASE_ANON_KEY: "sb_publishable_test_key"
      })
    ).toBe(true);
  });
});
