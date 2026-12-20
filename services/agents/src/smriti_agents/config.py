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
    allowed_origins: str = (
        "http://localhost:5173,http://localhost:5174,"
        "https://sukritiai.vercel.app,https://localhost,capacitor://localhost"
    )
    agents_api_token: str = ""
    webhook_secret: str = ""

    # Provider secrets & endpoints (env only, used when adapter=live)
    # Gemini OpenAI-compatible endpoint works with zero extra SDKs
    llm_api_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    llm_api_key: str = ""
    llm_model: str = "gemini-2.5-flash"
    vision_api_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    vision_api_key: str = ""
    sarvam_api_url: str = "https://api.sarvam.ai"
    sarvam_api_key: str = ""
    whatsapp_api_url: str = "https://graph.facebook.com/v21.0"
    whatsapp_phone_number_id: str = ""
    whatsapp_api_token: str = ""
    sms_api_url: str = ""
    sms_api_key: str = ""
    voice_call_api_url: str = ""
    voice_call_api_key: str = ""
    fcm_api_url: str = "https://fcm.googleapis.com/fcm/send"
    fcm_server_key: str = ""
