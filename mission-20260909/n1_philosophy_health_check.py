#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1_PHILOSOPHY_HEALTH_CHECK — 영구 철학 정기 건강검진 (Owner 지시 §30)

doctrine_guard(A–T) + supplier_gate 판정을 합성해 10개 영역의 상태를
N1_PHILOSOPHY_HEALTH_CHECK.json으로 내보낸다. Control Room 노출은 HERMES 소관이며
읽기전용 파일 소비만 요구한다(아키텍처 변경 없음 — 브리지 지시 참조).

사용: python n1_philosophy_health_check.py [--catalog catalog_selected_dropsiph.json]
판정: HEALTHY / DEGRADED(WARN) / UNHEALTHY(FAIL)
"""
import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
OUT = BASE / "N1_PHILOSOPHY_HEALTH_CHECK.json"

# Owner §30 요구 영역 → guard 검사 ID 매핑 (id는 guard의 check id와 정확히 일치)
AREAS = [
    ("collection_structure", ["B"], "20/20/20/60 하드 불변식"),
    ("trend_traceability", ["A"], "클러스터→증거→출처 체인"),
    ("supplier_qualification", ["D/F"], "게이트 판정 일치·저자 금지"),
    ("api_operability_scoring", ["E", "T"], "scorecard 존재·채택 채널 자동화"),
    ("purchase_readiness", ["J"], "옵션·사이즈·상세 완전성"),
    ("why_this_product", ["G", "O"], "고유 사유·HERMES 저자 출처"),
    ("sheet_master_sync", ["L"], "readback 아티팩트·건수 일치"),
    ("report_generation", ["M"], "증거 PDF 전수·기각/메리트 섹션"),
    ("telegram_delivery", ["N"], "전송 확인 레코드"),
    ("pair_semantics", ["C", "S"], "목표 부재·페어 무결성"),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", default="catalog_selected_dropsiph.json")
    args = ap.parse_args()

    guard_out = BASE / "doctrine_guard_health.json"
    proc = subprocess.run(
        [sys.executable, str(BASE / "doctrine_guard.py"),
         "--catalog", args.catalog, "--json-out", str(guard_out)],
        capture_output=True, text=True, cwd=str(BASE))
    if not guard_out.exists():
        print("GUARD FAILED:", proc.stderr[-400:])
        sys.exit(2)
    guard = json.loads(guard_out.read_text(encoding="utf-8"))
    by_id = {}
    for c in guard["checks"]:
        by_id.setdefault(c["id"], []).append(c)

    areas = []
    for area, ids, label in AREAS:
        checks = [c for key in ids for c in by_id.get(key, [])]
        verdicts = [c["verdict"] for c in checks]
        if "FAIL" in verdicts:
            status = "FAIL"
        elif "WARN" in verdicts or not checks:
            status = "WARN" if checks else "NOT_CHECKED"
        else:
            status = "PASS"
        areas.append({
            "area": area, "requirement": label, "status": status,
            "evidence": [f"{c['name']}: {c['verdict']}" for c in checks],
        })

    verdicts = [a["status"] for a in areas]
    overall = "UNHEALTHY" if "FAIL" in verdicts else \
        "DEGRADED" if ("WARN" in verdicts or "NOT_CHECKED" in verdicts) else "HEALTHY"
    out = {
        "check": "N1_PHILOSOPHY_HEALTH_CHECK",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "catalog": args.catalog,
        "overall": overall,
        "doctrine_guard_verdict": guard["verdict"],
        "release_hold_reasons": guard.get("hold_reasons", []),
        "areas": areas,
        "control_room_note": "HERMES Control Room은 본 파일을 읽기전용으로 노출한다 "
                             "(파일 소비만 — 아키텍처 변경 아님, 브리지 지시 2026-09-11 참조).",
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    (BASE / "doctrine_guard_health.json").unlink(missing_ok=True)
    print(f"PHILOSOPHY HEALTH: {overall} → {OUT.name}")
    for a in areas:
        print(f"  [{a['status']:>6}] {a['area']}")
    sys.exit(0 if overall == "HEALTHY" else 1)


if __name__ == "__main__":
    main()
