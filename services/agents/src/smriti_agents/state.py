"""Shared graph state, routing types, and tool allow-lists (SPEC §4, R-4.1, R-11.4)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SeverityOrNone = Literal["NONE", "S1", "S2", "S3", "S4"]
TriggerType = Literal[
    "care_engine",
    "elder_utterance",
    "extension_signal",
    "guardian_query",
    "sos",
]
AgentName = Literal[
    "saathi",
    "health",
    "verification",
    "restock",
    "activity",
    "safety",
    "guardian",
]
Locale = Literal["hi", "hinglish", "en"]

SEVERITY_RANK: dict[SeverityOrNone, int] = {
    "NONE": 0,
    "S1": 1,
    "S2": 2,
    "S3": 3,
    "S4": 4,
}

# Strict allow-listed tools per agent (SPEC R-11.4)
AGENT_TOOL_ALLOWLIST: dict[AgentName, frozenset[str]] = {
    "saathi": frozenset({"read_memory", "read_routine", "web_search", "tts_speak"}),
    "health": frozenset({"read_routine", "read_reminder", "log_checkin", "handoff"}),
    "verification": frozenset({"verify_medicine", "emit_alert", "log_intake"}),
    "restock": frozenset({"read_stock", "emit_alert", "log_purchase"}),
    "activity": frozenset({"classify_signal", "emit_signal", "emit_alert"}),
    "safety": frozenset({"emit_alert", "start_escalation", "tts_speak"}),
    "guardian": frozenset(
        {
            "get_timeline",
            "get_adherence",
            "get_signals",
            "get_last_activity",
            "get_mood_trend",
        }
    ),
}

MAX_TOOL_CALLS_PER_RUN = 8
LLM_TIMEOUT_SECONDS = 20.0
VISION_TIMEOUT_SECONDS = 30.0


class SafetyVerdict(BaseModel):
    severity: SeverityOrNone = "NONE"
    category: str = "safe"
    source: Literal["rules", "llm", "merged"] = "rules"
    reasons: list[str] = Field(default_factory=list)

    @property
    def is_interrupt(self) -> bool:
        return SEVERITY_RANK[self.severity] >= SEVERITY_RANK["S3"]


class RouteDecision(BaseModel):
    agent: AgentName = "saathi"
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    reason: str = "default"
    deterministic: bool = True


class PendingAction(BaseModel):
    action_type: str
    tool_name: str
    payload: dict[str, object] = Field(default_factory=dict)


class EventRecord(BaseModel):
    elder_id: str
    type: str
    severity: Literal["S1", "S2", "S3", "S4"] | None = None
    payload: dict[str, object] = Field(default_factory=dict)
    trace_id: str
    ts: str


class GraphState(BaseModel):
    elder_id: str
    trigger: TriggerType
    locale: Locale = "hi"
    text: str = ""
    core_profile: dict[str, object] = Field(default_factory=dict)
    routine_now: dict[str, object] = Field(default_factory=dict)
    active_reminder: dict[str, object] | None = None
    memory_hits: list[str] = Field(default_factory=list)
    safety_verdict: SafetyVerdict = Field(default_factory=SafetyVerdict)
    route: RouteDecision = Field(default_factory=RouteDecision)
    pending_actions: list[PendingAction] = Field(default_factory=list)
    events: list[EventRecord] = Field(default_factory=list)
    reply_text: str = ""
    interrupted_by_safety: bool = False
    tool_calls_used: int = 0
    trace_id: str
