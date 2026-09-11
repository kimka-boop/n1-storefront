#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 DOCTRINE GUARD — 영구 철학 A–J 결정론 검사기 (Post-Mission Philosophy Audit 2026-09-11)

배경: 2026-09-11 Owner 블라인드 감사에서 이전 미션이 영구 철학을 스스로 로드·집행하지
못했음이 확정됐다(자격 저자·템플릿 why·×19 가격·단일 채널 재발). 본 가드는 철학을
"기억"이 아니라 "실행 코드"로 강제한다 — 릴리즈 게이트의 필수 입력이다.

검사 대상 철학 (N1_PERMANENT_PHILOSOPHY.md — 영구 SSOT):
  A TREND FIRST              모든 제품이 클러스터(독립 트렌드 리서치 파생)를 보유
  B 20/20/20/60              성별 피스 하드 불변식 (총합 60만으로는 불충분)
  C PAIRS DERIVED            페어 목표 부재 — 코드에 20-페어 목표·outfit 용어 잔존 금지
  D NO-INVENTORY DROPSHIP    자격은 supplier_gate V2 판정과 일치 (저자 TRUE 금지)
  E API-FIRST                scorecard 존재 + 채널 operability 기록 + 우위 채널 비교 의무
  F PRODUCT-LEVEL QUAL       플랫폼 추론 금지 — 채널 도메인 밖 증거로 TRUE 주장 금지
  G WHY THIS PRODUCT         상품별 고유 사유 (빈 값·중복·템플릿 금지)
  H COMMERCIAL MERIT         가격 캐논(×1.9, 100원단위)·마진 30% 플로어·매입 밴드 하한
  I FIRST CHOICE ≠ FINAL     대체 소스/후보 시도 아티팩트 존재
  J PURCHASE READY           옵션·사이즈·상세 필드 완전성 (VISIBLE ≠ PURCHASABLE)

사용:
  python doctrine_guard.py --catalog catalog_selected_dropsiph.json
  python doctrine_guard.py --catalog N1_CURRENT60_READBACK.json --json-out doctrine_guard.json
판정: PASS / REVIEW(WARN만) / FAIL — FAIL은 릴리즈 게이트 HOLD 사유다.
"""
import argparse
import json
import re
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
REPO = BASE.parent
KNOWN_CLUSTERS = {"T01", "T02", "T04", "T05", "T06", "T07", "T08", "T09", "T10"}
PRICE_CANON_RATIO = 1.9
MARGIN_FLOOR_PCT = 30.0
COST_FLOOR = 8000  # 트렌드 매트릭스 세그먼트 매입 밴드 최저값
WHY_TEMPLATE_MARKER = "단건 공급으로 무재고 운영"


def _g(row, *keys, default=""):
    for k in keys:
        if row.get(k) not in (None, ""):
            return row[k]
    return default


def load_catalog(path):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    rows = data.get("catalog") or data.get("rows") or data.get("products") or []
    if isinstance(data, list):
        rows = data
    return rows


def check_structure(rows):
    dist = {"MALE": 0, "FEMALE": 0, "GENDERLESS": 0}
    for r in rows:
        g = str(_g(r, "gender", "성별")).upper()
        if g in dist:
            dist[g] += 1
    ok = dist == {"MALE": 20, "FEMALE": 20, "GENDERLESS": 20} and len(rows) == 60
    return ok, dist, len(rows)


def check_trend(rows):
    missing = [str(_g(r, "product_id", "상품ID")) for r in rows
               if not [c for c in (_g(r, "cluster_ids", "trend_cluster_ids", "clusters") or [])]]
    unknown = sorted({c for r in rows
                      for c in (_g(r, "cluster_ids", "trend_cluster_ids", "clusters") or [])
                      if str(c) not in KNOWN_CLUSTERS})
    return (not missing and not unknown), missing[:8], unknown


def check_outfit_terms():
    """C — 활성 코드에서 20-페어 목표/outfit 잔존 스캔 (역사 문서·PDF 빌더는 제외)."""
    scan_roots = [REPO / "app", REPO / "lib", REPO / "components", REPO / "ops", REPO / "tests", BASE]
    patterns = [re.compile(r"OUTFITS?\s*[:=]\s*20", re.I),
                re.compile(r"pair_count\s*={2,3}\s*20"),
                re.compile(r"PAIR_TARGET\s*[:=]\s*20", re.I)]
    hits = []
    for root in scan_roots:
        if not root.exists():
            continue
        for p in root.rglob("*"):
            if p.suffix not in (".ts", ".tsx", ".js", ".cjs", ".py") or not p.is_file():
                continue
            if p.name.startswith("build_"):  # 역사 보고서 PDF 빌더 — 판정 계승 대상 아님
                continue
            try:
                text = p.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            for i, line in enumerate(text.splitlines(), 1):
                if any(rx.search(line) for rx in patterns) and "금지" not in line and "폐기" not in line:
                    hits.append(f"{p.relative_to(REPO)}:{i}: {line.strip()[:80]}")
    br = REPO / "lib" / "businessRules.ts"
    target_null = br.exists() and "RECOMMENDED_PAIR_TARGET: null" in br.read_text(encoding="utf-8")
    return (not hits and target_null), hits[:8], target_null


def gate_verdicts_from_files():
    import supplier_gate
    verdicts = {}
    for f in sorted(BASE.glob("qualification_*.json")):
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for v in data.get("verdicts", []):
            verdicts[str(v.get("product_id"))] = str(v.get("verdict"))
    return verdicts


def check_qualification(rows):
    """D/F — 저자 TRUE vs 게이트 판정 일치 + 채널 도메인 증거 + 농도 경고."""
    import supplier_gate
    verdicts = gate_verdicts_from_files()
    if not verdicts:  # 판정 파일 부재 — 카탈로그 행의 자격 레코드로 라이브 재판정
        recs = []
        for r in rows:
            q = r.get("qualification") or {}
            recs.append({"product_id": str(_g(r, "product_id", "상품ID")),
                         "supplier_channel": q.get("channel") or _g(r, "공급채널", default="UNKNOWN"),
                         **{k: q.get(k) for k in ("dropship_supported", "single_unit_order_supported",
                                                  "end_customer_direct_shipping")}})
        verdicts = {v["product_id"]: v["verdict"] for v in supplier_gate.evaluate_all(recs)}
    claimed_true, mismatch = [], []
    for r in rows:
        pid = str(_g(r, "product_id", "상품ID"))
        q = r.get("qualification") or {}
        trues = [k for k in ("dropship_supported", "single_unit_order_supported",
                             "end_customer_direct_shipping") if str(q.get(k, "")).upper() == "TRUE"]
        sheet_vals = [str(_g(r, "드롭십적격")), str(_g(r, "단건주문")), str(_g(r, "소비자직배송"))]
        trues += ["sheet"] if "TRUE" in sheet_vals else []
        if trues and verdicts.get(pid) != "QUALIFIED":
            claimed_true.append(pid)
        if verdicts.get(pid) == "QUALIFIED":
            mismatch.append(pid)
    channels = {}
    for r in rows:
        ch = str(_g(r, "qualification", default={}).get("channel") or _g(r, "공급채널") or
                 (_g(r, "source_site") or "UNKNOWN"))
        channels[ch] = channels.get(ch, 0) + 1
    top_ch, top_n = (max(channels.items(), key=lambda kv: kv[1]) if channels else ("UNKNOWN", 0))
    concentration = (top_n / len(rows)) if rows else 0
    conc_warn = concentration > 0.70
    return (not claimed_true), claimed_true[:8], len(mismatch), channels, round(concentration, 3), conc_warn


def check_why(rows):
    missing, dup, templated = [], {}, []
    seen = {}
    for r in rows:
        pid = str(_g(r, "product_id", "상품ID"))
        w = str(_g(r, "why", "selection_reason_internal", "선정이유")).strip()
        if len(w) < 20:
            missing.append(pid)
            continue
        seen.setdefault(w, []).append(pid)
        if WHY_TEMPLATE_MARKER in w:
            templated.append(pid)
    dup = {k: v for k, v in seen.items() if len(v) > 1}
    return (not missing and not dup and not templated), missing[:8], \
        {k: v for k, v in list(dup.items())[:3]}, templated[:8]


def check_price(rows):
    canon_violation, margin_violation, band_warn = [], [], []
    for r in rows:
        pid = str(_g(r, "product_id", "상품ID"))
        cost = _g(r, "cost", "매입가", default=0)
        retail = _g(r, "retail", "판매가", default=0)
        try:
            cost, retail = float(cost), float(retail)
        except (TypeError, ValueError):
            canon_violation.append(pid + "(비수치)")
            continue
        if not cost or not retail:
            canon_violation.append(pid + "(결손)")
            continue
        canon = ((int(cost) * 19 + 500) // 1000) * 100
        if abs(retail - canon) > 1:
            canon_violation.append(f"{pid}(retail {retail:.0f}≠캐논 {canon})")
        margin = (retail - cost) / retail * 100 if retail else 0
        if margin < MARGIN_FLOOR_PCT:
            margin_violation.append(f"{pid}({margin:.1f}%)")
        if cost < COST_FLOOR:
            band_warn.append(f"{pid}(매입 {cost:.0f})")
    return (not canon_violation and not margin_violation), canon_violation[:8], \
        margin_violation[:8], band_warn[:8]


def check_purchase_ready(rows):
    incomplete = []
    for r in rows:
        pid = str(_g(r, "product_id", "상품ID"))
        colors = _g(r, "colors", "색상옵션")
        colors = [c for c in colors] if isinstance(colors, list) else \
            ([c for c in str(colors).split(",") if c and c != "UNKNOWN"] if colors else [])
        sizes = _g(r, "sizes") or []
        details_unknown = [k for k in ("material", "care", "manufacturer", "origin", "madeAt")
                           if str(_g(r, k) or "UNKNOWN") == "UNKNOWN"]
        if not colors or not sizes or len(details_unknown) >= 4:
            incomplete.append(pid + ("" if colors else "[색상]") + ("" if sizes else "[사이즈]"))
    return (not incomplete), incomplete[:10]


def check_alternatives():
    pool_v2 = BASE / "sourcing_pool_v2"
    cand = BASE / "candidate_audit.json"
    ok = (pool_v2.exists() and any(pool_v2.glob("*.json"))) or cand.exists()
    return ok, str(pool_v2) if pool_v2.exists() else "sourcing_pool_v2 부재"


def check_scorecard():
    sc = BASE / "N1_SUPPLIER_API_SCORECARD.json"
    if not sc.exists():
        return False, "scorecard 부재"
    try:
        data = json.loads(sc.read_text(encoding="utf-8"))
    except ValueError:
        return False, "scorecard 파싱 실패"
    n = len(data.get("scorecard", []))
    return n >= 2, f"entries={n}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--json-out", default=str(BASE / "doctrine_guard.json"))
    args = ap.parse_args()
    rows = load_catalog(args.catalog)
    checks = []

    def add(cid, name, ok, *details, warn_only=False):
        checks.append({"id": cid, "name": name, "verdict": "PASS" if ok else ("WARN" if warn_only else "FAIL"),
                       "details": [str(d)[:200] for d in details]})

    ok, dist, total = check_structure(rows)
    add("B", "20/20/20/60 하드 불변식", ok, f"dist={dist} total={total}")
    ok, missing, unknown = check_trend(rows)
    add("A", "TREND FIRST — 클러스터 보유", ok, f"미보유={missing}", f"미지 클러스터={unknown}")
    ok, hits, target_null = check_outfit_terms()
    add("C", "PAIRS DERIVED — 목표/용어 잔존 없음", ok, f"코드 히트={hits}", f"PAIR_TARGET null={target_null}")
    ok, claimed, qualified_n, channels, conc, conc_warn = check_qualification(rows)
    add("D/F", "자격=게이트 판정 일치 (저자 TRUE·플랫폼 추론 금지)", ok,
        f"무판정 TRUE 주장={claimed}", f"게이트 QUALIFIED={qualified_n}/60", f"채널분포={channels}")
    add("D/F", "채널 농도 70% 초과 REVIEW", not conc_warn,
        f"최다 채널 점유율={conc} — 설명 의무(대체 소스 경합 기록)", warn_only=True)
    ok, entries = check_scorecard()
    add("E", "API-FIRST — scorecard 존재(≥2 채널)", ok, entries)
    ok, missing, dup, templated = check_why(rows)
    add("G", "WHY THIS PRODUCT — 고유 사유", ok, f"결손/단편={missing}",
        f"중복={dup}", f"템플릿 마커={templated}")
    ok, canon, margin, band = check_price(rows)
    add("H", "COMMERCIAL MERIT — 가격 캐논·마진 플로어", ok,
        f"캐논 위반={canon}", f"마진<{MARGIN_FLOOR_PCT}%={margin}")
    add("H", "매입 밴드 하한 경고", not band, f"매입<{COST_FLOOR}={band}", warn_only=True)
    ok, alt = check_alternatives()
    add("I", "FIRST CHOICE≠FINAL — 대체 소스 시도 아티팩트", ok, alt, warn_only=not ok)
    ok, incomplete = check_purchase_ready(rows)
    add("J", "PURCHASE READY — 옵션·사이즈·상세 완전성", ok,
        f"미완 {len(incomplete)}건={incomplete}")

    verdict = "FAIL" if any(c["verdict"] == "FAIL" for c in checks) else \
        "REVIEW" if any(c["verdict"] == "WARN" for c in checks) else "PASS"
    out = {"guard_version": "1.0", "catalog": args.catalog, "verdict": verdict,
           "hold_reasons": [f"{c['id']} {c['name']} — {c['details']}" for c in checks if c["verdict"] == "FAIL"],
           "checks": checks}
    Path(args.json_out).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DOCTRINE GUARD: {verdict} → {args.json_out}")
    for c in checks:
        print(f"  [{c['verdict']:>5}] {c['id']:<4} {c['name']}")
    sys.exit(0 if verdict == "PASS" else 1)


if __name__ == "__main__":
    main()
