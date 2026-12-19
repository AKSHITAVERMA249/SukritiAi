# Open Questions & Recommended Defaults

Logged during M0 per `AGENTS.md` Rule 3. Decisions implemented as defaults are also tracked in `docs/decisions.md`.

1. **Product Name:** `SPEC.md` titles the product *Smriti AI* and `AGENTS.md` titles it *Smriti AI (SUKRIti AI)*.
   - *Recommended default:* Use **Smriti AI** in code/packages (`@smriti/*`) and display **"Smriti AI (SUKRIti)"** in README/docs so both names stay clear for course evaluation.
2. **Python Version:** `AGENTS.md` specifies Python 3.11; this workstation has Python 3.12 and 3.15 installed (and `uv`).
   - *Recommended default:* Target `requires-python = ">=3.11"` in `pyproject.toml` and use Python 3.12 in the local `.venv` and Dockerfile (`python:3.12-slim`).
3. **Local Supabase CLI:** `supabase` CLI is not currently installed on this machine.
   - *Recommended default:* Keep authoritative SQL migrations, `config.toml`, and pgTAP tests in `supabase/`. Run TypeScript/Python tests locally now and enable `supabase test db` in GitHub Actions (and locally once Supabase CLI + Docker are installed).
4. **Device Session Storage for Elder App (R-2.2):** QR/link pairing creates a login-less session.
   - *Recommended default:* Store a short-lived signed device token exchanged via Edge Function into an anonymous/scoped Supabase session tied to `device_sessions` table, revocable by `owner`.
5. **STT/TTS & Messaging Providers (M6A):** SPEC keeps providers swappable behind interfaces.
   - *Recommended default:* Use mock adapters in M1–M6 and demo mode (`DEMO=1`). Wire Sarvam AI (Hindi/Hinglish STT/TTS), Meta WhatsApp Cloud API / Twilio, and Web Push (VAPID) behind env-selected adapters in M6A.
6. **Face Verification Embedding Encryption (R-6.18):** Stored encrypted in `face_enrollments`.
   - *Recommended default:* Rely on Postgres/Supabase encryption-at-rest plus optional app-level AES-GCM envelope encryption using a server-side key (`FACE_ENCRYPTION_KEY`) in `services/agents`.
