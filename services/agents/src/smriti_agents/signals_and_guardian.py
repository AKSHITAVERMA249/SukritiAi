"""Activity signal classifier & Guardian read-only Agent (SPEC §8, R-8.2..R-8.5)."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel

SignalCategory = Literal[
    "routine_health",
    "serious_symptom",
    "mental_health_concern",
    "medicine_query",
    "other",
]
Severity = Literal["S1", "S2", "S3", "S4"]

_SERIOUS_RE = re.compile(
    r"(chest\s*pain|seene|heart\s*attack|breathing|saans|chakkar|faint|stroke|bleeding)",
    re.IGNORECASE,
)
_MENTAL_RE = re.compile(
    r"(akela|lonely|udaas|sad|depress|tension|chinta|anxious|jeena\s*nahi|mar\s*jaana|suicide)",
    re.IGNORECASE,
)
_MED_RE = re.compile(r"(dawai|goli|medicine|tablet|capsule|dose|side\s*effect)", re.IGNORECASE)
_ROUTINE_RE = re.compile(r"(diet|sugar|walk|sleep|neend|paani|water|yoga|chai)", re.IGNORECASE)


class ActivitySignal(BaseModel):
    """Minimal stored payload (R-8.2): NO raw query text, NO URL, NO page content."""

    category: SignalCategory
    severity: Severity
    coarse_topic: str
    ts: str
    gentle_message: str | None = None
    helpline: str | None = None


def classify_activity_signal(
    query: str,
    ts: str,
    *,
    consent_granted: bool,
    known_medicine_in_list: bool = True,
) -> ActivitySignal | None:
    """SPEC R-8.2 / R-8.3 / R-8.4. Returns None if consent off or category is 'other'."""
    if not consent_granted:
        return None
    if _MENTAL_RE.search(query):
        return ActivitySignal(
            category="mental_health_concern",
            severity="S3",
            coarse_topic="emotional_wellbeing",
            ts=ts,
            gentle_message="Dadi kuch dino se chintit lag rahi hain, baat kar lijiye.",
            helpline="Tele-MANAS: 14416",
        )
    if _SERIOUS_RE.search(query):
        return ActivitySignal(
            category="serious_symptom",
            severity="S3",
            coarse_topic="physical_symptom",
            ts=ts,
        )
    if _MED_RE.search(query):
        return ActivitySignal(
            category="medicine_query",
            severity="S1" if known_medicine_in_list else "S2",
            coarse_topic="medicine_information",
            ts=ts,
        )
    if _ROUTINE_RE.search(query):
        return ActivitySignal(
            category="routine_health",
            severity="S1",
            coarse_topic="daily_wellness",
            ts=ts,
        )
    return None


def answer_guardian_ask(
    events: list[dict[str, str]],
    *,
    activity_consent_granted: bool,
) -> str:
    """
    SPEC R-8.5: Answers ONLY from structured events (no raw SQL, cites event IDs & timestamps).
    """
    filtered = [
        e for e in events if activity_consent_granted or e.get("type") != "activity_signal"
    ]
    if not filtered:
        return "No recorded events found for this range."
    lines = [
        f"- [{e.get('id', '?')} @ {e.get('ts', '?')}] {e.get('summary', e.get('type', 'event'))}"
        for e in filtered
    ]
    return "Recorded events:\n" + "\n".join(lines)
