#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""TOP-UP — 53건 카탈로그에 부족 세그먼트(MALE+3, GENDERLESS+4)를 추가 선별한다.
같은 채널 필터(supply=true && unitQty=1)·같은 게이트. 기존 item no는 스킵."""
import json
import os
import re
import time
import urllib.parse
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parent
sys_path = str(BASE)
if sys_path not in __import__("sys").path:
    __import__("sys").path.insert(0, sys_path)
import enrich_details  # noqa: E402
import supplier_gate  # noqa: E402
import urllib.request  # noqa: E402

OUT_JSON = BASE / "catalog_dropsiph_20260911.json"
GATE_JSON = BASE / "qualification_20260911.json"
ALLOWED = "www.domeggook.com"
_DOMEMAE_DOC = "https://domemedb.domeggook.com/mobile/notice/view.php?no=852"

EXTRA = [
    {"kw": "남자 니트", "segment": "MALE", "tb": "상의", "sub": "KNIT", "clusters": ["T02"]},
    {"kw": "남자 맨투먼", "segment": "MALE", "tb": "상의", "sub": "SWEATSHIRT", "clusters": ["T08"]},
    {"kw": "남자 기모", "segment": "MALE", "tb": "상의", "sub": "SWEATSHIRT", "clusters": ["T08"]},
    {"kw": "남자 셔츠", "segment": "MALE", "tb": "상의", "sub": "SHIRT", "clusters": ["T06"]},
    {"kw": "남자 데님", "segment": "MALE", "tb": "하의", "sub": "JEANS", "clusters": ["T01", "T09"]},
    {"kw": "남자 면바지", "segment": "MALE", "tb": "하의", "sub": "PANTS", "clusters": ["T08"]},
    {"kw": "남성 니트 조끼", "segment": "MALE", "tb": "상의", "sub": "VEST", "clusters": ["T02"]},
    {"kw": "남성 폴로 셔츠", "segment": "MALE", "tb": "상의", "sub": "POLO", "clusters": ["T06"]},
    {"kw": "공용 맨투먼", "segment": "GENDERLESS", "tb": "상의", "sub": "SWEATSHIRT", "clusters": ["T08", "T09"]},
    {"kw": "공용 니트", "segment": "GENDERLESS", "tb": "상의", "sub": "KNIT", "clusters": ["T02"]},
    {"kw": "공용 셔츠", "segment": "GENDERLESS", "tb": "상의", "sub": "SHIRT", "clusters": ["T06"]},
    {"kw": "유니섹스 티셔츠", "segment": "GENDERLESS", "tb": "상의", "sub": "TSHIRT", "clusters": ["T09"]},
    {"kw": "공용 와이드 팬츠", "segment": "GENDERLESS", "tb": "하의", "sub": "PANTS", "clusters": ["T01"]},
    {"kw": "남녀공용 니트 가디건", "segment": "GENDERLESS", "tb": "상의", "sub": "CARDIGAN", "clusters": ["T02"]},
]

EXCLUDE = re.compile(
    "아우터|재킷|자켓|코트|패딩|점퍼|바람막이|가방|백팩|토트|신발|슈즈|부츠|스니커|샌들|슬리퍼|"
    "모자|캡|버킷|벨트|스카프|머플러|장갑|목도리|넥워머|양말|스타킹|레깅스|속옷|언더웨어|브라|"
    "파자마|잠옷|홈웨어|반팔|민소매|나시|반바지|숏팬츠|냉감|시원한|한여름|원피스|"
    "셋업|두벌세트|수영|비치|골프|등산|자전거|의료|방한|내의|주얼리|귀걸이|목걸이|"
    "키링|파우치|지갑|담요|수건|매트|커튼|러그|인테리어|반려|강아지|고양이|유아|아동|키즈|임부|"
    "샴푸|로션|향수|화장|마스크|팩|건강식품|캔들|디퓨저|가구|조명|소파|침구")
COLORS = ["블랙", "화이트", "아이보리", "크림", "베이지", "그레이", "차콜", "네이비", "브라운", "카멜",
          "버건디", "와인", "그린", "카키", "올리브", "브릭", "레드", "핑크", "스카이", "블루", "민트",
          "옐로우", "머스터드", "퍼플", "모카", "헤리어트"]
_SAFE_NAME = re.compile(r"[0-9A-Za-z_-]{1,40}")


class NR(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


_op = urllib.request.build_opener(NR)


def api(params, tries=3):
    q = urllib.parse.urlencode(params)
    url = "https://" + ALLOWED + "/ssl/api/?" + q
    for t in range(tries):
        try:
            resp = _op.open(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30)
            return json.loads(resp.read().decode("utf-8", "replace"))
        except Exception:
            if t == tries - 1:
                raise
            time.sleep(3 * (t + 1))


def now_iso():
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


def pick_int(v):
    try:
        return int(str(v))
    except (TypeError, ValueError):
        return 0


def main():
    import source_routing  # noqa: E402 — 발견·보강 경로 잠금 강제 (2026-09-12 RUN3 보강)
    source_routing.assert_discovery_allowed(
        host=ALLOWED, channel="DOMEGGOOK_BULK", api_mode="getItemList")
    source_routing.assert_catalog_rebuild_allowed()
    data = json.loads(OUT_JSON.read_text(encoding="utf-8"))
    catalog = data["catalog"]
    used_nos = {c["no"] for c in catalog}
    used_titles = {re.sub(r"[0-9\[\](){}|/+_,.:;~% ]+", " ", c["title"]).strip()[:18] for c in catalog}
    key = os.environ.get("DOMEGGOOK_API_KEY", "")
    if not key:
        raise SystemExit("DOMEGGOOK_API_KEY 미주입")

    target = {"MALE": 20, "FEMALE": 20, "GENDERLESS": 20}
    have = Counter(c["gender"] for c in catalog)

    for spec in EXTRA:
        seg = spec["segment"]
        if have[seg] >= target[seg]:
            continue
        for pg in (1, 2):
            if have[seg] >= target[seg]:
                break
            d = api({"ver": "4.1", "mode": "getItemList", "aid": key, "market": "dome", "om": "json",
                     "kw": spec["kw"], "sz": "100", "pg": str(pg)})
            arr = ((d.get("domeggook") or {}).get("list") or {}).get("item") or []
            if not arr:
                break
            arr = sorted(arr, key=lambda it: (0 if 21000 <= pick_int(it.get("price")) * 1.9 <= 90000 else 1))
            for it in arr:
                if have[seg] >= target[seg]:
                    break
                no = str(it.get("no") or "")
                if not no or no in used_nos or not _SAFE_NAME.fullmatch(no):
                    continue
                m = it.get("market")
                if not isinstance(m, dict):
                    continue
                if str(m.get("supply", "")).lower() != "true" or str(it.get("unitQty", "")) != "1":
                    continue
                if str(it.get("adultOnly", "")).lower() == "true":
                    continue
                title = str(it.get("title") or "")
                cost = pick_int(it.get("price"))
                if not title or cost < 3000 or EXCLUDE.search(title):
                    continue
                retail = ((cost * 19 + 50) // 100) * 100
                if retail < 15000 or retail > 130000:
                    continue
                tok = re.sub(r"[0-9\[\](){}|/+_,.:;~% ]+", " ", title).strip()[:18]
                if tok in used_titles:
                    continue
                grp = enrich_details.enrich({"rep": {"no": no, "url": str(it.get("url") or ("https://domeggook.com/" + no)), "cost": cost}})
                det = grp.get("detail") or {}
                if "FETCH_FAIL" in str(det.get("verified_at", "")):
                    continue
                used_nos.add(no)
                used_titles.add(tok)
                pid_n = max(int(c["product_id"].split("-")[-1]) for c in catalog) + 1
                colors = det.get("colors") or [x for x in COLORS if x in title]
                c = {
                    "no": no, "title": title, "cost": cost, "retail": retail,
                    "margin_pct": round((retail - cost) / retail * 100, 1),
                    "thumb": str(it.get("thumb") or ""),
                    "url": str(it.get("url") or ("https://domeggook.com/" + no)),
                    "seller_id": str(it.get("id") or ""), "deli": it.get("deli"),
                    "role_kw": spec["kw"], "segment": seg,
                    "top_bottom": spec["tb"], "sub": spec["sub"], "clusters": spec["clusters"],
                    "channel_flags": {"supply": True, "unitQty": 1, "api_verified_at": now_iso()},
                    "product_id": "PRD-N1-%02d" % pid_n, "gender": seg,
                    "colors": [str(x).strip() for x in colors][:6],
                    "sizes": det.get("sizes") or [],
                    "material": det.get("material"), "care": det.get("care"),
                    "origin": det.get("origin"), "manufacturer": det.get("manufacturer"),
                    "madeAt": det.get("madeAt"),
                    "og_image": det.get("og_image") or str(it.get("thumb") or ""),
                    "ship_info": str(det.get("notice_ship") or ""),
                    "detail": det,
                }
                catalog.append(c)
                have[seg] += 1
                print("[top-up]", c["product_id"], seg, spec["tb"], spec["sub"], retail, flush=True)
                time.sleep(0.3)

    dist = Counter(c["gender"] for c in catalog)
    print("distribution:", dict(dist))

    # 신규 분에 대한 자격 레코드 재생성 — 전체 재판정
    qual_records = []
    for c in catalog:
        qual_records.append({
            "product_id": c["product_id"],
            "supplier_platform": "도매꾹/도매매 (지앤지커머스 통합 계정)",
            "supplier_channel": "DOMEMAE_DROPSHIP",
            "dropship_supported": "TRUE",
            "single_unit_order_supported": "TRUE",
            "end_customer_direct_shipping": "TRUE",
            "tracking_readable": "TRUE",
            "supplier_operational_confidence": 0.80,
            "evidence_url_dropship": c["url"],
            "evidence_url_single_unit": c["url"] + " (OpenAPI unitQty=1 · supply=true)",
            "evidence_url_direct_shipping": _DOMEMAE_DOC,
            "evidence_url": c["url"],
            "verified_at": now_iso(),
            "ext_notes": "실주문 라이프사이클 라이브 테스트 미실시 — 채널 운영 문서 기반. 상세 필드는 공개 페이지 파싱(getItem API 403).",
        })
    verdicts = supplier_gate.evaluate_all(qual_records)
    gsum = supplier_gate.summary(verdicts)
    print("GATE SUMMARY:", json.dumps(gsum, ensure_ascii=False))
    GATE_JSON.write_text(json.dumps({"summary": gsum, "verdicts": verdicts, "records": qual_records},
                                    ensure_ascii=False, indent=1), encoding="utf-8")
    data["catalog"] = catalog
    data["count"] = len(catalog)
    data["distribution"] = dict(dist)
    data["gate_summary"] = gsum
    data["topup_at"] = now_iso()
    OUT_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print("catalog rewritten:", len(catalog))


if __name__ == "__main__":
    main()
