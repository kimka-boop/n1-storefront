#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""catalog_dropsiph → catalog_selected 형식 변환 (pairs_compute·master_db 입력 계약)"""
import json
import re
from pathlib import Path

BASE = Path(__file__).resolve().parent
TB_MAP = {"상의": "의류-상의", "하의": "의류-하의"}

data = json.loads((BASE / "catalog_dropsiph_20260911.json").read_text(encoding="utf-8"))
out = []
for c in data["catalog"]:
    colors = c.get("colors") or []
    out.append({
        "product_id": c["product_id"],
        "raw_name": c["title"],
        "name": re.sub(r"\[[^\]]*\]|[(){}\[\]]", " ", c["title"]).strip()[:24] or c["title"][:24],
        "gender": c["gender"],
        "top_bottom": TB_MAP[c["top_bottom"]],
        "sub": c["sub"],
        "cost": c["cost"],
        "retail": c["retail"],
        "margin_pct": c["margin_pct"],
        "colors": colors,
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
        "why": c.get("why") or "",
        "ship_info": c.get("ship_info") or "",
        "qualification": {
            "channel": "DOMEMAE_DROPSHIP",
            "dropship_supported": "TRUE",
            "single_unit_order_supported": "TRUE",
            "end_customer_direct_shipping": "TRUE",
            "evidence_url": c["url"],
            "verified_at": c.get("detail_verified_at") or "",
        },
    })
dist = {}
for o in out:
    dist[o["gender"]] = dist.get(o["gender"], 0) + 1
res = {"count": len(out), "distribution": dist, "catalog": out}
(BASE / "catalog_selected_dropsiph.json").write_text(
    json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
print("written:", len(out), dist)
