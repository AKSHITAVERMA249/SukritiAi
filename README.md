# Smriti AI (SUKRIti AI)

> "Dost jo health ka dhyaan rakhe aur emergency mein family ko bata de."

Voice-first, multi-agent elderly-care platform for Indian households. Combines a deterministic Care Engine (medicine/routine reminders, retries, escalation, restock math) with a LangGraph multi-agent layer (Saathi, Health, Verification, Restock, Activity, Safety, Guardian).

**Disclaimer:** Assistive tool, not a medical device. Emergency mein 112.

## Repository Layout

```text
apps/web          # React + Vite + TypeScript + Tailwind PWA (/elder & /guardian)
apps/extension    # Optional Chrome MV3 desktop extension skeleton
services/agents   # Python FastAPI + LangGraph service
packages/shared   # Shared TypeScript types, injectable Clock, typed config, mock adapters
supabase/         # Config, migrations, Edge Functions, pgTAP tests
data/evals/       # Evaluation datasets (emergency, face, saathi, search signals)
docs/             # architecture.md, milestones.md, decisions.md, open-questions.md
```

## Quick Start

```bash
cp .env.example .env
pnpm i
pnpm dev            # Starts apps/web at http://localhost:5173
pnpm test           # Runs Vitest suites across workspace
pnpm typecheck      # Runs tsc across workspace
pnpm lint           # Runs lint checks
pnpm build          # Builds packages and apps

# Agents service (Python)
cd services/agents
uv sync --dev
uv run pytest
uv run ruff check .
uv run mypy .
uv run uvicorn smriti_agents.main:app --reload
```

See [docs/architecture.md](docs/architecture.md) and [docs/milestones.md](docs/milestones.md) for system design and roadmap.
