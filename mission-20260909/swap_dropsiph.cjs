#!/usr/bin/env node
/**
 * N1 DROPSHIP REBUILD — 원자적 카탈로그 스왑 (Corrective Directive §12)
 * --swap: Products(구 도매꾹 60) → 백업_PRODUCTS_20260911 보존 →
 *         MASTER_DB_DROPSHIP_20260911(60행, DOMEMAE_DROPSHIP 자격)을 Products로 이관
 * --rollback: 백업_PRODUCTS_20260911 → Products 복원
 * 스왑 전 검증: 60행 · 20/20/20 · publish_ready 전원 TRUE · 자격 필드 전원 TRUE — 미충족 시 중단.
 * process.loadEnvFile("../.env.local")
 */
process.loadEnvFile("../.env.local");
const { GoogleSpreadsheet } = require("../node_modules/google-spreadsheet");
const { JWT } = require("../node_modules/google-auth-library");

const BACKUP_TAB = "백업_PRODUCTS_20260911";
const STAGING_TAB = "MASTER_DB_DROPSHIP_20260911";
const GENDER_TABS = { MALE: "남성", FEMALE: "여성", GENDERLESS: "젠더리스" };
const str = (v) => String(v ?? "").trim();

(async () => {
  const mode = process.argv.includes("--rollback") ? "rollback" : process.argv.includes("--swap") ? "swap" : "";
  if (!mode) { console.error("usage: node swap_dropsiph.cjs --swap | --rollback"); process.exit(1); }
  const auth = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();

  const readAll = async (sheet) => {
    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    return { headers: sheet.headerValues, rows: rows.map((r) => {
      const o = {};
      for (const h of sheet.headerValues) o[h] = str(r.get(h));
      return o;
    }) };
  };

  async function ensureTabFrom(tabTitle, source) {
    const existing = doc.sheetsByTitle[tabTitle];
    if (existing) await doc.deleteSheet(existing.sheetId);
    const s = await doc.addSheet({ title: tabTitle });
    await rawResize(auth, s.sheetId, Math.max(source.rows.length + 1, 2), Math.max(source.headers.length, 2));
    await new Promise((r) => setTimeout(r, 800));
    await doc.loadInfo();
    const fresh = doc.sheetsByTitle[tabTitle];
    await fresh.setHeaderRow(source.headers);
    if (source.rows.length) await fresh.addRows(source.rows);
    return fresh;
  }

  if (mode === "swap") {
    const staging = doc.sheetsByTitle[STAGING_TAB];
    if (!staging) throw new Error("staging tab 없음 — 먼저 master_db_dropsiph.cjs 실행");
    const next = await readAll(staging);
    // §12 스왑 전 검증
    if (next.rows.length !== 60) throw new Error("staging rows " + next.rows.length);
    const dist = { MALE: 0, FEMALE: 0, GENDERLESS: 0 };
    for (const r of next.rows) {
      if (r["publish_ready"] !== "TRUE") throw new Error(r["상품ID"] + " publish_ready 미충족");
      if (r["드롭십적격"] !== "TRUE" || r["단건주문"] !== "TRUE" || r["소비자직배송"] !== "TRUE") {
        throw new Error(r["상품ID"] + " 자격 미충족");
      }
      dist[r["성별"]] = (dist[r["성별"]] || 0) + 1;
    }
    if (dist.MALE !== 20 || dist.FEMALE !== 20 || dist.GENDERLESS !== 20) {
      throw new Error("20/20/20 미달: " + JSON.stringify(dist));
    }
    console.log("pre-swap validate: 60 rows · 20/20/20 · qualified all TRUE");

    const products = doc.sheetsByTitle["Products"];
    const current = await readAll(products);
    await ensureTabFrom(BACKUP_TAB, current);
    console.log("backup: " + BACKUP_TAB + " <- " + current.rows.length + " rows");

    if (current.rows.length) await products.clearRows();
    await new Promise((r) => setTimeout(r, 400));
    // Products 라이브 스키마(현재 헤더)에 맞춰 기록 — 없는 컬럼은 무시되고 코어는 전부 매핑됨
    const compact = next.rows.map((r) => {
      const o = {};
      for (const h of current.headers) o[h] = r[h] ?? "";
      return o;
    });
    await products.addRows(compact);
    console.log("swap: Products <- " + compact.length + " rows (DOMEMAE_DROPSHIP catalog)");

    for (const [g, tab] of Object.entries(GENDER_TABS)) {
      const view = {
        headers: next.headers.filter((h) => !h.startsWith("raw_") && h !== "trend_cluster_ids" && h !== "selection_reason_internal"),
        rows: next.rows.filter((r) => r["성별"] === g),
      };
      await ensureTabFrom(tab, view);
      console.log("view: " + tab + " <- " + view.rows.length + " rows");
    }
  } else {
    const backup = doc.sheetsByTitle[BACKUP_TAB];
    if (!backup) throw new Error("no backup tab");
    const saved = await readAll(backup);
    const products = doc.sheetsByTitle["Products"];
    await products.clearRows();
    await new Promise((r) => setTimeout(r, 400));
    const rows = saved.rows.map((r) => {
      const o = {};
      for (const h of saved.headers) o[h] = str(r[h] ?? "");
      return o;
    });
    if (rows.length) await products.addRows(rows);
    console.log("rollback: Products <- " + rows.length + " rows from " + BACKUP_TAB);
  }
  await doc.loadInfo();
  const p = doc.sheetsByTitle["Products"];
  const after = await readAll(p);
  console.log("verify: Products " + after.rows.length + " rows, index=" + p.index + ", sample=" + (after.rows[0] ? after.rows[0]["상품ID"] + " / " + after.rows[0]["상품명"] + " / " + after.rows[0]["공급사명"] : "(empty)"));
})().catch((e) => { console.error("ERR:", e.message); process.exit(1); });

async function rawResize(auth, sheetId, rowCount, columnCount) {
  await auth.authorize();
  const token = auth.credentials.access_token;
  const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + process.env.N1_SHEET_ID + ":batchUpdate", {
    method: "POST",
    headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount, columnCount } }, fields: "gridProperties(rowCount,columnCount)" } }] }),
  });
  if (!res.ok) throw new Error("resize fail " + res.status);
}
