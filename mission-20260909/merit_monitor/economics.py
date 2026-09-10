#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — 정준 기여이익 계산기 (미션 §14·§50)

유일한 계산 경로다. 마크업·총마진·기여마진을 섞지 않는다 (§50):

  순매출(net_revenue)      = 소비자가 / (1 + VAT)          # 소비자가는 부가세 포함 관행
  기여이익(contribution)   = 순매출 - 공급가 - 판매자배송비
                             - PG 변동수수료 - PG 고정수수료
                             - 반품/환불 준비금 - 기타 변동비
  기여마진율               = 기여이익 / 순매출

미설정 비용 항목은 0으로 가정하지 않고 incomplete 플래그를 세운다 (§14 —
ECONOMIC_DATA_INCOMPLETE). incomplete 상태의 절하 제안은 금지된다.
"""
from dataclasses import dataclass, field
from typing import Optional, Tuple

from . import config


@dataclass
class Contribution:
    selling_price: int
    supplier_cost: int
    basket_subtotal: int                 # 단품 모니터링 기준 = selling_price (바구니 맥락 있으면 총액)
    net_revenue: float
    seller_shipping: Optional[int]
    pg_variable: Optional[float]
    pg_fixed: Optional[int]
    return_reserve: Optional[float]
    other_variable: Optional[int]
    contribution: Optional[float]
    margin_rate: Optional[float]
    complete: bool
    missing: list = field(default_factory=list)

    @property
    def economic_data_incomplete(self) -> bool:
        return not self.complete


def seller_shipping_cost(basket_subtotal: int) -> int:
    """고객 배송비 정책과 별개의 '판매자 실부담 택배비' 추정치 — config 미설정 시 None.

    §10: 바구니 소계 < 50,000이면 고객이 3,000원을 내지만, 무료배송 바구니에서는
    판매자가 실운임을 부담한다. 계산기는 항상 보수적으로 '판매자 부담 발생'으로 본다.
    """
    return config.SELLER_SHIPPING_COST_KRW


def contribution(
    selling_price: int,
    supplier_cost: int,
    basket_subtotal: Optional[int] = None,
) -> Contribution:
    """단일 품목(주문라인 등가) 기여이익. 모든 금액은 KRW 정수/실수."""
    basket = selling_price if basket_subtotal is None else basket_subtotal
    net = selling_price / (1 + config.VAT_RATE)
    missing = []

    ship = seller_shipping_cost(basket)
    if ship is None:
        missing.append("seller_shipping")

    pg_var = net * config.PG_VARIABLE_RATE if config.PG_VARIABLE_RATE is not None else None
    if pg_var is None:
        missing.append("pg_variable")
    pg_fix = config.PG_FIXED_FEE_KRW
    if pg_fix is None:
        missing.append("pg_fixed")

    reserve = net * config.RETURN_RESERVE_RATE if config.RETURN_RESERVE_RATE is not None else None
    if reserve is None:
        missing.append("return_reserve")

    other = config.OTHER_VARIABLE_COST_KRW
    if other is None:
        missing.append("other_variable")

    if missing:
        return Contribution(
            selling_price=selling_price, supplier_cost=supplier_cost, basket_subtotal=basket,
            net_revenue=net, seller_shipping=ship, pg_variable=pg_var, pg_fixed=pg_fix,
            return_reserve=reserve, other_variable=other,
            contribution=None, margin_rate=None, complete=False, missing=missing,
        )

    contrib = net - supplier_cost - ship - pg_var - pg_fix - reserve - other
    return Contribution(
        selling_price=selling_price, supplier_cost=supplier_cost, basket_subtotal=basket,
        net_revenue=net, seller_shipping=ship, pg_variable=pg_var, pg_fixed=pg_fix,
        return_reserve=reserve, other_variable=other,
        contribution=contrib, margin_rate=contrib / net, complete=True, missing=[],
    )


def min_absolute_floor(price: int) -> int:
    """§15 기본 5,000 + §16 가격대별 하한(플래그 활성 시)."""
    if config.PRICE_BAND_FLOOR_ENABLED:
        for cap, floor in config.PRICE_BAND_FLOORS:
            if price < cap:
                return floor
    return config.MIN_ABSOLUTE_CONTRIBUTION_KRW


def floors_ok(contrib: Contribution) -> Tuple[bool, list]:
    """§15 두 하드 하한: 기여마진율 >= 30% AND 절대 기여이익 >= 상업적 최소."""
    reasons = []
    if contrib.economic_data_incomplete:
        return False, ["ECONOMIC_DATA_INCOMPLETE: " + ",".join(contrib.missing)]
    if contrib.margin_rate < config.MIN_CONTRIBUTION_MARGIN_RATE:
        reasons.append(f"기여마진율 {contrib.margin_rate:.1%} < {config.MIN_CONTRIBUTION_MARGIN_RATE:.0%}")
    floor = min_absolute_floor(contrib.selling_price)
    if contrib.contribution < floor:
        reasons.append(f"절대 기여이익 {contrib.contribution:,.0f}원 < {floor:,}원")
    return (len(reasons) == 0), reasons
