"""Injectable clock utility (AGENTS.md rule 8)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Protocol
from zoneinfo import ZoneInfo

APP_TIMEZONE = ZoneInfo("Asia/Kolkata")


class Clock(Protocol):
    def now(self) -> datetime: ...

    def now_iso_utc(self) -> str: ...

    def format_ist(self, dt: datetime | None = None) -> str: ...


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(tz=UTC)

    def now_iso_utc(self) -> str:
        return self.now().isoformat().replace("+00:00", "Z")

    def format_ist(self, dt: datetime | None = None) -> str:
        target = dt if dt is not None else self.now()
        return target.astimezone(APP_TIMEZONE).strftime("%Y-%m-%d %H:%M:%S IST")


class FakeClock:
    def __init__(self, initial: datetime | None = None) -> None:
        self._now = initial or datetime(2026, 12, 19, 2, 30, 0, tzinfo=UTC)

    def now(self) -> datetime:
        return self._now

    def now_iso_utc(self) -> str:
        return self._now.astimezone(UTC).isoformat().replace("+00:00", "Z")

    def format_ist(self, dt: datetime | None = None) -> str:
        target = dt if dt is not None else self._now
        return target.astimezone(APP_TIMEZONE).strftime("%Y-%m-%d %H:%M:%S IST")

    def advance_minutes(self, minutes: int) -> None:
        self._now += timedelta(minutes=minutes)

    def advance_seconds(self, seconds: int) -> None:
        self._now += timedelta(seconds=seconds)
