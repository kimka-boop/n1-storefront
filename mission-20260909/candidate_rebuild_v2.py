#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 CANDIDATE REBUILD V2 — TREND+PRODUCT+SUPPLIER FIT 후보 재구축 퍼널

Source Failure Audit §6 재시작 조건의 "후보 집합 재구축" 단계. 비(非)도매꾹
지속 풀(sourcing_pool_v2/)을 입력받아:

  1) TREND FIT  — N1_TREND_EVIDENCE 10 클러스터 어휘와 상품명 정합 스코어링
                  (결정론적 규칙 — LLM 추론 아님, §27 원칙 준수)
  2) PRODUCT    — 가격·옵션·데이터 완전성 기본 검사 (§6 데이터 파이프라인)
  3) SUPPLIER   — supplier_gate.evaluate() 발행 하드 게이트 판정

정직 계약: 운영모델 증거(온보딩 후 거래구조)가 없는 한 게이트는 UNVERIFIED를
내고 publish_ready 후보는 0이다. 이것은 실패가 아니라 §7(No guessing)의
요구 상태이며, 온보딩 완료 시 증거 필드만 채우면 동일 퍼널이 재판정한다.

사용: python candidate_rebuild_v2.py
출력: 후보 JSON (stdout) — 셸 리다이렉션으로 저장
"""
import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from supplier_gate import evaluate  # noqa: E402 — 발행 게이트는 이 퍼널의 유일 판정자
import source_routing  # noqa: E402 — 채널 정체 매핑 + 발견 라우팅 정책 (2026-09-12 RC-3 수정)

HERE = os.path.dirname(os.path.abspath(__file__))

# 트렌드 클러스터 어휘 — N1_TREND_EVIDENCE.json statement의 결정론 키워드 사상.
# 상품명(공급사 원문)에서 직접 매칭한다. 추측성 조합 금지 — 이름에 실재하는 어휘만.
CLUSTER_LEXICON = {
    "T01": ["슬림", "스트레이트", "테이퍼드"],
    "T02": ["니트", "가디건", "카디건", "터틀넥", "브이넥", "집업", "니트조끼", "베스트"],
    "T04": ["브라운", "카멜", "초콜릿", "버건디", "올리브", "와인"],
    "T05": ["워싱", "빈티지", "피그먼트", "톤다운", "오버다이"],
    "T06": ["셔츠", "옥스퍼드", "블라우스"],
    "T07": ["체크", "타탄", "버팔로"],
    "T08": ["울", "기모", "플리스", "방한", "코트", "패딩", "다운"],
    "T09": ["블랙", "블랙핏"],
    "T10": ["스커트", "미디", "펜슬"],
}

MERCH_SEEDS = [  # F/W 머천다이징 시드 — source_pool KEYWORDS 계승(플랫폼 중립)
    "니트", "가디건", "셔츠", "블라우스", "데님", "청", "슬랙스", "팬츠", "바지",
    "스커트", "맨투맨", "스웨트셔츠", "후드", "코트", "점퍼", "패딩", "집업",
]

EXCLUDE_TOKENS = ["반팔", "여름", "냉감", "쿨링", "나시", "반바지", "민소매"]  # 계절 비정합


def trend_fit(name):
    """이름 토큰 정합 — 결정론. 리턴: (clusters, seed_hits, season_ok)."""
    hits = sorted({c for c, kws in CLUSTER_LEXICON.items() if any(k in name for k in kws)})
    seeds = [s for s in MERCH_SEEDS if s in name]
    season_ok = not any(t in name for t in EXCLUDE_TOKENS)
    return hits, seeds, season_ok


def load_latest_pools():
    pools = []
    for src in ("ownerclan", "conia"):
        ptr = os.path.join(HERE, "sourcing_pool_v2", f"{src}_latest.json")
        if os.path.exists(ptr):
            meta = json.load(open(ptr, encoding="utf-8"))
            path = os.path.join(HERE, "sourcing_pool_v2", meta["artifact"])
        else:  # latest 포인터 없으면 최신 타임스탬프 아티팩트
            cands = sorted(glob.glob(os.path.join(HERE, "sourcing_pool_v2", f"{src}_pool_*.json")))
            if not cands:
                continue
            path = cands[-1]
        pools.append(json.load(open(path, encoding="utf-8")))
    return pools


def main():
    # ── 2026-09-12 근본원인 수정(RC-3) — 채널 정체 스탬프.
    #    어댑터는 supplier_channel을 채우지 않는다(운영모델 무추측 §7) — 그 결과
    #    게이트가 전 후보를 UNKNOWN으로 기각해 비도매꾹 채널 판정 자체가 무효였다.
    #    source_id→채널은 정체(identity) 매핑이며 운영 판정이 아니다 —
    #    source_routing.SOURCE_CHANNEL_MAP (잠금 정책과 같은 계층) 사용.
    pools = load_latest_pools()
    if not pools:
        sys.stderr.write("NO POOLS — run source adapters first\n")
        sys.exit(1)
    candidates = []
    for pool in pools:
        channel = source_routing.channel_for(pool["source"])
        for it in pool["items"]:
            name = it.get("name") or ""
            clusters, seeds, season_ok = trend_fit(name)
            price = it.get("wholesale_price")
            data_ok = bool(name) and price is not None and it.get("option_count", 0) >= 1 \
                and bool(it.get("images"))
            trend_score = len(clusters) * 2 + len(seeds) + (1 if season_ok else -2)
            gate = evaluate({
                "product_id": it["supplier_product_id"],
                "supplier_platform": it["supplier_platform"],
                "supplier_channel": it.get("supplier_channel") or channel,
                "evidence_url": it.get("supplier_url") or it.get("evidence_url") or "",
                "verified_at": pool.get("captured_at") or "",
                "tracking_readable": None,
                "supplier_operational_confidence": 0.0,  # 운영 증거 전무 — 온보딩 전 0 (§7)
            })
            candidates.append({
                "product_id": f"{pool['source']}:{it['supplier_product_id']}",
                "source_id": pool["source_registry_id"],
                "supplier_platform": it["supplier_platform"],
                "supplier_channel": it.get("supplier_channel") or channel,
                "supplier_product_id": it["supplier_product_id"],
                "supplier_url": it["supplier_url"],
                "name": name,
                "category": it.get("category"),
                "wholesale_price": price,
                "option_count": it.get("option_count"),
                "stock_or_availability_readable": it.get("stock_or_availability_readable"),
                "trend_clusters": clusters,
                "merch_seed_hits": seeds,
                "season_ok": season_ok,
                "trend_score": trend_score,
                "product_data_complete": data_ok,
                "supplier_gate": gate,
                "publish_ready": gate["verdict"] == "QUALIFIED",  # 게이트 유일 판정
                "evidence_url": it["evidence_url"],
            })
    by_gate = {"QUALIFIED": 0, "REJECTED": 0, "UNVERIFIED": 0}
    for c in candidates:
        by_gate[c["supplier_gate"]["verdict"]] += 1
    trend_pass = [c for c in candidates if c["trend_clusters"] and c["season_ok"]
                  and c["product_data_complete"]]
    out = {
        "funnel_version": "V2",
        "generated_at": max((p["captured_at"] for p in pools), default=""),
        "pool_sources": [{"source": p["source"], "captured_at": p["captured_at"],
                          "items": p["item_count"], "method": p["method"]} for p in pools],
        "summary": {
            "pool_items": len(candidates),
            "trend_fit_pass": len(trend_pass),
            "supplier_gate": by_gate,
            "publish_ready": by_gate["QUALIFIED"],
            "verdict": "INSUFFICIENT_DROPSHIP_CANDIDATES" if by_gate["QUALIFIED"] == 0
                       else "GATE_PASS_CANDIDATES_PRESENT",
            "blocked_on": "공급사 채널 온보딩(도매매/오너클랜 API) 후 상품 단위 거래구조 증거 수집 — Owner/HERMES 액션",
        },
        "candidates": candidates,
    }
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(out, sys.stdout, ensure_ascii=False)
    sys.stderr.write(
        f"pool={len(candidates)} trend_pass={len(trend_pass)} gate={by_gate} "
        f"verdict={out['summary']['verdict']}\n")


if __name__ == "__main__":
    main()
