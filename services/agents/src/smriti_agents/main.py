"""FastAPI entrypoint for Smriti AI agents service."""

from __future__ import annotations

import base64
import hashlib
import hmac
from typing import Literal

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, SecretStr

from smriti_agents.adapters.factory import (
    build_llm_adapter,
    build_messaging_adapter,
    build_push_adapter,
    build_stt_tts_adapter,
)
from smriti_agents.adapters.interfaces import (
    LLMAdapter,
    MessageChannel,
    MessagingAdapter,
    PushAdapter,
    SttTtsAdapter,
)
from smriti_agents.adapters.live import AdapterError, LiveSttTtsAdapter
from smriti_agents.clock import Clock, SystemClock
from smriti_agents.config import Settings
from smriti_agents.escalation import (
    AlertRecord,
    EscalationExecutor,
    GuardianContact,
    Severity,
)
from smriti_agents.orchestrator import Orchestrator
from smriti_agents.recall import DeviceMemory, event_id
from smriti_agents.state import EventRecord, GraphState, Locale, TriggerType
from smriti_agents.web_search import WebSearchTool


class OrchestrateRequest(BaseModel):
    elder_id: str
    trigger: TriggerType
    text: str = ""
    locale: Locale = "hi"
    active_reminder: dict[str, object] | None = None
    routine_now: dict[str, object] = Field(default_factory=dict)
    guardian_contacts: list[GuardianContact] = Field(default_factory=list, max_length=5)
    trace_id: str | None = None
    include_tts: bool = False


class DeliveryWebhookPayload(BaseModel):
    elder_id: str
    escalation_step_id: str
    channel: MessageChannel
    status: Literal["sent", "delivered", "failed", "undelivered"]
    idempotency_key: str
    trace_id: str | None = None


class CreateAlertRequest(BaseModel):
    elder_id: str
    type: str
    severity: Severity
    title: str
    summary: str = ""
    idempotency_key: str
    guardians: list[GuardianContact]


class SosRequest(BaseModel):
    elder_id: str
    idempotency_key: str
    guardians: list[GuardianContact]
    summary: str = "Emergency SOS pressed by elder. Call 112 if needed."


class AckRequest(BaseModel):
    guardian_user_id: str
    guardian_name: str
    guardians: list[GuardianContact]


class SttRequest(BaseModel):
    audio_base64: str
    mime_type: str = "audio/webm"
    locale: Locale = "hi"


class TtsRequest(BaseModel):
    text: str
    locale: Locale = "hi"


async def persist_live_alert(settings: Settings, alert: AlertRecord) -> str:
    if not settings.supabase_service_role_key or not settings.supabase_url.startswith("https://"):
        return "unconfigured"
    body = {
        "elder_id": alert.elder_id,
        "type": alert.type,
        "severity": alert.severity,
        "status": alert.status,
        "title": alert.title,
        "summary_hi": alert.summary,
        "summary_en": alert.summary,
        "payload": {"source": "sukriti_safety_agent", "state": alert.state},
        "idempotency_key": alert.idempotency_key,
    }
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.post(
                settings.supabase_url.rstrip("/") + "/rest/v1/alerts?on_conflict=idempotency_key",
                json=body,
                headers={
                    "apikey": settings.supabase_service_role_key,
                    "Authorization": f"Bearer {settings.supabase_service_role_key}",
                    "Content-Type": "application/json",
                    "Prefer": "resolution=ignore-duplicates,return=minimal",
                },
            )
            response.raise_for_status()
        return "saved"
    except (httpx.HTTPError, ValueError):
        return "failed"


async def dispatch_safety_alert(
    escalation: EscalationExecutor,
    settings: Settings,
    elder_id: str,
    severity: Severity,
    idempotency_key: str,
    summary: str,
    guardians: list[GuardianContact],
) -> None:
    try:
        alert = await escalation.trigger(
            elder_id=elder_id,
            alert_type="emergency" if severity == "S4" else "wellbeing_check",
            severity=severity,
            title="Emergency · Elder needs help" if severity == "S4" else "Health check needed",
            summary=summary,
            idempotency_key=idempotency_key,
            guardians=guardians,
        )
        await persist_live_alert(settings, alert)
    except Exception:
        return


def create_app(
    settings: Settings | None = None,
    clock: Clock | None = None,
    llm: LLMAdapter | None = None,
    push: PushAdapter | None = None,
    messaging: MessagingAdapter | None = None,
    stt_tts: SttTtsAdapter | None = None,
) -> FastAPI:
    cfg = settings or Settings()
    clk = clock or SystemClock()
    language_model = llm or build_llm_adapter(cfg)
    web_search = WebSearchTool(cfg.llm_api_key, cfg.llm_model) if cfg.llm_api_key else None
    orchestrator = Orchestrator(llm=language_model, clock=clk, web_search=web_search)
    voice = stt_tts or build_stt_tts_adapter(cfg)
    escalation = EscalationExecutor(
        push=push or build_push_adapter(cfg),
        messaging=messaging or build_messaging_adapter(cfg),
        clock=clk,
    )

    origins = [o.strip() for o in cfg.allowed_origins.split(",") if o.strip()]
    app = FastAPI(title="Smriti AI Agents Service", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            "Authorization",
            "X-Webhook-Signature",
            "x-memory-token",
            "x-memory-consent",
            "x-memory-recall",
            "x-memory-event",
        ],
    )

    def require_api_auth(authorization: str | None = Header(default=None)) -> None:
        if not cfg.agents_api_token:
            return
        expected = f"Bearer {cfg.agents_api_token}"
        if not authorization or not hmac.compare_digest(authorization, expected):
            raise HTTPException(status_code=401, detail="Unauthorized")

    @app.get("/health")
    async def health() -> dict[str, object]:
        return {
            "status": "ok",
            "service": "smriti-agents",
            "demo": cfg.demo,
            "timezone": cfg.app_timezone,
            "time_utc": clk.now_iso_utc(),
            "adapters": {
                "llm": cfg.adapter_llm,
                "vision": cfg.adapter_vision,
                "stt_tts": cfg.adapter_stt_tts,
                "messaging": cfg.adapter_messaging,
                "push": cfg.adapter_push,
                "web_search": "google-grounding" if web_search else "unconfigured",
            },
        }

    @app.post("/orchestrate", response_model=GraphState, dependencies=[Depends(require_api_auth)])
    async def orchestrate(
        req: OrchestrateRequest, request: Request, tasks: BackgroundTasks
    ) -> GraphState:
        token = request.headers.get("x-memory-token", "")
        version = request.headers.get("x-memory-consent", "")
        memory = None
        if (
            req.trigger == "elder_utterance"
            and len(token) == 64
            and version.isdecimal()
            and len(version) < 10
            and int(version) > 0
        ):
            memory = DeviceMemory(
                token=SecretStr(token),
                consent=int(version),
                recall=request.headers.get("x-memory-recall") == "yes",
            )
        state = await orchestrator.run(
            memory=memory,
            elder_id=req.elder_id,
            trigger=req.trigger,
            text=req.text,
            locale=req.locale,
            active_reminder=req.active_reminder,
            routine_now=req.routine_now,
            trace_id=req.trace_id,
        )
        safety_level = str(state.safety_verdict.severity)
        triage_cleared = state.routine_now.get("emergency_triage") == "cleared"
        if safety_level == "S4" or triage_cleared:
            severity: Severity = "S4" if safety_level == "S4" else "S2"
            category = state.safety_verdict.category
            bucket = int(clk.now().timestamp() // 300)
            key = f"safety:{state.elder_id}:{severity}:{category}:{bucket}"
            summary = (
                "Emergency red-flag symptoms reported; contact the elder immediately."
                if severity == "S4"
                else "The elder feels unwell and reported no red-flag symptoms in the safety check."
            )
            database = "pending" if cfg.supabase_service_role_key else "unconfigured"
            delivery = (
                "no_contacts" if not req.guardian_contacts
                else "simulated" if cfg.adapter_messaging == "mock"
                else "pending"
            )
            state.routine_now["emergency_alert"] = {
                "severity": severity,
                "database": database,
                "delivery": delivery,
                "contacts": len(req.guardian_contacts),
                "category": category,
            }
            tasks.add_task(
                dispatch_safety_alert, escalation, cfg, state.elder_id, severity,
                key, summary, req.guardian_contacts,
            )
        if memory and req.text.strip():
            memory_severity = str(state.safety_verdict.severity) if state.safety_verdict else ""
            tasks.add_task(
                memory.remember,
                language_model,
                req.text,
                state.reply_text or "",
                memory_severity,
                event_id(request.headers.get("x-memory-event")),
            )
        if req.include_tts and state.reply_text.strip() and isinstance(voice, LiveSttTtsAdapter):
            try:
                pace = req.routine_now.get("speech_pace", 1.04)
                audio_bytes = await voice.synthesize(
                    state.reply_text.strip(), req.locale,
                    pace if isinstance(pace, (int, float)) else 1.04,
                )
                if audio_bytes:
                    state.routine_now["tts"] = {
                        "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
                        "mime_type": "audio/mpeg",
                        "provider": "sarvam",
                    }
            except AdapterError:
                pass
        return state

    @app.post("/alerts", response_model=AlertRecord, dependencies=[Depends(require_api_auth)])
    async def create_alert(req: CreateAlertRequest) -> AlertRecord:
        return await escalation.trigger(
            elder_id=req.elder_id,
            alert_type=req.type,
            severity=req.severity,
            title=req.title,
            summary=req.summary,
            idempotency_key=req.idempotency_key,
            guardians=req.guardians,
        )

    @app.post("/sos", response_model=AlertRecord, dependencies=[Depends(require_api_auth)])
    async def sos(req: SosRequest) -> AlertRecord:
        return await escalation.trigger(
            elder_id=req.elder_id,
            alert_type="sos",
            severity="S4",
            title="EMERGENCY SOS",
            summary=req.summary,
            idempotency_key=req.idempotency_key,
            guardians=req.guardians,
        )

    @app.post(
        "/alerts/{alert_id}/ack",
        response_model=AlertRecord,
        dependencies=[Depends(require_api_auth)],
    )
    async def ack_alert(alert_id: str, req: AckRequest) -> AlertRecord:
        if escalation.get_alert(alert_id) is None:
            raise HTTPException(status_code=404, detail="Alert not found")
        return await escalation.ack(
            alert_id=alert_id,
            guardian_user_id=req.guardian_user_id,
            guardian_name=req.guardian_name,
            guardians=req.guardians,
        )

    @app.post(
        "/alerts/{alert_id}/elder-confirm",
        response_model=AlertRecord,
        dependencies=[Depends(require_api_auth)],
    )
    async def elder_confirm(alert_id: str) -> AlertRecord:
        if escalation.get_alert(alert_id) is None:
            raise HTTPException(status_code=404, detail="Alert not found")
        return await escalation.confirm_elder_ok(alert_id)

    @app.post("/stt", dependencies=[Depends(require_api_auth)])
    async def stt_endpoint(req: SttRequest) -> dict[str, str]:
        try:
            audio_bytes = base64.b64decode(req.audio_base64)
            if isinstance(voice, LiveSttTtsAdapter):
                transcript = await voice.transcribe(audio_bytes, req.locale, req.mime_type)
            else:
                transcript = await voice.transcribe(audio_bytes, req.locale)
            provider = "mock"
            if isinstance(voice, LiveSttTtsAdapter):
                provider = "sarvam" if cfg.sarvam_api_key else "gemini"
            return {"transcript": transcript, "provider": provider}
        except AdapterError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    @app.post("/tts", dependencies=[Depends(require_api_auth)])
    async def tts_endpoint(req: TtsRequest) -> dict[str, str]:
        try:
            audio_bytes = await voice.synthesize(req.text, req.locale)
            return {
                "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
                "mime_type": "audio/mpeg" if isinstance(voice, LiveSttTtsAdapter) else "audio/wav",
                "provider": "sarvam" if isinstance(voice, LiveSttTtsAdapter) else "mock",
            }
        except AdapterError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    @app.post("/webhooks/delivery")
    async def delivery_webhook(
        payload: DeliveryWebhookPayload,
        request: Request,
        x_webhook_signature: str | None = Header(default=None),
    ) -> dict[str, object]:
        if cfg.webhook_secret:
            raw = await request.body()
            expected = hmac.new(
                cfg.webhook_secret.encode("utf-8"), raw, hashlib.sha256
            ).hexdigest()
            if not x_webhook_signature or not hmac.compare_digest(x_webhook_signature, expected):
                raise HTTPException(status_code=401, detail="Invalid webhook signature")
        # SPEC R-7.5 / R-7.8: failed/undelivered triggers immediate fall-through to next channel
        failed = payload.status in ("failed", "undelivered")
        event = EventRecord(
            elder_id=payload.elder_id,
            type="delivery_status_updated",
            severity="S3" if failed else None,
            payload={
                "escalation_step_id": payload.escalation_step_id,
                "channel": payload.channel,
                "status": payload.status,
                "idempotency_key": payload.idempotency_key,
            },
            trace_id=payload.trace_id or f"wh-{payload.escalation_step_id}",
            ts=clk.now_iso_utc(),
        )
        return {
            "ok": True,
            "trigger_next_channel": failed,
            "step_status": payload.status,
            "event": event.model_dump(),
        }

    return app


app = create_app()
