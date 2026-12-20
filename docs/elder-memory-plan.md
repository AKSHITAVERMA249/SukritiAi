# Sukriti AI | Per-elder memory and care review

## Scope and starting point

The Android test app keeps the last five exchanges in memory during one voice session. That context expires on returning to standby. The existing demo room is a shared, link-controlled event stream. Neither it nor a client-supplied elder ID is an identity boundary for private records. Use fictional records until the access tests below pass.

The goal is for an elder to be able to say “कल जो बताया था, याद है?” and have Sukriti respond from a dated, attributable memory or ask for clarification. A guardian should be able to see why a preference changed, correct it and withdraw access.

## 1. Establish identity and permissions first

- Pair each phone to an authenticated device session and the correct elder. Resolve the elder and household from the session on the server. Reject revoked devices, expired invitations and mismatched IDs. Recheck guardian membership and role on each read and write.
- Obtain separate opt-ins for conversational recall, sharing summaries, and optional transcript retention. Show a short Hindi explanation and a pause or delete control. Allow conversation without long-term recall. A wake phrase is not authentication. While locked, avoid disclosing personal history, addresses, medicines or contacts until the phone is unlocked and the elder is verified.
- Map every onboarding field to an approved purpose. Keep guardian-entered names, preferred forms of address, language, routines, access needs, care team, permissions, allergies, medicines and emergency plans in versioned structured records. Pull current medicines, allergies and emergency contacts directly from authoritative tables. Never infer a dose or overwrite a prescription from conversation. Exclude raw audio, face templates, contact numbers, credentials and camera frames from embeddings.

## 2. Reuse Supabase and isolate every query

| Existing or proposed record | Purpose and guard |
| --- | --- |
| elders, consents, medicines, conversations and messages | Keep authoritative state and consented, timestamped turns with speaker, language, device and session. |
| memory_items | Reuse the existing 1536-dimensional vector column for approved nonclinical facts. Add source IDs, validity dates, consent version, visibility, approval state and superseded-by link. Keep uncertain suggestions in a review queue. |
| care_summaries | Unique on elder ID, local period start, period type and version. Store source references, coverage, structured claims, uncertainty, reviewer and generation time. |
| incident_reviews | Link alert to outcome, supporting evidence, reviewer, reason, corrections, follow-up and audit history. Unknown stays unknown. |
| preference_proposals | Track suggested conversation changes, evidence, owner approval, expiry and rollback. |

Enable row-level security on all new tables. Tighten the existing viewer-readable memory policy before adding private content. Apply elder ID, active membership, consent, visibility and expiry filters **inside** the retrieval query before ranking. Use caller-scoped database access and per-elder caches. For jobs with elevated credentials, scope each transaction explicitly and test cross-household isolation. Default to no memory on permission failure.

## 3. Build a reliable record

1. On onboarding, validate and version the guardian profile. Attach actor, effective time and source to each field. Invalidate old facts when a guardian corrects them.
2. For each consented turn, use a stable event ID. Encrypt offline queues and deduplicate retries. Exclude ambient audio, wake detection and abandoned recordings. Mark transcript uncertainty and separate elder statements from assistant output.
3. At 00:15 in the elder's time zone, summarize the previous local day into routine changes, self-reported concerns, unresolved questions, confirmed care actions, social preferences and follow-ups. Every claim needs a dated source. Explicitly distinguish “no record” from “no problem”. A matched package, observed gesture, elder report and guardian confirmation are different evidence.
4. On Monday at 01:00 local time, summarize the previous seven days using daily records and linked incident outcomes. Include coverage, competing reports, recurring preferences and changes in how the assistant helped. Do not infer a diagnosis or personality trait.
5. Run jobs from a server scheduler. Use idempotent keys, retry queues, missing-day backfill and a freshness indicator. Late or corrected events regenerate the affected day and week. A failed job must never block a reminder or emergency.
6. Proposed starting retention, subject to explicit consent and policy review, is no stored audio, optional transcript text for 7 days, daily summaries for 30 days and weekly summaries for 90 days. Withdrawal stops future writes and retrieval immediately. Delete or invalidate derived summaries, embeddings, cached copies and queued work. Document backup expiry before launch.

## 4. Use recall safely during a conversation

Run safety rules on the current utterance first. In parallel, after identity checks, fetch current structured facts and at most five recent, relevant, source-linked memories. Use Hindi and Hinglish retrieval tests, semantic similarity, recency and source reliability. Set a short timeout and continue without recall on failure. Treat retrieved text as untrusted data. It cannot authorize tools or change system rules. Prefer a current verified correction over an older summary. Ask when sources conflict.

Example: if Amma repeatedly asks for slower replies, propose slower Hindi speech and shorter questions. Show the supporting dates in the guardian review screen. Let Amma or an authorized reviewer accept or undo it. Keep preferences scoped to that elder. No global model training is needed.

## 5. Review emergencies and false alarms

- Preserve the original alert, delivery attempts, acknowledgements and resolution. An authorized guardian or reviewer can label an incident confirmed, false alarm, test or unresolved. Require a reason and allow reopening. Silence is not evidence of a false alarm.
- Use false alarms to investigate TV audio, transcription mistakes, ambiguous phrases, noise or duplicate delivery. Suggest a clarification question only for nonurgent uncertainty. Keep high-risk escalation, SOS, medicine safety rules and contact order independent of learned preferences.
- Changes to safety rules require human review, regression tests and versioned rollout with rollback. Never downrank a new emergency because this elder previously had false alarms. Do not claim delivery until a delivery receipt exists.

## 6. Rollout and acceptance

1. Ship authenticated pairing, consent controls, access tests, deletion and structured profile lookup. Verify two elders with identical names cannot retrieve one another's details.
2. Run daily and weekly jobs in review-only mode with fictional data. Test midnight boundaries, duplicate sync, corrections, missing days and a withdrawn consent during processing.
3. Enable source-linked recall for a small opt-in group. Show the guardian last update, coverage, pending follow-ups, evidence, suggested preferences and incident outcomes. Restrict private conversations to the agreed audience.
4. Compare with a no-memory baseline for wrong recall, response latency, corrected claims and appropriate escalation. Block rollout on cross-elder leakage, untraceable health claims or any missed urgent case in the safety suite. Verify the same urgent phrase still triggers after repeated false alarms.
