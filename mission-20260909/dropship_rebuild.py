#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 DROPSHIP CATALOG REBUILD — trend-first sourcing + product-level qualification
(Corrective Directive §4-§9). Channel filter: supply=true && unitQty=1 (Domemae agency channel).
Key contract: DOMEGGOOK_API_KEY is injected by the calling shell into env (source_pool.py 선례).
값은 출력하지 않는다. Search fires supplier-neutral product-role keywords; the channel filter
(supply/unitQty) is an operational-fit condition, not a source preference (§5)."""
import json
import os
import re
import time
import urllib.request
import urllib.parse
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
EVIDENCE_DIR = BASE / "N1_DROPSHIP_EVIDENCE"
OUT_JSON = BASE / "catalog_dropsiph_20260911.json"
ALLOWED = "www.domeggook.com"

ROLES = []
def R(seg, tb, sub, clusters, kws):
    for kw in kws:
        ROLES.append({"segment": seg, "top_bottom": tb, "sub": sub, "kw": kw, "clusters": clusters})

R("MALE", "상의", "SHIRT", ["T06", "T01"], ["남성 옥스포드 셔츠", "남성 워셔블 셔츠", "남성 체크 셔츠"])
R("MALE", "상의", "KNIT", ["T02"], ["남성 하프집업 니트", "남성 브이넥 니트", "남성 터틀넥 니트"])
R("MALE", "상의", "SWEATSHIRT", ["T08"], ["남성 기모 맨투먼", "남성 스웨트셔츠"])
R("MALE", "상의", "CARDIGAN", ["T02"], ["남성 니트 가디건"])
R("MALE", "하의", "JEANS", ["T01", "T09"], ["남성 스트레이트 데님", "남성 부츠컷 데님"])
R("MALE", "하의", "SLACKS", ["T01"], ["남성 세미와이드 슬랙스"])
R("MALE", "하의", "PANTS", ["T08"], ["남성 코듀로이 팬츠"])
R("MALE", "하의", "SWEATPANTS", ["T01"], ["남성 와이드 트레이닝 복장"])
R("FEMALE", "상의", "KNIT", ["T02"], ["여성 브이넥 니트", "여성 라운드 니트", "여성 터틀넥 니트"])
R("FEMALE", "상의", "CARDIGAN", ["T02"], ["여성 니트 가디건"])
R("FEMALE", "상의", "SHIRT", ["T06", "T07"], ["여성 셔츠 블라우스", "여성 체크 셔츠"])
R("FEMALE", "하의", "JEANS", ["T01", "T05"], ["여성 와이드 데님", "여성 부츠컷 데님"])
R("FEMALE", "하의", "SLACKS", ["T01"], ["여성 세미와이드 슬랙스"])
R("FEMALE", "하의", "PANTS", ["T08"], ["여성 코듀로이 팬츠"])
R("FEMALE", "하의", "SKIRT", ["T10"], ["여성 미디 스커트", "여성 펜슬 스커트"])
R("GENDERLESS", "상의", "TSHIRT", ["T09"], ["무지 티셔츠 정품", "피그먼트 티셔츠"])
R("GENDERLESS", "상의", "SWEATSHIRT", ["T08", "T09"], ["오버핏 맨투먼", "웨어러블 스웨트셔츠"])
R("GENDERLESS", "상의", "SHIRT", ["T06"], ["워셔블 셔츠 정장", "남녀공용 셔츠"])
R("GENDERLESS", "하의", "JEANS", ["T05"], ["남녀공용 와이드 데님"])
R("GENDERLESS", "하의", "PANTS", ["T01"], ["밴딩 와이드 팬츠", "남녀공용 트레이닝 복장"])

EXCLUDE = re.compile(
    "아우터|재킷|자켓|코트|패딩|점퍼|바람막이|가방|백팩|토트|신발|슈즈|부츠|스니커|샌들|슬리퍼|"
    "모자|캡|버킷|벨트|스카프|머플러|장갑|목도리|넥워머|양말|스타킹|레깅스|속옷|언더웨어|브라|"
    "파자마|잠옷|홈웨어|반팔|민소매|나시|반바지|숏팬츠|냉감|시원한|한여름|원피스|"
    "셋업|두벌세트|수영|비치|골프|등산|자전거|의료|방한|내의|주얼리|귀걸이|목걸이|"
    "키링|파우치|지갑|담요|수건|매트|커튼|러그|인테리어|반려|강아지|고양이|유아|아동|키즈|임부")
COLORS = ["블랙", "화이트", "아이보리", "크림", "베이지", "그레이", "차콜", "네이비", "브라운", "카멜",
          "버건디", "와인", "그린", "카키", "올리브", "브릭", "레드", "핑크", "스카이", "블루", "민트",
          "옐로우", "머스터드", "퍼플", "모카"]

_SAFE_NAME = re.compile(r"[0-9A-Za-z_-]{1,40}")

def evidence_path_for(item_no: str) -> Path:
    """외부 입력(item no)으로 경로를 만들기 전 엄격 검증 + containment 확인."""
    if not _SAFE_NAME.fullmatch(item_no or ""):
        raise ValueError("unsafe item id: " + repr(item_no)[:40])
    p = (EVIDENCE_DIR / ("item_" + item_no + ".json")).resolve()
    if not str(p).startswith(str(EVIDENCE_DIR.resolve()) + os.sep):
        raise ValueError("evidence path escapes evidence dir")
    return p

class NR(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None

_op = urllib.request.build_opener(NR)

def api(params, tries=3):
    q = urllib.parse.urlencode(params)
    url = "https://" + ALLOWED + "/ssl/api/?" + q
    assert url.startswith("https://" + ALLOWED + "/ssl/api/")
    for t in range(tries):
        try:
            resp = _op.open(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30)
            return json.loads(resp.read().decode("utf-8", "replace"))
        except Exception:
            if t == tries - 1:
                raise
            time.sleep(3 * (t + 1))

def now_iso():
    return datetime.now(timezone.utc).isoformat()

def main():
    key = os.environ.get("DOMEGGOOK_API_KEY", "")
    if not key:
        raise SystemExit("DOMEGGOOK_API_KEY 미주입 — 실행 셸이 env로 주입해야 한다 (source_pool.py 계약)")
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    pool, seen = {}, set()
    kw_stats = []
    for role in ROLES:
        got = 0
        for pg in (1, 2):
            d = api({"ver": "4.1", "mode": "getItemList", "aid": key, "market": "dome", "om": "json",
                     "kw": role["kw"], "sz": "100", "pg": str(pg)})
            arr = ((d.get("domeggook") or {}).get("list") or {}).get("item") or []
            if not arr:
                break
            for it in arr:
                no = str(it.get("no") or "")
                if not no or no in seen or not _SAFE_NAME.fullmatch(no):
                    continue
                m = it.get("market")
                if not isinstance(m, dict):
                    continue
                supply = str(m.get("supply", "")).lower() == "true"
                unit1 = str(it.get("unitQty", "")) == "1"
                adult = str(it.get("adultOnly", "")).lower() == "true"
                title = str(it.get("title") or "")
                price = int(str(it.get("price") or "0") or 0)
                if not (supply and unit1 and not adult and title and price > 0):
                    continue
                if EXCLUDE.search(title):
                    continue
                retail = ((price * 19 + 50) // 100) * 100  # 정책가 round(×1.9) → 100원 단위
                if retail < 20000 or retail > 130000:
                    continue
                seen.add(no)
                pool[no] = {
                    "no": no, "title": title, "cost": price, "retail": retail,
                    "margin_pct": round((retail - price) / retail * 100, 1),
                    "thumb": str(it.get("thumb") or ""),
                    "url": str(it.get("url") or ("https://domeggook.com/" + no)),
                    "seller_id": str(it.get("id") or ""), "deli": it.get("deli"),
                    "role_kw": role["kw"], "segment": role["segment"],
                    "top_bottom": role["top_bottom"], "sub": role["sub"], "clusters": role["clusters"],
                }
                got += 1
            time.sleep(0.4)
        kw_stats.append({"kw": role["kw"], "candidates": got})
        print("[pool]", role["kw"], "->", got, flush=True)

    (EVIDENCE_DIR / "extract_stats.json").write_text(
        json.dumps({"extracted_at": now_iso(), "kw_stats": kw_stats, "pool_size": len(pool)},
                   ensure_ascii=False, indent=1), encoding="utf-8")

    by_role = defaultdict(list)
    for c in pool.values():
        by_role[(c["segment"], c["top_bottom"], c["sub"])].append(c)

    def detail_ok(c):
        try:
            d = api({"ver": "4.1", "mode": "getItem", "aid": key, "market": "dome", "om": "json", "no": c["no"]})
            it = (d.get("domeggook") or {}).get("item") or {}
            if not it:
                return False
            evidence_path_for(c["no"]).write_text(json.dumps(it, ensure_ascii=False), encoding="utf-8")
            state = str(it.get("state") or it.get("saleState") or "")
            if state and any(k in state for k in ("중지", "품절", "중단", "판매종료")):
                return False
            c["detail_deli"] = str(it.get("deli") or "")[:160]
            c["detail_option"] = str(it.get("option") or "")[:160]
            c["detail_verified_at"] = now_iso()
            return True
        except Exception:
            return False

    selected = []
    pid_n = 0
    for seg in ("MALE", "FEMALE", "GENDERLESS"):
        titles = []
        for tb in ("상의", "하의"):
            need = 10
            cands = sorted(
                [c for (s2, t2, _s3), lst in by_role.items() if s2 == seg and t2 == tb for c in lst],
                key=lambda c: (0 if 40000 <= c["retail"] <= 90000 else 1, -c["margin_pct"], c["no"]))
            sub_count = Counter()
            for c in cands:
                if need <= 0:
                    break
                if sub_count[c["sub"]] >= 4:
                    continue
                tok = re.sub(r"[0-9\[\](){}|/+_,.:;~% ]+", " ", c["title"]).strip()[:18]
                if tok in titles:
                    continue
                if not detail_ok(c):
                    continue
                pid_n += 1
                c["product_id"] = "PRD-N1-%02d" % pid_n
                c["gender"] = seg
                colors = [x for x in COLORS if x in c["title"]]
                c["colors"] = colors[:3] if colors else []
                selected.append(c)
                sub_count[c["sub"]] += 1
                titles.append(tok)
                need -= 1
            print("[select]", seg, tb, "total=", len(selected), flush=True)

    dist = Counter(c["gender"] for c in selected)
    print("distribution:", dict(dist))
    OUT_JSON.write_text(
        json.dumps({"built_at": now_iso(), "count": len(selected),
                    "distribution": dict(dist), "catalog": selected}, ensure_ascii=False, indent=1),
        encoding="utf-8")
    print("catalog written:", len(selected))

if __name__ == "__main__":
    main()
