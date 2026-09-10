#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — Telegram 메시지 스키마 (미션 §1·§20·§24·§30·§45)

스키마 빌더만 여기 있다 — 실제 전송은 HERMES Master 권한이다 (§47·§51 경계).
모든 스키마는 §66 Telegram QA의 회신 대상이며, approval_request_id가 본문에
기계판독 가능 형태로 포함된다(§21 결정론 결합).
"""


def start_cycle_notice(cycle_id: str, active_products: int) -> str:
    """§1 — 사이클 시작 통지. 사이클당 1회, 품목별 스팸 금지."""
    return (
        "[N°1 판매 제품 메리트 향상 모니터링 시작]\n"
        f"시각: {cycle_id} KST\n"
        f"활성 상품: {active_products}\n"
        "이번 사이클: 배송 상태 + 가격 경쟁력 + 상품 메리트 점검"
    )


def price_adjustment_approval(req: dict, p, verdict) -> str:
    """§20 — 가격 인하 승인 요청. 경제 분석 필수 포함. req는 저장된 승인 레코드(dict)."""
    adv = "열세" if verdict.discount_won else "유지"
    return (
        "[N°1 가격 경쟁력 조정 승인]\n"
        f"N°1: {p['product_id']} / {p['name']}\n"
        f"현재 가격: {verdict.current_n1_price:,}원\n"
        f"비교상품: {p['competitor_product_id']} / {p['competitor_name']}\n"
        f"판매처: {p['retailer']}\n"
        f"가격: {p['competitor_price']:,}원\n"
        f"링크: {p['competitor_url']}\n"
        f"시각 유사도: {p['similarity_score']}%\n"
        f"판정: {p['similarity_label']}\n"
        f"현재 가격 메리트: {adv}\n"
        f"제안 N°1 가격: {verdict.target_n1_price:,}원\n"
        f"인하: -{verdict.discount_won:,}원 (-{verdict.discount_pct:.1%})\n"
        f"조정 후 기여마진율: {verdict.margin_after:.1%}\n"
        f"조정 후 예상 기여이익: {verdict.contribution_after:,.0f}원\n"
        f"판정: 안전\n\n"
        f"승인ID: {req['approval_request_id']}\n"
        "가격을 낮출까요?\n"
        "[O 승인] [X 유지]"
    )


def replacement_review_notice(p) -> str:
    """§24 — 경제 하한 위반 시 '가격을 낮출까요?'가 아니라 교체 검토 통지."""
    return (
        "[N°1 상품 교체 검토]\n"
        f"{p['product_id']}은 {p['retailer']}의 {p['competitor_name']}와 매우 유사하며 "
        "가격경쟁력이 열세입니다.\n"
        "경쟁 가능한 가격까지 낮추면:\n"
        f"예상 마진율: {p['would_margin']:.1%}\n"
        f"예상 기여이익: {p['would_contribution']:,.0f}원\n"
        "N°1 경제성 기준을 충족하지 못합니다.\n"
        "대체상품 탐색을 시작합니다."
    )


def replacement_approval(req: dict, p) -> str:
    """§30 — 교체 승인 요청. 사전 재검증 결과 포함. req는 저장된 승인 레코드(dict)."""
    return (
        "[N°1 상품 교체 승인]\n"
        f"교체 대상: {p['product_id']} / {p['name']}\n"
        "교체 사유: 가격 경쟁력 부족\n"
        f"현재 비교상품: {p['competitor_name']} ({p['retailer']})\n"
        f"기존 상품 가격: {p['current_price']:,}원\n"
        f"안전한 최저 판매가: {p['safe_min_price']:,}원\n"
        "경제성: 기준 미달\n\n"
        f"대체 후보: {p['candidate_id']} / {p['candidate_name']}\n"
        f"공급처: {p['candidate_supplier']}\n"
        "무재고/B2B 배송대행: PASS\n"
        f"도매가: {p['candidate_cost']:,}원\n"
        f"예정 N°1 판매가: {p['candidate_price']:,}원\n"
        f"예상 기여마진율: {p['candidate_margin']:.1%}\n"
        f"예상 기여이익: {p['candidate_contribution']:,.0f}원\n"
        "경쟁몰 사전 재검증: PASS\n"
        f"유사 최저 경쟁가: {p['candidate_competitor_price']:,}원\n\n"
        f"트렌드 적합: {p['trend_cluster']}\n"
        f"기존 추천 코디: {p.get('pair_summary', '없음')}\n"
        f"대체 후 코디 적합: {p.get('pair_fit', 'NA')}\n\n"
        f"승인ID: {req['approval_request_id']}\n"
        "교체할까요?\n"
        "[O 교체] [X 유지]"
    )


def end_cycle_report(cycle_id: str, s: dict) -> str:
    """§45 — 사이클 종료 보고. PDF 첨부는 HERMES 전송 계약(§43)이다."""
    return (
        "[N°1 판매 제품 메리트 향상 모니터링 완료]\n"
        f"시각: {cycle_id} KST\n"
        f"점검: {s['reviewed']}/60\n"
        f"가격경쟁력 정상: {s['competitive']}\n"
        f"가격 조정 검토: {s['price_candidates']}\n"
        f"상품 교체 검토: {s['replacement_candidates']}\n"
        f"Owner 승인 대기: {s['pending']}\n"
        f"실행된 가격 수정: {s['price_changes']}\n"
        f"실행된 상품 교체: {s['replacements']}\n"
        f"배송 상태 변경: {s['shipping_changes']}\n\n"
        f"첨부: {s['pdf_name']}"
    )


def partial_failure(cycle_id: str, done: int, failed, cause: str, retry: str) -> str:
    """§60 — 부분 실패 보고. PASS로 보고하지 않는다."""
    return (
        "[N°1 메리트 모니터링 부분 실패]\n"
        f"Cycle: {cycle_id}\n"
        f"완료: {done}/60\n"
        f"실패: {failed}\n"
        f"원인: {cause}\n"
        f"재시도: {retry}"
    )
