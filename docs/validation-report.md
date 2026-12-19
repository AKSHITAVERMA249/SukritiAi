# Validation Report & 3-Minute Demo Script (M15)

## Measured Offline Metrics (real runs in this repo)
| Metric | Result | Target (SPEC) | Source |
| :--- | :--- | :--- | :--- |
| Emergency classifier recall | **0.975** (78/80) | ≥ 0.95 (R-7.7) | `data/evals/emergency_hi_en.jsonl` (160 utterances) |
| Emergency classifier precision | **0.975** (78/80) | ≥ 0.80 (R-7.7) | `data/evals/emergency_hi_en.jsonl` |
| Emergency classifier F1 | **0.975** | — | `python -m smriti_agents.eval_safety` |
| Public tables with RLS + policy | **30 / 30** | 100% (R-12.2) | `pnpm db:check-rls` |
| Mock alert trigger latency (S4) | **< 0.1 s** | < 10 s p95 (§13) | `test_s4_immediate_fanout_and_latency_d2` |
| Seeded medicine verification tests | **8 / 8 pass** | D3, D7 | `verification.test.ts` |
| Face FAR / FRR | Pending real samples | ≤1% / ≤10% | Consented eval set required (R-6.23) |
| Real Android Doze/alarm matrix | Pending phone test | 2+ devices | `docs/android-setup.md` |

## 3-Minute Viva Demo Script (`D1 → D2 → D3`)
1. **D1 — Missed Dose (Care Engine, zero LLM):** Open `/demo`, click **+10 min** three times → show deterministic retry1 (+10m), retry2 (+20m), missed (+30m critical → **S2**). Open `/guardian/alerts` → click **Ack / I'm on it**.
2. **D2 — Emergency Interrupt (Safety Agent):** Show `/elder` persistent **Boliye** + **SOS** buttons (or click **Inject D2 Emergency** in `/demo`). Contrast rule-based Safety override (`seene mein dard ho raha hai` → **S4**, skips confirmation, fans out to all guardians + 112 prompt).
3. **D3 — Wrong Pill (Verification Decision):** Explain explicit OK tap → camera visibility guard → on-device face redaction gate → mismatch detection (`wrong_medicine_detected` → **S3**, nothing marked taken, stock untouched). Finish with `/guardian` **Log Purchase (+30)** (D4) and **Ask** event-cited reply (D5).
