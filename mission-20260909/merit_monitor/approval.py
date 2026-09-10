#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — 결정론적 승인 모델 (미션 §20–§23·§40·§46·§61·§66)

lib/telegramOps.ts의 계약을 계승한다: callback_data에 request_id를 넣는 결정론 매핑 —
"최근 메시지/최근 제품" 휴리스틱 금지. O/X는 정확히 그 승인 건만 해석한다.

  approval_request_id = sha256(cycle_id | product_id | action | evidence_snapshot_id)[:16]
  — 증거가 바뀌면 새 id (업데이트 요청), 같으면 같은 id (재발송 억제 대상).

상태 기계: PENDING → O(APPROVED) | X(DECLINED) | EXPIRED. PENDING은 라이브 데이터를
절대 바꾸지 않는다 (§40). X 후 억제 기간 내 동일 이슈 재요청 금지 (§23).

저장: sqlite3 단일 DB — 고정 리터럴 경로, 단일 작성자(§61) 접근.
"""
import hashlib
import json
import os
import sqlite3
from dataclasses import dataclass, asdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from . import config

APPROVAL_CALLBACK_PREFIX = "n1merit"   # lib/telegramOps.ts APPROVAL_PREFIX("n1ret")와 별개 축

# 고정 리터럴 경로 — 외부 입력으로 조립되지 않는다.
DB_DIR = "state"
DB_PATH = "state/approvals.sqlite"


def kst_now() -> datetime:
    return datetime.now(timezone(timedelta(hours=9)))


@dataclass
class ApprovalRequest:
    approval_request_id: str
    cycle_id: str
    product_id: str
    proposed_action: str                  # PRICE_ADJUSTMENT | REPLACEMENT
    proposed_price: Optional[int]
    evidence_snapshot_id: str
    telegram_kind: str                    # PRICE_PROPOSAL | REPLACEMENT_PROPOSAL
    created_at: str
    expires_at: str
    status: str = "PENDING"               # PENDING | APPROVED | DECLINED | EXPIRED
    resolved_at: Optional[str] = None
    telegram_message_id: Optional[int] = None    # §21 — message_id ↔ request_id 결정론 결합
    owner_response: Optional[str] = None         # "O" | "X"
    suppression_until: Optional[str] = None      # X 이후 재요청 억제 (§23)


def make_request_id(cycle_id: str, product_id: str, action: str, evidence_snapshot_id: str) -> str:
    raw = f"{cycle_id}|{product_id}|{action}|{evidence_snapshot_id}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def callback_data(request_id: str, decision: str) -> str:
    """§21·§66 — 결정론 callback. decision ∈ {O, X}."""
    assert decision in ("O", "X")
    return f"{APPROVAL_CALLBACK_PREFIX}:{decision}:{request_id}"


def parse_callback(data: str) -> Optional[tuple]:
    parts = (data or "").split(":")
    if len(parts) != 3 or parts[0] != APPROVAL_CALLBACK_PREFIX:
        return None
    if parts[1] not in ("O", "X"):
        return None
    return parts[1], parts[2]


def build_request(cycle_id: str, product_id: str, action: str, proposed_price,
                  evidence_snapshot_id: str, ttl_hours: int = 18) -> ApprovalRequest:
    now = kst_now()
    return ApprovalRequest(
        approval_request_id=make_request_id(cycle_id, product_id, action, evidence_snapshot_id),
        cycle_id=cycle_id, product_id=product_id, proposed_action=action,
        proposed_price=proposed_price, evidence_snapshot_id=evidence_snapshot_id,
        telegram_kind=("REPLACEMENT_PROPOSAL" if action == "REPLACEMENT" else "PRICE_PROPOSAL"),
        created_at=now.isoformat(), expires_at=(now + timedelta(hours=ttl_hours)).isoformat(),
    )


class ApprovalStore:
    """승인 대장 — sqlite 단일 테이블. 라이브 가격 경로와 물리적으로 분리된 감리 대장이다."""

    def __init__(self, db_dir: str = DB_DIR, db_path: str = DB_PATH):
        if db_path != ":memory:":
            os.makedirs(db_dir, exist_ok=True)
        self.conn = sqlite3.connect(db_path)
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS approvals ("
            "rid TEXT PRIMARY KEY, data TEXT NOT NULL)")
        self.conn.commit()

    def _put(self, r: dict):
        self.conn.execute("INSERT OR REPLACE INTO approvals (rid, data) VALUES (?, ?)",
                          (r["approval_request_id"], json.dumps(r, ensure_ascii=False)))
        self.conn.commit()

    def _get(self, rid: str) -> Optional[dict]:
        row = self.conn.execute("SELECT data FROM approvals WHERE rid = ?", (rid,)).fetchone()
        return json.loads(row[0]) if row else None

    def upsert(self, req: ApprovalRequest) -> tuple:
        """신규 등록 또는 기존 억제 확인. 반환: (request, should_send: bool, reason)."""
        rid = req.approval_request_id
        now = kst_now()
        existing = self._get(rid)
        if existing:
            if existing["status"] == "PENDING":
                return existing, False, "ALREADY_PENDING — 중복 요청 금지 (§40)"
            if existing["status"] == "DECLINED" and existing.get("suppression_until"):
                until = datetime.fromisoformat(existing["suppression_until"])
                if now < until:
                    return existing, False, "SUPPRESSED — 소유자 X 이후 억제 기간 (§23)"
        rec = asdict(req)
        self._put(rec)
        return rec, True, "NEW" if not existing else "EVIDENCE_UPDATED"

    def attach_message(self, request_id: str, message_id: int):
        r = self._get(request_id)
        r["telegram_message_id"] = message_id
        self._put(r)

    def resolve(self, callback: str) -> Optional[dict]:
        """O/X callback → 정확히 그 승인 건만 해석. 해석 불가·만료·오차 없는 매핑 (§21)."""
        parsed = parse_callback(callback)
        if not parsed:
            return None
        decision, rid = parsed
        r = self._get(rid)
        if not r:
            return None
        if r["status"] != "PENDING":
            return r  # 이미 결정된 건 — 무변경 (결정론 유지)
        now = kst_now()
        if datetime.fromisoformat(r["expires_at"]) < now:
            r["status"] = "EXPIRED"
            self._put(r)
            return r
        r["status"] = "APPROVED" if decision == "O" else "DECLINED"
        r["owner_response"] = decision
        r["resolved_at"] = now.isoformat()
        if decision == "X":
            r["suppression_until"] = (now + timedelta(hours=config.REMINDER_SUPPRESSION_HOURS)).isoformat()
        self._put(r)
        return r

    def pending_mutations_allowed(self) -> bool:
        """§40·§47 — PENDING·타임아웃은 어떤 라이브 변이도 허용하지 않는다(항상 False)."""
        return False
