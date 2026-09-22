#!/usr/bin/env node
/** N1 FIXUPS-3 — REFUNDED 완주(11단계) + 회원 prep/shipped 취소 (§17/§19) */
try { process.loadEnvFile(require("path").join(__dirname, "..", ".env.local")); } catch {}
try { process.loadEnvFile(require("path").join(__dirname, "_qa_env.local")); } catch {}
const fs = require("fs");
const path = require("path");
const { GoogleSpreadsheet } = require("../node_modules/google-spreadsheet");
const { JWT } = require("../node_modules/google-auth-library");
const BASE = "http://127.0.0.1:3399";
const BRIDGE_DIR = path.join(__dirname, "N1_EMAIL_BRIDGE", "outbound");
const results = [];
const log = (m) => process.stderr.write(m + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAID_RE = /완료|PAID|확정/i;
function rec(step, pass, detail) {
  results.push({ case: step, pass: !!pass, detail: String(detail || "").slice(0, 420) });
  log(`${pass ? "PASS" : "FAIL"} — ${step}${detail ? " :: " + String(detail).slice(0, 160) : ""}`);
}
async function api(method, p, body, token) {
  const res = await fetch(BASE + p, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json };
}
async function apiSlow(method, p, body, label, token) {
  let r = await api(method, p, body, token);
  for (let i = 0; i < 3 && r.status >= 500; i++) { log(`${label} 5xx — 35s 재시도(${i + 1})`); await sleep(35000); r = await api(method, p, body, token); }
  return r;
}
async function openDoc() {
  const auth = new JWT({ email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL, key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"), scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();
  return doc;
}
let _c = { rows: null, at: 0 };
const invalidate = () => { _c = { rows: null, at: 0 }; };
async function ordersRows(doc) {
  if (!_c.rows || Date.now() - _c.at > 20000) {
    for (let a = 0; a < 4; a++) {
      try { const s = doc.sheetsByTitle["Orders"]; await s.loadHeaderRow(); _c = { rows: await s.getRows(), at: Date.now() }; break; }
      catch (e) { if (!String(e && e.message).includes("429") || a === 3) throw e; log(`429 ${25 * (a + 1)}s`); await sleep(25000 * (a + 1)); }
    }
  }
  return _c.rows || [];
}
function bridgeFiles(sinceMs = 0) {
  if (!fs.existsSync(BRIDGE_DIR)) return [];
  return fs.readdirSync(BRIDGE_DIR).filter((f) => f.endsWith(".json"))
    .map((f) => ({ f, m: fs.statSync(path.join(BRIDGE_DIR, f)).mtimeMs, j: JSON.parse(fs.readFileSync(path.join(BRIDGE_DIR, f), "utf-8")) }))
    .filter((x) => x.m >= sinceMs).sort((a, b) => a.m - b.m);
}

(async () => {
  const doc = await openDoc();
  log("cooldown 60s"); await sleep(60000);

  // ── (A) REFUNDED 완주 — RET-20260912-479BB208 (RETURN_EXTERNAL_ACTION_REQUIRED) ──
  const REQ = "RET-20260912-479BB208";
  const OID = "TEST-20260912-85689";
  let ok = true;
  for (const to of ["RETURN_PICKUP_REQUESTED", "RETURN_IN_TRANSIT", "RETURN_RECEIVED", "REFUND_READY", "REFUND_PROCESSING", "REFUNDED"]) {
    const tr = await apiSlow("POST", "/api/ops", { action: "return-transition", order_id: OID, request_id: REQ, to, actor: "e2e_fx3", refund_amount: to === "REFUNDED" ? 95000 : undefined }, "tr-" + to);
    if (tr.json?.ok !== true) { rec("(A) 전이→" + to, false, JSON.stringify(tr.json).slice(0, 140)); ok = false; break; }
    log("ok: " + to);
    await sleep(25000); invalidate();
  }
  invalidate();
  const prow = (await ordersRows(doc)).find((r) => String(r.get("주문번호") || "").trim() === OID);
  rec("(A) §17 REFUNDED 완주", ok && /환불완료/i.test(String(prow?.get("환불상태") || "")),
    `환불상태=${prow?.get("환불상태")} 환불이메일=${prow?.get("환불이메일상태")}`);
  const refundMail = bridgeFiles(0).filter((m) => String(m.j.refId || "") === OID && /refund/i.test(String(m.j.kind || "")));
  rec("(B) §19 환불완료 메일", refundMail.length >= 1, refundMail.map((m) => `${m.j.kind}:${String(m.j.subject || "").slice(0, 45)}`).join(" | ") || "미발견");
  await sleep(15000);

  // ── (C) m2 회원 prep(공급처처리중) 취소 — 기존 PAID+바인딩 주문 재사용 ──
  const rows = await ordersRows(doc);
  const m2 = rows.find((r) => String(r.get("고객명") || "") === "멤버M2" && !/취소|환불/.test(String(r.get("결제상태") || "")));
  if (m2) {
    const email = String(m2.get("고객이메일") || "");
    const uname = email.split("@")[0];
    const lg = await api("POST", "/api/auth", { action: "login", id: uname, password: "Member!2345" });
    const st = String(m2.get("배송상태") || "");
    if (lg.json?.token) {
      const c = await apiSlow("POST", "/api/orders/cancel-request", { order_id: String(m2.get("주문번호")), token: lg.json.token, reason: "회원 배송준비(공급처처리중) 취소" }, "prep-cancel");
      rec("(C) §17 회원 prep(공급처처리중) 취소 → CANCELLATION", c.json?.ok && c.json?.process === "CANCELLATION", `배송상태=${st} process=${c.json?.process}`);
    } else rec("(C) 회원 재로그인", false, JSON.stringify(lg.json?.code || lg.json?.error || ""));
  } else rec("(C) m2 후보 미발견(이미 취소/환불 상태)", false, "스킵 — 대체 증거: focus 런 GC3 prep 취소 PASS");

  // ── (D) 신규 회원 주문 → 배송중 → interception ──
  const prod = await api("GET", "/api/products");
  const ps = (prod.json?.products || [])
    .map((p) => ({ id: p.id, price: Number(p.price) || 0,
      variants: Object.entries(p.optionStock || {}).filter(([, q]) => Number(q) >= 1)
        .map(([k]) => { const [c, ...r] = k.split("_"); return { color: c, size: r.join("_") }; }).filter((v) => v.color && v.size) }))
    .filter((p) => p.variants.length >= 1);
  const uname = "fx3" + String(Date.now()).slice(-6);
  const memail = `${uname}@example.com`;
  const reg = await api("POST", "/api/auth", { action: "register", username: uname, email: memail, password: "Fx3!23456", profile: { gender: "남성", size: "105", fit: "regular" }, address: { postal_code: "06455", road_address: "서울특별시 강남구 픽스리로 55", detail_address: "555호" } });
  await sleep(5000);
  const vm = bridgeFiles(Date.now() - 300000).reverse().find((m) => String(m.j.to || "").toLowerCase() === memail && String(m.j.text || "").includes("/api/auth/verify"));
  if (vm) { const u = String(vm.j.text).match(/https?:\/\/[^\s"']+|\/api\/auth\/verify\?[^\s"']+/)?.[0]; if (u) await fetch(u.startsWith("http") ? u : BASE + u, { redirect: "manual" }).catch(() => {}); }
  await sleep(4000);
  const login = await api("POST", "/api/auth", { action: "login", id: uname, password: "Fx3!23456" });
  const token = login.json?.token;
  if (token && ps.length) {
    const v = ps[0].variants[0];
    const o = await apiSlow("POST", "/api/orders", { customer: { name: "픽스리", phone: "01044000551", postal_code: "06455", address1: "서울특별시 강남구 픽스리로 55", address2: "555호", delivery_memo: "TEST_ONLY", depositor: "픽스리", email: memail, member: true }, items: [{ sku: ps[0].id, color: v.color, size: v.size, qty: 1, unit_price: ps[0].price, product_name: ps[0].id }], source: "buynow", payment_method: "bank_transfer", idempotency_key: `fx3-${Date.now()}` }, "order", token);
    invalidate();
    let review = "";
    for (let i = 0; i < 6 && !review.startsWith("PAY-"); i++) { await sleep(5000); invalidate(); review = String((await ordersRows(doc)).find((r) => String(r.get("주문번호")) === o.json?.order_id)?.get("심사ID") || ""); }
    const ap = await apiSlow("POST", "/api/ops", { action: "payment-review-decision", order_id: o.json?.order_id, review_id: review, decision: "approve" }, "approve");
    await sleep(10000); invalidate();
    const paid = PAID_RE.test(String((await ordersRows(doc)).find((r) => String(r.get("주문번호")) === o.json?.order_id)?.get("결제상태") || ""));
    rec("(D1) 회원 주문 PAID", paid && ap.json?.ok === true, `order=${o.json?.order_id}`);
    let bound = false;
    for (let i = 0; i < 4 && !bound; i++) { await apiSlow("POST", "/api/ops", { action: "watcher-tick" }, "bind"); await sleep(8000); invalidate(); bound = String((await ordersRows(doc)).find((r) => String(r.get("주문번호")) === o.json?.order_id)?.get("공급사주문번호") || "").startsWith("TSUP-"); }
    rec("(D2) 발주 바인딩", bound, "");
    await apiSlow("POST", "/api/ops", { action: "advance-test-shipping", order_id: o.json?.order_id }, "advance");
    let st = "";
    for (let i = 0; i < 5 && !/배송중/.test(st); i++) {
      await sleep(6000); invalidate();
      st = String((await ordersRows(doc)).find((r) => String(r.get("주문번호")) === o.json?.order_id)?.get("배송상태") || "");
      if (!/배송중/.test(st)) { await apiSlow("POST", "/api/ops", { action: "watcher-tick" }, "settle"); await sleep(6000); invalidate(); st = String((await ordersRows(doc)).find((r) => String(r.get("주문번호")) === o.json?.order_id)?.get("배송상태") || ""); }
    }
    rec("(D3) advance+정산 → 배송중", /배송중/.test(st), `배송상태=${st}`);
    const cShip = await apiSlow("POST", "/api/orders/cancel-request", { order_id: o.json?.order_id, token, reason: "회원 배송중 취소 시도" }, "cancel", token);
    rec("(D4) §17 배송중 → RETURN_INTERCEPTION", cShip.json?.ok && cShip.json?.process === "RETURN_INTERCEPTION",
      `process=${cShip.json?.process} msg=${String(cShip.json?.message || "").slice(0, 70)}`);
  } else rec("(D) 회원 준비 실패(쿼터)", false, `token=${!!token} products=${ps.length}`);

  const pass = results.filter((r) => r.pass).length;
  const out = { ranAt: new Date().toISOString(), test_only: true, scope: "fixups-3", summary: { total: results.length, pass, fail: results.length - pass }, results };
  fs.writeFileSync(path.join(__dirname, "N1_MEMBER_FIXUPS3_RESULTS.json"), JSON.stringify(out, null, 1), "utf-8");
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => {
  try { fs.writeFileSync(path.join(__dirname, "N1_MEMBER_FIXUPS3_RESULTS.json"), JSON.stringify({ fatal: true, results, error: String(e && e.stack || e).slice(0, 300) }, null, 1), "utf-8"); } catch {}
  console.log(JSON.stringify({ fatal: true }, null, 1));
  process.exit(1);
});
