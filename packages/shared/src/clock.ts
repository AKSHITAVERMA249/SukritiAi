export const APP_TIMEZONE = "Asia/Kolkata" as const;

/** Injectable clock interface (AGENTS.md rule 8). Store UTC, display Asia/Kolkata. */
export interface Clock {
  now(): Date;
  nowIsoUtc(): string;
  formatIST(date?: Date): string;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }

  nowIsoUtc(): string {
    return this.now().toISOString();
  }

  formatIST(date: Date = this.now()): string {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: APP_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).format(date);
  }
}

export class FakeClock implements Clock {
  private currentMs: number;

  constructor(initial: Date | string = "2026-12-19T02:30:00.000Z") {
    this.currentMs = typeof initial === "string" ? Date.parse(initial) : initial.getTime();
    if (Number.isNaN(this.currentMs)) {
      throw new Error("Invalid initial timestamp for FakeClock");
    }
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  nowIsoUtc(): string {
    return this.now().toISOString();
  }

  formatIST(date: Date = this.now()): string {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: APP_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).format(date);
  }

  advanceMinutes(minutes: number): void {
    this.currentMs += minutes * 60_000;
  }

  advanceSeconds(seconds: number): void {
    this.currentMs += seconds * 1_000;
  }

  set(next: Date | string): void {
    const ms = typeof next === "string" ? Date.parse(next) : next.getTime();
    if (Number.isNaN(ms)) {
      throw new Error("Invalid timestamp passed to FakeClock.set");
    }
    this.currentMs = ms;
  }
}
