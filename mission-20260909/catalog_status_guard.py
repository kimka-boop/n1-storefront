#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 CATALOG STATUS GUARD v2 — 승인 상태 기계 (Owner 지시 2026-09-16 §3·§4·§5 재설계).

v1의 순환참조(유료 생성 = APPROVED_FOR_SERVING 요구)를 폐기한다. 정상 순서:

  QUARANTINED_PENDING_REVALIDATION → REBUILDING → COLLECTION_QUALIFIED
  → OWNER_COLLECTION_REVIEW → OWNER_COLLECTION_APPROVED → IMAGE_PILOT_ALLOWED
  → FIRST4_OWNER_REVIEW → IMAGE_PRODUCTION_ALLOWED → FINAL_QA
  → OWNER_GO_LIVE_REVIEW → APPROVED_FOR_SERVING

핵심 invariant (§4):
  - 자격검증 전 컬렉션          → 유료 이미지 생성 금지
  - Owner 컬렉션 미승인         → 유료 이미지 생성 금지
  - Owner 컬렉션 승인           → FIRST-4 파일럿만 허용 (IMAGE_PILOT_ALLOWED)
  - FIRST-4 Owner 승인          → 잔여 이미지 생성 허용 (IMAGE_PRODUCTION_ALLOWED)
  - 전체 QA 전                  → 판매 서빙 승인 금지

3개 승인은 별개 (§5): OWNER_COLLECTION / OWNER_FIRST4 / OWNER_GO_LIVE —
각각 approval_id·telegram_message_id·approved_at·approved_by 별도 레코드.
하나의 승인이 다른 승인을 자동 충족시키지 않는다.

서빙 게이트의 서버 권위는 storefront env(N1_CATALOG_STATUS)다(§3 canonicalize).
본 SSOT(JSON)과 env의 일치는 health check serving_consistency가 검사한다 — 불일치 시
CATALOG_STATUS_DRIFT로 보고하고 env(서버)가 fail-closed를 유지한다.
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
STATUS_FILE = BASE / "N1_CATALOG_STATUS.json"
APPROVALS_DIR = BASE / "N1_APPROVALS"

# ── 상태 기계 ──
ORDER = [
    "QUARANTINED_PENDING_REVALIDATION",
    "REBUILDING",
    "COLLECTION_QUALIFIED",
    "OWNER_COLLECTION_REVIEW",
    "OWNER_COLLECTION_APPROVED",
    "IMAGE_PILOT_ALLOWED",
    "FIRST4_OWNER_REVIEW",
    "IMAGE_PRODUCTION_ALLOWED",
    "FINAL_QA",
    "OWNER_GO_LIVE_REVIEW",
    "APPROVED_FOR_SERVING",
]

# 전이 권위 — Owner 실제 응답이 필요한 전이와 기계적 전이를 구분한다(§23).
TRANSITIONS = {
    ("QUARANTINED_PENDING_REVALIDATION", "REBUILDING"): "ZCODE(게이트 판정 전사 동반)",
    ("REBUILDING", "COLLECTION_QUALIFIED"): "ZCODE(60/60 자격+게이트 전부 PASS일 때만)",
    ("COLLECTION_QUALIFIED", "OWNER_COLLECTION_REVIEW"): "ZCODE(증거 PDF+Telegram 전송 후)",
    ("OWNER_COLLECTION_REVIEW", "OWNER_COLLECTION_APPROVED"): "OWNER 실제 승인",
    ("OWNER_COLLECTION_APPROVED", "IMAGE_PILOT_ALLOWED"): "HERMES(FIRST-4 선정 — 기계적 후속)",
    ("IMAGE_PILOT_ALLOWED", "FIRST4_OWNER_REVIEW"): "HERMES(FIRST-4 생성·전송 후)",
    ("FIRST4_OWNER_REVIEW", "IMAGE_PRODUCTION_ALLOWED"): "OWNER 실제 승인(이미지 스타일 승인)",
    ("IMAGE_PRODUCTION_ALLOWED", "FINAL_QA"): "HERMES(잔여 생성·QA 개시)",
    ("FINAL_QA", "OWNER_GO_LIVE_REVIEW"): "ZCODE(3계층 readback PASS)",
    ("OWNER_GO_LIVE_REVIEW", "APPROVED_FOR_SERVING"): "OWNER 실제 승인(GO-LIVE)",
}

SERVING_ALLOWED = {"APPROVED_FOR_SERVING"}
# FIRST-4 파일럿 생성 — 컬렉션 승인 직후부터 잔여 생성 단계까지 (재생성 포함)
GENERATION_FIRST4 = {"IMAGE_PILOT_ALLOWED", "FIRST4_OWNER_REVIEW", "IMAGE_PRODUCTION_ALLOWED", "FINAL_QA"}
# MASS(잔여 전체) 생성 — FIRST-4 Owner 승인 이후만
GENERATION_MASS = {"IMAGE_PRODUCTION_ALLOWED", "FINAL_QA"}


class CatalogStatusBlocked(RuntimeError):
    """상태가 허용 목록에 없다 — 즉시 중단. 폴백 금지(제P조)."""


def _load() -> dict:
    if not STATUS_FILE.exists():
        raise CatalogStatusBlocked(
            "[CATALOG STATUS] N1_CATALOG_STATUS.json 부재 — 상태 SSOT 없이는 진행 불가(§6).")
    return json.loads(STATUS_FILE.read_text(encoding="utf-8"))


def current_status() -> str:
    return _load()["status"]


def assert_serving_allowed() -> str:
    st = _load()["status"]
    if st not in SERVING_ALLOWED:
        raise CatalogStatusBlocked(
            f"[CATALOG STATUS] 서빙/시트 스왑 거부 — status={st} (서빙 허용={sorted(SERVING_ALLOWED)}). "
            "GO-LIVE는 OWNER_GO_LIVE_REVIEW에서 Owner 실제 승인으로만 연다.")
    return st


def assert_generation_allowed(scope: str = "FIRST4") -> str:
    """유료 이미지 생성 게이트 — scope: 'FIRST4'(파일럿 4품 한정) | 'MASS'(잔여 전체).
    APPROVED_FOR_SERVING은 요구하지 않는다(순환참조 폐기 §4) — 승인 상태만 본다."""
    st = _load()["status"]
    allowed = GENERATION_FIRST4 if scope == "FIRST4" else GENERATION_MASS
    if st not in allowed:
        raise CatalogStatusBlocked(
            f"[CATALOG STATUS] 유료 이미지 생성(scope={scope}) 거부 — status={st} (허용={sorted(allowed)}). "
            + ("컬렉션 Owner 승인 전에는 FIRST-4 파일럿도 불가(§4)."
               if st in ORDER[:ORDER.index("OWNER_COLLECTION_APPROVED")]
               else "FIRST-4 Owner 승인 전에는 잔여 생성 불가(§4)."))
    return st


def assert_transition_ok(frm: str, to: str) -> None:
    key = (frm, to)
    if key not in TRANSITIONS:
        raise CatalogStatusBlocked(f"[CATALOG STATUS] 정의되지 않은 전이: {frm} → {to}")
    if current_status() != frm:
        raise CatalogStatusBlocked(f"[CATALOG STATUS] 현재 상태가 {frm} 아님({current_status()})")


def transition(to: str, actor: str, note: str = "") -> dict:
    frm = current_status()
    assert_transition_ok(frm, to)
    _load()["status"] = to
    doc = _load()
    doc["status"] = to
    doc.setdefault("history", []).append({
        "from": frm, "to": to, "actor": actor, "note": note,
        "at": datetime.now(timezone.utc).isoformat(),
    })
    STATUS_FILE.write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    return {"from": frm, "to": to}


def record_approval(kind: str, approval_id: str, telegram_message_id: str,
                    approved_at: str, approved_by: str, extra: dict | None = None) -> Path:
    """3종 승인 별개 레코드 (§5): OWNER_COLLECTION | OWNER_FIRST4 | OWNER_GO_LIVE."""
    if kind not in ("OWNER_COLLECTION", "OWNER_FIRST4", "OWNER_GO_LIVE"):
        raise CatalogStatusBlocked(f"[APPROVAL] 알 수 없는 승인 종류: {kind}")
    APPROVALS_DIR.mkdir(exist_ok=True)
    rec = {"approval_kind": kind, "approval_id": approval_id,
           "telegram_message_id": telegram_message_id, "approved_at": approved_at,
           "approved_by": approved_by, "recorded_at": datetime.now(timezone.utc).isoformat()}
    if extra:
        rec.update(extra)
    p = APPROVALS_DIR / f"{kind}_{approval_id}.json"
    p.write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
    return p


def _selftest() -> int:
    st = current_status()
    for fn, name in ((assert_serving_allowed, "serving"),
                     (lambda: assert_generation_allowed("FIRST4"), "generation-FIRST4"),
                     (lambda: assert_generation_allowed("MASS"), "generation-MASS")):
        try:
            fn()
            print(f"  {name}: 허용됨 (status={st})")
        except CatalogStatusBlocked as e:
            print(f"  {name}: 거부 발화 PASS (status={st}) — {str(e)[:90]}…")
    # 비정의 전이 거부 확인
    try:
        assert_transition_ok("QUARANTINED_PENDING_REVALIDATION", "APPROVED_FOR_SERVING")
        print("  FAIL: 비정의 전이가 통과됨")
    except CatalogStatusBlocked:
        print("  비정의 전이 거부 PASS (QUARANTINED → APPROVED 직행 차단)")
    return 0


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        sys.exit(_selftest())
    print("status:", current_status())
    print("machine:", " → ".join(ORDER))
