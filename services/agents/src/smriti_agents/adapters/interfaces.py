"""Adapter protocols and structured schemas."""

from __future__ import annotations

from typing import Literal, Protocol

from pydantic import BaseModel, Field

Locale = Literal["hi", "hinglish", "en"]
Severity = Literal["S1", "S2", "S3", "S4"]
MessageChannel = Literal["whatsapp", "sms", "call"]


class LLMRequest(BaseModel):
    system_prompt: str
    user_message: str
    locale: Locale = "hi"
    timeout_s: float = 20.0
    history: list[dict[str, str]] = Field(default_factory=list)
    max_tokens: int | None = None


class LLMResponse(BaseModel):
    text: str
    provider: str
    mock: bool = False


class IdentityCheck(BaseModel):
    result: Literal["match", "no_match", "poor_quality", "not_checked", "assisted"]
    similarity: float | None = None
    liveness: bool | None = None


class MedicineMatch(BaseModel):
    medicine_id: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)


class DoseCount(BaseModel):
    observed: int = Field(ge=0)
    expected: int = Field(ge=0)
    confidence: float = Field(ge=0.0, le=1.0)


class IngestionObserved(BaseModel):
    value: bool
    confidence: float = Field(ge=0.0, le=1.0)


class VerificationResult(BaseModel):
    identity: IdentityCheck
    medicine_match: MedicineMatch
    dose_count: DoseCount
    ingestion_observed: IngestionObserved
    overall_confidence: float = Field(ge=0.0, le=1.0)
    decision: Literal["verified", "mismatch", "unsure"]
    reasons: list[str]


class OutboundMessage(BaseModel):
    channel: MessageChannel
    to: str
    template_id: str
    body: str
    severity: Severity
    idempotency_key: str


class DeliveryReceipt(BaseModel):
    message_id: str
    channel: MessageChannel
    status: Literal["sent", "delivered", "failed"]
    idempotency_key: str


class PushPayload(BaseModel):
    target_user_id: str
    title: str
    body: str
    severity: Severity
    idempotency_key: str


class LLMAdapter(Protocol):
    async def generate(self, request: LLMRequest) -> LLMResponse: ...


class VisionAdapter(Protocol):
    async def verify_medicine(
        self,
        due_medicine_id: str,
        expected_count: int,
        reference_photo_urls: list[str],
        redacted_frame_urls: list[str],
    ) -> VerificationResult: ...


class SttTtsAdapter(Protocol):
    async def transcribe(self, audio_bytes: bytes, locale: Locale) -> str: ...

    async def synthesize(self, text: str, locale: Locale, pace: float = 1.04) -> bytes: ...


class MessagingAdapter(Protocol):
    async def send(self, message: OutboundMessage) -> DeliveryReceipt: ...


class PushAdapter(Protocol):
    async def send(self, payload: PushPayload) -> dict[str, str]: ...
