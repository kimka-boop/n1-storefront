// COLLECTION STRUCTURE DUMP — 라이브 Products+Pairs 읽기전용 덤프 (semantic correction 감사 입력)
// 라이브 시트를 수정하지 않는다. 사용: node ops/collection_dump.cjs > collection_dump.json
const fs = require("fs");
const path = require("path");
const { openDoc } = require("../mission-20260909/sheets_client.cjs");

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
  const { doc } = await openDoc();

  const products = doc.sheetsByTitle["Products"];
  await products.loadHeaderRow();
  const prows = await products.getRows();
  const pheaders = products.headerValues;

  const pairsSheet = doc.sheetsByTitle["Pairs"];
  let pairs = [], pairHeaders = [];
  if (pairsSheet) {
    await pairsSheet.loadHeaderRow();
    pairHeaders = pairsSheet.headerValues;
    const rrows = await pairsSheet.getRows();
    pairs = rrows.map((r) => {
      const o = {};
      for (const h of pairHeaders) o[h] = String(r.get(h) ?? "");
      return o;
    });
  }

  const out = {
    dumped_at: new Date().toISOString(),
    product_count: prows.length,
    product_headers: pheaders,
    products: prows.map((r) => {
      const o = {};
      for (const h of pheaders) o[h] = String(r.get(h) ?? "");
      return o;
    }),
    pair_row_count_raw: pairs.length,
    pair_headers: pairHeaders,
    pairs,
  };
  process.stdout.write(JSON.stringify(out));
})().catch((e) => { console.error("DUMP FAILED:", e.message); process.exit(1); });
