#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — 정준 설정 (6-HOUR MERIT MONITOR 미션 §12·§15–§18·§33·§68)

단일 설정 소스. 임의 파일에 바닥값을 흩뿌리지 않는다 (§15).
ENV로 오버라이드 가능하며, 미설정 변수비용(PG수수료·반품준비금 등)은
기본값을 지어내지 않고 ECONOMIC_DATA_INCOMPLETE로 승격한다 (§14).

모드: N1_MERIT_MONITOR_MODE = TEST (프리런치 기본) | LIVE (Owner 별도 go-live 승인 후, §68).
"""
import os

MODE = os.environ.get("N1_MERIT_MONITOR_MODE", "TEST").upper()
assert MODE in ("TEST", "LIVE"), "N1_MERIT_MONITOR_MODE must be TEST or LIVE"

# ── 사이클 (§0) ──
CYCLE_HOURS = 6
CYCLE_TIMES_KST = ("00:00", "06:00", "12:00", "18:00")

# ── 경쟁력 목표 (§12 — 동적 우위, 구 규칙 "무조건 2,000–3,000" 대체) ──
ADVANTAGE_RATE = 0.04
ADVANTAGE_MIN_KRW = 700
ADVANTAGE_MAX_KRW = 3000

# ── 경제 안전바 (§15) ──
MIN_CONTRIBUTION_MARGIN_RATE = float(os.environ.get("N1_MIN_CONTRIBUTION_MARGIN_RATE_OVERRIDE", "0.30"))
MIN_ABSOLUTE_CONTRIBUTION_KRW = int(os.environ.get("N1_MIN_ABSOLUTE_CONTRIBUTION_KRW_OVERRIDE", "5000"))

# ── 가격대별 기여이익 하한 (§16 — 기본 비활성) ──
PRICE_BAND_FLOOR_ENABLED = os.environ.get("N1_PRICE_BAND_CONTRIBUTION_FLOOR", "false").lower() == "true"
PRICE_BAND_FLOORS = [  # (상한 미만, 최소 기여이익)
    (20000, 5000), (40000, 6000), (70000, 8000), (120000, 10000), (float("inf"), 12000),
]

# ── 하락 가드·쿨다운 (§17·§18) ──
MAX_SINGLE_REDUCTION_RATE = 0.10
PRICE_CHANGE_COOLDOWN_HOURS = 24
REMINDER_SUPPRESSION_HOURS = 12  # §23 — X 이후 동일 요청 재발송 억제 (12–24h 폭의 하단)

# ── 유사도 (§7·§8) ──
SIMILARITY_ACTION_THRESHOLD = 90
SIMILARITY_VERIFIED_SAME = 96
SIMILARITY_EXTREMELY_SIMILAR_MAX = 95  # 90–95 구간 = 이중 증거 요구

# ── 가격 표기 (§51) ──
ROUNDING_UNIT_KRW = 100

# ── 고객 배송비 (lib/businessRules.ts 정준값과 일치) ──
CUSTOMER_SHIPPING_FEE_KRW = 3000
FREE_SHIPPING_OVER_KRW = 50000

# ── 판매자 부담 변동비 (§14 — 미설정 시 지어내지 않는다) ──
def _env_float(name):
    v = os.environ.get(name, "").strip()
    return float(v) if v else None

def _env_int(name):
    v = os.environ.get(name, "").strip()
    return int(v) if v else None

VAT_RATE = 0.10                       # 국내 소비자가 부가세 포함 관행 — 순매출 = 가격/1.1
SELLER_SHIPPING_COST_KRW = _env_int("N1_SELLER_SHIPPING_COST_KRW")        # 미설정 가능
PG_VARIABLE_RATE = _env_float("N1_PG_VARIABLE_RATE")                       # 미설정 가능
PG_FIXED_FEE_KRW = _env_int("N1_PG_FIXED_FEE_KRW")                         # 미설정 가능
RETURN_RESERVE_RATE = _env_float("N1_RETURN_RESERVE_RATE")                 # 미설정 가능
OTHER_VARIABLE_COST_KRW = _env_int("N1_OTHER_VARIABLE_COST_KRW")           # 미설정 가능

# ── 교체·FASHN (§32·§33) ──
REPLACEMENT_IMAGE_CREDIT_CAP = _env_int("N1_REPLACEMENT_IMAGE_CREDIT_CAP")  # 미설정 시 별도 비용 승인 필수

# ── 유사상품 비교 캐시 (§5) ──
CACHE_REFRESH_CYCLES = 1  # 활성 고신뢰 매치는 매 사이클 가격/재고 갱신
