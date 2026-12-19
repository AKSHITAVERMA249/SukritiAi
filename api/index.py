"""Vercel Python Serverless entrypoint exporting the Smriti AI FastAPI app under /api."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi import FastAPI

ROOT = Path(__file__).resolve().parents[1]
AGENTS_SRC = ROOT / "services" / "agents" / "src"
if str(AGENTS_SRC) not in sys.path:
    sys.path.insert(0, str(AGENTS_SRC))

from smriti_agents.main import app as agents_app  # noqa: E402

app = FastAPI(title="Smriti AI API")
app.mount("/api", agents_app)
