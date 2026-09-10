#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""도매꾹 OpenAPI v4.1 — 멀티마켓 프로브
market=dome(도매꾹) / market=domem(도매매 배송대행) 접근성을 실측한다.
키는 env(DOMEGGOOK_API_KEY)로만 — 값 출력 금지."""
import json, os, sys, urllib.request, urllib.parse

ALLOWED_HOST = "www.domeggook.com"
API_PATH = "/ssl/api/"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

_opener = urllib.request.build_opener(NoRedirect)

def api(params):
    query = urllib.parse.urlencode(params)
    url = urllib.parse.ParseResult(scheme="https", netloc=ALLOWED_HOST, path=API_PATH, params="", query=query, fragment="").geturl()
    assert url.startswith("https://" + ALLOWED_HOST + API_PATH), "host guard"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with _opener.open(req, timeout=25) as r:
        return json.loads(r.read().decode("utf-8", "replace"))

def probe(market, mode="getItemList", extra=None):
    key = os.environ.get("DOMEGGOOK_API_KEY", "")
    if not key:
        return {"market": market, "error": "DOMEGGOOK_API_KEY 미설정"}
    p = {"ver": "4.1", "mode": mode, "aid": key, "market": market, "om": "json", "kw": "니트", "sz": "5", "pg": "1"}
    if extra: p.update(extra)
    try:
        d = api(p)
        errs = d.get("errors")
        items = (d.get("domeggook", {}) or {}).get("list", {}) or {}
        # domem 응답 구조가 다를 수 있어 원문 키도 기록
        top_keys = list(d.keys())
        cnt = len(items.get("item", []) or [])
        total = items.get("total") or items.get("totalCount") or ""
        return {"market": market, "mode": mode, "errors": errs, "top_keys": top_keys,
                "item_count": cnt, "total": str(total)[:20],
                "sample": {k: str(v)[:40] for k, v in (items.get("item", [{}]) or [{}])[0].items()} if cnt else None}
    except Exception as e:
        return {"market": market, "mode": mode, "exception": str(e)[:120]}

if __name__ == "__main__":
    out = [probe("dome"), probe("domem"), probe("domaemae"), probe("domeme")]
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
