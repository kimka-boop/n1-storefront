#!/usr/bin/env node
/**
 * N1 BANK TRANSFER FLOW — 시트/텔레그램 드라이버 (Owner Flow E2E 지원, 2026-09-11)
 * 사용: node n1_btflow_driver.cjs <command> [args]
 *   order <orderId>            — Orders 행 JSON (주요 컬럼)
 *   reviews [orderId]          — Payment_Reviews 행 목록
 *   latest-order [prefix]      — 최근 주문번호 1개
 *   outbound-latest [n] [key]  — bridge 아웃바운드 최신 n건 subject (key 필터)
 *   set-due-past <orderId>     — 입금기한 1시간 전으로 (§17 만료 시험)
 *   send-owner-card-text       — (예비) 소유자 채팅 확인용이나 사용 금지 — 카드는 주문 생성 경로만
 *   wait-paid <orderId> <sec>  — 결제완료 전이 폴링
 */
try { process.loadEnvFile(require("path").join(__dirname, "..", ".env.local")); } catch {}
try { process.loadEnvFile(path.join(__dirname, "_qa_env.local")); } catch {}
const fs = require("fs");
const path = require("path");
const { GoogleSpreadsheet } = require("../node_modules/google-spreadsheet");
const { JWT } = require("../node_modules/google-auth-library");

const str = (v) => String(v ?? "").trim();

async function open() {
  const auth = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();
  return doc;
}

async function ordersSheet(doc) {
  const s = doc.sheetsByTitle["Orders"];
  await s.loadHeaderRow();
  return { s, rows: await s.getRows() };
}

const PICK = ["주문번호","테스트구분","결제수단","결제상태","입금기한","결제확정시각","결제확정주체","심사ID","승인카드메시지ID","공급사주문번호","주문확인이메일상태","결제확인이메일상태","결제확인이메일발송시각","고객유형","총결제금액","입금자명","입금대기시각","긴급알림1차시각","긴급알림최종시각","긴급알림횟수","긴급알림최종키","장기지연경보시각"];

(async () => {
  const cmd = process.argv[2];
  const doc = await open();

  if (cmd === "order") {
    const id = process.argv[3];
    const { s, rows } = await ordersSheet(doc);
    const r = rows.find((x) => str(x.get("주문번호")) === id);
    if (!r) { console.error("not found"); process.exit(1); }
    const out = {};
    for (const c of PICK) out[c] = str(r.get(c));
    console.log(JSON.stringify(out, null, 1));
    return;
  }
  if (cmd === "latest-order") {
    const prefix = process.argv[3] || "";
    const { rows } = await ordersSheet(doc);
    const hit = [...rows].reverse().find((r) => str(r.get("주문번호")).startsWith(prefix));
    console.log(hit ? str(hit.get("주문번호")) : "");
    return;
  }
  if (cmd === "reviews") {
    const orderId = process.argv[3] || "";
    let sheet = doc.sheetsByTitle["Payment_Reviews"];
    if (!sheet) { console.log("[]"); return; }
    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const out = rows
      .filter((r) => !orderId || str(r.get("order_id")) === orderId)
      .map((r) => ({
        id: str(r.get("payment_review_id")),
        order: str(r.get("order_id")),
        msg: str(r.get("telegram_message_id")),
        status: str(r.get("status")),
        decided_at: str(r.get("decided_at")),
        decided_by: str(r.get("decided_by")),
        note: str(r.get("note")),
      }));
    console.log(JSON.stringify(out, null, 1));
    return;
  }
  if (cmd === "outbound-latest") {
    const n = Number(process.argv[3] || 5);
    const key = process.argv[4] || "";
    const dir = path.join(__dirname, "N1_EMAIL_BRIDGE", "outbound");
    const files = fs.readdirSync(dir).sort().reverse().slice(0, 40);
    const out = [];
    for (const f of files) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        if (key && !JSON.stringify(j).includes(key)) continue;
        out.push({ file: f, to: j.to || j.envelope?.to || "", subject: j.subject || "" });
      } catch {}
      if (out.length >= n) break;
    }
    console.log(JSON.stringify(out, null, 1));
    return;
  }
  if (cmd === "set-due-past") {
    const id = process.argv[3];
    const { s, rows } = await ordersSheet(doc);
    const r = rows.find((x) => str(x.get("주문번호")) === id);
    if (!r) { console.error("not found"); process.exit(1); }
    r.set("입금기한", new Date(Date.now() - 60 * 60 * 1000).toISOString());
    await r.save();
    console.log("due set to past for", id);
    return;
  }
  if (cmd === "wait-paid") {
    const id = process.argv[3];
    const sec = Number(process.argv[4] || 90);
    const deadline = Date.now() + sec * 1000;
    while (Date.now() < deadline) {
      const { rows } = await ordersSheet(doc);
      const r = rows.find((x) => str(x.get("주문번호")) === id);
      if (r && str(r.get("결제상태")) === "결제완료") {
        console.log("PAID at", str(r.get("결제확정시각")), "by", str(r.get("결제확정주체")));
        return;
      }
      await new Promise((res) => setTimeout(res, 3000));
    }
    console.log("TIMEOUT not paid");
    process.exit(1);
  }
  console.error("unknown command");
  process.exit(1);
})().catch((e) => { console.error("ERR:", e.message); process.exit(1); });
