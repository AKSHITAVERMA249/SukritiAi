"""Alerting & durable escalation state machine (SPEC §7)."""

from __future__ import annotations

from datetime import timedelta
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field

from smriti_agents.adapters.interfaces import (
    MessageChannel,
    MessagingAdapter,
    OutboundMessage,
    PushAdapter,
    PushPayload,
)
from smriti_agents.clock import Clock, SystemClock

Severity = Literal["S1", "S2", "S3", "S4"]
EscalationState = Literal[
    "detected",
    "confirming_with_elder",
    "notify_g1",
    "wait_ack_t1",
    "notify_g2",
    "wait_ack_t2",
    "notify_all",
    "emergency_prompt",
    "closed",
]


class GuardianContact(BaseModel):
    user_id: str
    name: str
    phone: str
    escalation_order: int = 1


class EscalationConfig(BaseModel):
    t1_s3_seconds: int = 180
    t2_s3_seconds: int = 180
    s2_retry_seconds: int = 1800
    s2_secondary_seconds: int = 3600
    confirm_window_seconds: int = 45


class EscalationStep(BaseModel):
    step_name: str
    channel: str
    target_user_id: str
    status: Literal["sent", "delivered", "failed"]
    idempotency_key: str
    ts: str


class AlertRecord(BaseModel):
    id: str
    elder_id: str
    type: str
    severity: Severity
    status: Literal["open", "acked", "resolved", "downgraded"] = "open"
    title: str
    summary: str = ""
    idempotency_key: str
    state: EscalationState = "detected"
    next_action_at: str | None = None
    acked_by: str | None = None
    acked_at: str | None = None
    closed_reason: str | None = None
    emergency_112_prompt: bool = False
    steps: list[EscalationStep] = Field(default_factory=list)
    created_at: str


def _parse_iso(ts: str) -> float:
    from datetime import datetime

    return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()


def next_escalation_state(alert: AlertRecord) -> EscalationState:
    """Pure state transition table per SPEC §7.2."""
    if alert.status in ("acked", "resolved") or alert.state == "closed":
        return "closed"
    if alert.severity == "S1":
        return "closed"
    if alert.severity == "S4":
        if alert.state == "detected":
            return "notify_all"
        return "emergency_prompt"
    if alert.severity == "S2":
        if alert.state == "detected":
            return "notify_g1"
        if alert.state in ("notify_g1", "wait_ack_t1"):
            return "notify_g2"
        return "closed"
    # S3: confirm with elder (<=45s) -> g1 -> T1 -> g2 -> T2 -> all -> emergency_prompt
    transitions: dict[EscalationState, EscalationState] = {
        "detected": "confirming_with_elder",
        "confirming_with_elder": "notify_g1",
        "notify_g1": "wait_ack_t1",
        "wait_ack_t1": "notify_g2",
        "notify_g2": "wait_ack_t2",
        "wait_ack_t2": "notify_all",
        "notify_all": "emergency_prompt",
        "emergency_prompt": "closed",
        "closed": "closed",
    }
    return transitions[alert.state]


class EscalationExecutor:
    """Durable, idempotent escalation executor (DB-serializable state via export/load)."""

    def __init__(
        self,
        push: PushAdapter,
        messaging: MessagingAdapter,
        clock: Clock | None = None,
    ) -> None:
        self._push = push
        self._messaging = messaging
        self._clock = clock or SystemClock()
        # shortcut: in-memory state resets on serverless cold start; persist to Postgres before prod
        self._alerts: dict[str, AlertRecord] = {}
        self._by_key: dict[str, str] = {}
        self._seen_steps: set[str] = set()

    def export_state(self) -> dict[str, object]:
        return {
            "alerts": {k: v.model_dump() for k, v in self._alerts.items()},
            "by_key": dict(self._by_key),
            "seen_steps": sorted(self._seen_steps),
        }

    def load_state(self, snapshot: dict[str, object]) -> None:
        raw_alerts = snapshot.get("alerts", {})
        if isinstance(raw_alerts, dict):
            self._alerts = {k: AlertRecord.model_validate(v) for k, v in raw_alerts.items()}
        raw_keys = snapshot.get("by_key", {})
        if isinstance(raw_keys, dict):
            self._by_key = {str(k): str(v) for k, v in raw_keys.items()}
        raw_steps = snapshot.get("seen_steps", [])
        if isinstance(raw_steps, list):
            self._seen_steps = {str(x) for x in raw_steps}

    def get_alert(self, alert_id: str) -> AlertRecord | None:
        return self._alerts.get(alert_id)

    async def _notify_guardian(
        self,
        alert: AlertRecord,
        guardian: GuardianContact,
        step_name: str,
        channels: list[MessageChannel | Literal["push"]],
        body: str,
    ) -> None:
        ts = self._clock.now_iso_utc()
        for ch in channels:
            idem = f"{alert.idempotency_key}:{step_name}:{guardian.user_id}:{ch}"
            if idem in self._seen_steps:
                return
            try:
                if ch == "push":
                    res = await self._push.send(
                        PushPayload(
                            target_user_id=guardian.user_id,
                            title=alert.title,
                            body=body,
                            severity=alert.severity,
                            idempotency_key=idem,
                        )
                    )
                    status: Literal["sent", "delivered", "failed"] = (
                        "sent" if res.get("status") == "sent" else "failed"
                    )
                else:
                    receipt = await self._messaging.send(
                        OutboundMessage(
                            channel=ch,
                            to=guardian.phone,
                            template_id=f"alert_{alert.severity.lower()}",
                            body=body,
                            severity=alert.severity,
                            idempotency_key=idem,
                        )
                    )
                    status = receipt.status
            except Exception:
                status = "failed"

            self._seen_steps.add(idem)
            alert.steps.append(
                EscalationStep(
                    step_name=step_name,
                    channel=ch,
                    target_user_id=guardian.user_id,
                    status=status,
                    idempotency_key=idem,
                    ts=ts,
                )
            )
            # Fall through immediately only on failure (SPEC R-7.5)
            if status != "failed":
                if alert.severity != "S4":
                    break

    async def trigger(
        self,
        elder_id: str,
        alert_type: str,
        severity: Severity,
        title: str,
        summary: str,
        idempotency_key: str,
        guardians: list[GuardianContact],
        config: EscalationConfig | None = None,
    ) -> AlertRecord:
        existing_id = self._by_key.get(idempotency_key)
        if existing_id is not None:
            return self._alerts[existing_id]

        cfg = config or EscalationConfig()
        alert_id = f"alert-{uuid4().hex[:12]}"
        now = self._clock.now()
        alert = AlertRecord(
            id=alert_id,
            elder_id=elder_id,
            type=alert_type,
            severity=severity,
            title=title,
            summary=summary,
            idempotency_key=idempotency_key,
            state="detected",
            created_at=self._clock.now_iso_utc(),
        )
        self._alerts[alert_id] = alert
        self._by_key[idempotency_key] = alert_id

        ordered = sorted(guardians, key=lambda g: g.escalation_order)
        if severity == "S1":
            alert.state = "closed"
            alert.closed_reason = "timeline_only"
            return alert

        if severity == "S4":
            alert.state = "notify_all"
            alert.emergency_112_prompt = True
            for g in ordered:
                await self._notify_guardian(
                    alert, g, "notify_all", ["whatsapp", "call"], summary
                )
            alert.state = "emergency_prompt"
            return alert

        if severity == "S3":
            alert.state = "confirming_with_elder"
            due = now + timedelta(seconds=cfg.confirm_window_seconds)
            alert.next_action_at = due.isoformat().replace("+00:00", "Z")
            return alert

        # S2: push primary guardian now; secondary after s2_secondary_seconds
        alert.state = "notify_g1"
        if ordered:
            await self._notify_guardian(
                alert, ordered[0], "notify_g1", ["push", "whatsapp"], summary
            )
        alert.next_action_at = (
            (now + timedelta(seconds=cfg.s2_retry_seconds)).isoformat().replace("+00:00", "Z")
        )
        return alert

    async def tick(
        self,
        alert_id: str,
        guardians: list[GuardianContact],
        config: EscalationConfig | None = None,
    ) -> AlertRecord:
        alert = self._alerts[alert_id]
        if alert.status in ("acked", "resolved") or alert.state == "closed":
            return alert
        if alert.next_action_at is None:
            return alert
        if self._clock.now().timestamp() < _parse_iso(alert.next_action_at):
            return alert

        cfg = config or EscalationConfig()
        ordered = sorted(guardians, key=lambda g: g.escalation_order)
        nxt = next_escalation_state(alert)
        now = self._clock.now()
        alert.state = nxt

        if nxt == "notify_g1" and ordered:
            await self._notify_guardian(
                alert, ordered[0], "notify_g1", ["whatsapp", "call"], alert.summary
            )
            alert.state = "wait_ack_t1"
            alert.next_action_at = (
                (now + timedelta(seconds=cfg.t1_s3_seconds)).isoformat().replace("+00:00", "Z")
            )
        elif nxt in ("notify_g2", "wait_ack_t1") and len(ordered) >= 2:
            alert.state = "notify_g2"
            await self._notify_guardian(
                alert, ordered[1], "notify_g2", ["whatsapp", "call"], alert.summary
            )
            if alert.severity == "S2":
                # SPEC §7.1: S2 stops at secondary guardian (does not fan out to all/112)
                alert.state = "closed"
                alert.closed_reason = "s2_escalated_to_secondary"
                alert.next_action_at = None
            else:
                alert.state = "wait_ack_t2"
                due = now + timedelta(seconds=cfg.t2_s3_seconds)
                alert.next_action_at = due.isoformat().replace("+00:00", "Z")
        elif nxt in ("notify_all", "wait_ack_t2"):
            alert.state = "notify_all"
            alert.emergency_112_prompt = alert.severity in ("S3", "S4")
            for g in ordered:
                await self._notify_guardian(
                    alert, g, "notify_all", ["whatsapp", "call"], alert.summary
                )
            alert.state = "emergency_prompt"
            alert.next_action_at = None
        else:
            alert.state = "closed"
            alert.closed_reason = "timeout"
            alert.next_action_at = None

        return alert

    async def confirm_elder_ok(self, alert_id: str) -> AlertRecord:
        """SPEC R-7.1: Clear 'haan theek hoon' downgrades S3 -> S2."""
        alert = self._alerts[alert_id]
        if alert.severity == "S3" and alert.state == "confirming_with_elder":
            alert.severity = "S2"
            alert.status = "downgraded"
            alert.state = "closed"
            alert.closed_reason = "elder_confirmed_ok"
            alert.next_action_at = None
        return alert

    async def ack(
        self,
        alert_id: str,
        guardian_user_id: str,
        guardian_name: str,
        guardians: list[GuardianContact],
    ) -> AlertRecord:
        """SPEC R-7.2: Stop further escalation & notify other guardians 'X is handling'."""
        alert = self._alerts[alert_id]
        if alert.status == "acked":
            return alert
        alert.status = "acked"
        alert.state = "closed"
        alert.acked_by = guardian_user_id
        alert.acked_at = self._clock.now_iso_utc()
        alert.closed_reason = "acked"
        alert.next_action_at = None

        for g in guardians:
            if g.user_id != guardian_user_id:
                await self._notify_guardian(
                    alert,
                    g,
                    "ack_broadcast",
                    ["push"],
                    f"{guardian_name} is handling {alert.title}.",
                )
        return alert
