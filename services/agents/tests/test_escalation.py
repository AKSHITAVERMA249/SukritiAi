"""M7 tests: S1-S4 escalation, ack, fall-through, restart, idempotency, latency, D1/D2."""

from __future__ import annotations

import asyncio
import time

from fastapi.testclient import TestClient

from smriti_agents.adapters.interfaces import PushPayload
from smriti_agents.adapters.mocks import MockMessagingAdapter, MockPushAdapter
from smriti_agents.clock import FakeClock
from smriti_agents.escalation import EscalationConfig, EscalationExecutor, GuardianContact
from smriti_agents.main import create_app

GUARDIANS = [
    GuardianContact(user_id="g1", name="Akshita", phone="+919800000001", escalation_order=1),
    GuardianContact(user_id="g2", name="Prince", phone="+919800000002", escalation_order=2),
]


def test_s1_timeline_only_and_s2_missed_dose_d1() -> None:
    async def run() -> None:
        clk = FakeClock()
        push, msg = MockPushAdapter(), MockMessagingAdapter()
        ex = EscalationExecutor(push, msg, clk)

        s1 = await ex.trigger("e1", "missed_routine", "S1", "Vit D", "info", "k-s1", GUARDIANS)
        assert s1.state == "closed"
        assert s1.steps == []

        s2 = await ex.trigger("e1", "missed_critical", "S2", "BP Med", "Missed", "k-d1", GUARDIANS)
        assert s2.state == "notify_g1"
        assert len(s2.steps) == 1

        # Duplicate trigger is idempotent
        dup = await ex.trigger("e1", "missed_critical", "S2", "BP Med", "Missed", "k-d1", GUARDIANS)
        assert dup.id == s2.id
        assert len(dup.steps) == 1

        # Ack stops escalation and notifies other guardian
        acked = await ex.ack(s2.id, "g1", "Akshita", GUARDIANS)
        assert acked.status == "acked"
        assert any(p.target_user_id == "g2" and "Akshita is handling" in p.body for p in push.sent)

    asyncio.run(run())


def test_s3_confirm_downgrade_and_full_escalation() -> None:
    async def run() -> None:
        clk = FakeClock()
        push, msg = MockPushAdapter(), MockMessagingAdapter()
        ex = EscalationExecutor(push, msg, clk)
        cfg = EscalationConfig(confirm_window_seconds=45, t1_s3_seconds=180, t2_s3_seconds=180)

        a1 = await ex.trigger(
            "e1", "mismatch", "S3", "Wrong pill", "Check", "k-s3-ok", GUARDIANS, cfg
        )
        assert a1.state == "confirming_with_elder"
        down = await ex.confirm_elder_ok(a1.id)
        assert down.severity == "S2"
        assert down.status == "downgraded"

        a2 = await ex.trigger(
            "e1", "symptom", "S3", "Chakkar", "Dizzy", "k-s3-full", GUARDIANS, cfg
        )
        clk.advance_seconds(46)
        await ex.tick(a2.id, GUARDIANS, cfg)
        assert a2.state == "wait_ack_t1"

        # Simulate process restart mid-escalation (export -> fresh instance -> load)
        snap = ex.export_state()
        ex2 = EscalationExecutor(push, msg, clk)
        ex2.load_state(snap)

        clk.advance_seconds(181)
        a2_after = await ex2.tick(a2.id, GUARDIANS, cfg)
        assert a2_after.state == "wait_ack_t2"

        clk.advance_seconds(181)
        a2_final = await ex2.tick(a2.id, GUARDIANS, cfg)
        assert a2_final.state == "emergency_prompt"
        assert a2_final.emergency_112_prompt is True

    asyncio.run(run())


def test_s4_immediate_fanout_and_latency_d2() -> None:
    t0 = time.monotonic()
    client = TestClient(create_app(clock=FakeClock()))
    res = client.post(
        "/sos",
        json={
            "elder_id": "e1",
            "idempotency_key": "sos-d2",
            "guardians": [g.model_dump() for g in GUARDIANS],
        },
    )
    elapsed_s = time.monotonic() - t0
    assert res.status_code == 200
    assert elapsed_s < 10.0
    body = res.json()
    assert body["state"] == "emergency_prompt"
    assert body["emergency_112_prompt"] is True
    targets = {s["target_user_id"] for s in body["steps"]}
    assert targets == {"g1", "g2"}

    ack = client.post(
        f"/alerts/{body['id']}/ack",
        json={
            "guardian_user_id": "g1",
            "guardian_name": "Akshita",
            "guardians": [g.model_dump() for g in GUARDIANS],
        },
    )
    assert ack.status_code == 200
    assert ack.json()["status"] == "acked"


def test_channel_failure_falls_through_to_whatsapp() -> None:
    class FailingPush:
        async def send(self, payload: PushPayload) -> dict[str, str]:
            return {"push_id": "fail", "status": "failed"}

    async def run() -> None:
        clk = FakeClock()
        msg = MockMessagingAdapter()
        ex = EscalationExecutor(FailingPush(), msg, clk)
        alert = await ex.trigger("e1", "missed", "S2", "BP", "Missed", "k-fail", GUARDIANS)
        channels = [s.channel for s in alert.steps]
        assert channels == ["push", "whatsapp"]

        clk.advance_seconds(1801)
        after_s2 = await ex.tick(alert.id, GUARDIANS)
        assert after_s2.state == "closed"
        assert after_s2.closed_reason == "s2_escalated_to_secondary"
        assert after_s2.emergency_112_prompt is False

    asyncio.run(run())
