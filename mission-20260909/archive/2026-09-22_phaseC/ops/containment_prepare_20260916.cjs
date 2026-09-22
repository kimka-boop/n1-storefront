// CATALOG EMERGENCY CONTAINMENT — Products 재고상태 판매중→준비중 (Owner 승인·지시 §2, 2026-09-16)
// 순서: PRE-WRITE SNAPSHOT(백업 탭+로컬 JSON) → WRITE → READBACK. 증거를 JSON으로 출력.
// 사용: node ops/containment_prepare_20260916.cjs > ops/containment_result_20260916.json
const fs = require("fs");
const path = require("path");
const { GoogleSpreadsheet } = require("google-spreadsheet");
const { JWT } = require("google-auth-library");

function loadEnvLocal() {
  const p = path.join(process.cwd(), ".env.local");
  const lines = fs.readFileSync(p, "utf-8").split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const m = lines[i].match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) {
      let val = m[2];
      if (val.startsWith('"')) {
        while (!val.endsWith('"') && i < lines.length) { i += 1; val += "\n" + lines[i]; }
        val = val.slice(1, -1).replace(/\\n/g, "\n");
      }
      if (!process.env[m[1]]) process.env[m[1]] = val;
    }
    i += 1;
  }
}

(async () => {
  loadEnvLocal();
  const auth = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();
  const sheet = doc.sheetsByTitle["Products"];

  const rows = await sheet.getRows();
  const now = new Date().toISOString();

  // 1) PRE-WRITE SNAPSHOT — 로컬 JSON + 백업 탭 (롤백 포인트)
  const snapRows = rows.map(r => ({ "상품ID": r.get("상품ID"), "상품명": r.get("상품명"), "재고상태": r.get("재고상태") }));
  const SNAP_TAB = "백업_PRODUCTS_20260916_CONTAINMENT";
  let snapTab = doc.sheetsByTitle[SNAP_TAB];
  if (!snapTab) {
    snapTab = await doc.addSheet({ title: SNAP_TAB, headerValues: ["상품ID", "상품명", "재고상태", "snapshotted_at"] });
    await snapTab.addRows(snapRows.map(s => ({ ...s, snapshotted_at: now })));
  }
  fs.writeFileSync(path.join("ops", "containment_snapshot_20260916.json"),
    JSON.stringify({ snapshot_tab_name: SNAP_TAB, snapshot_created_at: now, rows: snapRows }, null, 1), "utf-8");

  // 2) WRITE — 판매중 → 준비중
  const writeStartedAt = new Date().toISOString();
  let changed = 0, scanned = 0;
  // 셀 그리드 배치 — loadCells(1회) → setValue → saveUpdatedCells(1회)로 쿼터 최소화
  await sheet.loadCells();
  const colIdx = sheet.headerValues.indexOf("재고상태");
  if (colIdx < 0) throw new Error("재고상태 컬럼 미발견");
  for (let i = 0; i < rows.length; i++) {
    scanned += 1;
    const cell = sheet.getCell(i + 1, colIdx);
    const cur = String(cell.value || "").trim();
    if (cur !== "준비중") { cell.value = "준비중"; changed += 1; }
  }
  await sheet.saveUpdatedCells();
  const writeCompletedAt = new Date().toISOString();

  // 3) READBACK — 재로드 후 분포
  const rows2 = await sheet.getRows();
  const dist = {};
  for (const r of rows2) {
    const v = String(r.get("재고상태") || "").trim() || "(빈값)";
    dist[v] = (dist[v] || 0) + 1;
  }

  const result = {
    operation: "CATALOG_EMERGENCY_CONTAINMENT_SHEET_WRITE",
    authorized_by: "Owner 2026-09-16 (긴급 차단 — 이미 승인된 A등급 운영행위)",
    sheet_title: sheet.title,
    snapshot_tab_name: SNAP_TAB,
    snapshot_created_at: now,
    write_started_at: writeStartedAt,
    write_completed_at: writeCompletedAt,
    rows_scanned: scanned,
    rows_changed: changed,
    readback_row_count: rows2.length,
    readback_status_distribution: dist,
    expect: { "판매중": 0, "준비중": rows2.length },
  };
  console.log(JSON.stringify(result, null, 1));
})().catch(e => { console.error(JSON.stringify({ operation: "CATALOG_EMERGENCY_CONTAINMENT_SHEET_WRITE", result: "FAILED", error: String(e).slice(0, 500) }, null, 1)); process.exit(1); });
