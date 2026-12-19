"""M12 & M13 tests: Saathi memory/guardrails, privacy-minimal signals, Guardian Ask."""

from __future__ import annotations

from smriti_agents.saathi import (
    MemoryFact,
    can_send_proactive_prompt,
    check_saathi_guardrail,
    filter_durable_memories,
)
from smriti_agents.signals_and_guardian import answer_guardian_ask, classify_activity_signal


def test_saathi_memory_policy_and_proactive_cap() -> None:
    facts = [
        MemoryFact(fact="Likes morning tea", confidence=0.9),
        MemoryFact(fact="Noise", confidence=0.4),
        MemoryFact(fact="Listens to Hanuman Chalisa", confidence=0.8),
        MemoryFact(fact="F3", confidence=0.7),
        MemoryFact(fact="F4", confidence=0.7),
        MemoryFact(fact="F5", confidence=0.7),
        MemoryFact(fact="F6 overflow", confidence=0.99),
    ]
    kept = filter_durable_memories(facts)
    assert len(kept) == 5
    assert all(f.confidence >= 0.6 for f in kept)

    assert can_send_proactive_prompt(3, in_quiet_hours=False) is True
    assert can_send_proactive_prompt(4, in_quiet_hours=False) is False
    assert can_send_proactive_prompt(0, in_quiet_hours=True) is False


def test_saathi_guardrails_block_dosage_and_avoid_topics() -> None:
    refusal = check_saathi_guardrail("Should I double dose today?", avoid_topics=["hospital"])
    assert refusal is not None and "doctor" in refusal.lower()
    avoid = check_saathi_guardrail("Tell me about hospital days", avoid_topics=["hospital"])
    assert avoid is not None
    assert check_saathi_guardrail("Namaste, chai pi rahi hoon") is None


def test_activity_signals_hide_raw_query_and_respect_consent() -> None:
    off = classify_activity_signal(
        "bahut akela lag raha hai", "2026-12-19T10:00:00Z", consent_granted=False
    )
    assert off is None

    mental = classify_activity_signal(
        "mujhe bahut akela aur udaas lag raha hai",
        "2026-12-19T10:00:00Z",
        consent_granted=True,
    )
    assert mental is not None
    assert mental.category == "mental_health_concern"
    assert mental.severity == "S3"
    assert mental.helpline == "Tele-MANAS: 14416"
    assert "akela" not in mental.model_dump_json()

    other = classify_activity_signal(
        "weather in jaipur", "2026-12-19T10:00:00Z", consent_granted=True
    )
    assert other is None


def test_guardian_ask_cites_event_ids_and_respects_consent() -> None:
    events = [
        {"id": "ev-1", "ts": "13:00 IST", "type": "intake_verified", "summary": "Amlodipine taken"},
        {"id": "ev-2", "ts": "15:00 IST", "type": "activity_signal", "summary": "daily_wellness"},
    ]
    with_consent = answer_guardian_ask(events, activity_consent_granted=True)
    assert "ev-1" in with_consent and "ev-2" in with_consent

    no_consent = answer_guardian_ask(events, activity_consent_granted=False)
    assert "ev-1" in no_consent and "ev-2" not in no_consent
