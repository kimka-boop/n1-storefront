// OWNER TELEGRAM 실전송 — ORDER 2(긴급 검역) + ORDER 3(파비콘 프리뷰) (Owner 승인 완료, 2026-09-16)
// 자격 증명은 env에서만 읽고 절대 출력하지 않는다. 사용: node ops/owner_telegram_send_20260916.cjs
const fs = require("fs");
const path = require("path");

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
  const token = process.env.N1_PAYMENT_BOT_TOKEN;
  const chatId = process.env.N1_PAYMENT_CHAT_ID;
  if (!token || !chatId) {
    console.log(JSON.stringify({ result: "HERMES_BRIDGE_EXECUTION_FAILURE", cause: "credential", detail: "N1_PAYMENT_BOT_TOKEN/N1_PAYMENT_CHAT_ID 미설정" }));
    process.exit(2);
  }
  const api = (method) => `https://api.telegram.org/bot${token}/${method}`;

  // ORDER 2 — 긴급 검역 보고
  const text = [
    "[N°1 카탈로그 긴급 검역 조치]",
    "",
    "현재 (기계 감사 실측):",
    "• VALID 0/60 · SUPPLIER VERIFIED 0/60 · NON-APPAREL 11",
    "",
    "조치 완료 (실측 증거):",
    "1. Products Sheet 판매중→준비중 EXECUTED — 스냅샷 탭 백업_PRODUCTS_20260916_CONTAINMENT",
    "   readback: 판매중 0 · 준비중 60 (60행)",
    "2. Storefront serving gate 배포 (ca20794·ae57dde) — /api/orders 503 CATALOG_QUARANTINED",
    "3. 4계층 일치: SHEET=준비중60 · API=준비중60 · UI=상품 준비 중(비활성) · ORDER API=거절",
    "   → CATALOG_EMERGENCY_CONTAINMENT = PASS",
    "4. 카탈로그 상태: QUARANTINED_PENDING_REVALIDATION (해제는 Owner 단독)",
    "",
    "다음: 비도매꾹 재소싱(트렌드 우선) → 신규 20/20/20 → Owner 승인",
  ].join("\n");
  const r1 = await fetch(api("sendMessage"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  const j1 = await r1.json();
  const order2 = { order: "ORDER2_emergency_containment", sent_at: new Date().toISOString(),
    chat_id: String(chatId), delivery_result: j1.ok ? "DELIVERED" : "FAILED:" + (j1.description || "").slice(0, 80),
    telegram_message_id: j1.result?.message_id ?? null };
  console.log(JSON.stringify(order2));

  // ORDER 3 — 파비콘 A/B/C 실물 프리뷰 (sendPhoto multipart)
  const png = path.resolve("C:\\Users\\MY-PC\\.zcode\\workspace\\default\\mission-recovery-20260915\\favicon_3candidates\\FAVICON_3candidates_preview.png");
  const { createHash } = require("crypto");
  const assetHash = createHash("sha256").update(fs.readFileSync(png)).digest("hex").slice(0, 16);
  const fd = new FormData();
  fd.append("chat_id", String(chatId));
  fd.append("caption", "파비콘 후보 3안 — A Minimal Lens / B Blotter-through-Lens / C Optical N°1 · 각 16/32/48px light·dark 실렌더. C안은 16px에서 깃발 스트로크가 화살표로 읽히는 약점(자체평가, 비공개 없음). A/B/C 또는 수정 지시를 주세요. 선택 전 production 교체 없음.");
  fd.append("photo", new Blob([fs.readFileSync(png)], { type: "image/png" }), "FAVICON_3candidates_preview.png");
  const r2 = await fetch(api("sendPhoto"), { method: "POST", body: fd });
  const j2 = await r2.json();
  const order3 = { order: "ORDER3_favicon_preview", sent_at: new Date().toISOString(),
    chat_id: String(chatId), delivery_result: j2.ok ? "DELIVERED" : "FAILED:" + (j2.description || "").slice(0, 80),
    telegram_message_id: j2.result?.message_id ?? null, asset_hash_sha256_16: assetHash,
    owner_selection: "PENDING" };
  console.log(JSON.stringify(order3));

  fs.writeFileSync(path.join("ops", "owner_telegram_send_result_20260916.json"),
    JSON.stringify([order2, order3], null, 1), "utf-8");
})().catch(e => { console.log(JSON.stringify({ result: "HERMES_BRIDGE_EXECUTION_FAILURE", cause: "exception", detail: String(e).slice(0, 200) })); process.exit(1); });
