# PLAN.md — Milestone M1: Monorepo Scaffold + CI

## Files to create
1. Root: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.env.example`, `.gitignore`, `.github/workflows/ci.yml`, `README.md`
2. `packages/shared`: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/index.ts`, `src/clock.ts`, `src/config.ts`, `src/types.ts`, `src/adapters/{interfaces,mocks}.ts`, `src/__tests__/{clock,adapters}.test.ts`
3. `apps/web`: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `src/routes/{ElderShell,GuardianShell}.tsx`, `public/manifest.webmanifest`, `src/__tests__/App.test.tsx`
4. `apps/extension`: `package.json`, `tsconfig.json`, `manifest.json`, `src/background.ts`
5. `services/agents`: `pyproject.toml`, `Dockerfile`, `src/smriti_agents/{__init__,main,config,clock}.py`, `src/smriti_agents/adapters/{__init__,interfaces,mocks}.py`, `prompts/.gitkeep`, `tests/test_health_and_adapters.py`
6. `supabase`: `config.toml`, `migrations/.gitkeep`, `functions/.gitkeep`, `tests/.gitkeep`
7. `data/evals/.gitkeep`

## Order of work
1. Write root configs, `.env.example`, `.gitignore`, CI workflow.
2. Build `packages/shared` (Clock, types, typed config, adapter interfaces & mocks + tests).
3. Build `apps/web` (Vite + React + TS + Tailwind + PWA shell with `/elder` and `/guardian` routes).
4. Build `apps/extension` (Chrome MV3 skeleton).
5. Build `services/agents` (FastAPI `/health`, Clock, typed config, adapter interfaces & mocks, Dockerfile, pytest/ruff/mypy).
6. Run `pnpm i`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and agents `pytest`, `ruff check .`, `mypy .`.

## Risks & safest defaults
- No Supabase CLI locally → keep `supabase/config.toml` and CI job ready; skip live `supabase db reset` locally and note it clearly.
- Network/sandbox restrictions during `pnpm i` / `uv` → run sandboxed first; only bypass if registry access is required.
- Strict TypeScript & mypy settings → keep interfaces small, explicit, and free of `any`.
