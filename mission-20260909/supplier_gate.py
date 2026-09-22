#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 SUPPLIER GATE — 발행 하드 게이트 V2 (Corrective Directive §6 + Post-Mission Philosophy Audit 2026-09-11)

V1의 결함(감사 확정): 증거 존재 여부만 검사해 "선별자가 스스로 작성한 자격 레코드"를
그대로 통과시켰다 — dropship_rebuild2.py §3이 TRUE×3+confidence 0.80을 저자하고
같은 레코드로 게이트를 통과한 사례가 재발 방지의 핵심 교훈이다.

V2 계약 — 게이트가 자격을 계산한다, 저자를 신뢰하지 않는다:

  QUALIFIED 필요조건 (전부 충족):
    1. channel_eligible            — DOMEMAE_DROPSHIP·OWNERCLAN_DROPSHIP 등 배송대행 채널.
                                     DOMEGGOOK_BULK·UNKNOWN은 기각 (§5).
    2. onboarding_confirmed        — N1_CHANNEL_ONBOARDING.json (HERMES/Owner가 실제
                                     온보딩 후 작성하는 외부 아티팩트). 파일/항목 부재 = 미확인.
    3. 3개 운영 필드 TRUE          — dropship_supported · single_unit_order_supported ·
                                     end_customer_direct_shipping. 각 필드는
                                     evidence_kind + 채널 도메인 증거 URL을 요구한다.
                                     플랫폼 모델 문서·리스팅 URL만으로는 부족 (Doctrine D/F).
    4. live_order_tested TRUE      — 실주문 라이프사이클(주문전송→운송장 수집) 증거.
                                     문서 기반 추정은 절대 대체 불가 (§7 원칙).
    5. computed confidence ≥ 임계  — 신뢰도를 저자가 아니라 게이트가 계산한다:
                                     0.6×채널 API operability(scorecard §28 가중치)
                                     + 0.2×온보딩 확인 + 0.2×실주문 테스트.
                                     저자가 넣은 supplier_operational_confidence는
                                     참고 기록일 뿐 판정에 사용되지 않는다.

  증거 종류(evidence_kind) 계약:
    LIVE_ORDER_LIFECYCLE_TEST           실주문 테스트 산출물 (최상 — 모든 필드 인정)
    ONBOARDED_CHANNEL_PRODUCT_EVIDENCE  온보딩 완료 채널 도메인의 상품 단위 증거
    API_PRODUCT_TRANSACTION_EVIDENCE    상품 단위 API 거래구조 필드 (단건 필드 한해 인정)
    CHANNEL_DOC_ONLY                    플랫폼/채널 모델 문서 — 상품 필드 증거 불인정 (V1 결함 차단)

  채널 도메인 계약: DOMEMAE_DROPSHIP 증거는 domemae.com, OWNERCLAN_DROPSHIP 증거는
  ownerclan.com 이어야 한다. domeggook.com 리스팅 URL은 도매꾹 사입 목록일 뿐
  배송대행 채널 자격의 증거가 아니다 (2026-09-11 스왑 사고의 정확한 재발 차단점).

사용:
  from supplier_gate import assert_publishable, evaluate
  assert_publishable(candidate)            # 미통과 시 SupplierGateError
  verdicts = evaluate_all(candidates)      # 일괄 판정 (QUALIFIED/REJECTED/UNVERIFIED)
"""
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

try:
    import api_operability  # Owner repair §33 — 발행 게이트가 API scorecard를 소비한다
except ImportError:  # scorecard 모듈 부재 시 게이트 본래 기능은 유지
    api_operability = None

CONFIDENCE_THRESHOLD = float(os.environ.get("N1_SUPPLIER_CONFIDENCE_THRESHOLD", "0.80"))
ONBOARDING_PATH = Path(__file__).resolve().parent / "N1_CHANNEL_ONBOARDING.json"

# §5 — 채널 정규화. 같은 회사라도 이행 채널이 다르면 하나의 라벨로 뭉개지지 않는다.
CHANNELS = {
    "DOMEGGOOK_BULK": {"kind": "BULK", "default_eligible": False},
    "DOMEMAE_DROPSHIP": {"kind": "DROPSHIP_AGENCY", "default_eligible": None,
                         "evidence_hosts": ("domemae.com",)},
    "OWNERCLAN_DROPSHIP": {"kind": "DROPSHIP_AGENCY", "default_eligible": None,
                           "evidence_hosts": ("ownerclan.com",)},
    # 2026-09-12 잠금 테스트 — CONIA 채널 등록(정체). 운영모델은 미평가(default None):
    # 스코어카드 PENDING 엔트리와 동일 상태로, 증거 없으면 UNVERIFIED가 정직 판정이다.
    "CONIA_DROPSHIP": {"kind": "DROPSHIP_AGENCY", "default_eligible": None,
                       "evidence_hosts": ("conia.co.kr",)},
    "UNKNOWN": {"kind": "UNKNOWN", "default_eligible": False},
}

# 상품 단위 운영 필드가 인정하는 증거 종류 (V2 계약)
FIELD_EVIDENCE_KINDS = {
    "dropship_supported": {"LIVE_ORDER_LIFECYCLE_TEST", "ONBOARDED_CHANNEL_PRODUCT_EVIDENCE"},
    "single_unit_order_supported": {"LIVE_ORDER_LIFECYCLE_TEST", "ONBOARDED_CHANNEL_PRODUCT_EVIDENCE",
                                    "API_PRODUCT_TRANSACTION_EVIDENCE"},
    "end_customer_direct_shipping": {"LIVE_ORDER_LIFECYCLE_TEST", "ONBOARDED_CHANNEL_PRODUCT_EVIDENCE"},
}
LIVE_ORDER_KIND = "LIVE_ORDER_LIFECYCLE_TEST"


class SupplierGateError(Exception):
    """발행 게이트 미통과 — 후보는 publish-ready 집합에 들어갈 수 없다."""


def _norm(v):
    return str(v or "").strip().upper()


def load_onboarding():
    """채널 온보딩 레지스트리 — HERMES/Owner 외부 아티팩트. 부재 = 전 채널 미확인."""
    if not ONBOARDING_PATH.exists():
        return {}
    try:
        data = json.loads(ONBOARDING_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    raw = data.get("channels", data)
    return {str(k).strip().upper(): v for k, v in raw.items() if isinstance(v, dict)}


def _host_ok(url, channel):
    hosts = CHANNELS.get(channel, {}).get("evidence_hosts")
    if not hosts:
        return True
    try:
        netloc = (urlparse(str(url)).hostname or "").lower()
    except ValueError:
        return False
    return any(netloc == h or netloc.endswith("." + h) for h in hosts)


def _field_evidence_ok(rec, field, channel, onboarded, reasons):
    """V2 증거 계약 — kind + (채널 도메인 or 실주문 산출물). 저자 문자열만으로는 통과 없음."""
    val = _norm(rec.get(field))
    kind = str(rec.get(f"{field}_evidence_kind")
               or rec.get("evidence_kind") or "").strip().upper()
    ev_url = str(rec.get(f"{field}_evidence_url")
                 or rec.get("evidence_url") or "").strip()
    verified_at = str(rec.get(f"{field}_verified_at")
                      or rec.get("verified_at") or "").strip()
    if val != "TRUE":
        reasons.append(f"{field}={val or 'EMPTY'} != TRUE")
        return False
    if not kind:
        reasons.append(f"{field}: evidence_kind 누락 — 증거 종류 계약 위반 (V2)")
        return False
    if kind not in FIELD_EVIDENCE_KINDS[field]:
        reasons.append(f"{field}: evidence_kind={kind} 미인정 (허용: "
                       f"{', '.join(sorted(FIELD_EVIDENCE_KINDS[field]))})")
        return False
    if not ev_url or not verified_at:
        reasons.append(f"{field}: 증거 URL/검증일 누락")
        return False
    if kind == LIVE_ORDER_KIND:
        return True  # 실주문 산출물 — 도메인 제약 없음
    # ONBOARDED_CHANNEL_PRODUCT_EVIDENCE / API_PRODUCT_TRANSACTION_EVIDENCE는
    # 온보딩 확인 + 채널 도메인 증거를 요구한다 (리스팅 URL·플랫폼 문서 차단).
    if not onboarded:
        reasons.append(f"{field}: {kind}은 채널 온보딩 확인 없이는 인정되지 않는다")
        return False
    if not _host_ok(ev_url, channel):
        reasons.append(f"{field}: 증거 URL이 채널 도메인 밖 — {channel} 증거는 "
                       f"{', '.join(CHANNELS[channel]['evidence_hosts'])} 이어야 한다")
        return False
    return True


def _computed_confidence(channel, onboarded, live_tested):
    """신뢰도를 게이트가 계산 — 저자 제공값은 판정에 사용하지 않는다 (V2 핵심)."""
    op_score = 0.0
    if api_operability is not None:
        op = api_operability.operability_for(channel)
        op_score = float(op.get("overall_operability_score") or 0.0)
    conf = 0.6 * op_score + (0.2 if onboarded else 0.0) + (0.2 if live_tested else 0.0)
    return round(min(conf, 0.99), 2)


def evaluate(candidate):
    """단일 후보 판정 → verdict dict. 절대 TRUE 미달·증거 부재는 전부 기록한다(추측 금지)."""
    pid = str(candidate.get("product_id") or candidate.get("상품ID") or "?")
    channel = _norm(candidate.get("supplier_channel") or "UNKNOWN")
    ch = CHANNELS.get(channel, CHANNELS["UNKNOWN"])
    checks = {}
    reasons = []

    # 0. 채널 기본 적격성 — BULK/UNKNOWN 채널은 기각 (§5)
    checks["channel_eligible"] = ch["default_eligible"] is not False
    if not checks["channel_eligible"]:
        reasons.append(f"channel {channel} not dropship-eligible by default")

    # 1. 채널 온보딩 — 외부 아티팩트에서만 확인 (저자 필드 무시)
    ob = load_onboarding().get(channel, {})
    onboarded = _norm(ob.get("onboarding_confirmed")) == "TRUE"
    checks["onboarding_confirmed"] = onboarded
    if not onboarded and checks["channel_eligible"]:
        reasons.append(f"channel {channel} onboarding 미확인 — N1_CHANNEL_ONBOARDING.json 필요")

    # 2. 운영 필드 × V2 증거 계약
    for field in ("dropship_supported", "single_unit_order_supported",
                  "end_customer_direct_shipping"):
        checks[field] = _field_evidence_ok(candidate, field, channel, onboarded, reasons)

    # 3. 실주문 라이프사이클 — 문서 기반 추정은 대체 불가
    live_tested = _norm(candidate.get("live_order_tested")) == "TRUE" and \
        bool(str(candidate.get("live_order_evidence_url") or "").strip())
    checks["live_order_tested"] = live_tested
    if not live_tested and checks["channel_eligible"]:
        reasons.append("live_order_tested 미확인 — 실주문 라이프사이클(주문전송→운송장) 증거 필요 (§7)")

    # 4. tracking — FALSE 명시는 기각, 미검증은 불충분
    tracking = candidate.get("tracking_readable")
    checks["tracking_readable"] = _norm(tracking) == "TRUE"
    if _norm(tracking) == "FALSE":
        reasons.append("tracking_readable=FALSE")

    # 5. 신뢰도 — 게이트 계산값만 사용 (저자 제공값은 기록만)
    conf_f = _computed_confidence(channel, onboarded, live_tested)
    author_conf = candidate.get("supplier_operational_confidence")
    checks["confidence_threshold"] = conf_f >= CONFIDENCE_THRESHOLD
    if not checks["confidence_threshold"]:
        reasons.append(f"gate-computed confidence {conf_f:.2f} < {CONFIDENCE_THRESHOLD:.2f} "
                       f"(API operability·온보딩·실주문 반영 — 저자값 {author_conf}는 미사용)")

    hard_fields_ok = all(
        checks[f] for f in ("channel_eligible", "onboarding_confirmed", "dropship_supported",
                            "single_unit_order_supported", "end_customer_direct_shipping",
                            "live_order_tested", "confidence_threshold")
    )
    if hard_fields_ok and checks["tracking_readable"]:
        verdict = "QUALIFIED"
    elif any(_norm(candidate.get(f)) == "FALSE" for f in
             ("dropship_supported", "single_unit_order_supported", "end_customer_direct_shipping")):
        verdict = "REJECTED"
    else:
        # 증거·온보딩·실주문 미확정 — 발행 후보 집합에서 제거된다 (§8)
        verdict = "UNVERIFIED"
    verdict_rec = {
        "product_id": pid,
        "supplier_platform": candidate.get("supplier_platform") or candidate.get("공급사명") or "",
        "supplier_channel": channel,
        "checks": checks,
        "confidence": conf_f,
        "author_supplied_confidence": author_conf,
        "verdict": verdict,
        "reasons": reasons,
        "gate_version": "V2",
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
    }
    # §33 — verdict에 API operability 첨부(게이트가 scorecard를 실제 소비).
    # operability는 서열 참고값이며 하드 게이트 조건은 아니지만, MANUAL_OPERATION_HIGH·
    # 미평가 채널은 rank_candidates()에서 상업 동급 우선순위에서 밀린다(§29·§31·§34).
    if api_operability is not None:
        verdict_rec = api_operability.attach_to_gate_verdict(verdict_rec)
    return verdict_rec


def assert_publishable(candidate):
    v = evaluate(candidate)
    if v["verdict"] != "QUALIFIED":
        raise SupplierGateError(f"{v['product_id']}: {v['verdict']} — {'; '.join(v['reasons'])}")
    return v


def evaluate_all(candidates):
    return [evaluate(c) for c in candidates]


def summary(verdicts):
    out = {"QUALIFIED": 0, "REJECTED": 0, "UNVERIFIED": 0}
    for v in verdicts:
        out[v["verdict"]] += 1
    return out


if __name__ == "__main__":
    data = json.load(sys.stdin)
    cands = data.get("candidates", data if isinstance(data, list) else [])
    verdicts = evaluate_all(cands)
    json.dump({"summary": summary(verdicts), "verdicts": verdicts}, sys.stdout,
              ensure_ascii=False, indent=1)
