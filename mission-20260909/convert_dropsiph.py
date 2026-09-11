#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""catalog_dropsiph → catalog_selected 형식 변환 (pairs_compute·master_db 입력 계약)

DOCTRINE D/F (2026-09-11 감사): 이 스크립트가 자격 TRUE를 저자한 것이 무자격 카탈로그의
직접 원인이었다. 변환기는 자격을 판정하지 않는다 — supplier_gate V2 판정 파일
(qualification_*.json)의 verdict만을 전사하며, QUALIFIED가 아니면 전 필드 UNVERIFIED다.

DOCTRINE G: why는 저자 템플릿으로 채우지 않는다 — 원본에 없으면 빈 값(HERMES MD 생성 전까지).
DOCTRINE H: 가격 캐논 위반(소비자가 ≠ round(매입×1.9) 100원단위)은 원본값을 신뢰하지 않고
캐논값으로 재계산한다(×19 사고의 재전파 차단).
"""
import json
import re
from pathlib import Path

BASE = Path(__file__).resolve().parent
TB_MAP = {"상의": "의류-상의", "하의": "의류-하의"}


def canon_retail(cost):
    return ((cost * 19 + 500) // 1000) * 100  # round(cost×1.9, 100원 단위)


# 게이트 판정 로드 — verdict만이 자격의 유일한 출처다 (저자 금지)
gate_verdicts = {}
for qf in sorted(BASE.glob("qualification_*.json")):
    try:
        qdata = json.loads(qf.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        continue
    for v in qdata.get("verdicts", []):
        gate_verdicts[str(v.get("product_id"))] = str(v.get("verdict"))


def qualification_for(pid, c):
    """verdict 전사 — QUALIFIED가 아니면 전 필드 UNVERIFIED (저자 금지)."""
    verdict = gate_verdicts.get(pid, "UNVERIFIED")
    qualified = verdict == "QUALIFIED"
    return {
        "channel": "DOMEMAE_DROPSHIP",
        "dropship_supported": "TRUE" if qualified else "UNVERIFIED",
        "single_unit_order_supported": "TRUE" if qualified else "UNVERIFIED",
        "end_customer_direct_shipping": "TRUE" if qualified else "UNVERIFIED",
        "evidence_url": c["url"],
        "verified_at": c.get("detail_verified_at") or "",
        "gate_verdict": verdict,
    }


data = json.loads((BASE / "catalog_dropsiph_20260911.json").read_text(encoding="utf-8"))
out = []
why_seen = {}
for c in data["catalog"]:
    retail = canon_retail(c["cost"])
    margin_pct = round((retail - c["cost"]) / retail * 100, 1) if retail else 0
    if c.get("retail") != retail:
        print(f"[price-canon] {c['product_id']}: {c.get('retail')} → {retail} (캐논 재계산)")
    why = (c.get("why") or "").strip()
    if why:
        why_seen.setdefault(why, []).append(c["product_id"])
    pid = c["product_id"]
    verdict = gate_verdicts.get(pid, "UNVERIFIED")
    qualified = verdict == "QUALIFIED"
    out.append({
        "product_id": pid,
        "raw_name": c["title"],
        "name": re.sub(r"\[[^\]]*\]|[(){}\[\]]", " ", c["title"]).strip()[:24] or c["title"][:24],
        "gender": c["gender"],
        "top_bottom": TB_MAP[c["top_bottom"]],
        "sub": c["sub"],
        "cost": c["cost"],
        "retail": retail,
        "margin_pct": margin_pct,
        "colors": c.get("colors") or [],
        "sizes": c.get("sizes") or [],
        "material": (c.get("material") or "UNKNOWN"),
        "care": (c.get("care") or "UNKNOWN"),
        "manufacturer": (c.get("manufacturer") or "UNKNOWN"),
        "origin": (c.get("origin") or "UNKNOWN"),
        "madeAt": (c.get("madeAt") or "UNKNOWN"),
        "cluster_ids": c.get("clusters") or [],
        "source_site": "도매매 배송대행 (DOMEMAE_DROPSHIP)",
        "source_url": c["url"],
        "source_product_id": c["no"],
        "source_image": c.get("og_image") or c.get("thumb") or "",
        "kw": c["role_kw"],
        "why": why,  # DOCTRINE G — 템플릿 생성 금지. HERMES MD 고유 사유만.
        "ship_info": c.get("ship_info") or "",
        "qualification": {
            "channel": "DOMEMAE_DROPSHIP",
            "dropship_supported": "TRUE" if qualified else "UNVERIFIED",
            "single_unit_order_supported": "TRUE" if qualified else "UNVERIFIED",
            "end_customer_direct_shipping": "TRUE" if qualified else "UNVERIFIED",
            "evidence_url": c["url"],
            "verified_at": c.get("detail_verified_at") or "",
            "gate_verdict": verdict,
        },
    })

dups = {w: ids for w, ids in why_seen.items() if len(ids) > 1}
if dups:
    print("[why-duplicate] DOCTRINE G 위반 — 중복 선정이유 존재, staging 진행 금지:")
    for w, ids in list(dups.items())[:5]:
        print("  ", ids, "→", w[:60])
    raise SystemExit("DOCTRINE_G_DUPLICATE_WHY: " + ",".join(i for ids in dups.values() for i in ids))

dist = {}
for o in out:
    dist[o["gender"]] = dist.get(o["gender"], 0) + 1
res = {"count": len(out), "distribution": dist, "catalog": out}
(BASE / "catalog_selected_dropsiph.json").write_text(
    json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
print("written:", len(out), dist)
