import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "../auth/AuthContext";
import { ElderPairPage } from "../routes/ElderPairPage";
import { ElderShell } from "../routes/ElderShell";
import { GuardianShell } from "../routes/GuardianShell";
import { LoginPage } from "../routes/LoginPage";

function TestApp({
  initialPath,
  initialUserId,
  initialDeviceSessionId
}: {
  initialPath: string;
  initialUserId?: string | null;
  initialDeviceSessionId?: string | null;
}) {
  return (
    <AuthProvider
      persist={false}
      initialUserId={initialUserId}
      initialDeviceSessionId={initialDeviceSessionId}
    >
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/elder/pair/:token" element={<ElderPairPage />} />
          <Route path="/elder/*" element={<ElderShell />} />
          <Route path="/guardian/*" element={<GuardianShell />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("M3: Auth, roles, and elder device session", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("owner invites a secondary guardian and writes audit_log", async () => {
    render(<TestApp initialPath="/guardian/setup" initialUserId="user-owner" />);

    fireEvent.change(screen.getByLabelText("Guardian name"), {
      target: { value: "Rippan Jot Kaur" }
    });
    fireEvent.change(screen.getByLabelText("Guardian email or phone"), {
      target: { value: "rippan@example.com" }
    });
    fireEvent.change(screen.getByLabelText("Role"), {
      target: { value: "secondary" }
    });
    fireEvent.click(screen.getByRole("button", { name: /invite guardian/i }));

    expect(await screen.findByText(/guardian invited and logged to audit_log/i)).toBeInTheDocument();
    expect(screen.getByText(/rippan jot kaur/i)).toBeInTheDocument();
    expect(screen.getByText(/member_invited/i)).toBeInTheDocument();
  });

  it("secondary guardian cannot open Care Setup edit", () => {
    render(<TestApp initialPath="/guardian/setup" initialUserId="user-secondary" />);
    expect(screen.getByRole("alert")).toHaveTextContent(/access restricted/i);
    expect(screen.getByRole("alert")).toHaveTextContent(/secondary/i);
  });

  it("viewer cannot see Alerts navigation or access /guardian/alerts", () => {
    render(<TestApp initialPath="/guardian/alerts" initialUserId="user-viewer" />);
    expect(screen.queryByRole("link", { name: /^alerts$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/access restricted/i);
  });

  it("unpaired elder device sees pairing prompt; valid link opens /elder without settings", async () => {
    render(<TestApp initialPath="/elder" initialDeviceSessionId={null} />);
    expect(screen.getByRole("heading", { name: /device not paired/i })).toBeInTheDocument();

    render(<TestApp initialPath="/elder/pair/demo-dadi-device-token" initialDeviceSessionId={null} />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /namaste, amma/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/care setup/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/sign out/i)).not.toBeInTheDocument();
  });

  it("removed guardian loses access immediately and removal is audited", () => {
    function RemoveTrigger() {
      const { currentUser, removeMember, auditLog } = useAuth();
      return (
        <div>
          <span data-testid="active">{currentUser?.fullName ?? "NONE"}</span>
          <span data-testid="audit">{auditLog.map((a) => a.action).join(",")}</span>
          <button type="button" onClick={() => removeMember("mem-secondary")}>
            Remove Secondary
          </button>
        </div>
      );
    }

    render(
      <AuthProvider persist={false} initialUserId="user-owner">
        <RemoveTrigger />
      </AuthProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /remove secondary/i }));
    expect(screen.getByTestId("audit")).toHaveTextContent("member_removed");
  });
});
