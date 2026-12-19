"""FastAPI entrypoint for Smriti AI agents service."""

from __future__ import annotations

from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from smriti_agents.adapters.factory import (
    build_llm_adapter,
    build_messaging_adapter,
    build_push_adapter,
)
from smriti_agents.adapters.interfaces import (
    LLMAdapter,
    MessageChannel,
    MessagingAdapter,
    PushAdapter,
)
from smriti_agents.clock import Clock, SystemClock
from smriti_agents.config import Settings
from smriti_agents.escalation import (
    AlertRecord,
    EscalationExecutor,
    GuardianContact,
    Severity,
)
from smriti_agents.orchestrator import Orchestrator
from smriti_agents.state import EventRecord, GraphState, Locale, TriggerType


class OrchestrateRequest(BaseModel):
    elder_id: str
    trigger: TriggerType
    text: str = ""
    locale: Locale = "hi"
    active_reminder: dict[str, object] | None = None
    routine_now: dict[str, object] = Field(default_factory=dict)
    trace_id: str | None = None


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


def create_app(
    settings: Settings | None = None,
    clock: Clock | None = None,
    llm: LLMAdapter | None = None,
    push: PushAdapter | None = None,
    messaging: MessagingAdapter | None = None,
) -> FastAPI:
    cfg = settings or Settings()
    clk = clock or SystemClock()
    orchestrator = Orchestrator(llm=llm or build_llm_adapter(cfg), clock=clk)
    escalation = EscalationExecutor(
        push=push or build_push_adapter(cfg),
        messaging=messaging or build_messaging_adapter(cfg),
        clock=clk,
    )

    app = FastAPI(title="Smriti AI Agents Service", version="0.1.0")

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
            },
        }

    @app.post("/orchestrate", response_model=GraphState)
    async def orchestrate(req: OrchestrateRequest) -> GraphState:
        return await orchestrator.run(
            elder_id=req.elder_id,
            trigger=req.trigger,
            text=req.text,
            locale=req.locale,
            active_reminder=req.active_reminder,
            routine_now=req.routine_now,
            trace_id=req.trace_id,
        )

    @app.post("/alerts", response_model=AlertRecord)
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

    @app.post("/sos", response_model=AlertRecord)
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

    @app.post("/alerts/{alert_id}/ack", response_model=AlertRecord)
    async def ack_alert(alert_id: str, req: AckRequest) -> AlertRecord:
        if escalation.get_alert(alert_id) is None:
            raise HTTPException(status_code=404, detail="Alert not found")
        return await escalation.ack(
            alert_id=alert_id,
            guardian_user_id=req.guardian_user_id,
            guardian_name=req.guardian_name,
            guardians=req.guardians,
        )

    @app.post("/alerts/{alert_id}/elder-confirm", response_model=AlertRecord)
    async def elder_confirm(alert_id: str) -> AlertRecord:
        if escalation.get_alert(alert_id) is None:
            raise HTTPException(status_code=404, detail="Alert not found")
        return await escalation.confirm_elder_ok(alert_id)

    @app.post("/webhooks/delivery")
    async def delivery_webhook(payload: DeliveryWebhookPayload) -> dict[str, object]:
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
