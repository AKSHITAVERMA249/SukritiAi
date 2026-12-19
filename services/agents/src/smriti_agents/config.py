"""Typed runtime configuration (no hardcoded secrets)."""

from __future__ import annotations

from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

AdapterMode = Literal["mock", "live"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    demo: bool = True
    app_timezone: str = "Asia/Kolkata"
    agents_host: str = "0.0.0.0"
    agents_port: int = 8000

    adapter_llm: AdapterMode = "mock"
    adapter_vision: AdapterMode = "mock"
    adapter_stt_tts: AdapterMode = "mock"
    adapter_messaging: AdapterMode = "mock"
    adapter_push: AdapterMode = "mock"

    supabase_url: str = "http://127.0.0.1:54321"
    supabase_service_role_key: str = ""
