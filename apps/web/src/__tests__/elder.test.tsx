import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../auth/AuthContext";
import { ElderShell } from "../routes/ElderShell";

function renderElder(path: string) {
  return render(
    <AuthProvider persist={false} initialDeviceSessionId="dev-demo-1">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/elder/*" element={<ElderShell />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("M8: Elder app (/elder)", () => {
  it.each(["/elder", "/elder/reminder", "/elder/chat"])(
    "shows persistent Boliye mic and SOS buttons on %s (R-10.3)",
    (route) => {
      renderElder(route);
      expect(screen.getByRole("button", { name: /boliye/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^sos$/i })).toBeInTheDocument();
    }
  );

  it("opens reminder -> state opened, and OK acknowledges without marking taken", () => {
    renderElder("/elder/reminder");
    expect(screen.getByText(/state: opened/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /ठीक है \/ OK/i }));
    expect(screen.getByText(/state: acknowledged/i)).toBeInTheDocument();
    expect(screen.getByText(/abhi "taken" mark nahi hui hai/i)).toBeInTheDocument();
  });

  it("voice-first mic press transcribes via mock adapter and shows Saathi reply", async () => {
    renderElder("/elder");
    fireEvent.click(screen.getByRole("button", { name: /boliye/i }));
    expect(await screen.findByText(/maine dawai le li hai/i)).toBeInTheDocument();
  });

  it("SOS triggers S4 after 2s window and supports cancel", () => {
    vi.useFakeTimers();
    try {
      renderElder("/elder");
      fireEvent.click(screen.getByRole("button", { name: /^sos$/i }));
      expect(screen.getByText(/2 second mein bheja jayega/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
      expect(screen.queryByText(/s4 emergency alert/i)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /^sos$/i }));
      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(screen.getByText(/s4 emergency alert bhej diya gaya/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("live alarm countdown rings full-screen overlay and stops on OK tap", () => {
    vi.useFakeTimers();
    try {
      renderElder("/elder");
      fireEvent.click(screen.getByRole("button", { name: /test alarm/i }));
      act(() => {
        vi.advanceTimersByTime(5100);
      });
      expect(screen.getByRole("alertdialog", { name: /medicine alarm ringing/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /ठीक है \/ OK/i }));
      expect(
        screen.queryByRole("alertdialog", { name: /medicine alarm ringing/i })
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
