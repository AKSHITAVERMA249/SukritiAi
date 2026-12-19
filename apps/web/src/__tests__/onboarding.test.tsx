import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../auth/AuthContext";
import { OnboardingWizard } from "../routes/OnboardingWizard";

function renderWizard(persist = true) {
  return render(
    <AuthProvider persist={false} initialUserId="user-owner">
      <MemoryRouter>
        <OnboardingWizard persist={persist} />
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("M4: Onboarding wizard", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("completes all 6 steps and emits onboarding_completed event", () => {
    renderWizard(false);

    // Step 1 -> 2 (check Face enrollment stub)
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    expect(screen.getByText(/face enrollment \(m9a stub\)/i)).toBeInTheDocument();

    // Step 2 -> 3 (check derived quiet hours)
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    expect(screen.getByText(/22:00 → 06:30/i)).toBeInTheDocument();

    // Step 3 -> 4 -> 5 -> 6 -> Complete
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    fireEvent.click(screen.getByRole("button", { name: /complete onboarding/i }));

    expect(screen.getByText(/event=onboarding_completed/i)).toBeInTheDocument();
    expect(screen.getByText(/profile_version=1/i)).toBeInTheDocument();

    // Editing after completion bumps profile_version (R-3.2)
    fireEvent.click(screen.getByRole("button", { name: /save edit/i }));
    expect(screen.getByText(/profile_version=2/i)).toBeInTheDocument();
  });

  it("resumes mid-wizard draft after remount (refresh simulation)", () => {
    const { unmount } = renderWizard(true);
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    expect(screen.getByText(/derived quiet hours/i)).toBeInTheDocument();
    unmount();

    renderWizard(true);
    expect(screen.getByText(/derived quiet hours/i)).toBeInTheDocument();
  });

  it("shows R-6.1 validation error if critical medicine lacks pill photo", () => {
    renderWizard(false);
    fireEvent.click(screen.getByRole("button", { name: /4\. medicines/i }));
    fireEvent.change(screen.getByLabelText("Pill photo for Amlodipine"), {
      target: { value: "" }
    });
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/pill close-up photo/i);
  });

  it("toggles UI between English and Hindi", () => {
    renderWizard(false);
    fireEvent.click(screen.getByRole("button", { name: "हिंदी" }));
    expect(screen.getByRole("heading", { name: /केयर ऑनबोर्डिंग विज़ार्ड/i })).toBeInTheDocument();
  });
});
