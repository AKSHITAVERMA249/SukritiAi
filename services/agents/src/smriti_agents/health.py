"""Deterministic Health Agent coordinator (SPEC R-4.6)."""

from __future__ import annotations

from smriti_agents.state import Locale, PendingAction

# Fixed deterministic Hindi/English fallback prompts when LLM is unavailable
_CHECKIN_PROMPTS: dict[str, dict[Locale, str]] = {
    "medicine": {
        "hi": "Dawai ka samay ho gaya hai. Kripya 'ठीक है / OK' dabakar dawai dikhayein.",
        "hinglish": "Dawai ka time ho gaya hai. Please OK dabakar medicine dikhayein.",
        "en": "It is time for your medicine. Please tap OK to confirm.",
    },
    "hydration": {
        "hi": "Ek gilas paani pee lijiye.",
        "hinglish": "Ek glass paani pee lijiye.",
        "en": "Please have a glass of water.",
    },
    "meal": {
        "hi": "Khane ka samay ho gaya hai. Aaram se bhojan kijiye.",
        "hinglish": "Khane ka time ho gaya hai. Aaram se meal le lijiye.",
        "en": "It is time for your meal.",
    },
    "walk": {
        "hi": "Halka tehel lijiye agar aaram lag raha ho.",
        "hinglish": "Agar comfortable lage to thodi walk kar lijiye.",
        "en": "Consider a gentle walk if you feel comfortable.",
    },
    "checkin": {
        "hi": "Namaste! Aaj aap kaisa mehsoos kar rahi hain?",
        "hinglish": "Namaste! Aaj aap kaisa feel kar rahi hain?",
        "en": "Hello! How are you feeling today?",
    },
}


def run_health_agent(
    kind: str,
    locale: Locale,
    active_reminder: dict[str, object] | None,
) -> tuple[str, list[PendingAction]]:
    """
    Deterministic routine/check-in coordinator.
    - Never diagnoses, prescribes, alters a schedule, or marks medicine taken on OK.
    - Hands medicine intake to Verification, stock questions to Restock.
    """
    normalized_kind = kind if kind in _CHECKIN_PROMPTS else "checkin"
    prompt = _CHECKIN_PROMPTS[normalized_kind][locale]
    actions: list[PendingAction] = [
        PendingAction(
            action_type="log_checkin",
            tool_name="log_checkin",
            payload={"kind": normalized_kind, "taken_inferred": False},
        )
    ]

    if normalized_kind == "medicine" and active_reminder is not None:
        actions.append(
            PendingAction(
                action_type="handoff_verification",
                tool_name="handoff",
                payload={
                    "target": "verification",
                    "reminder_id": str(active_reminder.get("id", "")),
                },
            )
        )
    return prompt, actions
