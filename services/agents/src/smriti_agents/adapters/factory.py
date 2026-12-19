"""Env-selected adapter factory (SPEC §4, AGENTS.md rule 9)."""

from __future__ import annotations

from smriti_agents.adapters.interfaces import (
    LLMAdapter,
    MessagingAdapter,
    PushAdapter,
    SttTtsAdapter,
    VisionAdapter,
)
from smriti_agents.adapters.live import (
    LiveLLMAdapter,
    LiveMessagingAdapter,
    LivePushAdapter,
    LiveSttTtsAdapter,
    LiveVisionAdapter,
)
from smriti_agents.adapters.mocks import (
    MockLLMAdapter,
    MockMessagingAdapter,
    MockPushAdapter,
    MockSttTtsAdapter,
    MockVisionAdapter,
)
from smriti_agents.config import Settings


def build_llm_adapter(settings: Settings) -> LLMAdapter:
    return LiveLLMAdapter(settings) if settings.adapter_llm == "live" else MockLLMAdapter()


def build_vision_adapter(settings: Settings) -> VisionAdapter:
    return (
        LiveVisionAdapter(settings) if settings.adapter_vision == "live" else MockVisionAdapter()
    )


def build_stt_tts_adapter(settings: Settings) -> SttTtsAdapter:
    return (
        LiveSttTtsAdapter(settings) if settings.adapter_stt_tts == "live" else MockSttTtsAdapter()
    )


def build_messaging_adapter(settings: Settings) -> MessagingAdapter:
    return (
        LiveMessagingAdapter(settings)
        if settings.adapter_messaging == "live"
        else MockMessagingAdapter()
    )


def build_push_adapter(settings: Settings) -> PushAdapter:
    return LivePushAdapter(settings) if settings.adapter_push == "live" else MockPushAdapter()
