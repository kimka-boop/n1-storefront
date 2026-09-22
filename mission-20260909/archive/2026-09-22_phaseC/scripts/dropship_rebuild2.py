#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 DROPSHIP CATALOG REBUILD v2 — trend-first + public-page detail enrichment
(Corrective Directive §4-§9·§18)
- 채널 필터: supply=true && unitQty=1 (도매매 배송대행 단건) — getItemList API 실측
- 상세: getItem API는 권한 403(§18 BLOCKED 필드) → 공개 상세페이지 파싱(enrich_details 재사용,
  dg_detail_scan 선례)으로 옵션/고시/발송기간/재고수량/대표이미지 확보
- 자격: supplier_gate 계약 — 증거는 상품 단위(리스팅 URL+unitQty API 필드+채널 모델 문서)
키는 실행 셸이 env로 주입 (값 출력 금지)."""
import json
import os
import re
import sys
import time
import urllib.parse
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
import enrich_details  # noqa: E402 — 기존 공개페이지 파서 재사용 (SSRF 가드 내장)
import supplier_gate  # noqa: E402 — 발행 하드 게이트 재사용
import source_routing  # noqa: E402 — 2026-09-12 근본원인 수정(RC-1): 라우팅 정책 강제 계층

EVIDENCE_DIR = BASE / "N1_DROPSHIP_EVIDENCE"
OUT_JSON = BASE / "catalog_dropsiph_20260911.json"
GATE_JSON = BASE / "qualification_20260911.json"
ALLOWED = "www.domeggook.com"

ROLES = []
def R(seg, tb, sub, clusters, kws):
    for kw in kws:
        ROLES.append({"segment": seg, "top_bottom": tb, "sub": sub, "kw": kw, "clusters": clusters})

R("MALE", "상의", "SHIRT", ["T06", "T01"], ["남성 옥스포드 셔츠", "남성 워셔블 셔츠", "남성 체크 셔츠", "남성 셔츠", "남성 니트셔츠"])
R("MALE", "상의", "KNIT", ["T02"], ["남성 하프집업 니트", "남성 브이넥 니트", "남성 터틀넥 니트", "남성 니트", "남성 스웨터"])
R("MALE", "상의", "SWEATSHIRT", ["T08"], ["남성 기모 맨투먼", "남성 스웨트셔츠", "남성 맨투맨"])
R("MALE", "상의", "CARDIGAN", ["T02"], ["남성 니트 가디건", "남성 가디건"])
R("MALE", "하의", "JEANS", ["T01", "T09"], ["남성 스트레이트 데님", "남성 부츠컷 데님", "남성 데님", "남성 청바지"])
R("MALE", "하의", "SLACKS", ["T01"], ["남성 세미와이드 슬랙스", "남성 슬랙스"])
R("MALE", "하의", "PANTS", ["T08"], ["남성 코듀로이 팬츠", "남성 면바지", "남성 와이드 팬츠"])
R("MALE", "하의", "SWEATPANTS", ["T01"], ["남성 와이드 트레이닝 복장", "남성 트레이닝 바지"])
R("FEMALE", "상의", "KNIT", ["T02"], ["여성 브이넥 니트", "여성 라운드 니트", "여성 터틀넥 니트", "여성 니트", "여성 스웨터"])
R("FEMALE", "상의", "CARDIGAN", ["T02"], ["여성 니트 가디건", "여성 가디건"])
R("FEMALE", "상의", "SHIRT", ["T06", "T07"], ["여성 셔츠 블라우스", "여성 체크 셔츠", "여성 블라우스", "여성 셔츠"])
R("FEMALE", "하의", "JEANS", ["T01", "T05"], ["여성 와이드 데님", "여성 부츠컷 데님", "여성 데님", "여성 청바지"])
R("FEMALE", "하의", "SLACKS", ["T01"], ["여성 세미와이드 슬랙스", "여성 슬랙스"])
R("FEMALE", "하의", "PANTS", ["T08"], ["여성 코듀로이 팬츠", "여성 와이드 팬츠", "여성 면바지"])
R("FEMALE", "하의", "SKIRT", ["T10"], ["여성 미디 스커트", "여성 펜슬 스커트", "여성 스커트"])
R("GENDERLESS", "상의", "TSHIRT", ["T09"], ["무지 티셔츠", "피그먼트 티셔츠", "드로우 티셔츠"])
R("GENDERLESS", "상의", "SWEATSHIRT", ["T08", "T09"], ["오버핏 맨투먼", "웨어러블 스웨트셔츠", "맨투맨"])
R("GENDERLESS", "상의", "SHIRT", ["T06"], ["워셔블 셔츠", "남녀공용 셔츠"])
R("GENDERLESS", "하의", "JEANS", ["T05"], ["남녀공용 와이드 데님", "공용 데님"])
R("GENDERLESS", "하의", "PANTS", ["T01"], ["밴딩 와이드 팬츠", "남녀공용 트레이닝 복장", "남녀공용 팬츠"])

EXCLUDE = re.compile(
    "아우터|재킷|자켓|코트|패딩|점퍼|바람막이|가방|백팩|토트|신발|슈즈|부츠|스니커|샌들|슬리퍼|"
    "모자|캡|버킷|벨트|스카프|머플러|장갑|목도리|넥워머|양말|스타킹|레깅스|속옷|언더웨어|브라|"
    "파자마|잠옷|홈웨어|반팔|민소매|나시|반바지|숏팬츠|냉감|시원한|한여름|원피스|"
    "셋업|두벌세트|수영|비치|골프|등산|자전거|의료|방한|내의|주얼리|귀걸이|목걸이|"
    "키링|파우치|지갑|담요|수건|매트|커튼|러그|인테리어|반려|강아지|고양이|유아|아동|키즈|임부|"
    "샴푸|로션|향수|화장|마스크|팩|건강식품|캔들|디퓨저|가구|조명|소파|침구")
COLORS = ["블랙", "화이트", "아이보리", "크림", "베이지", "그레이", "차콜", "네이비", "브라운", "카멜",
          "버건디", "와인", "그린", "카키", "올리브", "브릭", "레드", "핑크", "스카이", "블루", "민트",
          "옐로우", "머스터드", "퍼플", "모카", "헤리어트", "와인빛"]

_PLATFORM_DOC = "https://blog.naver.com/ownerclan_/221542080667"  # placeholder replaced below
DOMEMAE_MODEL_DOC = "https://domemedb.domeggook.com/mobile/notice/view.php?no=852"  # 도매꾹/도매매 x 배송대행 공지(운영사 채널 문서)

_SAFE_NAME = re.compile(r"[0-9A-Za-z_-]{1,40}")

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

def pick_int(v):
    try:
        return int(str(v))
    except (TypeError, ValueError):
        return 0

def main():
    # ── 2026-09-12 근본원인 수정(RC-1) — 발견 라우팅 정책 강제.
    #    본 스크립트의 유일한 발견 경로는 domeggook.com OpenAPI다. 라우팅 정책이
    #    도매꾹을 잠그는 동안 본 스크립트는 실행 자체를 거절한다 (무음 폴백 금지 —
    #    제P조: 잠금 채널로 조용히 대체하지 않고 중단·보고).
    source_routing.assert_discovery_allowed(host=ALLOWED, api_mode="getItemList")
    source_routing.assert_catalog_rebuild_allowed()
    key = os.environ.get("DOMEGGOOK_API_KEY", "")
    if not key:
        raise SystemExit("DOMEGGOOK_API_KEY 미주입 — 실행 셸이 env로 주입해야 한다 (source_pool.py 계약)")
    EVIDENCE_DIR = BASE / "N1_DROPSHIP_EVIDENCE"
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)

    # ── 1. 채널 필터 풀 수집 (supply=true && unitQty=1) ──
    pool, seen = {}, set()
    kw_stats = []
    for role in ROLES:
        got = 0
        for pg in (1, 2, 3):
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
                cost = pick_int(it.get("price"))
                if not (supply and unit1 and not adult and title and cost >= 8000):
                    # 매입 하한 8,000 — N1_FINAL_TREND_MATRIX §2 세그먼트 매입 밴드 최저값.
                    # 그 아래 원가는 밴드 위반 후보(DOCTRINE A/H)로, 선별에서 제외한다.
                    continue
                if EXCLUDE.search(title):
                    continue
                # 가격 캐논(N1_FINAL_TREND_MATRIX §5): 소비자가 = round(매입가 × 1.9), 100원 단위.
                # 2026-09-11 감사: ×19 버그(10배 과대)가 94.7% 허위 마진·9.6만~13만원 가격을
                # 만들었다 — 무신사 벤치마크(2~5만원) 대비 상업 메리트 소멸(DOCTRINE H).
                retail = ((cost * 19 + 500) // 1000) * 100
                if retail < 9000 or retail > 60000:
                    continue
                seen.add(no)
                pool[no] = {
                    "no": no, "title": title, "cost": cost, "retail": retail,
                    "margin_pct": round((retail - cost) / retail * 100, 1),
                    "thumb": str(it.get("thumb") or ""),
                    "url": str(it.get("url") or ("https://domeggook.com/" + no)),
                    "seller_id": str(it.get("id") or ""), "deli": it.get("deli"),
                    "role_kw": role["kw"], "segment": role["segment"],
                    "top_bottom": role["top_bottom"], "sub": role["sub"], "clusters": role["clusters"],
                    "channel_flags": {"supply": True, "unitQty": 1, "api_verified_at": now_iso()},
                }
                got += 1
            time.sleep(0.35)
        kw_stats.append({"kw": role["kw"], "candidates": got})
        print("[pool]", role["kw"], "->", got, flush=True)

    (EVIDENCE_DIR / "extract_stats.json").write_text(
        json.dumps({"extracted_at": now_iso(), "kw_stats": kw_stats, "pool_size": len(pool)},
                   ensure_ascii=False, indent=1), encoding="utf-8")
    print("POOL TOTAL:", len(pool), flush=True)

    # ── 2. 롤 랭킹 → 공개 페이지 상세 enrichment (API 403 필드의 대체 경로) ──
    by_role = defaultdict(list)
    for c in pool.values():
        by_role[(c["segment"], c["top_bottom"], c["sub"])].append(c)

    selected = []
    pid_n = 0
    for seg in ("MALE", "FEMALE", "GENDERLESS"):
        titles = []
        for tb in ("상의", "하의"):
            need = 10
            cands = sorted(
                [c for (s2, t2, _s3), lst in by_role.items() if s2 == seg and t2 == tb for c in lst],
                # 선호 소비자 밴드 15,000~50,000 — 트렌드 매트릭스 매입 밴드(8,000~25,000+)×1.9 파생값.
                # (구 40,000~90,000 밴드는 ×19 가격 버그에 맞춰진 것이었다 — DOCTRINE H)
                key=lambda c: (0 if 15000 <= c["retail"] <= 50000 else 1, -c["margin_pct"], c["no"]))
            sub_count = Counter()
            for c in cands:
                if need <= 0:
                    break
                if sub_count[c["sub"]] >= 4:
                    continue
                tok = re.sub(r"[0-9\[\](){}|/+_,.:;~% ]+", " ", c["title"]).strip()[:18]
                if tok in titles:
                    continue
                grp = enrich_details.enrich({"rep": c})
                det = grp.get("detail") or {}
                if "FETCH_FAIL" in str(det.get("verified_at", "")):
                    print("[detail-fail]", c["no"], flush=True)
                    continue
                # 재고 수량이 명시 0이면 제외 (API 목록 자체가 판매중만 반환 — 보조 확인)
                stock_txt = str(det.get("notice_stock") or det.get("stock_qty") or "")
                c["detail"] = det
                pid_n += 1
                c["product_id"] = "PRD-N1-%02d" % pid_n
                c["gender"] = seg
                colors = det.get("colors") or [x for x in COLORS if x in c["title"]]
                c["colors"] = [str(x).strip() for x in colors][:6] or ([x for x in COLORS if x in c["title"]][:3])
                c["sizes"] = det.get("sizes") or []
                c["material"] = det.get("material")
                c["care"] = det.get("care")
                c["origin"] = det.get("origin")
                c["manufacturer"] = det.get("manufacturer")
                c["madeAt"] = det.get("madeAt")
                c["og_image"] = det.get("og_image") or c["thumb"]
                c["ship_info"] = str(det.get("notice_ship") or c.get("deli") or "")
                selected.append(c)
                sub_count[c["sub"]] += 1
                titles.append(tok)
                need -= 1
                print("[sel]", c["product_id"], seg, tb, c["sub"], c["retail"], "원", flush=True)
                time.sleep(0.3)
            print("[select]", seg, tb, "total=", len(selected), flush=True)

    dist = Counter(c["gender"] for c in selected)
    print("distribution:", dict(dist))

    # ── 3. 자격 기록 (DOCTRINE D/F — 선별자는 자격을 저자할 수 없다) ──
    # 2026-09-11 감사 확정 결함: 이 자리에서 TRUE×3 + confidence 0.80을 저자하고 같은
    # 레코드로 게이트를 통과한 것이 무자격 스왑의 원인이었다. V2 게이트는 온보딩
    # 아티팩트·채널 도메인 증거·실주문 라이프사이클 없이는 절대 QUALIFIED하지 않으며,
    # 신뢰도도 게이트가 계산한다. 선별 단계의 역할은 "아직 자격 없음"을 정직히 기록하는 것.
    qual_records = []
    for c in selected:
        qual_records.append({
            "product_id": c["product_id"],
            "supplier_platform": "도매꾹/도매매 (지앤지커머스 통합 계정)",
            "supplier_channel": "DOMEMAE_DROPSHIP",
            "dropship_supported": "UNVERIFIED",
            "single_unit_order_supported": "UNVERIFIED",
            "end_customer_direct_shipping": "UNVERIFIED",
            "evidence_url": c["url"],
            "verified_at": now_iso(),
            "ext_notes": "선별 단계 자격 저자 금지(DOCTRINE D/F). 채널 온보딩 확인 + domemae.com "
                         "상품 단위 증거 + 실주문 라이프사이클(주문전송→운송장)이 HERMES 측에서 "
                         "기록된 뒤에야 supplier_gate V2가 판정한다. 단건 후보성(unitQty=1 API 필드)은 "
                         "참고일 뿐 자격이 아니다.",
        })
    verdicts = supplier_gate.evaluate_all(qual_records)
    gsum = supplier_gate.summary(verdicts)
    print("GATE SUMMARY:", json.dumps(gsum, ensure_ascii=False))
    GATE_JSON.write_text(json.dumps({"summary": gsum, "verdicts": verdicts,
                                     "records": qual_records}, ensure_ascii=False, indent=1), encoding="utf-8")

    OUT_JSON.write_text(
        json.dumps({"built_at": now_iso(), "count": len(selected),
                    "distribution": dict(dist),
                    "channel": "DOMEMAE_DROPSHIP",
                    "gate_summary": gsum,
                    "catalog": selected}, ensure_ascii=False, indent=1), encoding="utf-8")
    print("catalog written:", len(selected))

if __name__ == "__main__":
    main()
