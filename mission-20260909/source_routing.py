#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 SOURCE ROUTING — 발견(discovery) 라우팅 정책 강제 계층 (2026-09-12 근본원인 수정)

RC-1 실측: dropship_rebuild2.py(2026-09-11)는 발견을 domeggook.com OpenAPI
getItemList로 하드와이어했다(ALLOWED 상수 + DOMEGGOOK_API_KEY 게이트). 소싱
"정책"이 문서·스코어카드에만 존재하고 실행 코드가 이를 로드하지 않으면
행동은 바뀌지 않는다 — 본 모듈은 정책(N1_SOURCE_ROUTING_POLICY.json)을
실행 경로가 **반드시 로드하고 통과해야** 하는 게이트로 만든다.

계약:
  - assert_discovery_allowed(host=..., channel=...) — 발견 요청 직전에 호출.
    잠금 호스트/채널이면 SourceLockedError (무음 폴백 금지 — 제P조: 조용한
    대체 없이 중단·보고).
  - catalog_rebuild_allowed() — 카탈로그 재구빌드 허용 판독 (Owner 지시 필드).
  - SOURCE_CHANNEL_MAP — 풀 source_id → 게이트 채널 키 (정체 매핑; 운영모델
    판단 아님 — 운영 필드는 게이트가 증거로만 판정한다).

이 파일은 정책을 "문서"가 아니라 "코드 경로"에 붙인다 (Owner 지시: fix root
cause in CODE / ROUTING / HERMES POLICY).
"""
import json
import os
from pathlib import Path

POLICY_PATH = Path(__file__).resolve().parent / "N1_SOURCE_ROUTING_POLICY.json"


class SourceLockedError(SystemExit):
    """잠금 소스 발견 시도 — 스크립트를 즉시 중단한다 (무음 폴백 금지)."""


def load_policy():
    with open(POLICY_PATH, encoding="utf-8") as f:
        return json.load(f)


def locked_hosts():
    hosts = set()
    for s in load_policy().get("locked_sources", []):
        for h in s.get("hosts", []):
            hosts.add(h.lower())
            hosts.add(h.lower().removeprefix("www."))
    return hosts


def locked_apis():
    out = set()
    for s in load_policy().get("locked_sources", []):
        for a in s.get("apis", []):
            out.add(a.strip().lower())
    return out


def assert_discovery_allowed(host: str, channel: str = "", api_mode: str = "") -> None:
    """발견 요청 직전 호출 — 잠금 소스면 SystemExit(스크립트 중단·사유 출력)."""
    h = (host or "").lower().removeprefix("www.")
    if h in locked_hosts():
        pol = load_policy()
        raise SourceLockedError(
            f"\n[SOURCE LOCKED] {host} 발견은 잠겨 있다 "
            f"(policy v{pol.get('policy_version')}, {pol.get('authority')}).\n"
            f"  사유: {next((s.get('reason') for s in pol['locked_sources'] if h in [x.lower().removeprefix('www.') for x in s.get('hosts', [])]), '')}\n"
            f"  허용 채널: {', '.join(pol.get('allowed_discovery_channels', []))}\n"
            f"  무음 폴백 금지(제P조) — 잠금 채널로 대체하지 말고 중단한다."
        )
    if api_mode and api_mode.strip().lower() in locked_apis():
        raise SourceLockedError(f"[SOURCE LOCKED] api mode '{api_mode}'는 잠금 소스 경로다.")
    if channel:
        allowed = {c.upper() for c in load_policy().get("allowed_discovery_channels", [])}
        if channel.strip().upper() not in allowed:
            raise SourceLockedError(
                f"[CHANNEL NOT ALLOWED] {channel} — 라우팅 정책의 허용 발견 채널이 아니다 "
                f"({', '.join(sorted(allowed))})."
            )


def catalog_rebuild_allowed() -> bool:
    pol = load_policy()
    return bool(pol.get("catalog_rebuild_allowed"))


def assert_catalog_rebuild_allowed() -> None:
    if not catalog_rebuild_allowed():
        pol = load_policy()
        raise SourceLockedError(
            f"\n[CATALOG REBUILD BLOCKED] {pol.get('catalog_rebuild_block_reason')}"
        )


# 풀 source_id → 게이트 채널 키. 정체(identity) 매핑일 뿐이며 운영모델
# 판단(dropship_supported 등)은 여기서 하지 않는다 — 게이트가 증거로만 판정.
SOURCE_CHANNEL_MAP = {
    "OWNERCLAN": "OWNERCLAN_DROPSHIP",
    "CONIA": "CONIA_DROPSHIP",
    # DOMEGGOOK 계열은 잠금 정책상 발견 자체가 금지된다 — 의도적으로 매핑 없음.
    # "DOMEMAE": "DOMEMAE_DROPSHIP",  # 잠금 기간 중 경로 봉쇄 (domeggook API 경유)
}


def channel_for(source_id: str) -> str:
    return SOURCE_CHANNEL_MAP.get((source_id or "").strip().upper(), "UNKNOWN")


if __name__ == "__main__":
    pol = load_policy()
    print(json.dumps({
        "policy_version": pol.get("policy_version"),
        "locked_hosts": sorted(locked_hosts()),
        "allowed_discovery_channels": pol.get("allowed_discovery_channels"),
        "catalog_rebuild_allowed": catalog_rebuild_allowed(),
    }, ensure_ascii=False, indent=1))
