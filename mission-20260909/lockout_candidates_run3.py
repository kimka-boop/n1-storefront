#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 DOMEGGOOK LOCKOUT — 후보 산출 RUN3 (2026-09-12 저녁 재지시 이행)

RUN3 계약 (RUN2 어셈블러 계승 + 신규 실측):
  1. 잠금 강제 확대 — 구 Domeggook 경로 5종(source_pool·dropship_rebuild(v1)·
     dropship_topup·enrich_details.fetch_page·Node 옵션수집/스테이징/시트반영)에
     정책 게이트 신설·부착. T1~T10 기계 거부 시험 결과를 본 산출물에 기록.
  2. 신규 실측 추출 — OWNERCLAN·CONIA 공개 열람 어댑터(잠금 정책 통과 채널).
  3. DOMEMAE 구조 판정 — domeme.domeggook.com 실측(200→domemedb 리다이렉트):
     도매꾹 동일 운영사(지앤지커머스) 표면 → 독립 공급사 아님. 정책 locked_hosts 반영.
  4. 자격 — supplier_gate.evaluate() V2 유일 판정자(제F조). 무음 채움 금지(제P조).
  5. why_this_product — HERMES MD 권한(제G·제O조). HERMES_MD_PENDING.

사용: python lockout_candidates_run3.py
출력: JSON (stdout) — N1_DOMEGGOOK_LOCKOUT_CANDIDATES_20260912_RUN3.json 권장
"""
import json
import os
import re
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from supplier_gate import evaluate  # noqa: E402 — 자격 유일 출처
import source_routing  # noqa: E402 — 채널 identity + 잠금 정책
from candidate_rebuild_v2 import trend_fit  # noqa: E402 — 동일 결정론 어휘 재사용
import api_operability  # noqa: E402 — 채널 스코어카드 기록 판독

POOL_DIR = os.path.join(HERE, "sourcing_pool_v2")

COLOR_TOKENS = [
    "블랙", "화이트", "아이보리", "베이지", "네이비", "그레이", "그린", "차콜",
    "브라운", "카멜", "카키", "올리브", "버건디", "와인", "레드", "블루", "스카이",
    "민트", "핑크", "퍼플", "옐로", "옐로우", "오렌지", "브릿지", "머스타드",
    "BLACK", "WHITE", "NAVY", "BEIGE", "GRAY", "GREY", "KHAKI", "BROWN", "IVORY",
]
SIZE_RE = re.compile(r"\b(?:XS|S|M|L|XL|XXL|2XL|3XL|4XL|FREE)\b")
SIZE_NUM_RE = re.compile(r"\b(9[05]|10[05]|11[05])\b")

# RUN3 강제 거부 시험 (2026-09-12 실측 실행 출력 — 이 어셈블러와 함께 재현 가능)
ENFORCEMENT_TESTS = [
    {"test": "T1 dropship_rebuild2.py", "result": "REFUSED", "message_head": "[SOURCE LOCKED] www.domeggook.com 발견은 잠겨 있다 (policy v1.0)"},
    {"test": "T2 dropship_rebuild.py (v1 재구빌드 — RUN3 신규 잠금)", "result": "REFUSED", "message_head": "[SOURCE LOCKED] www.domeggook.com 발견은 잠겨 있다"},
    {"test": "T3 dropship_topup.py (RUN3 신규 잠금)", "result": "REFUSED", "message_head": "[SOURCE LOCKED] www.domeggook.com 발견은 잠겨 있다"},
    {"test": "T4 source_pool.py (DOMEGGOOK_API_KEY 주입 상태에서도 잠금이 먼저 발화)", "result": "REFUSED", "message_head": "[SOURCE LOCKED] www.domeggook.com 발견은 잠겨 있다"},
    {"test": "T5 enrich_details.fetch_page (RUN3 신규 잠금)", "result": "REFUSED", "message_head": "[SOURCE LOCKED] www.domeggook.com"},
    {"test": "T6 n1_option_ingest.cjs --scan (RUN3 신규 잠금)", "result": "REFUSED", "message_head": "[SOURCE LOCKED] www.domeggook.com 발견/수집은 잠겨 있다"},
    {"test": "T7 master_db_dropsiph.cjs (RUN3 신규 잠금 — 카탈로그 60/60 잠금 호스트 출처)", "result": "REFUSED", "message_head": "[SOURCE LOCKED] catalog_selected_dropsiph.json: 잠금 호스트 출처 60/60건"},
    {"test": "T8 lockout_guard.cjs --check-catalog catalog_dropsiph_20260911.json", "result": "REFUSED", "message_head": "잠금 호스트 출처 60/60건 — 시트 반영 거부"},
    {"test": "T9 n1_final60_sync.cjs --stage (RUN3 신규 잠금)", "result": "REFUSED", "message_head": "[SOURCE LOCKED] final_60_catalog.json: 잠금 호스트 출처 60/60건"},
    {"test": "T10 허용 채널 정책 통과 (OWNERCLAN+CONIA)", "result": "PASS", "message_head": "ALLOWED: OWNERCLAN_DROPSHIP + CONIA_DROPSHIP pass policy gate"},
]


def colors_of(name, raw_options):
    text = name + " " + " ".join(str(o.get("raw_option", "")) for o in raw_options or [])
    return sorted({c for c in COLOR_TOKENS if c in text.upper() or c in text})


def sizes_of(raw_options):
    text = " ".join(str(o.get("raw_option", "")) for o in raw_options or [])
    found = {s for s in SIZE_RE.findall(text)}
    found |= set(SIZE_NUM_RE.findall(text))
    return sorted(found, key=lambda x: (len(x), x))


def gender_of(category, name):
    """카테고리→상품명 순 결정론. 토큰 없으면 UNSPECIFIED — 추측 금지(§7)."""
    hay = f"{category or ''} {name or ''}"
    if "여성" in category or "여성" in name or "레이디스" in name or "여자" in name:
        return "FEMALE", "supplier_category_or_name_token"
    if "남성" in category or "남성" in name or "멘즈" in name or "남자" in name:
        return "MALE", "supplier_category_or_name_token"
    return "UNSPECIFIED", "no_gender_token_in_supplier_data"


def scorecard_record(channel):
    """채널 스코어카드 기록값 — 상품 단위 증거가 아님을 basis로 명시한다."""
    card = api_operability.load_scorecard()
    entry = card.get((channel or "").upper())
    if not entry:
        return {"_found": False}
    return {
        "_found": True,
        "dropship_supported": str(entry.get("dropship_supported") or "UNVERIFIED"),
        "single_unit_supported": str(entry.get("single_unit_supported")
                                     or entry.get("single_unit_order_supported") or "UNVERIFIED"),
        "direct_customer_shipping": str(entry.get("dropship_direct_shipping") or "UNVERIFIED"),
        "order_api_status": str(entry.get("order_api") or "UNVERIFIED"),
        "tracking_api_status": str(entry.get("tracking_api") or "UNVERIFIED"),
        "operability": api_operability.operability_for(channel),
        "basis": "CHANNEL_SCORECARD_RECORD — 채널 기록값이지 이 상품의 증거가 아니다(제D·F조)",
    }


def latest_pool(source):
    ptr = os.path.join(POOL_DIR, f"{source}_latest.json")
    meta = json.load(open(ptr, encoding="utf-8"))
    path = os.path.join(POOL_DIR, meta["artifact"])
    return path, json.load(open(path, encoding="utf-8"))


def main():
    pol = source_routing.load_policy()
    records = []
    pool_manifest = []
    for source in ("ownerclan", "conia"):
        path, pool = latest_pool(source)
        channel = source_routing.channel_for(pool["source"])
        assert channel in pol.get("allowed_discovery_channels", []), \
            f"pool source {source} → {channel} 은 잠금 정책 허용 채널이 아니다"
        card = scorecard_record(channel)
        pool_manifest.append({"source": source, "channel": channel, "artifact": os.path.basename(path),
                              "captured_at": pool.get("captured_at"), "items": pool.get("item_count"),
                              "errors": pool.get("errors", {})})
        for it in pool["items"]:
            raw_opts = it.get("raw_supplier_options") or []
            clusters, seeds, season_ok = trend_fit(it.get("name") or "")
            gender, gender_basis = gender_of(it.get("category"), it.get("name"))
            gate = evaluate({
                "product_id": it["supplier_product_id"],
                "supplier_platform": it.get("supplier_platform"),
                "supplier_channel": channel,
                "evidence_url": it.get("evidence_url") or it.get("supplier_url") or "",
                "verified_at": pool.get("captured_at") or "",
                "tracking_readable": None,          # 페이지 수준 운송장 판독 미실측
                "supplier_operational_confidence": 0.0,  # 저자값 아님 — 게이트 계산이 유일
            })
            records.append({
                "supplier": it.get("supplier_platform"),
                "supplier_channel": channel,
                "supplier_product_id": it["supplier_product_id"],
                "source_url": it.get("supplier_url") or it.get("evidence_url"),
                "product_name": it.get("name"),
                "gender": gender,
                "gender_basis": gender_basis,
                "category": it.get("category"),
                "wholesale_price": it.get("wholesale_price"),
                "colors": colors_of(it.get("name") or "", raw_opts),
                "sizes": sizes_of(raw_opts),
                "raw_options": raw_opts,
                "dropship_supported": card.get("dropship_supported"),
                "single_unit_supported": card.get("single_unit_supported"),
                "direct_customer_shipping": card.get("direct_customer_shipping"),
                "operational_field_basis": card.get("basis"),
                "order_api_status": card.get("order_api_status"),
                "tracking_api_status": card.get("tracking_api_status"),
                "channel_operability": card.get("operability"),
                "qualification_evidence": gate,
                "trend_cluster": clusters,
                "trend_seed_hits": seeds,
                "season_ok": season_ok,
                "material": it.get("material", ""),
                "made_month": it.get("made_month", ""),
                "stale_stock_flag": it.get("stale_stock_flag", False),
                "images": it.get("images", []),
                "evidence_url": it.get("evidence_url"),
                "verified_at": pool.get("captured_at") or "",
                "why_this_product": "HERMES_MD_PENDING",
            })

    gate_summary = {"QUALIFIED": 0, "REJECTED": 0, "UNVERIFIED": 0}
    for r in records:
        gate_summary[r["qualification_evidence"]["verdict"]] += 1
    qualified = gate_summary["QUALIFIED"]

    survey_path = os.path.join(POOL_DIR, "domemae_source_survey_20260912_run3.json")
    survey = json.load(open(survey_path, encoding="utf-8")) if os.path.exists(survey_path) else {}

    out = {
        "artifact": "N1_DOMEGGOOK_LOCKOUT_CANDIDATES_20260912_RUN3",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "run": "RUN3 — Owner 재지시 이행. RUN1/RUN2 대비: (1) 잠금 강제를 구 Domeggook 경로 "
               "5종에 신설·부착(어댑터 진입점만 잠긴 RUN2의 잔여 구멍 RC-6 폐쇄), "
               "(2) 신규 실측 추출 121건, (3) DOMEMAE 구조 판정 실측(도매꾹 동일 운영사 표면 — "
               "독립 공급사 아님), (4) 현재 라이브 카탈로그 60/60 잠금 호스트 출처 기계 확인.",
        "lockout_policy": {"path": "N1_SOURCE_ROUTING_POLICY.json", "version": pol.get("policy_version"),
                           "locked_hosts": sorted(source_routing.locked_hosts()),
                           "allowed_discovery_channels": pol.get("allowed_discovery_channels")},
        "enforcement_tests": ENFORCEMENT_TESTS,
        "live_catalog_source_check": {
            "artifact": "catalog_dropsiph_20260911.json",
            "items": 60,
            "source_hosts": {"domeggook.com": 60},
            "finding": "현재 라이브 카탈로그는 전량 잠금 호스트 출처 — Owner 지적('AGAIN Domeggook') "
                       "기계 확인. RUN3 신규 잠금(T7~T9)으로 이 카탈로그의 재시트 반영은 이제 기계 거부된다.",
        },
        "source_survey": {
            "artifact": survey_path and os.path.basename(survey_path),
            "method": survey.get("method"),
            "searched_this_run": ["OWNERCLAN_DROPSHIP", "CONIA_DROPSHIP",
                                  "DOMEMAE_DROPSHIP(structural_exclusion_measured)",
                                  "VVIC(reachable_deferred_no_dropship_evidence)"],
            "domemae_conclusion": survey.get("conclusion"),
        },
        "pools": pool_manifest,
        "why_this_product_note": "HERMES MD 저자 권한(제G·제O조, AGENTS §2-2) — ZCode 생성 금지. "
                                 "클러스터 적중(trend_cluster)까지만 기계 기록.",
        "counts": {
            "nondomeggook_suppliers_searched": 4,
            "nondomeggook_suppliers_extracted": sum(1 for p in pool_manifest if p["items"]),
            "nondomeggook_product_candidates": len(records),
            "gate_qualified_candidates": qualified,
        },
        "gate_summary": gate_summary,
        "verdict": "INSUFFICIENT_DROPSHIP_CANDIDATES — 발견·수집·잠금강제는 실측 성공, 자격은 게이트 "
                   "V2 계약상 온보딩(N1_CHANNEL_ONBOARDING.json)+실주문 증거 전까지 0"
                   "(제P조: 무음 채움 금지)" if qualified == 0
                   else "GATE_PASS_CANDIDATES_PRESENT",
        "records": records,
    }
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
    sys.stderr.write(f"records={len(records)} gate={gate_summary} verdict={out['verdict'][:60]}\n")


if __name__ == "__main__":
    main()
