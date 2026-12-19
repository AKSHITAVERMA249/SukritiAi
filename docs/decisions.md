# Decisions Log

| Date | Decision | Why |
| :--- | :--- | :--- |
| 2026-12-19 | Use `@smriti/shared` and `smriti-ai` as workspace/package identifiers while referencing SUKRIti AI in documentation | Consistent with `SPEC.md` and `AGENTS.md` while keeping the course title clear. |
| 2026-12-19 | Use `requires-python = ">=3.11"` and run local agents tests with Python 3.12 via `uv` | Python 3.11 is not installed locally; 3.12 is available and compatible with LangGraph/FastAPI/Pydantic v2. |
| 2026-12-19 | Keep all external services behind TypeScript (`packages/shared/src/adapters`) and Python (`services/agents/src/smriti_agents/adapters`) interfaces with deterministic mock adapters | Follows `AGENTS.md` Rule 9 so tests and `DEMO=1` run completely offline without secrets. |
| 2026-12-19 | Use React 19/18-compatible Vite + TypeScript + Tailwind CSS v3/v4 in `apps/web` with `vitest` and `react-router-dom` | Clean, minimal PWA setup matching `AGENTS.md` stack. |
| 2026-12-19 | Implement M6 supervisor graph with pure `asyncio` + Pydantic v2 state/nodes (LangGraph-compatible contract) | Keeps M6 fully offline, deterministic, and strictly typed without pulling heavy remote deps during offline verification; can wrap directly in `langgraph.graph.StateGraph` when live LLM adapters land in M6A. |
