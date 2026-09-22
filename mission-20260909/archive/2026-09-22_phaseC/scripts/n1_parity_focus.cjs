#!/usr/bin/env node
/**
 * N1 PARITY E2E — FOCUS RUN (2026-09-12)
 * 전체 스위트(n1_parity_e2e.cjs)에서 쿼터 포화로 미검증된 케이스만 저볼륨으로 재검증:
 *   GC1(입금대기 취소·확정) · GC4(배송중→interception) · GC5(배송완료→반품·환불) ·
 *   §12(게스트 본인조회·열거방지) · §13–15(회원 가입→인증→로그인→프로필→주문→취소)
 * 쿼터 계약: 시작 120s 쿨다운 · 케이스 간 15s · 단계 간 8s · 행 캐시 15s · 502/429 백오프 재시도.
 * TEST_ONLY: TEST- 네임스페이스 · bridge 이메일 · TEST_OWNER_AUTO_APPROVED.
 */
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
const digits = (s) => String(s || "").replace(/\D/g, "");
const phoneCore = (s) => digits(s).replace(/^0+/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAID_RE = /완료|PAID|확정/i;

function rec(step, pass, detail) {
  results.push({ case: step, pass: !!pass, detail: String(detail || "").slice(0, 400) });
  log(`${pass ? "PASS" : "FAIL"} — ${step}${detail ? " :: " + String(detail).slice(0, 160) : ""}`);
}

async function api(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}
async function apiRetry(method, p, body, label) {
  let r = await api(method, p, body);
  if (r.status >= 500) { log(`${label} 5xx — 30s 백오프 재시도`); await sleep(30000); r = await api(method, p, body); }
  return r;
}

async function openDoc() {
  const auth = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();
  return doc;
}

let _cache = { rows: null, at: 0 };
async function ordersRows(doc) {
  if (_cache.rows && Date.now() - _cache.at < 15000) return _cache.rows;
  for (let a = 0; a < 4; a++) {
    try {
      const s = doc.sheetsByTitle["Orders"];
      await s.loadHeaderRow();
      const rows = await s.getRows();
      _cache = { rows, at: Date.now() };
      return rows;
    } catch (e) {
      if (!String(e && e.message).includes("429") || a === 3) throw e;
      const w = 25000 * (a + 1);
      log(`orders 429 — ${w / 1000}s 백오프`);
      await sleep(w);
    }
  }
  return [];
}
const invalidate = () => { _cache = { rows: null, at: 0 }; };
async function ordersRow(doc, orderId) {
  return (await ordersRows(doc)).find((r) => String(r.get("주문번호") || "").trim() === orderId) || null;
}

function mkCustomer(tag, tail, email) {
  return {
    name: `포커스${tag}`,
    phone: `010${String(tail).padStart(8, "0")}`,
    postal_code: String(20000 + (tail % 79999)).padStart(5, "0"),
    address1: `서울특별시 중구 포커스로 ${String(tail).slice(0, 2)}길 ${tail}`,
    address2: `${tag}동 ${tail}호`,
    delivery_memo: `TEST_ONLY ${tag}`,
    depositor: `포커스${tag}`,
    email: email || `focus.${String(tail).slice(-5)}@example.com`,
  };
}
async function pickProducts() {
  const { json } = await api("GET", "/api/products");
  return (json?.products || [])
    .map((p) => ({
      id: p.id, price: Number(p.price) || 0,
      variants: Object.entries(p.optionStock || {}).filter(([, q]) => Number(q) >= 1)
        .map(([k]) => { const [color, ...rest] = k.split("_"); return { color, size: rest.join("_") }; })
        .filter((v) => v.color && v.size),
    }))
    .filter((p) => p.variants.length > 0);
}
const itemOf = (p, vi) => {
  const v = p.variants[vi % p.variants.length];
  return { sku: p.id, color: v.color, size: v.size, qty: 1, unit_price: p.price, product_name: p.id };
};
async function createOrder(tag, tail, p, vi) {
  const body = { customer: mkCustomer(tag, tail), items: [itemOf(p, vi)], source: "buynow",
    payment_method: "bank_transfer", idempotency_key: `focus-${tag}-${Date.now()}` };
  let r = await api("POST", "/api/orders", body);
  if (r.status >= 500) { log(`create ${tag} 5xx — 30s 재시도`); await sleep(30000); r = await api("POST", "/api/orders", body); }
  await sleep(8000);
  invalidate();
  return r;
}
async function approveOrder(orderId, reviewId) {
  const r = await api("POST", "/api/ops", { action: "payment-review-decision", order_id: orderId, review_id: reviewId, decision: "approve" });
  await sleep(8000);
  return r;
}
async function waitPaid(doc, orderId, sec = 90) {
  const t0 = Date.now();
  while (Date.now() - t0 < sec * 1000) {
    invalidate();
    const row = await ordersRow(doc, orderId);
    if (PAID_RE.test(String(row?.get("결제상태") || ""))) return row;
    await sleep(10000);
  }
  invalidate();
  return ordersRow(doc, orderId);
}
async function bindSupplier(doc, orderId, maxTries = 5) {
  for (let i = 0; i < maxTries; i++) {
    const r = await api("POST", "/api/ops", { action: "watcher-tick" });
    await sleep(8000);
    invalidate();
    const row = await ordersRow(doc, orderId);
    if (String(row?.get("공급사주문번호") || "").startsWith("TSUP-")) return { bound: true, notes: JSON.stringify(r.json?.result?.notes || "") };
    log(`bind try ${i + 1}: ${JSON.stringify(r.json?.result?.notes || r.json?.error || "no-bind")}`);
    await sleep(12000);
  }
  return { bound: false, notes: "not bound" };
}
async function advanceUntil(doc, orderId, targetRe, maxSteps = 5) {
  let st = "";
  for (let i = 0; i < maxSteps; i++) {
    await api("POST", "/api/ops", { action: "advance-test-shipping", order_id: orderId });
    for (const w of [500, 2500, 3000]) {
      await sleep(w); invalidate();
      const row = await ordersRow(doc, orderId);
      st = String(row?.get("배송상태") || "");
      if (targetRe.test(st)) return st;
      if (st) break;
    }
  }
  return st;
}
async function cancelReq(orderId, body) {
  let r = await api("POST", "/api/orders/cancel-request", body);
  if (r.status >= 500) { await sleep(30000); r = await api("POST", "/api/orders/cancel-request", body); }
  await sleep(8000); invalidate();
  return r;
}
function bridgeFiles(sinceMs) {
  if (!fs.existsSync(BRIDGE_DIR)) return [];
  return fs.readdirSync(BRIDGE_DIR).filter((f) => f.endsWith(".json"))
    .map((f) => ({ f, m: fs.statSync(path.join(BRIDGE_DIR, f)).mtimeMs, j: JSON.parse(fs.readFileSync(path.join(BRIDGE_DIR, f), "utf-8")) }))
    .filter((x) => (sinceMs ? x.m >= sinceMs : true)).sort((a, b) => a.m - b.m);
}

(async () => {
  log("quota cooldown 120s (시트 로드 전)");
  await sleep(120000);
  let doc = null;
  for (let i = 0; i < 6 && !doc; i++) {
    try { doc = await openDoc(); }
    catch (e) { log(`openDoc 429/오류 — ${45}s 대기 후 재시도 (${i + 1}/6): ${String(e.message).slice(0, 80)}`); await sleep(45000); }
  }
  if (!doc) throw new Error("openDoc failed after retries");
  log("sheet ready");

  // ── GC1: PENDING 취소 접수 → 운영 확정 ──
  const ps = await pickProducts();
  const g1o = await createOrder("GC1", 310011, ps[0], 1);
  rec("GC1 주문 생성", g1o.json?.ok === true && String(g1o.json?.order_id || "").startsWith("TEST-"), JSON.stringify(g1o.json?.error || g1o.json?.order_id));
  const g1phone = mkCustomer("GC1", 310011).phone;
  const c1 = await cancelReq(g1o.json.order_id, { order_id: g1o.json.order_id, phone: g1phone, reason: "TEST 변심" });
  rec("GC1 PENDING cancel → CANCELLATION", c1.json?.ok && c1.json?.process === "CANCELLATION",
    `status=${c1.status} err=${c1.json?.error} process=${c1.json?.process}`);
  const cc1 = await apiRetry("POST", "/api/ops", { action: "cancel-confirm", order_id: g1o.json.order_id }, "cancel-confirm");
  await sleep(8000); invalidate();
  const g1row = await ordersRow(doc, g1o.json.order_id);
  rec("GC1 취소 확정 + 취소 이메일",
    cc1.json?.ok === true && /취소|CANCELED|CANCELLED/i.test(String(g1row?.get("취소상태") || "") + String(g1row?.get("결제상태") || "")),
    `취소상태=${g1row?.get("취소상태")} 결제상태=${g1row?.get("결제상태")} 취소이메일=${g1row?.get("취소이메일상태")}`);
  await sleep(15000);

  // ── GC4/GC5: 결제완료 → 배송 사다리 → 상태별 취소 라우팅 ──
  async function paidFocusOrder(tag, tail, p, vi) {
    const o = await createOrder(tag, tail, p, vi);
    if (!o.json?.ok) return { o, row: null };
    let review = "";
    for (let i = 0; i < 5 && !review.startsWith("PAY-"); i++) {
      await sleep(4000); invalidate();
      const row = await ordersRow(doc, o.json.order_id);
      review = String(row?.get("심사ID") || "");
    }
    const ap = await approveOrder(o.json.order_id, review);
    if (!ap.json?.ok) log(`${tag} approve err: ${JSON.stringify(ap.json)}`);
    const row = await waitPaid(doc, o.json.order_id);
    return { o, row };
  }
  // GC4 — 배송중(과속 전이 시 1회 재시도)
  let gc4 = null, gc4Phone = "", st4 = "", c4 = null;
  for (let attempt = 0; attempt < 2 && !c4; attempt++) {
    const tail = 310014 + attempt * 10;
    const g = await paidFocusOrder("GC4" + (attempt ? "B" : ""), tail, ps[1] || ps[0], attempt);
    if (!g.o.json?.ok) break;
    const bind = await bindSupplier(doc, g.o.json.order_id);
    log(`GC4 bind: ${JSON.stringify(bind)}`);
    st4 = await advanceUntil(doc, g.o.json.order_id, /배송중/, 2);
    if (/배송중/.test(st4)) {
      gc4 = g; gc4Phone = mkCustomer("GC4", tail).phone;
      c4 = await cancelReq(g.o.json.order_id, { order_id: g.o.json.order_id, phone: gc4Phone, reason: "TEST" });
    }
    await sleep(15000);
  }
  rec("GC4 배송중 cancel → RETURN_INTERCEPTION", !!c4 && c4.json?.ok && c4.json?.process === "RETURN_INTERCEPTION",
    `배송상태=${st4} process=${c4?.json?.process} msg=${c4?.json?.message || "오버슈트/바인딩 실패"}`);
  await sleep(15000);

  // GC5 — 배송완료
  const g5 = await paidFocusOrder("GC5", 310015, ps[2] || ps[0], 0);
  let st5 = "", c5 = null;
  if (g5.o.json?.ok) {
    await bindSupplier(doc, g5.o.json.order_id);
    st5 = await advanceUntil(doc, g5.o.json.order_id, /배송완료/, 5);
    c5 = await cancelReq(g5.o.json.order_id, { order_id: g5.o.json.order_id, phone: mkCustomer("GC5", 310015).phone, reason: "TEST" });
  }
  rec("GC5 배송완료 cancel → RETURN_REFUND + 기간 안내", !!c5 && c5.json?.ok && c5.json?.process === "RETURN_REFUND",
    `배송상태=${st5} process=${c5?.json?.process} window=${c5?.json?.window_label}`);
  await sleep(15000);

  // ── §12 게스트 본인확인 ──
  if (gc4) {
    const self = await apiRetry("POST", "/api/orders/lookup", { order_id: gc4.o.json.order_id, phone: gc4Phone }, "self-lookup");
    rec("§12 guest SELF-lookup with true phone (leading-zero regression)", self.status === 200 && self.json?.ok === true,
      `status=${self.status} order=${self.json?.order?.order_id || "(거부)"}`);
    await sleep(8000);
    const bad = await apiRetry("POST", "/api/orders/lookup", { order_id: gc4.o.json.order_id, phone: "01099999999" }, "wrong-lookup");
    rec("§12 wrong-phone lookup denied", bad.status === 404, `status=${bad.status}`);
    await sleep(8000);
    const none = await apiRetry("POST", "/api/orders/lookup", { order_id: "TEST-20260912-00000", phone: "01099999999" }, "none-lookup");
    rec("§12 enumeration uniform", none.status === bad.status && JSON.stringify(none.json) === JSON.stringify(bad.json),
      `missing=${none.status} mismatch=${bad.status}`);
    await sleep(8000);
    const cxb = await apiRetry("POST", "/api/orders/cancel-request", { order_id: gc4.o.json.order_id, phone: "01099999999" }, "wrong-cancel");
    rec("§12 wrong-phone cancel denied uniformly", cxb.status === 404, `status=${cxb.status}`);
  } else {
    rec("§12 guest SELF-lookup with true phone (leading-zero regression)", false, "GC4 주문 미확보");
  }
  await sleep(15000);

  // ── §13–15 회원 플로우 ──
  const uname = "focususer" + String(Date.now()).slice(-5);
  const memail = `${uname}@example.com`;
  let reg = await api("POST", "/api/auth", {
    action: "register", username: uname, email: memail, password: "Focus!2345",
    profile: { gender: "여성", size: "90", fit: "regular" },
    address: { postal_code: "04568", road_address: "서울특별시 중구 포커스회원로 2", detail_address: "회원동 202호" },
  });
  if (reg.status >= 500) { log("register 5xx — 45s 재시도"); await sleep(45000);
    reg = await api("POST", "/api/auth", { action: "register", username: uname, email: memail, password: "Focus!2345",
      profile: { gender: "여성", size: "90", fit: "regular" },
      address: { postal_code: "04568", road_address: "서울특별시 중구 포커스회원로 2", detail_address: "회원동 202호" } }); }
  rec("§13 register ok", reg.json?.ok === true, JSON.stringify(reg.json?.error || reg.json?.code || ""));
  await sleep(4000);
  const vm = bridgeFiles(Date.now() - 180000).reverse().find((m) =>
    String(m.j.to || "").toLowerCase() === memail.toLowerCase() && String(m.j.text || "").includes("/api/auth/verify"));
  const vurlRaw = vm ? (String(vm.j.text).match(/https?:\/\/[^\s"']+|\/api\/auth\/verify\?[^\s"']+/)?.[0] || null) : null;
  const vurl = vurlRaw ? (vurlRaw.startsWith("http") ? vurlRaw : BASE + vurlRaw) : null;
  rec("§13 verification email queued (bridge)", !!vurl, vurl ? `file=${vm.f}` : "verify URL 미발견");
  if (vurl) {
    const vres = await fetch(vurl, { redirect: "manual" });
    rec("§13 verify link confirms", vres.status >= 200 && vres.status < 400, `HTTP ${vres.status}`);
    await sleep(5000);
  }
  const login = await api("POST", "/api/auth", { action: "login", id: uname, password: "Focus!2345" });
  rec("§13 login after verify", login.json?.ok === true && !!login.json?.token, JSON.stringify(login.json?.code || login.json?.error || ""));
  const token = login.json?.token;
  if (token) {
    const prof = await apiRetry("GET", `/api/auth?token=${encodeURIComponent(token)}`, undefined, "profile-read");
    rec("§14 profile+address persist", prof.json?.ok === true
      && JSON.stringify(prof.json?.profile || {}).includes("90")
      && JSON.stringify(prof.json?.address || prof.json || {}).includes("포커스회원로"),
      `profile=${JSON.stringify(prof.json?.profile || {})} addr=${JSON.stringify(prof.json?.address || {})}`);
    await sleep(5000);
    const profSet = await api("POST", "/api/auth", { action: "profile", token, profile: { gender: "여성", size: "90", fit: "focus-fit" } });
    await sleep(5000);
    const prof2 = await apiRetry("GET", `/api/auth?token=${encodeURIComponent(token)}`, undefined, "profile-read2");
    rec("§15 member fit save→readback", profSet.json?.ok === true && JSON.stringify(prof2.json?.profile || {}).includes("focus-fit"),
      `ok=${profSet.json?.ok} fit=${prof2.json?.profile?.fit}`);
    await sleep(10000);
    const mo = await createOrder("MEM", 310099, ps[3] || ps[0], 0);
    const mbody = { ...mkCustomer("MEM", 310099, memail), member: true };
    let mor = await api("POST", "/api/orders", { customer: mbody, items: [itemOf(ps[3] || ps[0], 1)], source: "buynow",
      payment_method: "bank_transfer", idempotency_key: `focus-MEM-${Date.now()}` });
    if (mor.status >= 500) { await sleep(30000); mor = await api("POST", "/api/orders", { customer: mbody, items: [itemOf(ps[3] || ps[0], 1)], source: "buynow", payment_method: "bank_transfer", idempotency_key: `focus-MEM-${Date.now()}` }); }
    await sleep(8000); invalidate();
    const mrow = await ordersRow(doc, mor.json?.order_id || "");
    rec("§13 member order 바인딩(회원+이메일)", mor.json?.ok === true && /회원|member/i.test(String(mrow?.get("고객유형") || ""))
      && String(mrow?.get("고객이메일") || "").toLowerCase() === memail,
      `고객유형=${mrow?.get("고객유형")} email=${mrow?.get("고객이메일")}`);
    const mc = await cancelReq(mor.json.order_id, { order_id: mor.json.order_id, token, reason: "TEST member cancel" });
    rec("§13 member cancel via session token", mc.json?.ok && mc.json?.process === "CANCELLATION",
      `status=${mc.status} err=${mc.json?.error} process=${mc.json?.process}`);
    const bad = await api("POST", "/api/orders/cancel-request", { order_id: mor.json.order_id, token: "invalid-token-xx" });
    rec("§12 member token invalid → uniform denial", bad.status === 404, `status=${bad.status}`);
  }

  const pass = results.filter((r) => r.pass).length;
  const out = { ranAt: new Date().toISOString(), base: BASE, test_only: true, scope: "FOCUS — GC1·GC4·GC5·§12·§13–15",
    approval_mode: "TEST_OWNER_AUTO_APPROVED", summary: { total: results.length, pass, fail: results.length - pass }, results };
  fs.writeFileSync(path.join(__dirname, "N1_PARITY_FOCUS_RESULTS.json"), JSON.stringify(out, null, 1), "utf-8");
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => {
  try { fs.writeFileSync(path.join(__dirname, "N1_PARITY_FOCUS_RESULTS.json"),
    JSON.stringify({ fatal: true, results, error: String(e && e.stack || e).slice(0, 500) }, null, 1), "utf-8"); } catch {}
  console.log(JSON.stringify({ fatal: true }, null, 1));
  process.exit(1);
});
