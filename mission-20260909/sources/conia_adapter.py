#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 SOURCING POOL V2 — conia 지속 어댑터 (WS-CONIA)

정적 파서 — 영카트(list.php/listall.php/item.php) 구조. 레지스트리 실측 계승:
title/it_price/소재/색상/실측/제조자/세탁/제조연월. 제조연월은 재고 신선도
플래그(stale_stock_flag)로 기록한다 — conia 실측 샘플이 2020-02 물량이었던
레지스트리 근거의 자동화.

정직 경계: 운영모델 판단 필드는 채우지 않는다 (§7).

사용: python sources/conia_adapter.py --max 40 --delay 0.4
출력: 풀 JSON (stdout)
"""
import argparse
import html as html_mod
import json
import os
import re
import sys
import time
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from common import HostGuard, clean_ws, now_iso  # noqa: E402
import source_routing  # noqa: E402 — 발견 경로 라우팅 잠금 강제 (2026-09-12 RC 보강)

HOST = "conia.co.kr"
CHANNEL = "CONIA_DROPSHIP"

CATEGORIES = {
    "100101": "의류",
    "100103": "가방/잡화",
}

FIELD_PATTERNS = {
    "material": r"소재\s*:\s*([^<]{1,60})",
    "color_note": r"색상\s*:\s*([^<]{1,60})",
    "manufacturer": r"제조자\s*:\s*([^<]{1,40})",
    "care": r"세탁방법[^<]*:\s*([^<]{1,80})",
    "made_month": r"제조연월\s*:\s*([0-9]{4}-[0-9]{2})",
    "measurements": r"(총장[^<]{1,120})",
}


def list_item_ids(gh, ca_id, max_pages=8):
    ids, page = [], 1
    while page <= max_pages:
        html = gh.get(f"/shop/list.php?ca_id={ca_id}&page={page}")
        found = list(dict.fromkeys(re.findall(r"item\.php\?[^\"']*it_id=([0-9]{10,})", html)))
        new = [i for i in found if i not in ids]
        ids.extend(new)
        if not new:
            break
        page += 1
        time.sleep(0.3)
    return ids


def parse_item(html, it_id, category_label):
    t = re.search(r"<title>([^<]+)", html)
    title = html_mod.unescape(t.group(1)).strip() if t else ""
    title = re.sub(r"\s*\|\s*Conia World\s*!?\s*$", "", title)
    crumbs = [c.strip() for c in title.split("&gt;")] if "&gt;" in title else None
    m = (re.search(r'it_price[^>]*value=["\']?([0-9,]+)', html)
         or re.search(r'"it_price"\s*:\s*"?([0-9,]+)', html))
    price = int(m.group(1).replace(",", "")) if m else None
    fields = {}
    for key, pat in FIELD_PATTERNS.items():
        mm = re.search(pat, html)
        if mm:
            fields[key] = clean_ws(mm.group(1))[:120]
    imgs = list(dict.fromkeys(re.findall(
        f'https://{HOST}/data/item/{it_id}/[^"\' ]+?\\.(?:jpg|jpeg|png|webp)', html)))[:4]
    made = fields.get("made_month")
    stale = False
    if made:
        y, mo = made.split("-")
        stale = (datetime.now().year - int(y)) >= 3
    return {
        "source_id": "WS-CONIA",
        "supplier_platform": "conia(SOGUE)",
        "supplier_channel": "",            # 운영모델 미확정 — 온보딩/거래구조 확인 후 부여
        "supplier_product_id": it_id,
        "supplier_url": f"https://{HOST}/shop/item.php?it_id={it_id}",
        "category": category_label,
        "breadcrumb": crumbs,
        "name": title.split(">")[-1].strip() if ">" in title else title,
        "wholesale_price": price,
        "raw_supplier_options": [],        # 단일 옵션 표기 사이트 — 구조화 옵션 없음(실측)
        "stock_or_availability_readable": False,   # 페이지 수준 재고 표기 미확인
        "images": imgs,
        "material": fields.get("material", ""),
        "manufacturer": fields.get("manufacturer", ""),
        "care": fields.get("care", ""),
        "measurements": fields.get("measurements", ""),
        "made_month": made or "",
        "stale_stock_flag": stale,
        "extracted_at": now_iso(),
        "evidence_url": f"https://{HOST}/shop/item.php?it_id={it_id}",
    }


def collect(max_items, delay):
    source_routing.assert_discovery_allowed(host=HOST, channel=CHANNEL)
    gh = HostGuard(HOST)
    items, errors = [], {}
    for ca_id, label in CATEGORIES.items():
        if len(items) >= max_items:
            break
        try:
            ids = list_item_ids(gh, ca_id)
        except Exception as e:  # noqa: BLE001
            errors[f"list:{ca_id}"] = str(e)[:120]
            continue
        for it_id in ids:
            if len(items) >= max_items:
                break
            try:
                html = gh.get(f"/shop/item.php?it_id={it_id}")
                it = parse_item(html, it_id, label)
                if it["name"] and it["wholesale_price"] is not None:
                    items.append(it)
            except Exception as e:  # noqa: BLE001
                errors[f"item:{it_id}"] = str(e)[:120]
            time.sleep(delay)
    return {
        "pool_version": "V2",
        "source": "CONIA",
        "source_registry_id": "WS-CONIA",
        "captured_at": now_iso(),
        "method": "public browsing only — GET list.php + item.php static parse; no login, no bypass (§18)",
        "categories": CATEGORIES,
        "item_count": len(items),
        "errors": errors,
        "items": items,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=40)
    ap.add_argument("--delay", type=float, default=0.4)
    a = ap.parse_args()
    pool = collect(a.max, a.delay)
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(pool, sys.stdout, ensure_ascii=False)
    sys.stderr.write(f"conia items={pool['item_count']} errors={len(pool['errors'])}\n")


if __name__ == "__main__":
    main()
