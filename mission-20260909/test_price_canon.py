#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 PRICE SANITY CHECK — 가격 검증 (Owner 지시 2026-09-16 §6 재정의).

N°1의 가격 철학은 COMMERCIAL MERIT다 — cost×1.9는 영구 불변식이 아니다.
본 검사기의 역할은 두 가지로 격하(re-scope)됐다:

1. SANITY_FAIL 탐지(여전히 하드): 배율이 합리적 상식 밖(×1.15 미만 또는 ×3 초과)이면
   FAIL — ×19 클래스 사고(dropship_rebuild.py:127)의 재발을 잡는 회귀 검사.
2. LEGACY_DEFAULT_ESTIMATE 표기: round(cost×1.9)는 '기본 초기 추정치'이며,
   실제 판매가는 PriceEngine(cost·배송·수수료·반품충당·기여마진·시장 comparable·
   N°1 가격우위·희소성/품질)이 산출한다. 추정치와의 차이는 ESTIMATE_DELTA로 정보 제공만.

종료코드: 0=PASS(또는 정보성 delta) · 1=SANITY_FAIL.
"""
import json
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
SANITY_MIN_RATIO, SANITY_MAX_RATIO = 1.15, 3.0
DEFAULT_ESTIMATE_RATIO = 1.9  # LEGACY_DEFAULT_ESTIMATE — 영구 정책 아님

def load_items(path: Path):
    doc = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(doc, list):
        return doc
    return doc.get("catalog") or doc.get("products") or doc.get("items") or []

def check(path: Path) -> bool:
    items = load_items(path)
    sanity_fail, deltas = [], []
    for it in items:
        cost, retail = it.get("cost", 0), it.get("retail", 0)
        if not cost or not retail:
            continue
        ratio = retail / cost
        if ratio < SANITY_MIN_RATIO or ratio > SANITY_MAX_RATIO:
            sanity_fail.append((it.get("product_id") or it.get("id"), cost, retail, round(ratio, 2)))
        est = int(round(cost * DEFAULT_ESTIMATE_RATIO / 100.0) * 100)
        if retail != est:
            deltas.append((it.get("product_id") or it.get("id"), retail, est))
    verdict = "SANITY_FAIL" if sanity_fail else "PASS"
    print(f"{path.name}: {verdict} — {len(items)}행 · 배율 상식 밖 {len(sanity_fail)} · "
          f"기본추정(×1.9)과 불일치(정보) {len(deltas)}")
    for pid, cost, retail, ratio in sanity_fail[:5]:
        print(f"    SANITY_FAIL {pid}: cost={cost:,} retail={retail:,} 배율=×{ratio}")
    return not sanity_fail

if __name__ == "__main__":
    targets = [Path(a) for a in sys.argv[1:]] or [BASE / "catalog_dropsiph_20260911.json"]
    ok = all(check(t) for t in targets if t.exists())
    sys.exit(0 if ok else 1)
