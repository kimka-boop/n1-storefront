#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 SUPPLIER API OPERABILITY — scorecard 소비 모듈 (Owner repair §27–§34, 2026-09-11)

정책(§27): N°1은 가격·카탈로그·트렌드·스크래핑 용이성만으로 공급사를 고르지 않는다.
자동화 운영 가능성(API operability)이 선별의 1급 기준이다.

이 모듈의 계약:
  1) N1_SUPPLIER_API_SCORECARD.json (persistent — 일회성 MD 아님 §33)을 읽는다.
  2) 채널별 overall_operability_score를 결정론적으로 계산한다(§28 필드·가중치).
  3) supplier_gate.evaluate() 가 verdict에 operability를 첨부한다 — 발행 게이트가
     매 판정마다 scorecard를 소비한다(§33 소비 의무).
  4) rank_candidates(): 상업적으로 동급인 공급사 후보군에서 API 친화 채널을 우선하고
     MANUAL_OPERATION_HIGH 채널을 강등한다(§29·§31).

점수 규칙: TRUE=1.0 / PARTIAL=0.5 / FALSE·UNVERIFIED·빈값=0.0 — 추론 금지(§17 정신 계승).
"""
import json
import os
from datetime import datetime, timezone
from pathlib import Path

SCORECARD_PATH = Path(__file__).resolve().parent / "N1_SUPPLIER_API_SCORECARD.json"

# §28 필드 × 가중치 (합산 후 정규화 — 가중치 합으로 나눔)
WEIGHTS = {
    "product_search_api": 1.0,
    "product_detail_api": 2.0,
    "option_api": 2.0,
    "stock_api": 2.0,
    "order_api": 3.0,            # 발주 자동화 — 최중요 (§30 이상 흐름의 핵)
    "customer_address_supported": 1.0,
    "dropship_direct_shipping": 1.0,
    "tracking_api": 2.0,
    "cancel_api": 1.0,
    "return_api": 1.0,
    "refund_api": 1.0,
    "webhook_support": 2.0,
    "documentation_quality": 2.0,
    "auth_onboarding_difficulty": 1.0,   # TRUE=쉬움
    "api_stability": 2.0,
}
# §31 — 매 주문 수동 작업(로그인·복사·선택·결제) 강등
MANUAL_PENALTY = 0.25  # MANUAL_OPERATION_HIGH일 때 총점 25% 감점


def _val(v):
    s = str(v or "").strip().upper()
    if s == "TRUE":
        return 1.0
    if s == "PARTIAL":
        return 0.5
    return 0.0


def load_scorecard():
    if not SCORECARD_PATH.exists():
        return {}
    try:
        data = json.loads(SCORECARD_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {str(e.get("supplier_channel", "")).upper(): e for e in data.get("scorecard", [])}


def operability_for(channel, card=None):
    """채널 1개의 operability 판정 → dict. scorecard에 없으면 전부 0 (추측 없음)."""
    card = card or load_scorecard()
    entry = card.get(str(channel or "").upper())
    if not entry:
        return {
            "supplier_channel": str(channel or "").upper(),
            "scorecard_found": False,
            "overall_operability_score": 0.0,
            "automation_level": "NONE",
            "manual_steps_required": "UNKNOWN",
            "deprioritized": True,  # §34 — 미평가 채널은 API 우대 대상 아님
        }
    total = 0.0
    weight_sum = 0.0
    for field, w in WEIGHTS.items():
        total += _val(entry.get(field)) * w
        weight_sum += w
    score = total / weight_sum if weight_sum else 0.0
    manual = str(entry.get("manual_steps_required") or "").upper()
    deprioritized = manual == "MANUAL_OPERATION_HIGH"
    if deprioritized:
        score *= (1.0 - MANUAL_PENALTY)
    level = ("HIGH" if score >= 0.7 else "MEDIUM" if score >= 0.4 else "LOW" if score > 0 else "NONE")
    return {
        "supplier_channel": entry.get("supplier_channel"),
        "supplier_name": entry.get("supplier_name"),
        "scorecard_found": True,
        "overall_operability_score": round(score, 4),
        "automation_level": level,
        "manual_steps_required": manual or "UNKNOWN",
        "deprioritized": deprioritized,
        "verified_at": entry.get("verified_at") or "",
    }


def attach_to_gate_verdict(verdict):
    """supplier_gate.evaluate() 결과에 operability 첨부 — 게이트가 scorecard를 소비한다(§33)."""
    verdict["api_operability"] = operability_for(verdict.get("supplier_channel"))
    return verdict


def rank_candidates(candidates, card=None):
    """동 상업 조건에서 API operability 순 정렬(§29·§31).
    입력: candidate dicts with supplier_channel (+임의 상업 키 commercial_rank 미리 산출 가정).
    반환: (operability 내림, commercial_rank 오름) 안정 정렬."""
    card = card or load_scorecard()
    def key(c):
        op = operability_for(c.get("supplier_channel"), card)
        return (-op["overall_operability_score"], int(c.get("commercial_rank", 10**9)))
    return sorted(candidates, key=key)


if __name__ == "__main__":
    import sys
    card = load_scorecard()
    out = {ch: operability_for(ch, card) for ch in card}
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
