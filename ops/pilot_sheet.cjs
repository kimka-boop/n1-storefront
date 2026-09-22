#!/usr/bin/env node
// Pilot test sheet — 새 전용 탭 N1_PUBLIC_DISCOVERY_PILOT_20260916 (메인 PRODUCTS 불접촉)
// usage: node pilot_sheet.cjs <N1_PILOT_FINAL_CANDIDATES.json path>
const fs = require('fs');
const path = require('path');
const { GoogleSpreadsheet } = require('google-spreadsheet');
const { JWT } = require('google-auth-library');

const TAB = 'N1_PUBLIC_DISCOVERY_PILOT_20260916';
const ENV_P = 'C:\\Users\\MY-PC\\Documents\\n1-storefront\\.env.local';
function parseEnv(text) {
  const out = {}; const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const key = s.slice(0, eq).trim();
    let val = s.slice(eq + 1).trim();
    if (val.startsWith('"') && !(val.length > 1 && val.endsWith('"'))) {
      let buf = val;
      while (i + 1 < lines.length) { i++; buf += '\n' + lines[i]; if (lines[i].trim().endsWith('"')) break; }
      val = buf;
    }
    if (val.length > 1 && val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
    out[key] = val;
  }
  return out;
}
const env = parseEnv(fs.readFileSync(ENV_P, 'utf8'));

(async () => {
  const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const cands = data.candidates;
  const doc = new GoogleSpreadsheet(env['N1_SHEET_ID'], new JWT({ email: env['GOOGLE_SERVICE_ACCOUNT_EMAIL'], key: env['GOOGLE_PRIVATE_KEY'].replace(/\\n/g, '\n'), scopes: ['https://www.googleapis.com/auth/spreadsheets'] }));
  await doc.loadInfo();
  let sheet = doc.sheetsByTitle[TAB];
  if (!sheet) sheet = await doc.addSheet({ title: TAB, headerValues: ['Pilot ID','상품명','공급처','URL','Role','Gender','Cluster','Requirement','Trend Match','Product Type','Fit','Material','Color','Size','공개가격','공급가 상태','재고 상태','직배송 상태','Qualification','Missing Info','Why Candidate','Decision'] });
  const existing = await sheet.getRows();
  if (existing.length > 0) { console.log(JSON.stringify({ already_written: true, existing_rows: existing.length })); return; }
  const rows = cands.map(c => {
    const missing = ['supplier_cost','stock','single_unit','direct_shipping','option_info','size_info','material','fit','silhouette','color']
      .filter(k => String(c[k] || '').startsWith('UNVERIFIED') || String(c[k]) === 'UNAVAILABLE').map(k => k + '=UNVERIFIED');
    return { 'Pilot ID': c.pilot_product_id, '상품명': c.product_name, '공급처': c.supplier_name, 'URL': c.source_url,
      'Role': c.role, 'Gender': c.gender, 'Cluster': c.cluster_id, 'Requirement': c.requirement_spec_id,
      'Trend Match': c.trend_match, 'Product Type': c.product_type || 'UNVERIFIED', 'Fit': c.fit, 'Material': c.material,
      'Color': c.color, 'Size': c.size_info, '공개가격': String(c.displayed_price_krw), '공급가 상태': String(c.supplier_cost),
      '재고 상태': String(c.stock), '직배송 상태': String(c.direct_shipping), 'Qualification': c.qualification_status,
      'Missing Info': missing.join(', ') || 'NONE', 'Why Candidate': c.why_candidate,
      'Decision': c.decision + (c.reject_reason && c.reject_reason !== 'N/A' ? ' (' + c.reject_reason + ')' : '') };
  });
  await sheet.addRows(rows);
  const back = await sheet.getRows();
  const dist = {};
  cands.forEach(c => { const d = c.decision; dist[d] = (dist[d] || 0) + 1; });
  console.log(JSON.stringify({ rows_written: rows.length, readback_rows: back.length,
    candidate_count: cands.filter(c => c.decision === 'PILOT_DOCUMENTARY_CANDIDATE').length,
    rejected_count: cands.filter(c => c.decision === 'PILOT_REJECTED').length,
    status_distribution: dist, tab: TAB,
    readback_sample: { first_id: back[0] && back[0].get('Pilot ID'), first_name: back[0] && back[0].get('상품명'),
      last_id: back[back.length - 1] && back[back.length - 1].get('Pilot ID') } }));
})().catch(e => { console.error('PILOT_SHEET_WRITE_FAILURE', e.message); process.exit(1); });
