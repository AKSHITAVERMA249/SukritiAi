import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "../App";

describe("App shells", () => {
  it("renders Elder shell with persistent Boliye mic and SOS buttons", () => {
    render(
      <MemoryRouter initialEntries={["/elder"]}>
        <App />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { name: /namaste, amma/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /boliye/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sos/i })).toBeInTheDocument();
    expect(screen.getByText(/emergency mein 112/i)).toBeInTheDocument();
  });

  it("renders Guardian shell with Live Status and disclaimer", () => {
    render(
      <MemoryRouter initialEntries={["/guardian"]}>
        <App />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { name: /guardian dashboard/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /live status/i })).toBeInTheDocument();
    expect(screen.getByText("No open alerts")).toBeInTheDocument();
    expect(screen.queryByText("Safe")).toBeNull();
    expect(screen.getByText(/emergency mein 112/i)).toBeInTheDocument();
  });
});
