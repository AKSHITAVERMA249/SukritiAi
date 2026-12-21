"""Offline deterministic mock adapters."""

from __future__ import annotations

from smriti_agents.adapters.interfaces import (
    DeliveryReceipt,
    DoseCount,
    IdentityCheck,
    IngestionObserved,
    LLMRequest,
    LLMResponse,
    Locale,
    MedicineMatch,
    OutboundMessage,
    PushPayload,
    VerificationResult,
)


class MockLLMAdapter:
    def __init__(self) -> None:
        self.calls: list[LLMRequest] = []

    async def generate(self, request: LLMRequest) -> LLMResponse:
        self.calls.append(request)
        text = (
            "I am here with you. Please let me know if you need help."
            if request.locale == "en"
            else "Main aapke saath hoon. Koi bhi zaroorat ho to batayiye."
        )
        return LLMResponse(text=text, provider="mock-llm", mock=True)


class MockVisionAdapter:
    def __init__(self) -> None:
        self._next: VerificationResult | None = None

    def set_next(self, result: VerificationResult) -> None:
        self._next = result

    async def verify_medicine(
        self,
        due_medicine_id: str,
        expected_count: int,
        reference_photo_urls: list[str],
        redacted_frame_urls: list[str],
    ) -> VerificationResult:
        if self._next is not None:
            return self._next
        return VerificationResult(
            identity=IdentityCheck(result="not_checked"),
            medicine_match=MedicineMatch(medicine_id=due_medicine_id, confidence=0.92),
            dose_count=DoseCount(
                observed=expected_count,
                expected=expected_count,
                confidence=0.9,
            ),
            ingestion_observed=IngestionObserved(value=True, confidence=0.85),
            overall_confidence=0.89,
            decision="verified",
            reasons=["mock_verified"],
        )


class MockSttTtsAdapter:
    async def transcribe(self, audio_bytes: bytes, locale: Locale) -> str:
        return "I took my medicine" if locale == "en" else "Maine dawai le li hai"

    async def synthesize(self, text: str, locale: Locale, pace: float = 1.04) -> bytes:
        return f"MOCK_AUDIO:{locale}:{text}".encode()


class MockMessagingAdapter:
    def __init__(self) -> None:
        self.sent: list[OutboundMessage] = []
        self._receipts: dict[str, DeliveryReceipt] = {}

    async def send(self, message: OutboundMessage) -> DeliveryReceipt:
        existing = self._receipts.get(message.idempotency_key)
        if existing is not None:
            return existing
        self.sent.append(message)
        receipt = DeliveryReceipt(
            message_id=f"mock-msg-{len(self.sent)}",
            channel=message.channel,
            status="delivered",
            idempotency_key=message.idempotency_key,
        )
        self._receipts[message.idempotency_key] = receipt
        return receipt


class MockPushAdapter:
    def __init__(self) -> None:
        self.sent: list[PushPayload] = []
        self._ids: dict[str, str] = {}

    async def send(self, payload: PushPayload) -> dict[str, str]:
        existing = self._ids.get(payload.idempotency_key)
        if existing is not None:
            return {"push_id": existing, "status": "sent"}
        self.sent.append(payload)
        push_id = f"mock-push-{len(self.sent)}"
        self._ids[payload.idempotency_key] = push_id
        return {"push_id": push_id, "status": "sent"}
