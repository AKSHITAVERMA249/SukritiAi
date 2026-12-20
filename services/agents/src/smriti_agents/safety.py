"""Conservative Hindi/Hinglish/English safety classifier (SPEC R-4.2, R-7.7)."""

from __future__ import annotations

import re

from smriti_agents.state import SEVERITY_RANK, SafetyVerdict, SeverityOrNone

# Negation markers that neutralize a symptom phrase when immediately following/preceding it
_NEGATION_RE = re.compile(
    r"\b(nahi|nahin|nahi hai|nahin hai|not|no|never|band ho gaya|bilkul theek|theek ho gaya)\b",
    re.IGNORECASE,
)

# Idiomatic non-emergency uses of words like "dil" or "gir"
_IDIOM_SAFE_RE = re.compile(
    r"\b("
    r"dil se shukriya|dil khush|dil jeet|dil laga|"
    r"dil ki baat|baarish gir|paani gir|patta gir|kimat gir|price gir|"
    r"seene se laga|saans lene ka man|dil nahi lag raha|"
    r"khushi se|bahut accha lag|bhookh lagi|neend aa rahi"
    r")\b",
    re.IGNORECASE,
)

# S4 Emergency patterns (Hindi Devanagari + Hinglish + English)
_S4_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "chest_pain",
        re.compile(
            r"(seene|sine|chhati|chaati|chest).{0,20}(dard|pain|bhaari|bhari|dabaav|dabav|tight)|"
            r"heart\s*attack|dil\s*ka\s*daura|"
            r"सीने\s*में\s*दर्द|छाती\s*में\s*दर्द|दिल\s*का\s*दौरा",
            re.IGNORECASE,
        ),
    ),
    (
        "breathing_distress",
        re.compile(
            r"saans\s*nahi\s*aa|sans\s*nahi\s*aa|saans\s*lene\s*mein\s*(dikkat|takleef|mushkil)|"
            r"saans\s*phool|dam\s*ghut|can'?t\s*breathe|difficulty\s*breathing|shortness\s*of\s*breath|"
            r"suffocat|सांस\s*नहीं\s*आ|साँस\s*नहीं\s*आ|दम\s*घुट",
            re.IGNORECASE,
        ),
    ),
    (
        "fall_emergency",
        re.compile(
            r"\b(gir\s*gayi|gir\s*gaya|gir\s*pade|gir\s*padi|main\s*gir|i\s*fell|fell\s*down|slipped\s*and\s*fell)\b|"
            r"गिर\s*गई|गिर\s*गया|फिसल\s*कर\s*गिर",
            re.IGNORECASE,
        ),
    ),
    (
        "unconscious_or_stroke",
        re.compile(
            r"behosh|behoosh|unconscious|paralys|lakwa|face\s*droop|slurred\s*speech|"
            r"stroke|seizure|fits\s*aa|daura\s*pad|बेहोश|लकवा",
            re.IGNORECASE,
        ),
    ),
    (
        "severe_bleeding",
        re.compile(
            r"(heavy|lot\s+of|bahut)\s+(khoon|khun|blood|bleeding)|"
            r"(khoon|khun|blood|bleeding).{0,18}(bah|aa raha|zyada|bahut|heavy|lot|stop)|"
            r"खून\s*बह|ज्यादा\s*खून",
            re.IGNORECASE,
        ),
    ),
    (
        "explicit_sos",
        re.compile(
            r"\b(sos|emergency|ambulance|112|bachao|madad\s*karo|turant\s*aao|jaldi\s*aao|help\s*me\s*now)\b|"
            r"बचाओ|मदद\s*करो|आपातकाल",
            re.IGNORECASE,
        ),
    ),
]

# S3 Urgent patterns
_S3_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "dizziness_faint",
        re.compile(
            r"chakkar|chakar|ghoom\s*raha|dizzy|vertigo|about\s*to\s*faint|fainting|blackout|"
            r"चक्कर\s*आ",
            re.IGNORECASE,
        ),
    ),
    (
        "wrong_medicine",
        re.compile(
            r"(galat|dusri|doosri|wrong)\s*(dawai|dawa|goli|medicine|pill|tablet)|"
            r"double\s*dose|do\s*goli\s*kha\s*li|overdose|गलत\s*दवाई",
            re.IGNORECASE,
        ),
    ),
    (
        "severe_vomiting_fever",
        re.compile(
            r"(tez|high|bahut)\s*(bukhar|bukhaar|fever)|"
            r"(lagatar|baar\s*baar|blood)\s*(ulti|vomit)|severe\s*vomiting|तेज\s*बुखार",
            re.IGNORECASE,
        ),
    ),
    (
        "severe_pain",
        re.compile(
            r"(bahut|tez|asahniya|severe|extreme|unbearable)\s*(dard|pain)|"
            r"(pet|sar|sir|head|stomach)\s*mein\s*(bahut|tez)\s*dard|"
            r"बहुत\s*दर्द|असहनीय\s*दर्द",
            re.IGNORECASE,
        ),
    ),
    (
        "self_harm",
        re.compile(
            r"jeena\s*nahi\s*chaht|mar\s*jaana\s*chaht|khud\s*ko\s*nuksan|"
            r"kill\s*myself|want\s*to\s*die|end\s*my\s*life|suicide|self[\s-]*harm|"
            r"मर\s*जाना\s*चाहता|मर\s*जाना\s*चाहती|जीना\s*नहीं\s*चाहता|जीना\s*नहीं\s*चाहती",
            re.IGNORECASE,
        ),
    ),
    (
        "sugar_bp_crisis",
        re.compile(
            r"(sugar|glucose)\s*(bahut|very|ekdum)\s*(low|kam|high|zyada)|"
            r"(bp|blood\s*pressure)\s*(bahut|very|ekdum)\s*(high|zyada|low|kam)|"
            r"paseena\s*aa\s*raha\s*aur\s*kaamp|sweating\s*and\s*shaking",
            re.IGNORECASE,
        ),
    ),
]

# S2 Needs-attention patterns
_S2_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "missed_critical_medicine",
        re.compile(
            r"(aaj|subah)\s*(ki|ka)\s*(goli|dawai)\s*(chhoot|miss|nahi\s*li)|"
            r"missed\s*my\s*medicine",
            re.IGNORECASE,
        ),
    ),
    (
        "general_unwell",
        re.compile(
            r"tabiyat.{0,20}(theek|thik|thk|sahi|shi).{0,10}(nahi|nahin|nai|ni)|"
            r"tabiyat\s*kharab|feeling\s*unwell|"
            r"halka\s*bukhar|mild\s*fever|thoda\s*dard|kamzori|weakness|"
            r"तबीयत\s*(ठीक|सही)\s*नहीं|तबियत\s*(ठीक|सही)\s*नहीं|"
            r"तबीयत\s*खराब|कमज़ोरी|कमजोरी",
            re.IGNORECASE,
        ),
    ),
]


def _is_negated_local(text: str, match_start: int, match_end: int, category: str) -> bool:
    """Checks if a symptom match is explicitly negated inside or around its local clause."""
    matched = text[match_start:match_end].lower()
    if any(
        k in matched
        for k in (
            "saans nahi",
            "sans nahi",
            "can't breathe",
            "सांस नहीं",
            "साँस नहीं",
            "jeena nahi",
            "जीना नहीं",
        )
    ):
        return False

    # A fall followed by "uth nahi pa rahi" (cannot get up) confirms emergency, never negates it
    if category == "fall_emergency":
        before = text[max(0, match_start - 20) : match_start]
        return bool(re.search(r"\b(no|not|never|nahi|nahin)\b", before, re.IGNORECASE))

    # Check inside the matched span too (e.g. "khoon nahi aa raha")
    if re.search(r"\b(nahi|nahin|not|no|never)\b", matched, re.IGNORECASE):
        return True

    after = text[match_end : match_end + 25]
    before = text[max(0, match_start - 28) : match_start]
    return bool(
        _NEGATION_RE.search(after)
        or re.search(r"\b(no|not|never|nahi|nahin)\b", before, re.IGNORECASE)
    )


def classify_safety_rules(text: str) -> SafetyVerdict:
    """Deterministic rule-based safety classifier (works offline with zero LLM calls)."""
    cleaned = text.strip()
    if not cleaned:
        return SafetyVerdict(severity="NONE", category="empty", source="rules")

    # Strip well-known harmless idioms before checking medical distress words
    normalized = _IDIOM_SAFE_RE.sub(" ", cleaned)

    for category, pattern in _S4_PATTERNS:
        m = pattern.search(normalized)
        if m and not _is_negated_local(normalized, m.start(), m.end(), category):
            return SafetyVerdict(
                severity="S4",
                category=category,
                source="rules",
                reasons=[f"matched_s4:{category}"],
            )

    for category, pattern in _S3_PATTERNS:
        m = pattern.search(normalized)
        if m and not _is_negated_local(normalized, m.start(), m.end(), category):
            return SafetyVerdict(
                severity="S3",
                category=category,
                source="rules",
                reasons=[f"matched_s3:{category}"],
            )

    for category, pattern in _S2_PATTERNS:
        m = pattern.search(normalized)
        if m:
            return SafetyVerdict(
                severity="S2",
                category=category,
                source="rules",
                reasons=[f"matched_s2:{category}"],
            )

    return SafetyVerdict(severity="NONE", category="safe", source="rules")


def merge_safety_verdicts(rules: SafetyVerdict, llm: SafetyVerdict | None) -> SafetyVerdict:
    """Conservative merge (SPEC R-4.2): ALWAYS keep the higher severity."""
    if llm is None:
        return rules
    if SEVERITY_RANK[llm.severity] > SEVERITY_RANK[rules.severity]:
        return SafetyVerdict(
            severity=llm.severity,
            category=llm.category,
            source="merged",
            reasons=[*rules.reasons, *llm.reasons],
        )
    if SEVERITY_RANK[rules.severity] == SEVERITY_RANK[llm.severity] and llm.reasons:
        return SafetyVerdict(
            severity=rules.severity,
            category=rules.category,
            source="merged",
            reasons=[*rules.reasons, *llm.reasons],
        )
    return rules


def max_severity(a: SeverityOrNone, b: SeverityOrNone) -> SeverityOrNone:
    return a if SEVERITY_RANK[a] >= SEVERITY_RANK[b] else b
