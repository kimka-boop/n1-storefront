#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — TEST_ONLY 사이클 실행기 (미션 §48·§49·§66·§68)

§48: 서비스 출시 전 ZCode+HERMES는 완전한 TEST_ONLY 사이클 1회를 실행한다.
라이브 프로덕션 데이터를 수정하지 않는다. 본 실행기는 config.MODE != "TEST"에서
시나리오 실행을 거부한다 — LIVE 모드 사이클은 HERMES 전용 권한이다 (§0·§61·§68).

시나리오 (§48):
  Case A 경쟁 유지        → COMPETITIVE, 무행동
  Case B 열세 + 인하 가능 → PRICE_ADJUSTMENT_CANDIDATE → O → staged price 갱신 시뮬레이션
  Case C 열세 + 하한 위반 → REPLACEMENT_CANDIDATE → 교체 탐색 → 후보 사전 재검증 → O → staged 교체
  Case D 페어 포함 교체   → 페어 호환 평가 포함
  Case E 소유자 X         → 무변경
경제 케이스 (§49 CASE 1–4)는 tests_merit_monitor.py에서 단위 시험된다.

아웃풋: 사이클 JSON(stdout) + sqlite 상태 + 사이클 PDF. 전부 TEST_ONLY 표기.
"""
import json
import sys
from pathlib import Path

from . import config, economics, price_policy, similarity
from . import approval as appr
from . import messages
from .monitor_store import MonitorStore

HERE = Path(__file__).resolve().parent


def _comp(rid, price, shipping, score, basis="VISION", orderable=True, retailer="TESTMALL",
          url=None):
    return similarity.Comparable(
        retailer=retailer, competitor_product_id=rid, url=url or ("https://TESTMALL.example/item/" + rid),
        price=price, shipping=shipping,
        orderable=orderable, visual_similarity_score=score, attribute_similarity_score=score,
        comparison_basis=basis, evidence_ref=f"TEST_ONLY://{rid}", observed_at="2026-09-11 TEST")


def run_test_cycle(cycle_id: str, test_cost_overrides: dict):
    """§48 시나리오 사이클. test_cost_overrides: TEST 비용 가정(명시 선언분만)."""
    assert config.MODE == "TEST", "TEST_ONLY 실행기 — LIVE 모드에서 실행 거부 (§68)"

    store = MonitorStore()
    ast = appr.ApprovalStore()

    # TEST 비용 가정 — 운영값이 아니라 시험 선언값이다 (§14 정직 경계)
    for k, v in test_cost_overrides.items():
        setattr(config, k, v)
    have_costs = all(getattr(config, k) is not None for k in
                     ("SELLER_SHIPPING_COST_KRW", "PG_VARIABLE_RATE", "PG_FIXED_FEE_KRW",
                      "RETURN_RESERVE_RATE", "OTHER_VARIABLE_COST_KRW"))
    assert have_costs, "TEST 비용 가정 미선언 — ECONOMIC_DATA_INCOMPLETE 시험 불가"

    events = []
    notices = []

    # ── 사이클 시작 통지 (§1) ──
    notices.append(("start", messages.start_cycle_notice(cycle_id, 5)))

    products = [
        # (pid, name, n1_price, cost, comparable, pair)
        ("N1-A", "경쟁 유지 티셔츠", 29800, 9000, _comp("C-A", 34000, 2500, 97), None),
        ("N1-B", "가격 조정 대상 셔츠", 39800, 12000, _comp("C-B", 37500, 0, 97), None),
        ("N1-C", "하한 위반 바지", 15000, 6500, _comp("C-C", 11900, 2500, 98), None),
        ("N1-D", "페어 포함 니트", 55000, 44000, _comp("C-D", 42000, 0, 96), "PAIR-MA-01 상대 PRD-N1-14"),
        ("N1-E", "X 응답 케이스 후드", 49000, 15000, _comp("C-E", 46500, 0, 99), None),
    ]

    summary = {"reviewed": 0, "competitive": 0, "price_candidates": 0, "replacement_candidates": 0,
               "pending": 0, "price_changes": 0, "replacements": 0, "shipping_changes": 0,
               "pdf_name": f"N1_MERIT_MONITOR_{cycle_id.replace(':', '')}.pdf"}

    for pid, name, n1_price, cost, comp, pair in products:
        summary["reviewed"] += 1
        rec = {"product_id": pid, "current_n1_price": n1_price,
               "last_competitor_check_at": "TEST", "pair_impact": pair or "NONE",
               "last_monitor_cycle_id": cycle_id, "monitor_status": "OK"}
        verdict = price_policy.evaluate_price(pid, n1_price, cost, comp)
        elig, tier, _ = similarity.action_eligible(comp, corroborations=1)
        rec.update({"best_competitor_name": comp.competitor_product_id,
                    "best_competitor_price": comp.price, "best_competitor_shipping": comp.shipping,
                    "best_competitor_effective_price": similarity.effective_price(comp.price, comp.shipping),
                    "similarity_score": comp.visual_similarity_score, "similarity_basis": comp.comparison_basis,
                    "price_action": verdict.action if elig else "INSUFFICIENT_EVIDENCE"})
        store.upsert(rec, "2026-09-11T00:00:00+09:00")
        if not elig or verdict.action == "COMPETITIVE":
            summary["competitive"] += 1
            events.append({"case": pid, "action": "NONE", "verdict": verdict.action})
            continue

        if verdict.action == "PRICE_ADJUSTMENT_CANDIDATE":
            summary["price_candidates"] += 1
            req = appr.build_request(cycle_id, pid, "PRICE_ADJUSTMENT", verdict.target_n1_price,
                                     evidence_snapshot_id=comp.evidence_ref)
            stored, should_send, why = ast.upsert(req)
            ctx = {"product_id": pid, "name": name, "competitor_product_id": comp.competitor_product_id,
                   "competitor_name": comp.competitor_product_id, "retailer": comp.retailer,
                   "competitor_price": comp.price, "competitor_url": comp.url,
                   "similarity_score": comp.visual_similarity_score,
                   "similarity_label": "극도로 유사" if tier == "EXTREMELY_SIMILAR" else "거의 동일"}
            notices.append(("price_approval", messages.price_adjustment_approval(stored, ctx, verdict),
                            appr.callback_data(stored["approval_request_id"], "O"),
                            appr.callback_data(stored["approval_request_id"], "X")))
            events.append({"case": pid, "action": "PRICE_PROPOSAL_SENT" if should_send else why,
                           "request_id": stored["approval_request_id"],
                           "target": verdict.target_n1_price,
                           "margin_after": round(verdict.margin_after, 4),
                           "contribution_after": round(verdict.contribution_after)})
            continue

        if verdict.action == "REPLACEMENT_CANDIDATE":
            summary["replacement_candidates"] += 1
            after = economics.contribution(verdict.target_n1_price, cost)
            ok, reasons = economics.floors_ok(after)
            if ok:  # §24 분기 — 하한 위반이 아니면 가격 제안 경로
                summary["price_candidates"] += 1
                events.append({"case": pid, "action": "PRICE_PATH_REACHED"})
                continue
            ctx = {"product_id": pid, "retailer": comp.retailer, "competitor_name": comp.competitor_product_id,
                   "would_margin": after.margin_rate or 0, "would_contribution": after.contribution or 0}
            notices.append(("replacement_review", messages.replacement_review_notice(ctx)))
            # §27 — 교체 후보 자체의 사전 재검증 (시뮬레이션): 후보 R
            cand_comp = _comp("C2-" + pid, 43000, 2500, 97)
            cand_cost = 14000
            cand_eff = similarity.effective_price(cand_comp.price, cand_comp.shipping)
            cand_price = price_policy.round_customer_price(cand_eff - price_policy.target_advantage_won(cand_eff))
            cand = economics.contribution(cand_price, cand_cost)
            cand_ok, _ = economics.floors_ok(cand)
            cand_info = {"id": "R-" + pid, "price": cand_price, "cost": cand_cost,
                         "margin_ok": cand_ok, "margin": round(cand.margin_rate or 0, 4),
                         "contribution": round(cand.contribution or 0),
                         "competitor_recheck": "PASS" if cand_ok else "FAIL",
                         "pair_compatibility": "PASS" if (pair and cand_ok) else ("NA" if not pair else "FAIL")}
            events.append({"case": pid, "action": "REPLACEMENT_SEARCH", "candidate": cand_info})
            if cand_ok:
                # §30·§66 — 검증된 후보 → 교체 승인 요청 → TEST Owner O → 파이프라인 승인일 뿐
                # 즉시 삭제가 아니다 (§31). staged 기록만 남긴다.
                req = appr.build_request(cycle_id, pid, "REPLACEMENT", cand_price,
                                         evidence_snapshot_id=cand_comp.evidence_ref)
                stored, should_send, _ = ast.upsert(req)
                rctx = {"product_id": pid, "name": name, "competitor_name": comp.competitor_product_id,
                        "retailer": comp.retailer, "current_price": n1_price,
                        "safe_min_price": verdict.target_n1_price,
                        "candidate_id": cand_info["id"], "candidate_name": cand_info["id"],
                        "candidate_supplier": "TEST_DROPSHIP", "candidate_cost": cand_cost,
                        "candidate_price": cand_price, "candidate_margin": cand.margin_rate,
                        "candidate_contribution": cand.contribution,
                        "candidate_competitor_price": cand_eff,
                        "trend_cluster": "T-TEST", "pair_summary": pair, "pair_fit": cand_info["pair_compatibility"]}
                notices.append(("replacement_approval", messages.replacement_approval(stored, rctx),
                                appr.callback_data(stored["approval_request_id"], "O"),
                                appr.callback_data(stored["approval_request_id"], "X")))
                events.append({"case": pid, "action": "REPLACEMENT_PROPOSAL_SENT" if should_send else "SUPPRESSED",
                               "request_id": stored["approval_request_id"]})
            continue

    # ── §66 — O/X 결정론 해석 시험 (TEST_OWNER 응답) ──
    ox_results = {}
    for kind, *payload in [n for n in notices if n[0] in ("price_approval", "replacement_approval")]:
        _, cb_o, cb_x = payload
        # Case E만 X, 나머지는 O로 응답하는 TEST 시나리오
        rid = cb_o.rsplit(":", 1)[1]
        decision = "X" if rid.startswith(appr.make_request_id(cycle_id, "N1-E", "PRICE_ADJUSTMENT", "TEST_ONLY://C-E")[:16]) else "O"
        resolved = ast.resolve(cb_o if decision == "O" else cb_x)
        ox_results[rid] = {"status": resolved["status"], "product": resolved["product_id"]}
        if resolved["status"] == "APPROVED":
            if resolved["proposed_action"] == "PRICE_ADJUSTMENT":
                # §22 — O → staging 갱신 시뮬레이션(라이브 아님) + 이력 기록
                summary["price_changes"] += 1
                store.add_price_history(resolved["product_id"], {
                    "TEST_ONLY": True, "cycle": cycle_id,
                    "old": next(p[2] for p in products if p[0] == resolved["product_id"]),
                    "new": resolved["proposed_price"], "evidence": resolved["evidence_snapshot_id"]})
                rec = store.get(resolved["product_id"])
                rec["suggested_n1_price"] = resolved["proposed_price"]
                rec["approval_status"] = "APPROVED_STAGED"
                store.upsert(rec, "TEST")
            else:
                # §31 — 교체 O = 실행 파이프라인 승인. 현재품 즉시 삭제가 아니다 — staged 대기.
                summary["replacements"] += 1
                store.add_replacement_history(resolved["product_id"], {
                    "TEST_ONLY": True, "cycle": cycle_id, "stage": "STAGED_AWAITING_PIPELINE",
                    "candidate_price": resolved["proposed_price"],
                    "evidence": resolved["evidence_snapshot_id"]})
                rec = store.get(resolved["product_id"])
                rec["replacement_status"] = "STAGED_AWAITING_PIPELINE"
                rec["approval_status"] = "APPROVED_STAGED"
                store.upsert(rec, "TEST")
                events.append({"case": resolved["product_id"],
                               "action": "REPLACEMENT_STAGED — 현재 품목 유지, 파이프라인 승인만 기록 (§31)"})
        elif resolved["status"] == "DECLINED":
            events.append({"case": resolved["product_id"], "action": "OWNER_DECLINED_PRICE_CHANGE",
                           "note": "무변경 + 재요청 억제 (§23)"})

    summary["pending"] = 0  # 모든 TEST 요청이 즉시 응답됨
    notices.append(("end", messages.end_cycle_report(cycle_id, summary)))
    return {"cycle_id": cycle_id, "mode": "TEST_ONLY", "summary": summary,
            "events": events, "notices": notices, "ox_results": ox_results}


def main():
    cycle_id = "2026-09-11 06:00"
    overrides = {"SELLER_SHIPPING_COST_KRW": 2600, "PG_VARIABLE_RATE": 0.035,
                 "PG_FIXED_FEE_KRW": 100, "RETURN_RESERVE_RATE": 0.02, "OTHER_VARIABLE_COST_KRW": 300}
    result = run_test_cycle(cycle_id, overrides)
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1)
    sys.stderr.write(f"TEST cycle done: {result['summary']}\n")


if __name__ == "__main__":
    main()
