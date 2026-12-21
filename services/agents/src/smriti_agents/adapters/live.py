"""Live HTTPS provider adapters behind M1 interfaces (zero extra SDKs; uses httpx)."""

from __future__ import annotations

import asyncio
import base64
import json
import weakref

import httpx

from smriti_agents.adapters.interfaces import (
    DeliveryReceipt,
    LLMAdapter,
    LLMRequest,
    LLMResponse,
    Locale,
    MessagingAdapter,
    OutboundMessage,
    PushAdapter,
    PushPayload,
    SttTtsAdapter,
    VerificationResult,
    VisionAdapter,
)
from smriti_agents.config import Settings


class AdapterError(RuntimeError):
    """Mapped provider error safe for structured logs (no secrets or PII)."""

    def __init__(self, provider: str, status_code: int | None, reason: str) -> None:
        super().__init__(f"{provider} error ({status_code}): {reason}")
        self.provider = provider
        self.status_code = status_code
        self.reason = reason


async def _post_with_retry(
    client: httpx.AsyncClient,
    provider: str,
    url: str,
    *,
    json_body: dict[str, object],
    headers: dict[str, str],
    timeout_s: float = 20.0,
    retries: int = 2,
    idempotency_key: str | None = None,
) -> httpx.Response:
    req_headers = dict(headers)
    if idempotency_key:
        req_headers["Idempotency-Key"] = idempotency_key

    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            resp = await client.post(url, json=json_body, headers=req_headers, timeout=timeout_s)
            if (
                resp.status_code == 404
                and url.startswith("https://generativelanguage.googleapis.com/")
                and attempt == 0
                and provider in {"llm", "gemini-stt", "vision"}
            ):
                # Older configured Gemini models can disappear independently of the app.
                if provider == "gemini-stt":
                    base, _, suffix = url.partition("/models/")
                    url = base + "/models/gemini-flash-latest:" + suffix.split(":", 1)[1]
                else:
                    json_body = {**json_body, "model": "gemini-flash-latest"}
                continue
            if resp.status_code >= 500 or resp.status_code == 429:
                raise AdapterError(provider, resp.status_code, "transient_provider_error")
            if resp.status_code >= 400:
                raise AdapterError(provider, resp.status_code, "rejected_by_provider")
            return resp
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last_exc = exc
        except AdapterError as exc:
            if exc.status_code is not None and exc.status_code < 500 and exc.status_code != 429:
                raise
            last_exc = exc

        if attempt < retries:
            await asyncio.sleep(0.05 * (2**attempt))

    if isinstance(last_exc, AdapterError):
        raise last_exc
    raise AdapterError(provider, None, f"request_failed:{type(last_exc).__name__}")


def _require_key(provider: str, key: str) -> None:
    if not key:
        raise AdapterError(provider, None, "missing_api_key")


DEFAULT_FEMALE_SPEAKER = "ritu"


class LiveLLMAdapter(LLMAdapter):
    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self._s = settings
        self._client = client

    async def generate(self, request: LLMRequest) -> LLMResponse:
        use_sarvam = bool(
            self._s.sarvam_api_key and self._s.adapter_stt_tts == "live"
            and self._s.llm_api_url.startswith("https://generativelanguage.googleapis.com/")
        )
        if not use_sarvam:
            _require_key("llm", self._s.llm_api_key)
        messages: list[dict[str, str]] = [{"role": "system", "content": request.system_prompt}]
        for turn in request.history[-10:]:
            role = turn.get("role")
            content = turn.get("content", "").strip()
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": request.user_message})
        payload: dict[str, object] = {
            "model": self._s.llm_model,
            "messages": messages,
        }
        url = self._s.llm_api_url
        headers = {"Authorization": f"Bearer {self._s.llm_api_key}"}
        if use_sarvam:
            url = self._s.sarvam_api_url.rstrip("/") + "/v2/chat/completions"
            headers = {"api-subscription-key": self._s.sarvam_api_key}
            payload["model"] = "sarvam-105b-conversations"
            payload["max_tokens"] = request.max_tokens or 140
        elif request.max_tokens is not None:
            payload["max_tokens"] = request.max_tokens
        async with _use_client(self._client) as client:
            resp = await _post_with_retry(
                client,
                "llm",
                url,
                json_body=payload,
                headers=headers,
                timeout_s=request.timeout_s,
            )
        data = resp.json()
        raw_content = data["choices"][0]["message"].get("content")
        text = raw_content.strip() if isinstance(raw_content, str) else ""
        if not text:
            raise AdapterError("llm", resp.status_code, "empty_response")
        return LLMResponse(text=text, provider="live-llm", mock=False)


class LiveVisionAdapter(VisionAdapter):
    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self._s = settings
        self._client = client

    async def verify_medicine(
        self,
        due_medicine_id: str,
        expected_count: int,
        reference_photo_urls: list[str],
        redacted_frame_urls: list[str],
    ) -> VerificationResult:
        _require_key("vision", self._s.vision_api_key)
        payload: dict[str, object] = {
            "model": self._s.llm_model,
            "response_format": {"type": "json_object"},
            "messages": [
                {
                    "role": "user",
                    "content": json.dumps(
                        {
                            "due_medicine_id": due_medicine_id,
                            "expected_count": expected_count,
                            "reference_photo_urls": reference_photo_urls,
                            "redacted_frame_urls": redacted_frame_urls,
                        }
                    ),
                }
            ],
        }
        headers = {"Authorization": f"Bearer {self._s.vision_api_key}"}
        async with _use_client(self._client) as client:
            resp = await _post_with_retry(
                client,
                "vision",
                self._s.vision_api_url,
                json_body=payload,
                headers=headers,
                timeout_s=30.0,
            )
        raw = json.loads(str(resp.json()["choices"][0]["message"]["content"]))
        return VerificationResult.model_validate(raw)


class LiveSttTtsAdapter(SttTtsAdapter):
    """Use the configured speech provider for both transcription and synthesis."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self._s = settings
        self._client = client

    async def transcribe(
        self,
        audio_bytes: bytes,
        locale: Locale,
        mime_type: str = "audio/webm",
    ) -> str:
        if self._s.sarvam_api_key:
            mime = mime_type.split(";")[0]
            ext = {"audio/wav": "wav", "audio/mp4": "mp4", "audio/mpeg": "mp3"}.get(mime, "webm")
            async with _use_client(self._client) as client:
                try:
                    result = await client.post(
                        self._s.sarvam_api_url.rstrip("/") + "/speech-to-text",
                        headers={"api-subscription-key": self._s.sarvam_api_key},
                        files={"file": ("speech." + ext, audio_bytes, mime)},
                        data={"model": "saaras:v3", "mode": "transcribe",
                              "language_code": "en-IN" if locale == "en" else "hi-IN"},
                        timeout=15,
                    )
                    result.raise_for_status()
                    return str(result.json()["transcript"]).strip()
                except (httpx.HTTPError, KeyError, ValueError) as exc:
                    raise AdapterError("sarvam-stt", None, "transcription_failed") from exc
        _require_key("gemini-stt", self._s.llm_api_key)
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._s.llm_model}:generateContent"
        )
        encoded = base64.b64encode(audio_bytes).decode("ascii")
        payload: dict[str, object] = {
            "contents": [
                {
                    "parts": [
                        {
                            "text": (
                                "Transcribe this spoken audio verbatim in Hindi, Hinglish, "
                                "or English. Return only the transcript text."
                            )
                        },
                        {"inline_data": {"mime_type": mime_type, "data": encoded}},
                    ]
                }
            ]
        }
        async with _use_client(self._client) as client:
            resp = await _post_with_retry(
                client,
                "gemini-stt",
                url,
                json_body=payload,
                headers={"x-goog-api-key": self._s.llm_api_key},
                timeout_s=25.0,
            )
        data = resp.json()
        return str(data["candidates"][0]["content"]["parts"][0]["text"]).strip()

    async def synthesize(self, text: str, locale: Locale, pace: float = 1.08) -> bytes:
        _require_key("sarvam-tts", self._s.sarvam_api_key)
        lang_code = "en-IN" if locale == "en" else "hi-IN"
        async with _use_client(self._client) as client:
            resp = await _post_with_retry(
                client,
                "sarvam-tts",
                f"{self._s.sarvam_api_url.rstrip('/')}/text-to-speech",
                json_body={
                    "text": text,
                    "target_language_code": lang_code,
                    "speaker": DEFAULT_FEMALE_SPEAKER,
                    "pace": max(0.82, min(1.18, pace)),
                    "model": "bulbul:v3",
                    "speech_sample_rate": 16000,
                    "output_audio_codec": "mp3",
                },
                headers={"api-subscription-key": self._s.sarvam_api_key},
                timeout_s=10.0,
            )
        data = resp.json()
        audios = data.get("audios")
        if isinstance(audios, list) and audios:
            return base64.b64decode(str(audios[0]))
        return str(data.get("audio", "")).encode()


class LiveMessagingAdapter(MessagingAdapter):
    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self._s = settings
        self._client = client

    async def send(self, message: OutboundMessage) -> DeliveryReceipt:
        if message.channel == "whatsapp":
            _require_key("whatsapp", self._s.whatsapp_api_token)
            base = self._s.whatsapp_api_url.rstrip("/")
            url = f"{base}/{self._s.whatsapp_phone_number_id}/messages"
            headers = {"Authorization": f"Bearer {self._s.whatsapp_api_token}"}
            body: dict[str, object] = {
                "messaging_product": "whatsapp",
                "to": message.to,
                "type": "template",
                "template": {"name": message.template_id, "language": {"code": "hi"}},
            }
            provider = "whatsapp"
        elif message.channel == "sms":
            _require_key("sms", self._s.sms_api_key)
            url = self._s.sms_api_url
            headers = {"Authorization": f"Bearer {self._s.sms_api_key}"}
            body = {"to": message.to, "dlt_template_id": message.template_id, "text": message.body}
            provider = "sms"
        else:
            _require_key("voice_call", self._s.voice_call_api_key)
            url = self._s.voice_call_api_url
            headers = {"Authorization": f"Bearer {self._s.voice_call_api_key}"}
            body = {"to": message.to, "template_id": message.template_id, "prompt": message.body}
            provider = "voice_call"

        async with _use_client(self._client) as client:
            resp = await _post_with_retry(
                client,
                provider,
                url,
                json_body=body,
                headers=headers,
                idempotency_key=message.idempotency_key,
                timeout_s=15.0,
            )
        msg_id = str(resp.json().get("id", message.idempotency_key))
        return DeliveryReceipt(
            message_id=msg_id,
            channel=message.channel,
            status="sent",
            idempotency_key=message.idempotency_key,
        )


class LivePushAdapter(PushAdapter):
    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self._s = settings
        self._client = client

    async def send(self, payload: PushPayload) -> dict[str, str]:
        _require_key("fcm", self._s.fcm_server_key)
        async with _use_client(self._client) as client:
            resp = await _post_with_retry(
                client,
                "fcm",
                self._s.fcm_api_url,
                json_body={
                    "to": payload.target_user_id,
                    "priority": "high",
                    "notification": {"title": payload.title, "body": payload.body},
                    "data": {"severity": payload.severity},
                },
                headers={"Authorization": f"key={self._s.fcm_server_key}"},
                idempotency_key=payload.idempotency_key,
                timeout_s=10.0,
            )
        push_id = str(resp.json().get("message_id", payload.idempotency_key))
        return {"push_id": push_id, "status": "sent"}


_pooled_clients: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient] = (
    weakref.WeakKeyDictionary()
)


class _use_client:
    """Reuses injected httpx.AsyncClient in tests, or a pooled keep-alive client per event loop."""

    def __init__(self, client: httpx.AsyncClient | None) -> None:
        self._external = client

    async def __aenter__(self) -> httpx.AsyncClient:
        if self._external is not None:
            return self._external
        loop = asyncio.get_running_loop()
        client = _pooled_clients.get(loop)
        if client is None or client.is_closed:
            client = httpx.AsyncClient(
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )
            _pooled_clients[loop] = client
        return client

    async def __aexit__(self, *_: object) -> None:
        return None
