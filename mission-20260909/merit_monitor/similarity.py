#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — 유사도 분류·행동 게이트 (미션 §6·§7·§8)

텍스트 유사도만으로는 결코 >=90을 성립시킬 수 없다 (§6). 행동 파이프라인 진입은
VISION 기반 final_similarity_score >= 90에 한정되며, 90–95는 §8 이중 증거를 요구한다.
"""
from dataclasses import dataclass
from typing import Optional

from . import config


@dataclass
class Comparable:
    retailer: str
    competitor_product_id: str
    url: str
    price: int                      # 현재 표시 판매가 — 실가 규칙은 price_evidence에서 검증 (§9)
    shipping: int                   # 필수 배송비
    orderable: bool
    visual_similarity_score: Optional[int]   # None = 시각 분석 미실시
    attribute_similarity_score: Optional[int]
    comparison_basis: str           # "VISION" | "TEXT_ONLY"
    evidence_ref: str               # 스크린샷/캡처 참조
    observed_at: str


def final_similarity_score(c: Comparable) -> Optional[int]:
    """최종 점수 — VISION 분석 없이는 확정 불가(None). 텍스트 점수는 참고용일 뿐이다."""
    if c.comparison_basis != "VISION" or c.visual_similarity_score is None:
        return None
    return c.visual_similarity_score


def classify(c: Comparable) -> str:
    """§7 분류. 텍스트 전용 비교는 항상 NOT_COMPARABLE로 떨어진다."""
    s = final_similarity_score(c)
    if s is None:
        return "NOT_COMPARABLE"          # 시각 분석 미실시 — 점수 주장 금지
    if s == 100:
        return "VERIFIED_SAME"
    if s >= config.SIMILARITY_VERIFIED_SAME:
        return "NEAR_IDENTICAL"
    if s >= config.SIMILARITY_ACTION_THRESHOLD:
        return "EXTREMELY_SIMILAR"
    if s >= 80:
        return "SIMILAR_NOT_ELIGIBLE"
    return "NOT_COMPARABLE"


def action_eligible(c: Comparable, corroborations: int = 0) -> tuple:
    """가격 행동 파이프라인 진입 자격 (§7·§8).

    반환: (eligible: bool, tier: str, reasons: list)
      tier: VERIFIED_SAME(>=96) — 단일 강한 비교로 승인 요청 가능
            EXTREMELY_SIMILAR(90-95) — 이중 증거 필요:
              corroborations >= 1 (제2 강한 유사 비교) 또는
              extra_evidence=True (추가 사실 증거) 또는
              Owner 승인 시 LOW/MEDIUM 경고 표기 전제
    """
    reasons = []
    band = classify(c)
    if band in ("NOT_COMPARABLE", "SIMILAR_NOT_ELIGIBLE"):
        return False, band, ["시각 유사도 미달 또는 미실시 — 행동 파이프라인 진입 금지"]
    if band in ("VERIFIED_SAME", "NEAR_IDENTICAL"):
        # §8 — 검증 동일/거의 동일(>=96)은 단일 강한 공개 비교로 승인 요청 가능
        return True, band, []
    # 90–95: §8 추가 안전장치
    if corroborations >= 1:
        return True, band, []
    reasons.append("90–95 유사 — 제2 비교·추가 증거·또는 LOW/MEDIUM 경고 소유자 승인 필요 (§8)")
    return False, band, reasons


def effective_price(price: int, shipping: int) -> int:
    """§10 — 단품 실효 도착가 = 품목가 + 필수 배송비."""
    return price + shipping
