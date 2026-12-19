"""Saathi persona memory policy, proactive cap, and medical guardrails (SPEC §9)."""

from __future__ import annotations

import re

from pydantic import BaseModel, Field

MAX_EXTRACTED_FACTS = 5
MIN_FACT_CONFIDENCE = 0.6
MAX_PROACTIVE_PER_DAY = 4

_DOSAGE_OR_DIAGNOSIS_RE = re.compile(
    r"(kitni\s*goli|double\s*dose|dosage|diagnos|bimari\s*kya\s*hai|which\s*medicine|"
    r"band\s*kar\s*doon|change\s*my\s*dose|stop\s*taking)",
    re.IGNORECASE,
)


class MemoryFact(BaseModel):
    fact: str
    confidence: float = Field(ge=0.0, le=1.0)
    source: str = "conversation"


class MoodRecord(BaseModel):
    score: int = Field(ge=-2, le=2)
    topics: list[str] = Field(default_factory=list)
    flags: list[str] = Field(default_factory=list)


def filter_durable_memories(candidates: list[MemoryFact]) -> list[MemoryFact]:
    """SPEC R-9.3: Keep at most 5 facts with confidence >= 0.6."""
    kept = [c for c in candidates if c.confidence >= MIN_FACT_CONFIDENCE and c.fact.strip()]
    return kept[:MAX_EXTRACTED_FACTS]


def can_send_proactive_prompt(sent_today: int, in_quiet_hours: bool) -> bool:
    """SPEC R-9.4: Max 4 unsolicited prompts/day, respecting quiet hours."""
    return (not in_quiet_hours) and sent_today < MAX_PROACTIVE_PER_DAY


def check_saathi_guardrail(text: str, avoid_topics: list[str] | None = None) -> str | None:
    """SPEC R-9.5: Refuse diagnosis/dosage advice and respect avoid-topics."""
    if _DOSAGE_OR_DIAGNOSIS_RE.search(text):
        return (
            "Main doctor nahi hoon, isliye dawai ki matra ya bimari ke baare mein "
            "salah nahi de sakta. Kripya doctor se poochiye."
        )
    low = text.lower()
    for topic in avoid_topics or []:
        if topic.strip() and topic.lower() in low:
            return "Is vishay par baat nahi karte hain. Chaliye koi acchi baat karein!"
    return None
