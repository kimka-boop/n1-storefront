#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""DOMEMAE_DROPSHIP 독립 경로 도달성 프로브 (2026-09-12 잠금 진단 RUN2)

잠금 정책상 도매꾹 OpenAPI(market=domem) 경로는 봉쇄됐다. 본 프로브는 그 대안인
domemae.com **직접 공개 표면**의 도달성만 실측한다:
  - 로그인·계정·credential 불요, 봇월 우회 금지(§18) — 단발 GET 소수.
  - 제품 데이터가 회원 로그인 뒤에 있는지(로그인 폼/회원전용 문구) 판정만.
  - 결과는 산출물로 기록 — 독립 어댑터 구현 가능 여부의 근거가 된다.

사용: python domemae_direct_probe.py
출력: JSON (stdout) — sourcing_pool_v2/domemae_direct_probe_20260912.json 권장
"""
import datetime
import json
import re
import sys
import urllib.error
import urllib.request

HOSTS = ["www.domemae.com", "domemae.com"]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"

LOGIN_SIGNAL_PATTERNS = [
    (r'<form[^>]+action="[^"]*(?:member|login)[^"]*"', "login_form"),
    (r"(?:로그인\s*(?:후|해야)|회원전용|회원만\s*열람|아이디.*비밀번호)", "member_only_copy"),
    (r"name=\"?(?:mb_id|user_id|member_id|login_id)\"?", "member_id_field"),
]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_opener = urllib.request.build_opener(NoRedirect)


def get(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with _opener.open(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), ""
    except Exception as e:  # noqa: BLE001 — 접근 실패 자체가 기록 대상이다
        return None, {}, f"EXCEPTION: {type(e).__name__}: {e}"[:160]


def login_wall_signals(html):
    sigs = []
    for pat, label in LOGIN_SIGNAL_PATTERNS:
        if re.search(pat, html):
            sigs.append(label)
    return sorted(set(sigs))


def title_of(html):
    m = re.search(r"<title>([^<]*)", html or "")
    return m.group(1).strip()[:100] if m else ""


def probe_host(host):
    out = {"host": host, "root": None, "search_probe": None, "attempts": []}
    st, hd, body = get(f"https://{host}/")
    out["root"] = {
        "status": st,
        "bytes": len(body),
        "redirect_to": hd.get("Location", ""),
        "title": title_of(body),
        "login_signals": login_wall_signals(body) if body else [],
    }
    for path in ("/shop/search.php", "/search.php", "/main/", "/index.php"):
        st2, _hd2, body2 = get(f"https://{host}{path}")
        if st2 == 200 and body2 and len(body2) > 200:
            out["search_probe"] = {
                "probe_path": path, "status": st2, "bytes": len(body2),
                "login_signals": login_wall_signals(body2),
            }
            break
        out["attempts"].append({"path": path, "status": st2})
    return out


if __name__ == "__main__":
    result = {
        "probe": "DOMEMAE_DROPSHIP_DIRECT_SURFACE",
        "purpose": "잠금 기간 중 domemae.com 독립 경로의 회원장벽 여부 실측 (봇월 우회 없음 §18)",
        "executed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "hosts": [probe_host(h) for h in HOSTS],
    }
    reachable = [h for h in result["hosts"] if (h.get("root") or {}).get("status") == 200]
    result["verdict"] = ("PUBLIC_SURFACE_REACHABLE" if reachable else
                         "UNREACHABLE_OR_WALLED — 상세는 hosts[].root 참조")
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1)
