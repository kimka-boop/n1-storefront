#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 WEEKLY RELEASE GATE — 월요일 릴리즈 하드 게이트 (Semantic Correction §28·§29·§35·§36·§37)

§28 HOLD 조건 (하나라도 해당하면 HOLD):
  MEN≠20 / WOMEN≠20 / GENDERLESS≠20 / TOTAL≠60
  trend evidence 미완 / why_this_product 미완 / supplier qualification 미완
  purchase readiness 미완 / Evidence PDF 미생성 / Telegram PDF 전송 실패

§28 금지: recommended_pair_count != 20 은 HOLD 사유가 아니다 (애초에 목표치가 없다 — §0).
§35 CASE E: 페어 0쌍 = 머천다이징 경고, 제품 수 불변식 위반 아님.

사용: python release_gate.py --audit <audit.json> --pdf ready|missing --telegram delivered|pending
                                    --purchase-ready N [--case A|B|C|D|E|F|G|POSITIVE]
출력: 게이트 판정 JSON (stdout)
"""
import argparse
import copy
import json
import sys

TARGETS = {"MEN": 20, "WOMEN": 20, "GENDERLESS": 20, "TOTAL": 60}


def synthesize_case(audit, case):
    """§35 음성 시나리오 입력 합성 — 실감사 결과를 변형해 만든다 (TEST_ONLY, 라이브 불변)."""
    a = copy.deepcopy(audit)
    if case == "A":  # 성별 피스 불균형 19/21/20 — 총합 60이어도 FAIL
        a["structure"]["MEN"] = {"count": 19, "target": 20, "pass": False}
        a["structure"]["WOMEN"] = {"count": 21, "target": 20, "pass": False}
        a["structure"]["verdict"] = "FAIL"
        for r in a["per_product"][:1]:
            r["gender"], r["supplier_fit"] = "MALE", r["supplier_fit"]
        # 제품 60 유지, 구성만 왜곡 — supplier 등 나머지는 완전 상태로 강제 (변인 통제)
        for r in a["per_product"]:
            r["supplier_gate_verdict"], r["supplier_fit"] = "QUALIFIED", "PASS"
            r["why_this_product"] = "PASS"
        a["summary"]["supplier_qualified"] = 60
        a["summary"]["why_pass"] = 60
        a["summary"]["why_repair_duplicated"] = 0
        return a, {"pdf": "ready", "telegram": "delivered", "purchase_ready": 60}
    if case == "B":  # TOTAL 60이지만 트렌드 증거 1건 누락
        a["per_product"][0]["trend_evidence_pass"] = False
        a["per_product"][0]["trend_evidence_ids"] = []
        a["summary"]["trend_evidence_pass"] = 59
        return a, {"pdf": "ready", "telegram": "delivered", "purchase_ready": 60}
    if case == "C":  # supplier qualification pending
        a["summary"]["supplier_qualified"] = 0
        for r in a["per_product"]:
            r["supplier_fit"], r["supplier_gate_verdict"] = "PENDING", "UNVERIFIED"
        return a, {"pdf": "ready", "telegram": "delivered", "purchase_ready": 60}
    if case == "D" or case == "E" or case == "POSITIVE":
        # D: 페어 17 + 나머지 완전 / E: 페어 0 + 나머지 완전 / POSITIVE: §36 완전 상태
        for r in a["per_product"]:
            r["supplier_gate_verdict"], r["supplier_fit"] = "QUALIFIED", "PASS"
            r["why_this_product"] = "PASS"
        a["summary"]["supplier_qualified"] = 60
        a["summary"]["why_pass"] = 60
        a["summary"]["why_repair_duplicated"] = 0
        if case == "E":
            a["recommended_pair_count"] = 0
        elif case == "D":
            a["recommended_pair_count"] = 17
        return a, {"pdf": "ready", "telegram": "delivered", "purchase_ready": 60}
    if case == "F":  # PDF 생성됐지만 Telegram 전송 실패 — 미션 DONE 아님
        for r in a["per_product"]:
            r["supplier_gate_verdict"], r["supplier_fit"] = "QUALIFIED", "PASS"
            r["why_this_product"] = "PASS"
        a["summary"]["supplier_qualified"] = 60
        a["summary"]["why_pass"] = 60
        a["summary"]["why_repair_duplicated"] = 0
        return a, {"pdf": "ready", "telegram": "pending", "purchase_ready": 60}
    return a, None  # C/G/POSITIVE는 실입력 사용


def evaluate(audit, pdf_ready, telegram_delivered, purchase_ready, ui_outfit_hardcode=False,
             doctrine=None):
    st = audit["structure"]
    hold, warnings = [], []

    for g in ("MEN", "WOMEN", "GENDERLESS"):
        if st[g]["count"] != TARGETS[g]:
            hold.append(f"{g}={st[g]['count']}/{TARGETS[g]} — 성별 피스 불변식 위반 (§6)")
    if st["TOTAL"]["count"] != TARGETS["TOTAL"]:
        hold.append(f"TOTAL={st['TOTAL']['count']}/{TARGETS['TOTAL']}")
    if audit["summary"]["trend_evidence_pass"] < TARGETS["TOTAL"]:
        hold.append(f"trend evidence {audit['summary']['trend_evidence_pass']}/{TARGETS['TOTAL']} (§8·§20)")
    if audit["summary"]["why_pass"] < TARGETS["TOTAL"]:
        hold.append(f"why_this_product {audit['summary']['why_pass']}/{TARGETS['TOTAL']} — "
                    f"중복 템플릿 {audit['summary']['why_repair_duplicated']}건 포함 (§10)")
    if audit["summary"]["supplier_qualified"] < TARGETS["TOTAL"]:
        hold.append(f"supplier qualification {audit['summary']['supplier_qualified']}/{TARGETS['TOTAL']} (§17)")
    if purchase_ready < TARGETS["TOTAL"]:
        hold.append(f"purchase readiness {purchase_ready}/{TARGETS['TOTAL']} (§32)")
    if not pdf_ready:
        hold.append("Evidence PDF 미생성 (§20)")
    if not telegram_delivered:
        hold.append("Telegram PDF 전송 미완 — REPORT_DELIVERY_PENDING (§26)")
    if ui_outfit_hardcode:
        hold.append("SEMANTIC QA FAIL — UI가 하드코딩 '20 Outfits'를 렌더 (§35 CASE G)")
    # DOCTRINE GUARD (Post-Mission Audit 2026-09-11) — 영구 철학 A–J 위반은 절대 HOLD.
    # doctrine_guard.json의 FAIL 항목은 그 자체로 릴리즈 차단 사유다.
    if doctrine is not None:
        d_verdict = doctrine.get("verdict")
        if d_verdict == "FAIL":
            for r in doctrine.get("hold_reasons", []):
                hold.append(f"DOCTRINE FAIL — {r}")
        elif d_verdict == "REVIEW":
            warnings.append("DOCTRINE REVIEW — 경고 항목 존재, 설명 의무 (doctrine_guard.json)")
    if audit["recommended_pair_count"] == 0:
        warnings.append("추천 코디 0쌍 — 머천다이징 검토 권고 (§35 CASE E). 제품 수 불변식과 무관.")
    # §28 금지 조항 — 페어 수는 결코 HOLD 사유가 아님 (명시적 단정)
    pair_note = (f"추천 코디 {audit['recommended_pair_count']}쌍 — 파생값, 정보 제공용. "
                 "페어 수는 HOLD 사유가 아니다 (§0·§28).")
    return {
        "release": "HOLD" if hold else "READY",
        "hold_reasons": hold,
        "warnings": warnings,
        "pair_count_note": pair_note,
        "control_room": {
            "MEN_PIECES": f"{st['MEN']['count']}/{TARGETS['MEN']}",
            "WOMEN_PIECES": f"{st['WOMEN']['count']}/{TARGETS['WOMEN']}",
            "GENDERLESS_PIECES": f"{st['GENDERLESS']['count']}/{TARGETS['GENDERLESS']}",
            "TOTAL_PIECES": f"{st['TOTAL']['count']}/{TARGETS['TOTAL']}",
            "TREND_EVIDENCE": f"{audit['summary']['trend_evidence_pass']}/{TARGETS['TOTAL']}",
            "WHY": f"{audit['summary']['why_pass']}/{TARGETS['TOTAL']}",
            "SUPPLIER_QUALIFIED": f"{audit['summary']['supplier_qualified']}/{TARGETS['TOTAL']}",
            "PURCHASE_READY": f"{purchase_ready}/{TARGETS['TOTAL']}",
            "RECOMMENDED_PAIRS": f"{audit['recommended_pair_count']} pairs",  # N/20 렌더 금지 (§37)
            "PDF": "READY" if pdf_ready else "PENDING",
            "TELEGRAM": "DELIVERED" if telegram_delivered else "PENDING",
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--audit", required=True)
    ap.add_argument("--pdf", default="missing", choices=["ready", "missing"])
    ap.add_argument("--telegram", default="pending", choices=["delivered", "pending"])
    ap.add_argument("--purchase-ready", type=int, default=0)
    ap.add_argument("--case", default="", choices=["", "A", "B", "C", "D", "E", "F", "G", "POSITIVE"])
    ap.add_argument("--doctrine", default="",
                    help="doctrine_guard.json 경로 — FAIL이면 릴리즈 HOLD (영구 철학 A–J)")
    args = ap.parse_args()

    audit = json.load(open(args.audit, encoding="utf-8"))
    doctrine = None
    if args.doctrine:
        doctrine = json.load(open(args.doctrine, encoding="utf-8"))
    pdf, tg, pr = (args.pdf == "ready"), (args.telegram == "delivered"), args.purchase_ready
    hardcode_ui = False
    if args.case in ("A", "B", "C", "D", "E", "F", "POSITIVE"):
        audit, flags = synthesize_case(audit, args.case)
        pdf, tg = flags["pdf"] == "ready", flags["telegram"] == "delivered"
        pr = flags["purchase_ready"]
    elif args.case == "G":
        hardcode_ui = True  # UI가 '20 Outfits' 하드코딩 렌더 중인 상태를 모사

    verdict = evaluate(audit, pdf, tg, pr, ui_outfit_hardcode=hardcode_ui, doctrine=doctrine)
    out = {"case": args.case or "CURRENT_LIVE", "test_only": args.case != "", **verdict}
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
    sys.stderr.write(f"[{out['case']}] release={verdict['release']} "
                     f"holds={len(verdict['hold_reasons'])} warnings={len(verdict['warnings'])}\n")


if __name__ == "__main__":
    main()
