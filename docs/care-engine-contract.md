# Care Engine Contract (TS ↔ Python Parity)

Authoritative implementation: [`packages/shared/src/careEngine.ts`](../packages/shared/src/careEngine.ts) and [`packages/shared/src/offlineSync.ts`](../packages/shared/src/offlineSync.ts).

## Constants (SPEC §6.2)
- Timezone: fixed `Asia/Kolkata` (`UTC+05:30`, DST-free).
- `RETRY1_MINUTES = 10`
- `RETRY2_MINUTES = 20`
- `CRITICAL_GRACE_MINUTES = 30` (missed → `S2`)
- `ROUTINE_GRACE_MINUTES = 60` (missed → `S1`)
- `MAX_SNOOZE_MINUTES = 20`

## Idempotency Keys
- Reminder instance: `<elder_id>:<schedule_id>:<YYYY-MM-DD_IST>:<HH:MM_IST>`
- Reminder transition: `<reminder_idempotency_key>:<next_state>`
- Inactivity alert: `<elder_id>:inactivity:<YYYY-MM-DD_IST>:<HH>`
- Daily restock check: `<elder_id>:restock:<YYYY-MM-DD_IST>` (09:00 IST)
- Daily clip purge check: `<elder_id>:purge:<YYYY-MM-DD_IST>` (03:15 IST)

## Safety Rules
1. `ACKNOWLEDGE` ("ठीक है / OK") stops current sound **only**. It MUST NOT mark the medicine taken or decrement stock.
2. Only `verified`, `self_reported`, or `guardian_confirmed` count as taken and decrement stock (at most once per reminder).
3. Non-critical reminders inside quiet hours are deferred (`defer_quiet_hours`). Critical medicines fire with `critical_gentle_wake`.
