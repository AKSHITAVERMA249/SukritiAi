"""M6A offline contract tests for env-selected live adapters and delivery webhook."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json

import httpx
from fastapi.testclient import TestClient

from smriti_agents.adapters.factory import (
    build_llm_adapter,
    build_messaging_adapter,
    build_push_adapter,
    build_stt_tts_adapter,
    build_vision_adapter,
)
from smriti_agents.adapters.interfaces import LLMRequest, OutboundMessage, PushPayload
from smriti_agents.adapters.live import (
    AdapterError,
    LiveLLMAdapter,
    LiveMessagingAdapter,
    LivePushAdapter,
    LiveSttTtsAdapter,
    LiveVisionAdapter,
)
from smriti_agents.adapters.mocks import MockLLMAdapter
from smriti_agents.clock import FakeClock
from smriti_agents.config import Settings
from smriti_agents.main import create_app


def _settings(**overrides: object) -> Settings:
    return Settings(
        llm_api_key="test-llm",
        vision_api_key="test-vis",
        sarvam_api_key="test-sarvam",
        whatsapp_api_token="test-wa",
        whatsapp_phone_number_id="12345",
        sms_api_url="https://sms.test/send",
        sms_api_key="test-sms",
        voice_call_api_url="https://call.test/send",
        voice_call_api_key="test-call",
        fcm_server_key="test-fcm",
        **overrides,  # type: ignore[arg-type]
    )


def test_env_factory_swaps_mock_and_live() -> None:
    assert isinstance(build_llm_adapter(Settings(adapter_llm="mock")), MockLLMAdapter)
    assert isinstance(build_llm_adapter(_settings(adapter_llm="live")), LiveLLMAdapter)
    assert isinstance(build_vision_adapter(_settings(adapter_vision="live")), LiveVisionAdapter)
    assert isinstance(build_stt_tts_adapter(_settings(adapter_stt_tts="live")), LiveSttTtsAdapter)
    assert isinstance(
        build_messaging_adapter(_settings(adapter_messaging="live")), LiveMessagingAdapter
    )
    assert isinstance(build_push_adapter(_settings(adapter_push="live")), LivePushAdapter)


def test_live_adapters_contract_and_retry() -> None:
    attempts = {"llm": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if "chat/completions" in str(request.url):
            body = json.loads(request.content.decode())
            if body.get("response_format"):
                payload = {
                    "identity": {"result": "match", "similarity": 0.82, "liveness": True},
                    "medicine_match": {"medicine_id": "m1", "confidence": 0.91},
                    "dose_count": {"observed": 1, "expected": 1, "confidence": 0.9},
                    "ingestion_observed": {"value": True, "confidence": 0.85},
                    "overall_confidence": 0.88,
                    "decision": "verified",
                    "reasons": ["fixture"],
                }
                return httpx.Response(
                    200, json={"choices": [{"message": {"content": json.dumps(payload)}}]}
                )
            attempts["llm"] += 1
            if attempts["llm"] == 1:
                return httpx.Response(503, json={"error": "retry me"})
            return httpx.Response(
                200, json={"choices": [{"message": {"content": "Namaste ji"}}]}
            )
        if "speech-to-text" in str(request.url):
            assert b"audio/webm" in request.content
            return httpx.Response(200, json={"transcript": "Maine dawai le li"})
        if "generateContent" in str(request.url):
            assert "key=" not in str(request.url)
            assert request.headers["x-goog-api-key"] == "test-llm"
            return httpx.Response(
                200,
                json={"candidates": [{"content": {"parts": [{"text": "Maine dawai le li"}]}}]},
            )
        if "text-to-speech" in str(request.url):
            return httpx.Response(200, json={"audios": ["U0FSVkFNX1dBVg=="]})
        if "graph.facebook.com" in str(request.url):
            assert request.headers["Idempotency-Key"] == "wa-1"
            return httpx.Response(200, json={"id": "wamid.123"})
        if "fcm.googleapis.com" in str(request.url):
            assert request.headers["Idempotency-Key"] == "p-1"
            return httpx.Response(200, json={"message_id": "fcm.123"})
        return httpx.Response(404)

    async def run() -> None:
        s = _settings()
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            llm_res = await LiveLLMAdapter(s, client).generate(
                LLMRequest(system_prompt="s", user_message="hi", locale="hi")
            )
            assert llm_res.mock is False
            assert attempts["llm"] == 2

            vis_res = await LiveVisionAdapter(s, client).verify_medicine("m1", 1, [], [])
            assert vis_res.decision == "verified"

            stt = LiveSttTtsAdapter(s, client)
            assert await stt.transcribe(b"abc", "hi") == "Maine dawai le li"
            assert await stt.synthesize("hi", "hi") == b"SARVAM_WAV"

            receipt = await LiveMessagingAdapter(s, client).send(
                OutboundMessage(
                    channel="whatsapp",
                    to="+919999999999",
                    template_id="alert_s3",
                    body="Alert",
                    severity="S3",
                    idempotency_key="wa-1",
                )
            )
            assert receipt.message_id == "wamid.123"

            push_res = await LivePushAdapter(s, client).send(
                PushPayload(
                    target_user_id="tok",
                    title="t",
                    body="b",
                    severity="S4",
                    idempotency_key="p-1",
                )
            )
            assert push_res["push_id"] == "fcm.123"

    asyncio.run(run())


def test_missing_api_key_raises_mapped_error() -> None:
    async def run() -> None:
        try:
            await LiveLLMAdapter(Settings(llm_api_key="")).generate(
                LLMRequest(system_prompt="s", user_message="hi", locale="hi")
            )
            raise AssertionError("expected AdapterError")
        except AdapterError as exc:
            assert exc.reason == "missing_api_key"

    asyncio.run(run())


def test_delivery_webhook_triggers_next_channel_on_failure() -> None:
    client = TestClient(create_app(clock=FakeClock()))
    failed = client.post(
        "/webhooks/delivery",
        json={
            "elder_id": "e1",
            "escalation_step_id": "step-1",
            "channel": "whatsapp",
            "status": "undelivered",
            "idempotency_key": "k1",
        },
    )
    assert failed.status_code == 200
    assert failed.json()["trigger_next_channel"] is True
    assert failed.json()["event"]["type"] == "delivery_status_updated"

    delivered = client.post(
        "/webhooks/delivery",
        json={
            "elder_id": "e1",
            "escalation_step_id": "step-2",
            "channel": "sms",
            "status": "delivered",
            "idempotency_key": "k2",
        },
    )
    assert delivered.status_code == 200
    assert delivered.json()["trigger_next_channel"] is False


def test_api_token_and_webhook_hmac_guards() -> None:
    app = create_app(
        settings=Settings(agents_api_token="sec-tok", webhook_secret="wh-sec"),
        clock=FakeClock(),
    )
    client = TestClient(app)

    unauth = client.post("/orchestrate", json={"elder_id": "e1", "trigger": "sos", "text": "sos"})
    assert unauth.status_code == 401
    auth = client.post(
        "/orchestrate",
        json={"elder_id": "e1", "trigger": "sos", "text": "sos"},
        headers={"Authorization": "Bearer sec-tok"},
    )
    assert auth.status_code == 200

    body = json.dumps(
        {
            "elder_id": "e1",
            "escalation_step_id": "s1",
            "channel": "sms",
            "status": "delivered",
            "idempotency_key": "k-wh",
        }
    ).encode()
    bad_wh = client.post(
        "/webhooks/delivery", content=body, headers={"Content-Type": "application/json"}
    )
    assert bad_wh.status_code == 401

    sig = hmac.new(b"wh-sec", body, hashlib.sha256).hexdigest()
    ok_wh = client.post(
        "/webhooks/delivery",
        content=body,
        headers={"Content-Type": "application/json", "X-Webhook-Signature": sig},
    )
    assert ok_wh.status_code == 200


def test_live_llm_sends_history_and_rejects_empty_content() -> None:
    captured: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode())
        captured.append(body)
        if len(captured) == 1:
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": "कश्मीर में डल झील प्रसिद्ध है।"}}]},
            )
        return httpx.Response(200, json={"choices": [{"message": {"content": None}}]})

    async def run() -> None:
        s = _settings()
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            adapter = LiveLLMAdapter(s, client)
            res = await adapter.generate(
                LLMRequest(
                    system_prompt="sys",
                    user_message="कश्मीर के बारे में बताओ",
                    locale="hi",
                    history=[
                        {"role": "user", "content": "नमस्ते"},
                        {"role": "assistant", "content": "नमस्ते अम्मा!"},
                    ],
                )
            )
            assert res.text == "कश्मीर में डल झील प्रसिद्ध है।"
            assert captured[0]["messages"] == [
                {"role": "system", "content": "sys"},
                {"role": "user", "content": "नमस्ते"},
                {"role": "assistant", "content": "नमस्ते अम्मा!"},
                {"role": "user", "content": "कश्मीर के बारे में बताओ"},
            ]
            try:
                await adapter.generate(LLMRequest(system_prompt="sys", user_message="hi"))
                raise AssertionError("expected AdapterError")
            except AdapterError as exc:
                assert exc.reason == "empty_response"

    asyncio.run(run())
