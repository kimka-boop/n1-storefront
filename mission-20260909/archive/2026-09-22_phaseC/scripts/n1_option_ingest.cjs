#!/usr/bin/env node
/**
 * N1 SUPPLIER OPTION INGEST (2026-09-11) — Owner PDP/PURCHASE repair §9·§10·§16
 *
 * Canonical source: 도매꾹 상세페이지 인라인 옵션 데이터 (공급사 구조화 옵션 JSON)
 *   https://www.domeggook.com/<공급사코드>  →  ItemOptionController data:{"type","set","data"}
 *   (OpenAPI getItem은 §18 BLOCKED 403 — 공급사 페이지가 노출하는 구조화 옵션 JSON이
 *    Product Master(Products 탭)로 들어가는 유일한 구조화 경로다. UI 코드에서 사이즈를
 *    만들지 않는다 — 이 스크립트가 시트에 기록한 값만 PDP가 렌더링한다.)
 *
 * 산출:
 *   --scan  (기본) n1_option_ingest_result.json — 60품 옵션 수집+정규화 결과 (시트 미기록)
 *   --apply 위 결과를 Products 탭에 반영:
 *     색상옵션 / 사이즈옵션 / 옵션별재고(공급사 상태 플래그 1=판매중 0=판매종료 — 수량 아님) /
 *     공급옵션원본(신규 컬럼, raw JSON — 공급 주문 생성용 원시 옵션 보존 §10) /
 *     치수출처(실측 불가 품 MEASUREMENT_UNAVAILABLE — §17)
 *     사전 백업 탭 생성(백업_PRODUCTS_20260911_OPTIONS) + 리드백 검증
 *   --rollback 백업 탭의 옵션 컬럼 값만 복원
 *
 * 정규화 규칙(결정론적 — §10):
 *   raw "옵션/화이트 90" → color "화이트", size "90" (raw·code 그대로 보존)
 *   단일 차원 옵션: 수치/알파 사이즈형 → size 전용(color ""), 그 외 → color 전용(size "FREE")
 *   창작 금지: 옵션이 수집되지 않은 상품은 시트를 건드리지 않는다 (QA 리포트에 기록만)
 *
 * 실행 위치: mission-20260909/   env: ../.env.local (N1_SHEET_ID + 서비스 어카운트)
 */
process.loadEnvFile("../.env.local");
const { GoogleSpreadsheet } = require("../node_modules/google-spreadsheet");
const { JWT } = require("../node_modules/google-auth-library");
const fs = require("fs");
const http = require("http");
const https = require("https");
const { URL } = require("url");
require("./lockout_guard.cjs").assertDiscoveryAllowed("www.domeggook.com"); // RUN3 잠금 강제

const RESULT_JSON = "n1_option_ingest_result.json";
const BACKUP_TAB = "백업_PRODUCTS_20260911_OPTIONS";
const RAW_COL = "공급옵션원본";
const ALLOWED_HOSTS = new Set(["www.domeggook.com", "domeggook.com"]);
const OPT_COLS = ["색상옵션", "사이즈옵션", "옵션별재고", RAW_COL, "치수출처"];
const FETCH_DELAY_MS = 1400;

/* ── SSRF 가드 fetch — 고정 호스트 화이트리스트, same-host 리다이렉트만, EUC-KR ── */
function fetchPage(urlStr, redirects = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    if (!ALLOWED_HOSTS.has(u.hostname)) return reject(new Error("blocked host " + u.hostname));
    if (redirects > 3) return reject(new Error("too many redirects"));
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: "GET",
        headers: { "User-Agent": "Mozilla/5.0", Referer: "https://www.domeggook.com/" }, timeout: 25000 },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
          const loc = res.headers.location;
          res.resume();
          if (!loc) return reject(new Error("redirect w/o location"));
          const next = new URL(loc, u).toString();
          if (!ALLOWED_HOSTS.has(new URL(next).hostname)) return reject(new Error("blocked redirect " + next));
          return resolve(fetchPage(next, redirects + 1));
        }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error("http " + res.statusCode)); }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          // 도매꾹 상세/팝업은 EUC-KR 고정
          let text;
          try { text = new TextDecoder("euc-kr").decode(buf); }
          catch { text = buf.toString("utf8"); }
          resolve(text);
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.end();
  });
}

/* ── 상세페이지 인라인 옵션 JSON 파싱 — data : {"type":...,"set":{...},"data":{...}} ── */
function parseInlineOptions(html) {
  const marker = '{"type"';
  const seen = new Set();
  const out = [];
  let i = html.indexOf(marker);
  while (i !== -1) {
    const start = i;
    let depth = 0, instr = false, esc = false, end = -1;
    for (let j = start; j < Math.min(start + 120000, html.length); j++) {
      const c = html[j];
      if (instr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') instr = false;
        continue;
      }
      if (c === '"') instr = true;
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) { end = j + 1; break; }
      }
    }
    if (end !== -1) {
      try {
        const d = JSON.parse(html.slice(start, end));
        if (d && d.set && d.data) {
          const key = JSON.stringify(d.data);
          if (!seen.has(key)) { seen.add(key); out.push(d); }
        }
      } catch { /* 비옵션 블록 — 건너뜀 */ }
    }
    i = html.indexOf(marker, i + 1);
  }
  return out;
}

/* ── 옵션 데이터 → [{code, raw, price, dom, hid}] ──
   dom=1: 도매꾹 구매 채널 판매중 / dom=0·hid=1: 판매종료·숨김 (공급사 제공 상태값 — 창작 없음) */
function flattenOptionBlocks(blocks) {
  const rows = [];
  for (const block of blocks) {
    const meta = block.data || {};
    const codes = Object.keys(meta);
    if (!codes.length) continue;
    for (const code of codes) {
      const m = meta[code] || {};
      if (!m.name) continue;
      rows.push({
        code,
        raw: String(m.name),
        price: typeof m.domPrice === "number" ? m.domPrice : 0,
        dom: m.dom === 1,
        hid: m.hid === 1,
      });
    }
  }
  return rows;
}

/* ── 정규화 — 결정론적 분리 규칙 (§10)
   공급사 원시 옵션 3형식 (실측):
     "옵션/화이트 90"   색상+공백+크기   → color 화이트 · size 90
     "2XL/녹색"         크기/색상        → color 녹색 · size 2XL
     "그레이/2XL(95)"   색상/크기(호)    → color 그레이 · size 2XL(95)
   규칙: 1) 슬래시 2분할 — 한쪽만 사이즈형이면 배정 2) 공백 꼬리 토큰 사이즈형
   3) 단일 토큰 — 사이즈형이면 size 전용, 아니면 color 전용(size FREE). ── */
const SIZE_TOKEN =
  /^(FREE|F|1\s*SIZE|원사이즈|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|\d{2,3}|\d{2,3}\s*[~\-]\s*\d{2,3})(\(.{1,16}\))?$/i;
const isSizeToken = (t) => SIZE_TOKEN.test((t || "").trim());

function normalizeProduct(options) {
  const parsed = options.map((o) => {
    const status = o.dom && !o.hid ? "판매중" : "판매종료";
    const v = (o.raw || "").replace(/^옵션\s*\/\s*/, "").trim();
    let color = "", size = "";
    const slash = v.includes("/") ? v.split("/") : null;
    if (slash && slash.length === 2) {
      const a = slash[0].trim(), b = slash[1].trim();
      if (isSizeToken(a) && !isSizeToken(b)) { size = a; color = b; }
      else if (isSizeToken(b) && !isSizeToken(a)) { color = a; size = b; }
      else { color = v; } // 양쪽 성질이 같으면 단정 금지 — 원문을 color에 보존
    } else {
      const m = v.match(/^(.*?)[\s]+([^\s]+)$/);
      if (m && isSizeToken(m[2])) { color = m[1].trim(); size = m[2].trim(); }
      else if (isSizeToken(v)) { size = v; }
      else { color = v; }
    }
    return { ...o, status, color, size };
  });
  // 단일 차원 판정 — size가 전무하면 값들이 사이즈형인지 확인해 재배정
  const anySize = parsed.some((p) => p.size);
  if (!anySize) {
    const sizeLike = parsed.every((p) => p.color && isSizeToken(p.color));
    if (sizeLike) {
      for (const p of parsed) { p.size = p.color; p.color = ""; }
    } else if (parsed.length) {
      for (const p of parsed) { p.size = "FREE"; } // 색상만 있는 단일 차원 → 원사이즈
    }
  }
  return parsed;
}

function optionStockString(parsed) {
  return parsed
    .map((p) => `${[p.color, p.size].filter(Boolean).join("_")}:${p.status === "판매종료" ? 0 : 1}`)
    .join("|");
}

/* ═══════════════ main ═══════════════ */
(async () => {
  if (require.main !== module) return; // 모듈 로드 시 main 미실행 — 프로브/테스트 허용
  const apply = process.argv.includes("--apply");
  const rollback = process.argv.includes("--rollback");
  const auth = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();
  const products = doc.sheetsByTitle["Products"];
  await products.loadHeaderRow();
  const rows = await products.getRows();
  console.log("Products rows:", rows.length);

  if (rollback) {
    const backup = doc.sheetsByTitle[BACKUP_TAB];
    if (!backup) throw new Error("no backup tab: " + BACKUP_TAB);
    await backup.loadHeaderRow();
    const brows = await backup.getRows();
    const byId = new Map(brows.map((r) => [String(r.get("상품ID")).trim(), r]));
    let n = 0;
    for (const r of rows) {
      const b = byId.get(String(r.get("상품ID")).trim());
      if (!b) continue;
      for (const c of OPT_COLS) r.set(c, String(b.get(c) ?? ""));
      await r.save();
      n++;
    }
    console.log("ROLLBACK OK:", n, "rows restored from", BACKUP_TAB);
    return;
  }

  let result;
  if (apply) {
    result = JSON.parse(fs.readFileSync(RESULT_JSON, "utf-8"));
  } else {
    result = { generated_at: new Date().toISOString(), products: [] };
    for (const r of rows) {
      const pid = String(r.get("상품ID")).trim();
      const code = String(r.get("공급사코드")).trim();
      const entry = { product_id: pid, supplier_code: code, fetched: false };
      if (code && /^\d+$/.test(code)) {
        const url = `https://www.domeggook.com/${code}`;
        try {
          const html = await fetchPage(url);
          const blocks = parseInlineOptions(html);
          const options = flattenOptionBlocks(blocks);
          entry.fetched = true;
          const og = html.match(/og:title"?\s+content="([^"]+)"/);
          entry.page_title = og ? og[1].trim() : "";
          entry.option_type = blocks[0]?.type ?? "";
          entry.option_count = options.length;
          if (options.length) {
            const parsed = normalizeProduct(options);
            entry.parsed = parsed;
            entry.colors = [...new Set(parsed.map((p) => p.color).filter(Boolean))];
            entry.sizes = [...new Set(parsed.map((p) => p.size).filter(Boolean))];
            entry.soldout_options = parsed.filter((p) => p.status === "판매종료").length;
            entry.price_extra_options = parsed.filter((p) => p.price > 0).length;
          }
        } catch (e) {
          entry.error = String(e.message || e).slice(0, 120);
        }
      } else {
        entry.error = "no supplier code";
      }
      result.products.push(entry);
      console.log(pid, entry.fetched ? (entry.option_count ?? 0) + " opts" : "ERR " + entry.error);
      await new Promise((res) => setTimeout(res, FETCH_DELAY_MS));
    }
    const ok = result.products.filter((p) => p.fetched && (p.option_count ?? 0) > 0);
    result.summary = {
      total: result.products.length,
      fetched: result.products.filter((p) => p.fetched).length,
      with_options: ok.length,
      without_options: result.products.filter((p) => p.fetched && !p.option_count).map((p) => p.product_id),
      errors: result.products.filter((p) => p.error).map((p) => p.product_id + ": " + p.error),
    };
    fs.writeFileSync(RESULT_JSON, JSON.stringify(result, null, 1));
    console.log("SCAN OK →", RESULT_JSON, JSON.stringify(result.summary, null, 1));
    return;
  }

  /* ── apply: 백업 → 컬럼 신설 → 검증 게이트 → 값 반영 → 리드백 ──
     §36 검증 게이트: 스캔 시점 og:title이 시트 raw_name과 토큰 겹치지 않으면
     그 상품의 옵션은 기록하지 않는다 (다른 상품 페이지 가능성 — 창작 방지) */
  const tokenSet = (s) => new Set(String(s || "").split(/[\s/,|]+/).filter((t) => t.length >= 2));
  const titleMatches = (entry, rawName) => {
    if (!entry.page_title) return false;
    const a = tokenSet(rawName), b = tokenSet(entry.page_title);
    if (!a.size) return true;
    let hit = 0;
    for (const t of a) if (b.has(t)) hit++;
    return hit / a.size >= 0.4;
  };
  const byId = new Map(result.products.map((p) => [p.product_id, p]));
  // 1) 백업 탭 (전체 값 사본)
  const existingBackup = doc.sheetsByTitle[BACKUP_TAB];
  if (existingBackup) await doc.deleteSheet(existingBackup.sheetId);
  await doc.loadInfo();
  const headers = products.headerValues;
  const allVals = rows.map((r) => { const o = {}; for (const h of headers) o[h] = String(r.get(h) ?? ""); return o; });
  const rawResize = async (sheetId, rc, cc) => {
    await auth.authorize();
    const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + process.env.N1_SHEET_ID + ":batchUpdate", {
      method: "POST", headers: { Authorization: "Bearer " + auth.credentials.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [{ updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: rc, columnCount: cc } }, fields: "gridProperties(rowCount,columnCount)" } }] }),
    });
    if (!res.ok) throw new Error("resize fail " + res.status);
  };
  const backup = await doc.addSheet({ title: BACKUP_TAB });
  await rawResize(backup.sheetId, rows.length + 1, headers.length);
  await new Promise((r) => setTimeout(r, 800));
  await doc.loadInfo();
  const bSheet = doc.sheetsByTitle[BACKUP_TAB];
  await bSheet.setHeaderRow(headers);
  if (allVals.length) await bSheet.addRows(allVals);
  console.log("backup:", BACKUP_TAB, "<-", allVals.length, "rows");

  // 2) 필요 컬럼 신설(없으면) — 사이즈옵션 / 옵션별재고 / 치수출처 / 공급옵션원본
  const REQUIRED_COLS = ["색상옵션", "사이즈옵션", "옵션별재고", "치수출처", RAW_COL];
  const missingCols = REQUIRED_COLS.filter((c) => !headers.includes(c));
  if (missingCols.length) {
    const liveHeaders = [...headers, ...missingCols];
    await rawResize(products.sheetId, rows.length + 1, liveHeaders.length);
    await new Promise((r) => setTimeout(r, 800));
    await doc.loadInfo(); // resize 반영된 시트 객체로 재로드
    const freshProducts = doc.sheetsByTitle["Products"];
    await freshProducts.loadHeaderRow();
    await freshProducts.setHeaderRow(liveHeaders);
    await doc.loadInfo();
    console.log("columns added:", missingCols.join(", "));
  }
  // 3) 값 반영 (검증 게이트 통과 품만)
  let updated = 0, skipped = 0, rejected = 0;
  for (const r of rows) {
    const pid = String(r.get("상품ID")).trim();
    const p = byId.get(pid);
    if (!p || !p.parsed || !p.parsed.length) { skipped++; continue; }
    if (!titleMatches(p, r.get("raw_name"))) {
      rejected++;
      console.log("REJECT(title mismatch):", pid, "| page:", (p.page_title || "").slice(0, 40));
      continue;
    }
    r.set("색상옵션", (p.colors || []).join(", "));
    r.set("사이즈옵션", (p.sizes || []).join(", "));
    r.set("옵션별재고", optionStockString(p.parsed));
    r.set(RAW_COL, JSON.stringify(p.parsed.map(({ code, raw, color, size, price, status }) => ({ code, raw, color, size, price, status }))));
    const cur = String(r.get("치수출처") || "").trim();
    if (!cur || cur === "UNKNOWN") r.set("치수출처", "MEASUREMENT_UNAVAILABLE"); // §17 — 실측 데이터 없음을 정직하게
    await r.save();
    updated++;
  }
  console.log("APPLY OK: updated", updated, "| skipped(no supplier options)", skipped, "| rejected(title mismatch)", rejected);
  // 치수출처는 옵션 없는 품에도 명시(§38: UNKNOWN 금지) — 옵션 게이트와 독립
  if (rejected === 0 && skipped > 0) {
    for (const r of rows) {
      const pid = String(r.get("상품ID")).trim();
      const p = byId.get(pid);
      if (p && (!p.parsed || !p.parsed.length)) {
        const cur = String(r.get("치수출처") || "").trim();
        if (!cur || cur === "UNKNOWN") { r.set("치수출처", "MEASUREMENT_UNAVAILABLE"); await r.save(); }
      }
    }
  }
  // 4) 리드백 검증
  await doc.loadInfo();
  const re = doc.sheetsByTitle["Products"];
  await re.loadHeaderRow();
  const reRows = await re.getRows();
  let emptySizes = 0;
  for (const r of reRows) if (!String(r.get("사이즈옵션") || "").trim()) emptySizes++;
  console.log("READBACK:", reRows.length, "rows | rows without 사이즈옵션:", emptySizes);
})().catch((e) => { console.error("ERR:", e.message); process.exit(1); });
module.exports = { fetchPage, parseInlineOptions, flattenOptionBlocks, normalizeProduct, optionStockString };
