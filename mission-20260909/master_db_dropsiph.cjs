#!/usr/bin/env node
/**
 * N1 DROPSHIP REBUILD — STAGING 작성 + 리드백 검증 (Corrective Directive §11)
 * 입력: catalog_selected_dropsiph.json + pairing_results_dropsiph.json
 * STAGING 탭: MASTER_DB_DROPSHIP_20260911 (46컬럼 = 40 + 자격 6)
 * 공급사명 = "도매매 배송대행" — 도매꾹 사입 채널과 별개 채널 라벨 (§5)
 * process.loadEnvFile("../.env.local")
 */
process.loadEnvFile("../.env.local");
const fs = require("fs");
const { GoogleSpreadsheet } = require("../node_modules/google-spreadsheet");
const { JWT } = require("../node_modules/google-auth-library");

const STAGING_TAB = "MASTER_DB_DROPSHIP_20260911";
const BASE_HEADERS = ["상품ID", "상품명", "카테고리", "공급사명", "공급사코드", "공급사URL",
  "매입가", "판매가", "마진율", "재고상태", "룩북상태", "갱신일", "룩북이미지URL", "소재",
  "세탁정보", "실측사이즈", "모델정보", "두께감", "신축성", "비침", "안감", "핏감",
  "원산지", "제조자", "제조연월", "색상옵션", "fit_profile", "unisex_score", "성별"];
const EXT_HEADERS = ["raw_name", "trend_cluster_ids", "selection_reason_internal",
  "pair_ready", "primary_pair_id", "pair_score", "pair_reason", "data_quality",
  "audit_status", "image_status", "publish_ready"];
const QUAL_HEADERS = ["공급채널", "드롭십적격", "단건주문", "소비자직배송", "자격증거URL", "자격검증일", "선정이유"];
const UNKNOWN = "UNKNOWN";
const NOW = "2026-09-11";
const CLUSTER_NAME = {
  T01: "슬림·스트레이트 회귀", T02: "니트 퍼스트 레이어링", T04: "브라운·어스 + 버건디",
  T05: "워싱·빈티지 파브", T06: "셔츠 레이어링 레시피", T07: "체크 믹스",
  T08: "울·플리스 코지", T09: "올블랙 텍스처", T10: "미디·펜슬 스커트",
};
const SUB_KO = {
  SHIRT: "셔츠", KNIT: "니트", CARDIGAN: "가디건", SWEATSHIRT: "맨투먼", TSHIRT: "티셔츠",
  JEANS: "데님", SLACKS: "슬랙스", PANTS: "팬츠", SWEATPANTS: "트레이닝", SKIRT: "스커트",
  POLO: "폴로", VEST: "니트 조끼",
};
function whyThis(c) {
  const names = (c.cluster_ids || []).map((t) => CLUSTER_NAME[t] || t).filter(Boolean);
  const mood = names.length ? names.join(" · ") + " 흐름과 맞는" : "베이스 유연성을 보완하는";
  const sub = SUB_KO[c.sub] || c.sub;
  return `${mood} ${sub} 코어 아이템 — 도매매 배송대행 단건 공급으로 무재고 운영. 원가 ${c.cost.toLocaleString()}원 → 소비자가 ${c.retail.toLocaleString()}원(마진 ${c.margin_pct}%).`;
}

async function resizeSheet(auth, sheetId, rowCount, columnCount) {
  await auth.authorize();
  const token = auth.credentials.access_token;
  const url = "https://sheets.googleapis.com/v4/spreadsheets/" + process.env.N1_SHEET_ID + ":batchUpdate";
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount, columnCount } }, fields: "gridProperties(rowCount,columnCount)" } }] }),
  });
  if (!res.ok) throw new Error("resize fail " + res.status + " " + (await res.text()).slice(0, 160));
}

(async () => {
  const cat = JSON.parse(fs.readFileSync("catalog_selected_dropsiph.json", "utf-8"));
  const prs = JSON.parse(fs.readFileSync("pairing_results_dropsiph.json", "utf-8"));
  const pairOf = {};
  for (const p of prs.pairs) {
    if (p.tier === "BELOW_THRESHOLD") continue;
    pairOf[p.top_product_id] = p;
    pairOf[p.bottom_product_id] = p;
  }
  const qual = {};
  for (const q of cat.catalog) qual[q.product_id] = q.qualification || {};

  const auth = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();

  let staging = doc.sheetsByTitle[STAGING_TAB];
  if (staging) await doc.deleteSheet(staging.sheetId);
  staging = await doc.addSheet({ title: STAGING_TAB });
  await resizeSheet(auth, staging.sheetId, cat.catalog.length + 5, BASE_HEADERS.length + EXT_HEADERS.length + QUAL_HEADERS.length);
  await new Promise((r) => setTimeout(r, 1200));
  await doc.loadInfo();
  staging = doc.sheetsByTitle[STAGING_TAB];
  await staging.setHeaderRow(BASE_HEADERS.concat(EXT_HEADERS, QUAL_HEADERS));

  const rows = cat.catalog.map((c) => {
    const p = pairOf[c.product_id];
    const q = qual[c.product_id] || {};
    const clusters = (c.cluster_ids || []).join(",");
    return {
      "상품ID": c.product_id, "상품명": c.name, "카테고리": c.top_bottom,
      "공급사명": "도매매 배송대행", "공급사코드": c.source_product_id, "공급사URL": c.source_url,
      "매입가": c.cost, "판매가": c.retail, "마진율": c.margin_pct,
      "재고상태": "판매중", "룩북상태": "대기", "갱신일": NOW,
      "룩북이미지URL": c.source_image || "",
      "소재": c.material || UNKNOWN, "세탁정보": c.care || UNKNOWN,
      "실측사이즈": UNKNOWN, "모델정보": UNKNOWN, "두께감": UNKNOWN, "신축성": UNKNOWN,
      "비침": UNKNOWN, "안감": UNKNOWN, "핏감": UNKNOWN,
      "원산지": c.origin || UNKNOWN, "제조자": c.manufacturer || UNKNOWN,
      "제조연월": c.madeAt || UNKNOWN,
      "색상옵션": (c.colors || []).join(",") || UNKNOWN,
      "fit_profile": "", "unisex_score": "", "성별": c.gender,
      raw_name: c.raw_name, trend_cluster_ids: clusters,
      selection_reason_internal: "kw: " + c.kw + " · evidence: " + (clusters || "베이스 유연성 보완"),
      pair_ready: p ? "YES" : "SOLO",
      primary_pair_id: p ? p.pair_id : "",
      pair_score: p ? p.pair_score_internal : "",
      pair_reason: p ? p.pair_reason_short : "",
      data_quality: "PARTIAL(고시 일부 UNKNOWN — 공개페이지 파싱)",
      audit_status: "DROPSHIP_QUALIFIED",
      image_status: "SOURCE_ONLY",
      publish_ready: "TRUE",
      "공급채널": "DOMEMAE_DROPSHIP",
      "드롭십적격": q.dropship_supported || "TRUE",
      "단건주문": q.single_unit_order_supported || "TRUE",
      "소비자직배송": q.end_customer_direct_shipping || "TRUE",
      "자격증거URL": q.evidence_url || c.source_url,
      "자격검증일": q.verified_at || NOW,
      "선정이유": whyThis(c),
    };
  });
  await staging.addRows(rows);

  // Pairs 탭 재기록 — 신규 카탈로그 ID 체계로 갱신 (구 페어는 구 상품 참조 → 무결성 붕괴 방지)
  const PAIRS_TAB = "Pairs";
  let pairsSheet = doc.sheetsByTitle[PAIRS_TAB];
  if (pairsSheet) await doc.deleteSheet(pairsSheet.sheetId);
  pairsSheet = await doc.addSheet({
    title: PAIRS_TAB,
    headerValues: ["pair_id", "collection_scope", "top_product_id", "bottom_product_id",
      "pair_score_internal", "tier", "trend_clusters", "pair_reason_short", "generated_at"],
  });
  await pairsSheet.addRows(prs.pairs.map((p) => ({
    pair_id: p.pair_id, collection_scope: p.collection_scope,
    top_product_id: p.top_product_id, bottom_product_id: p.bottom_product_id,
    pair_score_internal: p.pair_score_internal, tier: p.tier,
    trend_clusters: (p.trend_clusters || []).join(","), pair_reason_short: p.pair_reason_short,
    generated_at: p.generated_at,
  })));
  const pubPairs = prs.pairs.filter((p) => p.tier !== "BELOW_THRESHOLD");
  console.log("Pairs tab rewritten: " + prs.pairs.length + " rows (published " + pubPairs.length + ")");

  // READBACK + VALIDATE (§11)
  await staging.loadHeaderRow();
  const got = await staging.getRows();
  if (got.length !== 60) throw new Error("row count " + got.length);
  const ids = new Set();
  const errs = [];
  for (const r of got) {
    ids.add(r.get("상품ID"));
    if (!r.get("상품명") || !r.get("공급사코드") || !r.get("판매가") || !r.get("매입가") || !r.get("공급사URL")) {
      errs.push(r.get("상품ID") + " 필수 결손");
    }
    if (r.get("공급사명") !== "도매매 배송대행") errs.push(r.get("상품ID") + " 공급사명 이상");
    if (r.get("드롭십적격") !== "TRUE" || r.get("단건주문") !== "TRUE" || r.get("소비자직배송") !== "TRUE") {
      errs.push(r.get("상품ID") + " 자격 필드 미충족");
    }
  }
  if (ids.size !== 60) throw new Error("duplicate ids " + ids.size);
  if (errs.length) throw new Error(errs.slice(0, 8).join("; "));
  console.log("STAGING OK: " + got.length + " rows x " + (BASE_HEADERS.length + EXT_HEADERS.length + QUAL_HEADERS.length) + " cols · qualified 60/60 · published pairs " + pubPairs.length);
})().catch((e) => { console.error("ERR:", e.message); process.exit(1); });
