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
    expect(document.querySelector("video")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /ठीक है \/ OK/i }));
    expect(document.querySelector("video")).toBeInTheDocument();
    expect(screen.getByText(/दवाई की पुष्टि बाकी है/)).toBeInTheDocument();
  });

  it("requests video only after OK and stops it when the page is hidden", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    const devices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
    try {
      renderElder("/elder/reminder");
      expect(getUserMedia).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: /ठीक है/ }));
      await screen.findByText(/कैमरा चालू/);
      expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: false });
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      fireEvent(document, new Event("visibilitychange"));
      expect(stop).toHaveBeenCalled();
      expect(document.querySelector("video")).toBeNull();
    } finally {
      vi.restoreAllMocks();
      if (devices) Object.defineProperty(navigator, "mediaDevices", devices);
      else Reflect.deleteProperty(navigator, "mediaDevices");
    }
  });

  it("voice-first mic press transcribes via mock adapter and shows Saathi reply", async () => {
    renderElder("/elder");
    fireEvent.click(screen.getByRole("button", { name: /boliye/i }));
    expect(await screen.findByText(/maine dawai le li hai/i)).toBeInTheDocument();
  });

  it("SOS shows demo status after 2s window and supports cancel", () => {
    vi.useFakeTimers();
    try {
      renderElder("/elder");
      fireEvent.click(screen.getByRole("button", { name: /^sos$/i }));
      expect(screen.getByText(/2 सेकंड/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
      expect(screen.queryByText(/फ़ोन या संदेश नहीं भेजा गया/)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /^sos$/i }));
      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(screen.getByText(/फ़ोन या संदेश नहीं भेजा गया/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("live alarm countdown rings full-screen overlay and stops on OK tap", () => {
    vi.useFakeTimers();
    try {
      renderElder("/elder");
      fireEvent.click(screen.getByText(/Test alarm settings/i));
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
