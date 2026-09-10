#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — 가격 정책 엔진 (미션 §12·§13·§17·§19·§51)

§19 행동 분류의 유일한 판정자:
  COMPETITIVE / PRICE_ADJUSTMENT_CANDIDATE / REPLACEMENT_CANDIDATE / INSUFFICIENT_EVIDENCE

§12 동적 목표 우위(4%, 700–3,000 클램프) → §13 목표가 → 반올림(§51) →
경제 하한 재검사(§15/16) → 최대 인하 가드(§17). 결정론적이다 — LLM이 가격을 발명하지 않는다.
"""
from dataclasses import dataclass
from typing import Optional

from . import config, economics, similarity


def target_advantage_won(eligible_competitor_price: int) -> int:
    """§12 — 목표 우위 = 4% 클램프(700, 3,000). TARGET이지 무조건 인하가 아니다."""
    raw = eligible_competitor_price * config.ADVANTAGE_RATE
    return int(max(config.ADVANTAGE_MIN_KRW, min(config.ADVANTAGE_MAX_KRW, round(raw))))


def round_customer_price(x: float) -> int:
    """§51 — 100원 단위 내림 (N°1 정준 소비자가 스타일). 반올림 후 하한 재검사 필수."""
    return int(x // config.ROUNDING_UNIT_KRW * config.ROUNDING_UNIT_KRW)


@dataclass
class PriceVerdict:
    product_id: str
    action: str                      # §19 분류
    reasons: list
    current_n1_price: int
    eligible_competitor_price: Optional[int]   # 실효 도착가 기준 (§10)
    target_n1_price: Optional[int]
    discount_won: Optional[int]
    discount_pct: Optional[float]
    contribution_before: Optional[float]
    contribution_after: Optional[float]
    margin_before: Optional[float]
    margin_after: Optional[float]
    economic_data_incomplete: bool = False


def evaluate_price(
    product_id: str,
    current_n1_price: int,
    supplier_cost: int,
    comparable: similarity.Comparable,
    basket_subtotal: Optional[int] = None,
) -> PriceVerdict:
    """경쟁 comparable(이미 similarity.action_eligible을 통과한 것)에 대한 가격 판정."""
    comp_eff = similarity.effective_price(comparable.price, comparable.shipping)
    n1_eff = current_n1_price + (0 if basket_subtotal and basket_subtotal >= config.FREE_SHIPPING_OVER_KRW
                                 else config.CUSTOMER_SHIPPING_FEE_KRW)
    adv = target_advantage_won(comp_eff)
    target_raw = comp_eff - adv
    target_price = round_customer_price(target_raw)

    before = economics.contribution(current_n1_price, supplier_cost, basket_subtotal)
    reasons = []

    # §10 — 고객 실효가 비교: N°1 단품 실효가가 이미 우위면 COMPETITIVE
    if n1_eff <= comp_eff - adv:
        return PriceVerdict(product_id, "COMPETITIVE", ["단품 실효가 우위 유지"], current_n1_price,
                            comp_eff, None, None, None,
                            before.contribution, None, before.margin_rate, None,
                            before.economic_data_incomplete)

    discount = current_n1_price - target_price
    if discount <= 0:
        return PriceVerdict(product_id, "COMPETITIVE", ["목표가가 현가 이하로 떨어지지 않음"],
                            current_n1_price, comp_eff, None, None, None,
                            before.contribution, None, before.margin_rate, None,
                            before.economic_data_incomplete)

    if before.economic_data_incomplete:
        return PriceVerdict(product_id, "INSUFFICIENT_EVIDENCE",
                            ["ECONOMIC_DATA_INCOMPLETE: " + ",".join(before.missing)],
                            current_n1_price, comp_eff, None, None, None,
                            None, None, None, None, True)

    # 반올림된 목표가로 하한 재검사 (§51 — rounding 후 재검사)
    after = economics.contribution(target_price, supplier_cost, basket_subtotal)
    ok, floor_reasons = economics.floors_ok(after)

    # §17 — 최대 단일 인하 가드
    if discount > current_n1_price * config.MAX_SINGLE_REDUCTION_RATE:
        return PriceVerdict(product_id, "REPLACEMENT_CANDIDATE",
                            [f"필요 인하 {discount:,}원이 최대 가드 "
                             f"{current_n1_price * config.MAX_SINGLE_REDUCTION_RATE:.0f}원("
                             f"{config.MAX_SINGLE_REDUCTION_RATE:.0%}) 초과 — 반복 인하 대신 교체 검토 (§17)"],
                            current_n1_price, comp_eff, target_price, discount,
                            discount / current_n1_price, before.contribution, after.contribution,
                            before.margin_rate, after.margin_rate, False)

    if ok:
        return PriceVerdict(product_id, "PRICE_ADJUSTMENT_CANDIDATE",
                            ["경쟁 열세 — 하한 내 인하로 우위 회복 가능"],
                            current_n1_price, comp_eff, target_price, discount,
                            discount / current_n1_price, before.contribution, after.contribution,
                            before.margin_rate, after.margin_rate, False)

    return PriceVerdict(product_id, "REPLACEMENT_CANDIDATE",
                        ["경쟁 가능 가격까지 인하 시 경제 하한 위반: " + "; ".join(floor_reasons)],
                        current_n1_price, comp_eff, target_price, discount,
                        discount / current_n1_price, before.contribution, after.contribution,
                        before.margin_rate, after.margin_rate, False)
