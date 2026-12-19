from __future__ import annotations

import asyncio

from fastapi.testclient import TestClient

from smriti_agents.adapters.interfaces import LLMRequest, OutboundMessage, PushPayload
from smriti_agents.adapters.mocks import (
    MockLLMAdapter,
    MockMessagingAdapter,
    MockPushAdapter,
    MockSttTtsAdapter,
    MockVisionAdapter,
)
from smriti_agents.clock import FakeClock
from smriti_agents.config import Settings
from smriti_agents.main import create_app


def test_health_uses_injectable_clock_and_mock_defaults() -> None:
    clock = FakeClock()
    app = create_app(settings=Settings(), clock=clock)
    client = TestClient(app)

    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["demo"] is True
    assert body["time_utc"] == "2026-12-19T02:30:00Z"
    assert body["adapters"]["llm"] == "mock"
    assert "08:00:00 IST" in clock.format_ist()


def test_mock_adapters_and_idempotency() -> None:
    async def run() -> None:
        llm = MockLLMAdapter()
        llm_res = await llm.generate(LLMRequest(system_prompt="s", user_message="hi", locale="hi"))
        assert llm_res.mock is True
        assert len(llm.calls) == 1

        vision = MockVisionAdapter()
        v_res = await vision.verify_medicine("med-1", 1, [], [])
        assert v_res.decision == "verified"

        stt = MockSttTtsAdapter()
        assert await stt.transcribe(b"123", "hi") == "Maine dawai le li hai"
        assert (await stt.synthesize("hello", "en")).startswith(b"MOCK_AUDIO:")

        msg = MockMessagingAdapter()
        outbound = OutboundMessage(
            channel="whatsapp",
            to="+919999999999",
            template_id="s3",
            body="Alert",
            severity="S3",
            idempotency_key="k1",
        )
        r1 = await msg.send(outbound)
        r2 = await msg.send(outbound)
        assert r1.message_id == r2.message_id
        assert len(msg.sent) == 1

        push = MockPushAdapter()
        p = PushPayload(
            target_user_id="u1",
            title="t",
            body="b",
            severity="S2",
            idempotency_key="pk1",
        )
        pr1 = await push.send(p)
        pr2 = await push.send(p)
        assert pr1["push_id"] == pr2["push_id"]
        assert len(push.sent) == 1

    asyncio.run(run())
