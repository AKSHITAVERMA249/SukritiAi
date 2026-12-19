"""FastAPI entrypoint for Smriti AI agents service."""

from __future__ import annotations

from fastapi import FastAPI

from smriti_agents.clock import Clock, SystemClock
from smriti_agents.config import Settings


def create_app(settings: Settings | None = None, clock: Clock | None = None) -> FastAPI:
    cfg = settings or Settings()
    clk = clock or SystemClock()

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

    return app


app = create_app()
