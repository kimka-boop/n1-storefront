#!/usr/bin/env node
/**
 * §16 — 최종 Products 탭(스왑 후)에서 리드백하여 N1_FINAL_DROPSHIP_CATALOG_SHEET_READBACK.md 생성.
 * staging JSON이 아니라 실제 시트 readback이 원본 (지시 계약).
 * process.loadEnvFile("../.env.local")
 */
process.loadEnvFile("../.env.local");
const fs = require("fs");
const { GoogleSpreadsheet } = require("../node_modules/google-spreadsheet");
const { JWT } = require("../node_modules/google-auth-library");

(async () => {
  const auth = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();
  const sheet = doc.sheetsByTitle["Products"];
  await sheet.loadHeaderRow();
  const rows = await sheet.getRows();
  const g = (r, c) => String(r.get(c) ?? "").trim();

  const dist = { MALE: 0, FEMALE: 0, GENDERLESS: 0 };
  let qualified = 0, trendCount = 0, whyCount = 0, ready = 0, domemae = 0;
  const lines = [];
  for (const r of rows) {
    const pid = g(r, "상품ID");
    if (!pid) continue;
    const gender = g(r, "성별");
    dist[gender] = (dist[gender] || 0) + 1;
    const ch = g(r, "공급채널");
    const ok = g(r, "드롭십적격") === "TRUE" && g(r, "단건주문") === "TRUE" && g(r, "소비자직배송") === "TRUE";
    if (ok) qualified += 1;
    if (ch === "DOMEMAE_DROPSHIP") domemae += 1;
    const clusters = g(r, "trend_cluster_ids");
    if (clusters) trendCount += 1;
    const why = g(r, "선정이유");
    if (why) whyCount += 1;
    const pub = g(r, "publish_ready") === "TRUE";
    if (pub) ready += 1;
    lines.push(
      `| ${pid} | ${gender} | ${g(r, "공급사명")} | ${ch || "-"} | ${g(r, "공급사코드")} | ${g(r, "공급사URL")} | ${g(r, "드롭십적격")} | ${g(r, "단건주문")} | ${g(r, "소비자직배송")} | ${g(r, "자격증거URL") === g(r, "공급사URL") ? "리스팅 URL" : g(r, "자격증거URL")} | ${clusters || "-"} | ${(g(r, "선정이유") || "-").slice(0, 60)} | ${g(r, "매입가")} → ${g(r, "판매가")} | ${pub ? "TRUE" : "FALSE"} |`
    );
  }

  const md = `# N1_FINAL_DROPSHIP_CATALOG_SHEET_READBACK.md

> Corrective Directive §16 — **스왑 후 라이브 Products 탭 실제 readback**에서 생성 (staging JSON 아님)
> 생성 시각: ${new Date().toISOString()} · 행 수: ${rows.length}

## 요약 (§15)

| 항목 | 값 |
|---|---|
| TOTAL | ${rows.length} |
| MALE / FEMALE / GENDERLESS | ${dist.MALE} / ${dist.FEMALE} / ${dist.GENDERLESS} |
| DROPSHIP_QUALIFIED (드롭십·단건·직배송 전원 TRUE) | ${qualified}/${rows.length} |
| 채널 DOMEMAE_DROPSHIP | ${domemae}/${rows.length} |
| trend_cluster_ids 보유 | ${trendCount}/${rows.length} |
| 선정이유(why_this_product) 보유 | ${whyCount}/${rows.length} |
| publish_ready | ${ready}/${rows.length} |

## 전수 리드백 테이블

| 상품ID | 성별 | 공급사 | 채널 | 공급사코드 | 소스URL | 드롭십 | 단건 | 직배송 | 자격증거 | 클러스터 | 선정이유 | 원가→판매가 | 발행 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${lines.join("\n")}
`;
  const out = "C:\\Users\\MY-PC\\.zcode\\workspace\\default\\N1_FINAL_DROPSHIP_CATALOG_SHEET_READBACK.md";
  fs.writeFileSync(out, md, "utf-8");
  console.log("readback report written:", out, "· rows:", rows.length, "· qualified:", qualified, "· dist:", JSON.stringify(dist));
})().catch((e) => { console.error("ERR:", e.message); process.exit(1); });
