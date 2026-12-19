import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "static-app-routes",
      enforce: "post",
      generateBundle(_, bundle) {
        // Serve direct links even when the host omits the SPA fallback.
        const entry = bundle["index.html"];
        if (entry?.type !== "asset") this.error("Missing application HTML");
        const routes = [
          "login", "demo", "elder", "elder/chat", "elder/reminder",
          "guardian", "guardian/alerts", "guardian/setup", "guardian/onboarding"
        ];
        for (const route of routes) {
          this.emitFile({ type: "asset", fileName: route + "/index.html", source: entry.source });
        }
      }
    }
  ],
  server: {
    port: 5173
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"]
  }
});
