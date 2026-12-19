import { z } from "zod";

const AdapterModeSchema = z.enum(["mock", "live"]).default("mock");

export const PublicWebConfigSchema = z.object({
  demo: z.boolean().default(true),
  timezone: z.string().default("Asia/Kolkata"),
  supabaseUrl: z.string().url().default("http://127.0.0.1:54321"),
  supabaseAnonKey: z.string().default("mock-anon-key"),
  agentsBaseUrl: z.string().url().default("http://127.0.0.1:8000"),
  adapters: z.object({
    llm: AdapterModeSchema,
    vision: AdapterModeSchema,
    sttTts: AdapterModeSchema,
    messaging: AdapterModeSchema,
    push: AdapterModeSchema
  })
});

export type PublicWebConfig = z.infer<typeof PublicWebConfigSchema>;

export function loadPublicWebConfig(env: Record<string, string | undefined>): PublicWebConfig {
  return PublicWebConfigSchema.parse({
    demo: env.VITE_DEMO === "0" ? false : true,
    timezone: env.VITE_APP_TIMEZONE || "Asia/Kolkata",
    supabaseUrl: env.VITE_SUPABASE_URL || "http://127.0.0.1:54321",
    supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY || "mock-anon-key",
    agentsBaseUrl: env.VITE_AGENTS_BASE_URL || "http://127.0.0.1:8000",
    adapters: {
      llm: env.VITE_ADAPTER_LLM || "mock",
      vision: env.VITE_ADAPTER_VISION || "mock",
      sttTts: env.VITE_ADAPTER_STT_TTS || "mock",
      messaging: env.VITE_ADAPTER_MESSAGING || "mock",
      push: env.VITE_ADAPTER_PUSH || "mock"
    }
  });
}
