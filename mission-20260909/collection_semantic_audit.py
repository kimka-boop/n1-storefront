#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 COLLECTION SEMANTIC AUDIT — 구조·추적성·페어 일괄 감사 (Semantic Correction §5·§8·§9·§14·§18·§19)

입력(읽기전용):
  1) 라이브 시트 덤프      : ops/collection_dump.cjs > collection_dump.json
  2) 선정 카탈로그         : mission-20260909/final_60_catalog.json (cluster_ids)
  3) 트렌드 클러스터 맵    : (reports ws) N1_TREND_CLUSTER_MAP.json (73 evidence → cluster)
  4) 공급사 게이트 판정    : (reports ws) N1_SUPPLIER_GATE_VERDICT.json

정직 규칙:
  - 구조 불변식은 성별 피스 수만 검사한다(20/20/20=60). 추천 코디 수는 검사 대상이 아니다.
  - 증거 체인은 클러스터 수준에서만 주장한다 — 제품→증거 직접 연결을 조작하지 않는다.
  - 페어 판정에 목표치를 넣지 않는다. PASS/REPAIR/REMOVE만 출력.

사용: python collection_semantic_audit.py <dump.json> <catalog.json> <cluster_map.json> <gate_verdict.json>
출력: 감사 JSON (stdout)
"""
import json
import sys
from collections import Counter

SCOPE_BY_GENDER = {"MALE", "FEMALE", "GENDERLESS"}
PAIR_THRESHOLD = 68  # N1_PAIRING_POLICY_V1
TOP_CAT, BOTTOM_CAT = "의류-상의", "의류-하의"
STRUCTURE = {"MALE": 20, "FEMALE": 20, "GENDERLESS": 20, "TOTAL": 60}


def main():
    dump_p, catalog_p, tmap_p, gate_p = sys.argv[1:5]
    dump = json.load(open(dump_p, encoding="utf-8"))
    catalog = {c["product_id"]: c for c in json.load(open(catalog_p, encoding="utf-8"))["catalog"]}
    tmap = json.load(open(tmap_p, encoding="utf-8"))["records"]
    gate = {v["product_id"]: v for v in json.load(open(gate_p, encoding="utf-8"))["verdicts"]}

    products = dump["products"]
    # ── 1. 구조 불변식 (§6·§19) — 성별 피스 수만이 하드 불변식이다 ──
    g = Counter(p["성별"] for p in products)
    structure = {
        "MEN": {"count": g.get("MALE", 0), "target": 20, "pass": g.get("MALE", 0) == 20},
        "WOMEN": {"count": g.get("FEMALE", 0), "target": 20, "pass": g.get("FEMALE", 0) == 20},
        "GENDERLESS": {"count": g.get("GENDERLESS", 0), "target": 20, "pass": g.get("GENDERLESS", 0) == 20},
        "TOTAL": {"count": len(products), "target": 60, "pass": len(products) == 60},
    }
    structure["verdict"] = "PASS" if all(structure[k]["pass"] for k in ("MEN", "WOMEN", "GENDERLESS", "TOTAL")) else "FAIL"
    structure["note"] = "추천 코디 수는 이 판정과 무관 (semantic correction §19)"

    # ── 2. why_this_product 중복 검사 (§10 — duplicated filler 금지) ──
    why_dup = {w: c for w, c in Counter(p["선정이유"] for p in products).items() if c > 1}
    why_dup_ids = [p["상품ID"] for p in products if why_dup.get(p["선정이유"])]

    # ── 3. 제품 단위 감사 (§18) + 추적성 체인 (§9) ──
    # 클러스터 → evidence ids 역색인 (제품-증거 연결은 클러스터 수준만 주장)
    cluster_ev = {}
    for r in tmap:
        mc = r.get("mapped_clusters")
        cl = mc if isinstance(mc, list) else [c.strip() for c in str(mc or "").split(",")]
        for c in cl:
            if c.startswith("T"):
                cluster_ev.setdefault(c, []).append(r["evidence_id"])
    per_product = []
    for p in products:
        pid = p["상품ID"]
        cat = catalog.get(pid, {})
        clusters = cat.get("cluster_ids", [])
        ev_ids = sorted({e for c in clusters for e in cluster_ev.get(c, [])})
        src_names = sorted({r["source_name"] for r in tmap
                            if any(e in ev_ids for e in [r["evidence_id"]])})
        gv = gate.get(pid, {})
        detail_unknown = sum(1 for h in ("소재", "세탁정보", "실측사이즈", "두께감",
                                         "신축성", "비침", "안감", "핏감", "제조자", "제조연월")
                             if p.get(h) == "UNKNOWN")
        per_product.append({
            "product_id": pid,
            "gender": p["성별"],
            "top_bottom": "TOP" if p["카테고리"] == TOP_CAT else "BOTTOM",
            "name": p["상품명"],
            "retail_price": int(p["판매가"]),
            "trend_cluster_ids": clusters,
            "trend_evidence_ids": ev_ids,
            "trend_source_names": src_names,
            "trend_evidence_pass": bool(clusters) and bool(ev_ids),
            "selection_reason_present": bool(p["선정이유"].strip()),
            "selection_reason_source": p.get("선정이유출처", ""),
            "why_this_product": "PASS" if p["선정이유"].strip() and pid not in why_dup_ids
                                else ("REPAIR_DUPLICATED" if pid in why_dup_ids else "FAIL"),
            "supplier_gate_verdict": gv.get("verdict", "UNVERIFIED"),
            "supplier_fit": "PENDING" if gv.get("verdict") != "QUALIFIED" else "PASS",
            "product_data": "PARTIAL" if detail_unknown else "PASS",
            "detail_unknown_fields": detail_unknown,
            "stock_status": p["재고상태"],
            "color_options": p["색상옵션"],
            "pair_ids": [],
        })
    by_id = {r["product_id"]: r for r in per_product}

    # ── 4. 페어 감사 (§14 — 목표치 없음, 품질만) ──
    pair_rows = dump["pairs"]
    pair_audit = []
    for pr in pair_rows:
        if pr.get("tier") == "BELOW_THRESHOLD":
            pair_audit.append({"pair_id": pr["pair_id"], "verdict": "REMOVE",
                               "reason": "BELOW_THRESHOLD — primary 노출 금지 정책 유지 (§46)",
                               "in_customer_view": False})
            continue
        top, bot = by_id.get(pr["top_product_id"]), by_id.get(pr["bottom_product_id"])
        checks, reasons = {}, []
        checks["scope_consistent"] = (top and bot and top["gender"] == pr["collection_scope"]
                                      and bot["gender"] == pr["collection_scope"])
        checks["top_bottom_correct"] = (top and bot and top["top_bottom"] == "TOP"
                                        and bot["top_bottom"] == "BOTTOM")
        checks["threshold_pass"] = int(pr.get("pair_score_internal") or 0) >= PAIR_THRESHOLD
        checks["tier_valid"] = pr.get("tier") in ("BEST_MATCH", "SECONDARY")
        checks["cluster_relation"] = bool(pr.get("trend_clusters", "").strip())
        checks["reason_present"] = bool(pr.get("pair_reason_short", "").strip())
        checks["products_exist"] = top is not None and bot is not None
        if not checks["scope_consistent"]:
            reasons.append("scope/gender 불일치")
        if not checks["top_bottom_correct"]:
            reasons.append("상의/하의 역 관계 오류")
        if not checks["threshold_pass"]:
            reasons.append(f"스코어 미달(<{PAIR_THRESHOLD})")
        if not checks["cluster_relation"]:
            reasons.append("트렌드 클러스터 관계 부재")
        styling_pass = all(checks.values())
        pair_audit.append({
            "pair_id": pr["pair_id"],
            "scope": pr["collection_scope"],
            "top": pr["top_product_id"], "bottom": pr["bottom_product_id"],
            "tier": pr.get("tier"), "score": int(pr.get("pair_score_internal") or 0),
            "trend_clusters": pr.get("trend_clusters", ""),
            "checks": checks,
            "styling_verdict": "PASS" if styling_pass else "REPAIR",
            "supplier_status": "PENDING — 양품 모두 UNVERIFIED (온보딩 전)",
            "verdict": ("PASS" if styling_pass else "REPAIR"),
            "reasons": reasons,
            "in_customer_view": True,
        })
        for ref in (pr["top_product_id"], pr["bottom_product_id"]):
            if ref in by_id:
                by_id[ref]["pair_ids"].append(pr["pair_id"])

    active_pairs = [a for a in pair_audit if a["in_customer_view"]]
    audit = {
        "audited_at": dump["dumped_at"],
        "terminology": {
            "TOTAL_PIECES": 60, "MEN_PIECES_TARGET": 20, "WOMEN_PIECES_TARGET": 20,
            "GENDERLESS_PIECES_TARGET": 20,
            "RECOMMENDED_PAIR_COUNT": "DERIVED — 목표 없음 (semantic correction 2026-09-11)",
        },
        "structure": structure,
        "recommended_pair_count": len(active_pairs),  # 파생값 — 정보 제공용
        "summary": {
            "products": len(per_product),
            "trend_evidence_pass": sum(1 for r in per_product if r["trend_evidence_pass"]),
            "why_pass": sum(1 for r in per_product if r["why_this_product"] == "PASS"),
            "why_repair_duplicated": len(why_dup_ids),
            "supplier_qualified": sum(1 for r in per_product if r["supplier_fit"] == "PASS"),
            "pairs_total_rows": len(pair_rows),
            "pairs_active": len(active_pairs),
            "pairs_pass": sum(1 for a in active_pairs if a["verdict"] == "PASS"),
            "pairs_repair": sum(1 for a in active_pairs if a["verdict"] == "REPAIR"),
            "pairs_removed_below_threshold": sum(1 for a in pair_audit if a["verdict"] == "REMOVE"),
        },
        "per_product": per_product,
        "pair_audit": pair_audit,
    }
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(audit, sys.stdout, ensure_ascii=False, indent=1)
    sys.stderr.write(json.dumps(audit["summary"], ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
