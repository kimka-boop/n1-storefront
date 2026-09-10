#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 SOURCING POOL V2 — 공용 유틸 (Source Failure Audit §6 재시작 조건 대응)

원칙:
  - 공개 열람만: GET/POST 브라우저 동등 요청, 로그인·봇월 우회 금지 (§18).
  - 고정 https + 고정 호스트 가드, 리다이렉트 미추종.
  - 모든 아이템에 evidence_url + extracted_at 기록 (증거 없는 레코드 금지).
  - 공급사 운영모델 판단 필드(dropship_supported 등)는 어댑터가 절대 채우지
    않는다 — 그것은 온보딩 후 거래구조 증거의 영역이다 (§7 No guessing).
  - 풀은 "후보 원료"일 뿐이며 발행 가능성 판정은 supplier_gate.py가 유일하게 한다.
  - 파일 I/O 없음 — JSON을 stdout으로 출력. 셸 리다이렉션으로 저장 (저장소 관례).
"""
import re
import urllib.parse
import urllib.request
from datetime import datetime, timezone


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
_opener = urllib.request.build_opener(NoRedirect)


class HostGuard:
    """허용 호스트 외 요청 원천 차단 + 세션 쿠키 유지(공개 열람 범위)."""

    def __init__(self, allowed_host):
        self.allowed_host = allowed_host
        self.cookie = ""

    def request(self, path_or_url, data=None, headers=None, timeout=25):
        url = urllib.parse.urljoin(f"https://{self.allowed_host}/", path_or_url)
        pr = urllib.parse.urlparse(url)
        assert pr.scheme == "https", "https only"
        assert pr.netloc == self.allowed_host, f"host guard: {pr.netloc}"
        hdrs = {"User-Agent": _UA}
        if self.cookie:
            hdrs["Cookie"] = self.cookie
        if data is not None:
            hdrs["Content-Type"] = "application/x-www-form-urlencoded"
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(url, data=data, headers=hdrs)
        with _opener.open(req, timeout=timeout) as r:
            set_cookie = r.headers.get("Set-Cookie")
            if set_cookie:
                self.cookie = set_cookie.split(";")[0]
            return r.read().decode("utf-8", "replace")

    def get(self, path, **kw):
        return self.request(path, **kw)

    def post_form(self, path, fields, **kw):
        body = urllib.parse.urlencode(fields).encode("utf-8")
        return self.request(path, data=body,
                            headers={"X-Requested-With": "XMLHttpRequest",
                                     "Referer": f"https://{self.allowed_host}/"}, **kw)


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def clean_ws(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()
