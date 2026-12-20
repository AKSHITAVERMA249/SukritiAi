import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "../App";

vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => null
}));
vi.mock("../lib/liveData", () => ({
  fetchGuardianSnapshot: async () => ({
    connected: true, elderName: null, alerts: [], events: [], stock: [], memories: [], error: "Offline"
  }),
  subscribeGuardianRealtime: () => () => {}
}));

it("does not fill missing live records with sample health claims", async () => {
  render(<MemoryRouter initialEntries={["/guardian"]}><App /></MemoryRouter>);
  await screen.findByRole("alert");
  expect(screen.getByText("Status unavailable")).toBeInTheDocument();
  expect(screen.queryByText(/Amlodipine|92%|^Safe$|gardening/)).toBeNull();
});
