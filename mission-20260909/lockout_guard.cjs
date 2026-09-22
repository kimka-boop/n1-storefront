#!/usr/bin/env node
/**
 * N1 SOURCE LOCKOUT GUARD (Node 공용 모듈) — 2026-09-12 RUN3
 * N1_SOURCE_ROUTING_POLICY.json(source_routing.py와 동일 SSOT)을 읽어
 * Node 경로(옵션 수집·스테이징·시트 반영)에도 잠금 강제를 붙인다.
 *   - assertDiscoveryAllowed(host)   발견/수집 도구 시작 시 잠금 호스트면 exit(2)
 *   - assertCatalogFreeOfLockedHosts(p) 카탈로그 JSON의 source/evidence 호스트가
 *     잠금 호스트면 Sheet 반영 전 exit(2) — "도매꾹 제품의 Sheet 재기록 금지"(Owner 지시)
 * 정책 위반은 조용히 통과하지 않는다(제P조) — 출력 후 비정상 종료.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const POLICY_PATH = path.join(__dirname, "N1_SOURCE_ROUTING_POLICY.json");

function loadPolicy() {
  return JSON.parse(fs.readFileSync(POLICY_PATH, "utf-8"));
}

function lockedHosts(policy) {
  const out = new Set();
  for (const s of policy.locked_sources || []) {
    for (const h of s.hosts || []) {
      out.add(String(h).toLowerCase().replace(/^www\./, ""));
    }
  }
  return out;
}

function hostOf(u) {
  try {
    return String(new URL(String(u)).hostname || "").toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function assertDiscoveryAllowed(host) {
  const policy = loadPolicy();
  const h = String(host || "").toLowerCase().replace(/^www\./, "");
  if (lockedHosts(policy).has(h)) {
    console.error(
      `[SOURCE LOCKED] ${host} 발견/수집은 잠겨 있다 ` +
      `(policy v${policy.policy_version} — ${policy.authority}). ` +
      `허용 채널: ${(policy.allowed_discovery_channels || []).join(", ")}. ` +
      `무음 폴백 금지(제P조) — 중단한다.`);
    process.exit(2);
  }
}

function assertCatalogFreeOfLockedHosts(catalogJsonPath) {
  const policy = loadPolicy();
  const locked = lockedHosts(policy);
  const data = JSON.parse(fs.readFileSync(catalogJsonPath, "utf-8"));
  const items = Array.isArray(data) ? data : (data.catalog || data.items || data.products || []);
  const hits = [];
  for (const it of items) {
    for (const k of ["source_url", "evidence_url", "url", "공급사URL"]) {
      const h = hostOf(it && it[k]);
      if (h && locked.has(h)) {
        hits.push({ id: (it && (it.no || it.상품ID || it.id)) || "", host: h, field: k });
      }
    }
  }
  if (hits.length) {
    console.error(
      `[SOURCE LOCKED] ${catalogJsonPath}: 잠금 호스트 출처 ${hits.length}/${items.length}건 — ` +
      `이 카탈로그의 시트 반영·스테이징은 거부된다 (policy v${policy.policy_version}).`);
    process.exit(2);
  }
  return { checked: items.length, locked_hits: 0, catalog: catalogJsonPath };
}

module.exports = { loadPolicy, lockedHosts, hostOf, assertDiscoveryAllowed, assertCatalogFreeOfLockedHosts };

if (require.main === module) {
  const i = process.argv.indexOf("--check-catalog");
  if (i > 0 && process.argv[i + 1]) {
    console.log(JSON.stringify(assertCatalogFreeOfLockedHosts(process.argv[i + 1])));
  } else {
    console.error("usage: node lockout_guard.cjs --check-catalog <catalog.json>");
    process.exit(1);
  }
}
