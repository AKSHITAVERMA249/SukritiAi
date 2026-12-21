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
    expect(screen.queryByRole("button", { name: /मैंने दवाई ले ली है/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /चेहरा जाँचें|पैकेट पढ़ें|दवाई दिखाएँ/i })).not.toBeInTheDocument();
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
      await screen.findByText(/नाम और मात्रा कैमरे में दिखाएँ/);
      expect(getUserMedia).toHaveBeenCalledWith({ video: expect.any(Object), audio: false });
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

  it("offers typing when speech input is unavailable", async () => {
    renderElder("/elder");
    fireEvent.click(screen.getByRole("button", { name: /boliye/i }));
    expect(await screen.findByText(/माइक उपलब्ध नहीं है/)).toBeInTheDocument();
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
      expect(screen.getByText(/SOS \/ सुरक्षा जाँच शुरू हुई/)).toBeInTheDocument();
      expect(screen.getByText(/Starting emergency safety flow/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /112 डायल करें/ })).toHaveAttribute("href", "tel:112");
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

it("uses the recorder even with browser recognition and shows speech before the reply", async () => {
  const devices = Object.getOwnPropertyDescriptor(navigator,"mediaDevices");
  const stop = vi.fn();
  const browserSpeech = vi.fn();
  const request = vi.fn().mockResolvedValueOnce({
    ok:true, json:async () => ({provider:"sarvam",transcript:"नमस्ते साथी"})
  }).mockReturnValue(new Promise(() => {}));
  Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{
    getUserMedia:async () => ({getTracks:() => [{stop}]})
  }});
  vi.stubGlobal("webkitSpeechRecognition",browserSpeech);
  vi.stubGlobal("fetch",request);
  vi.stubGlobal("MediaRecorder",class {
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable?: (event:{data:Blob})=>void;
    onstop?: ()=>void;
    start() { this.state="recording"; }
    stop() {
      this.state="inactive";
      this.ondataavailable?.({data:new Blob(["voice"])});
      this.onstop?.();
    }
  });
  try {
    renderElder("/elder");
    fireEvent.click(screen.getByRole("button",{name:/boliye/i}));
    fireEvent.click(await screen.findByRole("button",{name:/भेजें \/ Send/}));
    expect(await screen.findByText(/आपने कहा • नमस्ते साथी/)).toBeInTheDocument();
    expect(stop).toHaveBeenCalledOnce();
    expect(browserSpeech).not.toHaveBeenCalled();
    expect(request.mock.calls[0]?.[0]).toMatch(/\/stt$/);
    expect(JSON.parse(request.mock.calls[0]?.[1].body)).toEqual({
      audio_base64:btoa("voice"),mime_type:"audio/webm",locale:"hi"
    });
    expect(request.mock.calls[1]?.[0]).toMatch(/\/orchestrate$/);
  } finally {
    vi.unstubAllGlobals();
    if (devices) Object.defineProperty(navigator,"mediaDevices",devices);
    else Reflect.deleteProperty(navigator,"mediaDevices");
  }
});
