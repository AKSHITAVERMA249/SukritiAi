"""FastAPI entrypoint for Smriti AI agents service."""

from __future__ import annotations

from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field

from smriti_agents.adapters.factory import build_llm_adapter
from smriti_agents.adapters.interfaces import LLMAdapter, MessageChannel
from smriti_agents.clock import Clock, SystemClock
from smriti_agents.config import Settings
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


def create_app(
    settings: Settings | None = None,
    clock: Clock | None = None,
    llm: LLMAdapter | None = None,
) -> FastAPI:
    cfg = settings or Settings()
    clk = clock or SystemClock()
    orchestrator = Orchestrator(llm=llm or build_llm_adapter(cfg), clock=clk)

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
