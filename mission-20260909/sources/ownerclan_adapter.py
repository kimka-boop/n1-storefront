#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 SOURCING POOL V2 — 오너클랜 지속 어댑터 (WS-OWNC)

Source Failure Audit 근본원인 A(단일 소스 구현 편향)의 코드 단계 수정. 전 런의
1회성 브라우저 실측과 달리 본 어댑터는 브라우저 불요·반복 실행 가능 경로다:
  1) search.php GET(공개 열람)으로 세션 쿠키 확보
  2) getSelfcodes.php POST(공개 AJAX)로 카테고리 전체 selfcode 목록 수집
  3) view.php GET(정적 파싱)으로 상품 단위 필드 추출 — 옵션/가격/품절 플래그

정직 경계: 본 어댑터가 수집하는 것은 "카탈로그 원료"다. dropship_supported/
single_unit_order_supported/end_customer_direct_shipping은 채우지 않는다 —
그것은 오너클랜 API 온보딩 후 거래구조 증거(주문전송·운송장·직배송)의 영역이다.
옵션별 option-soldout 플래그의 존재만 stock_or_availability_readable의
페이지 수준 근거로 기록한다.

사용: python sources/ownerclan_adapter.py --max 150 --delay 0.5
출력: 풀 JSON (stdout) — 셸 리다이렉션으로 sourcing_pool_v2/ 에 저장
"""
import argparse
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from common import HostGuard, clean_ws, now_iso  # noqa: E402
import source_routing  # noqa: E402 — 발견 경로 라우팅 잠금 강제 (2026-09-12 RC 보강:
                      # 잠금 정책은 재구빌드 스크립트뿐 아니라 모든 발견 진입점에 걸린다)

HOST = "www.ownerclan.com"
CHANNEL = "OWNERCLAN_DROPSHIP"

# 레지스트리 WS-OWNC 실측 카테고리 (N1_WHOLESALE_SOURCE_REGISTRY.md)
CATEGORIES = {
    "50000167": "여성의류",
    "50000169": "남성의류",
}

OPTION_LI = re.compile(r'<li class="option" ([^>]*)>')
ATTR = re.compile(r'([a-zA-Z-]+)="([^"]*)"')


def get_selfcodes(gh, category_code):
    """카테고리 전체 selfcode 목록 — 공개 AJAX, 브라우저 동등 POST."""
    fields = {
        "categoryCode": category_code, "rankType": "", "pageNum": "1",
        "listNum": "60", "listType": "", "taxType": "", "deliType": "",
        "saleType": "", "mrchk": "", "groupSel": "", "quantityType": "",
        "origin": "", "minPrice": "", "maxPrice": "", "searchType": "",
        "searchKeyword": "", "reSearchKeyword": "", "returnRefuse": "",
        "returnStatus": "",
    }
    gh.get(f"/V2/product/search.php?categoryCode={category_code}")
    raw = gh.post_form("/V2/_ajax/getSelfcodes.php", fields, timeout=120)
    codes = json.loads(raw)
    assert isinstance(codes, list), "unexpected selfcodes payload"
    return codes


def parse_product(html, selfcode, category_label):
    title = clean_ws(re.search(r'og:title" content="([^"]+)"', html).group(1)
                     if 'og:title" content="' in html else
                     re.search(r"<title>([^<]+)", html).group(1))
    title = re.sub(r"^오너클랜\s*-\s*", "", title)
    title = re.sub(r"\s*-\s*오너클랜$", "", title)
    m = re.search(r"name=[\"']?base_price[\"']?\s+value=[\"']?([0-9,]+)", html)
    base_price = int(m.group(1).replace(",", "")) if m else None
    opts = []
    for li in OPTION_LI.findall(html):
        a = dict(ATTR.findall(li))
        if not a.get("option-name"):
            continue
        opts.append({
            "raw_option": clean_ws(a.get("option-name")),
            "final_price": int(a["option-final-price"]) if a.get("option-final-price", "").isdigit() else None,
            "supplier_option_idx": a.get("option-idx") or None,
            "soldout": a.get("option-soldout") == "1",
        })
    imgs = list(dict.fromkeys(re.findall(r'https://cdn\.ownerclan\.com/[^"\' ]+?\.(?:jpg|jpeg|png|webp)', html)))[:4]
    opt_attrs = [dict(ATTR.findall(li)) for li in OPTION_LI.findall(html)]
    soldout_present = bool(opts) and any("option-soldout" in a for a in opt_attrs)
    ship_fee_txt = re.search(r"배송비[^<]{0,60}", html)
    return {
        "source_id": "WS-OWNC",
        "supplier_platform": "오너클랜",
        "supplier_channel": "",            # 운영모델 미확정 — 온보딩 후 부여 (§5 채널 정규화)
        "supplier_product_id": selfcode,
        "supplier_url": f"https://{HOST}/V2/product/view.php?selfcode={selfcode}",
        "category": category_label,
        "name": title,
        "wholesale_price": base_price,
        "raw_supplier_options": opts,
        "option_count": len(opts),
        "stock_or_availability_readable": bool(opts) and soldout_present,
        "images": imgs,
        "shipping_fee_note": clean_ws(ship_fee_txt.group(0))[:60] if ship_fee_txt else "",
        # 아래 3필드는 의도적으로 absent — 증거 없는 값 금지 (§7)
        "extracted_at": now_iso(),
        "evidence_url": f"https://{HOST}/V2/product/view.php?selfcode={selfcode}",
    }


def collect(max_products, delay):
    source_routing.assert_discovery_allowed(host=HOST, channel=CHANNEL)
    gh = HostGuard(HOST)
    items, errors = [], {}
    per_cat = max(1, max_products // len(CATEGORIES))
    for code, label in CATEGORIES.items():
        if len(items) >= max_products:
            break
        try:
            codes = get_selfcodes(gh, code)
        except Exception as e:  # noqa: BLE001 — 실패는 기록하고 계속 (§49 폴백 원칙)
            errors[f"selfcodes:{code}"] = str(e)[:120]
            continue
        # 상위 N개는 관리순일 수 있으므로 균등 샘플로 편향 완화
        step = max(1, len(codes) // per_cat)
        picked = codes[::step][:per_cat]
        got = 0
        for sc in picked:
            if got >= per_cat or len(items) >= max_products:
                break
            try:
                html = gh.get(f"/V2/product/view.php?selfcode={sc}")
                it = parse_product(html, sc, label)
                if it["name"] and it["wholesale_price"] is not None and it["option_count"]:
                    items.append(it)
                    got += 1
            except Exception as e:  # noqa: BLE001
                errors[f"view:{sc}"] = str(e)[:120]
            time.sleep(delay)
    return {
        "pool_version": "V2",
        "source": "OWNERCLAN",
        "source_registry_id": "WS-OWNC",
        "captured_at": now_iso(),
        "method": "public browsing only — GET search.php + POST public AJAX getSelfcodes.php + GET view.php static parse; no login, no bot-wall bypass (§18)",
        "categories": CATEGORIES,
        "item_count": len(items),
        "errors": errors,
        "items": items,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=150)
    ap.add_argument("--delay", type=float, default=0.5)
    a = ap.parse_args()
    pool = collect(a.max, a.delay)
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(pool, sys.stdout, ensure_ascii=False)
    sys.stderr.write(f"ownerclan items={pool['item_count']} errors={len(pool['errors'])}\n")


if __name__ == "__main__":
    main()
