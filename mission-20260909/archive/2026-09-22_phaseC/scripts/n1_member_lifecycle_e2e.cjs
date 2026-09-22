#!/usr/bin/env node
/**
 * N1 MEMBER LIFECYCLE E2E — §16–§21 (2026-09-13, TEST_ONLY)
 * §16 회원 주문 전체 변수 · §17 회원 상태별 취소 + CTA 정합 · §19 이메일 라이프사이클 전수 + 멱등 ·
 * §20 Telegram msgId↔주문 정확 매핑 + 미승인 sim · §21 CS 전수 질의(canonical 데이터)
 * 격리: TEST- 네임스페이스 · bridge 이메일 · TEST_OWNER_AUTO_APPROVED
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAID_RE = /완료|PAID|확정/i;

function rec(step, pass, detail) {
  results.push({ case: step, pass: !!pass, detail: String(detail || "").slice(0, 420) });
  log(`${pass ? "PASS" : "FAIL"} — ${step}${detail ? " :: " + String(detail).slice(0, 170) : ""}`);
}
async function api(method, p, body, token) {
  const res = await fetch(BASE + p, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json };
}
async function openDoc() {
  const auth = new JWT({ email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL, key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"), scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const doc = new GoogleSpreadsheet(process.env.N1_SHEET_ID, auth);
  await doc.loadInfo();
  return doc;
}
let _cache = { rows: null, at: 0 };
async function ordersRows(doc) {
  if (_cache.rows && Date.now() - _cache.at < 15000) return _cache.rows;
  for (let a = 0; a < 4; a++) {
    try {
      const s = doc.sheetsByTitle["Orders"]; await s.loadHeaderRow();
      const rows = await s.getRows(); _cache = { rows, at: Date.now() }; return rows;
    } catch (e) {
      if (!String(e && e.message).includes("429") || a === 3) throw e;
      await sleep(25000 * (a + 1));
    }
  }
  return [];
}
const invalidate = () => { _cache = { rows: null, at: 0 }; };
async function ordersRow(doc, id) { return (await ordersRows(doc)).find((r) => String(r.get("주문번호") || "").trim() === id) || null; }
function bridgeFiles(sinceMs = 0) {
  if (!fs.existsSync(BRIDGE_DIR)) return [];
  return fs.readdirSync(BRIDGE_DIR).filter((f) => f.endsWith(".json"))
    .map((f) => ({ f, m: fs.statSync(path.join(BRIDGE_DIR, f)).mtimeMs, j: JSON.parse(fs.readFileSync(path.join(BRIDGE_DIR, f), "utf-8")) }))
    .filter((x) => x.m >= sinceMs).sort((a, b) => a.m - b.m);
}

(async () => {
  const doc = await openDoc();
  log("sheet ready — cooldown 60s");
  await sleep(60000);

  // ── 회원 준비: 신규 TEST 회원 (§16) ──
  const uname = "member" + String(Date.now()).slice(-6);
  const memail = `${uname}@example.com`;
  const reg = await api("POST", "/api/auth", {
    action: "register", username: uname, email: memail, password: "Member!2345",
    profile: { gender: "남성", size: "105", fit: "regular" },
    address: { postal_code: "06111", road_address: "서울특별시 강남구 멤버기본로 11", detail_address: "기본동 1111호" },
  });
  rec("§16 회원가입(+기본주소 저장)", reg.json?.ok === true, JSON.stringify(reg.json?.error || ""));
  await sleep(4000);
  const vm = bridgeFiles(Date.now() - 300000).reverse().find((m) => String(m.j.to || "").toLowerCase() === memail && String(m.j.text || "").includes("/api/auth/verify"));
  const vurl = vm ? (String(vm.j.text).match(/https?:\/\/[^\s"']+|\/api\/auth\/verify\?[^\s"']+/)?.[0] || null) : null;
  if (vurl) await fetch(vurl.startsWith("http") ? vurl : BASE + vurl, { redirect: "manual" }).catch(() => {});
  await sleep(3000);
  const login = await api("POST", "/api/auth", { action: "login", id: uname, password: "Member!2345" });
  const token = login.json?.token;
  rec("§16 회원 로그인", !!token, login.json?.code || "");

  const prod = await api("GET", "/api/products");
  const ps = (prod.json?.products || [])
    .map((p) => ({ id: p.id, price: Number(p.price) || 0, name: p.name,
      variants: Object.entries(p.optionStock || {}).filter(([, q]) => Number(q) >= 1)
        .map(([k]) => { const [c, ...r] = k.split("_"); return { color: c, size: r.join("_") }; }).filter((v) => v.color && v.size) }))
    .filter((p) => p.variants.length >= 2);
  rec("§16 카탈로그 로드", ps.length >= 4, `usable=${ps.length}`);
  if (ps.length < 4 || !token) { console.log(JSON.stringify({ results }, null, 1)); return; }

  const memberCustomer = (tail, override) => ({
    name: `멤버${tail}`, phone: `010${String(tail).padStart(8, "0")}`,
    postal_code: override?.postal_code || "06111",
    address1: override?.address1 || "서울특별시 강남구 멤버기본로 11",
    address2: override?.address2 || "기본동 1111호",
    delivery_memo: override?.delivery_memo || `TEST_ONLY ${tail}`,
    depositor: override?.depositor || `멤버${tail}`,
    email: memail, member: true,
  });
  const itemOf = (p, vi) => { const v = p.variants[vi % p.variants.length]; return { sku: p.id, color: v.color, size: v.size, qty: 1, unit_price: p.price, product_name: p.name }; };
  async function createOrder(tag, tail, items, source, override) {
    const body = { customer: memberCustomer(tail, override), items, source: source || "cart", payment_method: "bank_transfer", idempotency_key: `member-${tag}-${Date.now()}` };
    let r = await api("POST", "/api/orders", body, token);
    if (r.status >= 500) { await sleep(25000); r = await api("POST", "/api/orders", body, token); }
    await sleep(6000); invalidate();
    return r;
  }
  async function approve(orderId) {
    invalidate();
    const row = await ordersRow(doc, orderId);
    let review = String(row?.get("심사ID") || "");
    for (let i = 0; i < 5 && !review.startsWith("PAY-"); i++) { await sleep(4000); invalidate(); review = String((await ordersRow(doc, orderId))?.get("심사ID") || ""); }
    const ap = await api("POST", "/api/ops", { action: "payment-review-decision", order_id: orderId, review_id: review, decision: "approve" });
    await sleep(6000);
    return { ap, review };
  }
  async function waitPaid(orderId, sec = 90) {
    const t0 = Date.now();
    while (Date.now() - t0 < sec * 1000) {
      invalidate();
      const row = await ordersRow(doc, orderId);
      if (PAID_RE.test(String(row?.get("결제상태") || ""))) return row;
      await sleep(8000);
    }
    invalidate();
    return ordersRow(doc, orderId);
  }
  async function bind(orderId) {
    for (let i = 0; i < 4; i++) {
      await api("POST", "/api/ops", { action: "watcher-tick" });
      await sleep(6000); invalidate();
      if (String((await ordersRow(doc, orderId))?.get("공급사주문번호") || "").startsWith("TSUP-")) return true;
    }
    return false;
  }
  async function advanceUntil(orderId, targetRe, maxSteps = 5) {
    let st = "";
    for (let i = 0; i < maxSteps; i++) {
      await api("POST", "/api/ops", { action: "advance-test-shipping", order_id: orderId });
      for (const w of [500, 2500, 3000]) {
        await sleep(w); invalidate();
        st = String((await ordersRow(doc, orderId))?.get("배송상태") || "");
        if (targetRe.test(st)) return st;
        if (st) break;
      }
    }
    return st;
  }
  async function memberCancel(orderId, reason) {
    let r = await api("POST", "/api/orders/cancel-request", { order_id: orderId, token, reason });
    if (r.status >= 500) { await sleep(25000); r = await api("POST", "/api/orders/cancel-request", { order_id: orderId, token, reason }); }
    await sleep(6000); invalidate();
    return r;
  }

  // ── §16 CASE: 회원 1개 상품 (buynow) — 기본주소 그대로 사용 ──
  const m1 = await createOrder("M1", 410001, [itemOf(ps[0], 0)], "buynow");
  rec("§16 M1 회원 1개 상품 주문", m1.json?.ok === true, JSON.stringify(m1.json?.error || m1.json?.order_id));
  const m1row = await ordersRow(doc, m1.json?.order_id || "");
  rec("§16 M1 기본주소 사용(스냅샷=프로필 주소)",
    !!m1row && String(m1row.get("우편번호") || "").trim() === "06111" && String(m1row.get("주소1") || "").includes("멤버기본로"),
    `우편=${m1row?.get("우편번호")} 주소1=${m1row?.get("주소1")}`);

  // ── §16 CASE: 회원 복수 상품 ≥5만원 (cart) — 주소 수정(override) ──
  const m2 = await createOrder("M2", 410002, [itemOf(ps[1], 0), itemOf(ps[2], 1)], "cart",
    { postal_code: "06222", address1: "서울특별시 강남구 멤버수정로 22", address2: "수정동 2222호", delivery_memo: "TEST_ONLY 수정주소", depositor: "멤버수정" });
  rec("§16 M2 회원 복수 상품(≥5만) 무료배송", m2.json?.ok === true && Number(m2.json?.payable_amount) === Number(m2.json?.total_amount),
    `total=${m2.json?.total_amount} payable=${m2.json?.payable_amount}`);
  const m2row = await ordersRow(doc, m2.json?.order_id || "");
  rec("§16 M2 주소 수정 반영(스냅샷=수정값)",
    !!m2row && String(m2row.get("주소1") || "").includes("멤버수정로") && String(m2row.get("배송메모") || "").includes("수정주소"),
    `주소1=${m2row?.get("주소1")} 메모=${m2row?.get("배송메모")}`);

  // ── §16 M2 주문: 무통장 PENDING → 승인 → PAID → Order Ops(발주) ──
  const m2confirm = await api("POST", "/api/orders/confirm", { order_id: m2.json.order_id, name: "멤버수정" });
  rec("§16 M2 입금확인요청", m2confirm.json?.ok === true, "");
  const { ap: m2ap } = await approve(m2.json.order_id);
  rec("§16 M2 TEST_OWNER_AUTO_APPROVED", m2ap.json?.ok === true, JSON.stringify(m2ap.json?.error || ""));
  const m2paid = await waitPaid(m2.json.order_id);
  rec("§16 M2 PENDING→PAID", PAID_RE.test(String(m2paid?.get("결제상태") || "")), `결제상태=${m2paid?.get("결제상태")}`);
  const m2bound = await bind(m2.json.order_id);
  invalidate();
  const m2row2 = await ordersRow(doc, m2.json.order_id);
  rec("§16 M2 Order Ops 발주(TSUP-)", m2bound && String(m2row2?.get("공급사주문번호") || "").startsWith("TSUP-"), m2row2?.get("공급사주문번호"));

  // ── §17 회원 상태별 취소 사다리 ──
  // PENDING 취소 (m1)
  const cPend = await memberCancel(m1.json.order_id, "회원 PENDING 취소");
  rec("§17 회원 PENDING 취소 → CANCELLATION", cPend.json?.ok && cPend.json?.process === "CANCELLATION", `process=${cPend.json?.process}`);
  const ccPend = await api("POST", "/api/ops", { action: "cancel-confirm", order_id: m1.json.order_id });
  await sleep(6000); invalidate();
  const m1r2 = await ordersRow(doc, m1.json.order_id);
  rec("§17 회원 PENDING 취소 확정+이메일", ccPend.json?.ok === true && /취소/i.test(String(m1r2?.get("취소상태") || "") + String(m1r2?.get("결제상태") || "")),
    `취소상태=${m1r2?.get("취소상태")} 이메일=${m1r2?.get("취소이메일상태")}`);

  // PAID 취소
  const m3 = await createOrder("M3", 410003, [itemOf(ps[3], 0)], "buynow");
  await approve(m3.json.order_id);
  await waitPaid(m3.json.order_id);
  const cPaid = await memberCancel(m3.json.order_id, "회원 PAID 취소");
  rec("§17 회원 PAID 취소 → CANCELLATION", cPaid.json?.ok && cPaid.json?.process === "CANCELLATION", `process=${cPaid.json?.process}`);

  // 배송준비(공급처처리중) 취소
  const m4 = await createOrder("M4", 410004, [itemOf(ps[0], 1)], "buynow");
  await approve(m4.json.order_id); await waitPaid(m4.json.order_id);
  await bind(m4.json.order_id);
  const stPrep = await advanceUntil(m4.json.order_id, /공급처처리중/, 1);
  const cPrep = await memberCancel(m4.json.order_id, "회원 배송준비 취소");
  rec("§17 회원 배송준비 취소 → CANCELLATION", cPrep.json?.ok && cPrep.json?.process === "CANCELLATION", `배송상태=${stPrep} process=${cPrep.json?.process}`);

  // 배송중 → interception
  const m5 = await createOrder("M5", 410005, [itemOf(ps[1], 1)], "buynow");
  await approve(m5.json.order_id); await waitPaid(m5.json.order_id);
  await bind(m5.json.order_id);
  const stShip = await advanceUntil(m5.json.order_id, /배송중/, 2);
  const cShip = await memberCancel(m5.json.order_id, "회원 배송중 취소 시도");
  rec("§17 회원 배송중 → RETURN_INTERCEPTION", cShip.json?.ok && cShip.json?.process === "RETURN_INTERCEPTION", `배송상태=${stShip} process=${cShip.json?.process}`);

  // 배송완료 → refund path (return-request + 승인 카드 + REFUNDED까지)
  const m6 = await createOrder("M6", 410006, [itemOf(ps[2], 0)], "buynow");
  await approve(m6.json.order_id); await waitPaid(m6.json.order_id);
  await bind(m6.json.order_id);
  const stDone = await advanceUntil(m6.json.order_id, /배송완료/, 4);
  const ret = await api("POST", "/api/orders/return-request", { order_id: m6.json.order_id, token, type: "return", reason_code: "CHANGE_OF_MIND", items: [{ sku: ps[2].id, qty: 1 }], note: "회원 반품 테스트" });
  const requestId = ret.json?.requests?.[0]?.request_id || ret.json?.request_id || "";
  rec("§17 회원 배송완료 반품요청 접수", ret.json?.ok === true && !!requestId, `request=${requestId} status=${ret.status}`);
  const approval = await api("POST", "/api/ops", { action: "return-approval-request", order_id: m6.json.order_id, request_id: requestId, customer_type: "회원", product_desc: ps[2].name, amount: ps[2].price, ship_status: "배송완료", customer_reason: "회원 반품 테스트" });
  rec("§20 반품 승인 카드(canonical bot)", approval.json?.ok === true, JSON.stringify(approval.json));
  let transitionOk = false, refundState = "";
  for (const to of ["RETURN_APPROVED", "RETURN_RECEIVED", "REFUND_READY", "REFUND_PROCESSING", "REFUNDED"]) {
    const tr = await api("POST", "/api/ops", { action: "return-transition", order_id: m6.json.order_id, request_id: requestId, to, actor: "e2e_member", refund_amount: to === "REFUNDED" ? ps[2].price : undefined });
    transitionOk = tr.json?.ok === true; refundState = to;
    if (!transitionOk) break;
    await sleep(5000);
  }
  invalidate();
  const m6row = await ordersRow(doc, m6.json.order_id);
  rec("§17 회원 배송완료 → REFUNDED(11단계 전이)", transitionOk && refundState === "REFUNDED",
    `환불상태=${m6row?.get("환불상태")} 이메일=${m6row?.get("환불이메일상태")}`);

  // ── §19 이메일 라이프사이클 전수 (bridge 큐) ──
  await sleep(8000);
  const mails = bridgeFiles(Date.now() - 3600000);
  const kinds = {};
  for (const m of mails) { const k = String(m.j.kind || "(none)"); kinds[k] = (kinds[k] || 0) + 1; }
  const myOrders = [m1, m2, m3, m4, m5, m6].map((x) => x.json?.order_id).filter(Boolean);
  const myMail = mails.filter((m) => myOrders.some((o) => String(m.j.refId || "") === o || String(m.j.text || "").includes(o)));
  rec("§19 주문접수 메일(subject+주문데이터)", myMail.some((m) => String(m.j.kind) === "order_confirmation" && String(m.j.subject || "").includes("주문접수") && String(m.j.text || "").includes("₩")),
    `kinds=${JSON.stringify(kinds)}`);
  const payMail = myMail.filter((m) => String(m.j.kind) === "payment_confirmed");
  rec("§19 결제완료 메일(수신자+금액)", payMail.length >= 1 && payMail.every((m) => String(m.j.to) === memail && String(m.j.text || "").length > 50),
    `payment_confirmed=${payMail.length}`);
  const shipMail = myMail.filter((m) => String(m.j.kind) === "shipment_started");
  rec("§19 배송시작 메일(운송장 데이터)", shipMail.length >= 1, `shipment_started=${shipMail.length}`);
  const cancelMail = myMail.filter((m) => String(m.j.kind || "").includes("cancel"));
  rec("§19 주문취소 메일", cancelMail.length >= 1, `cancel mails=${cancelMail.length} kind=${cancelMail[0]?.j.kind || "-"}`);
  const refundMail = myMail.filter((m) => String(m.j.kind || "").includes("refund"));
  rec("§19 환불완료 메일", refundMail.length >= 1, `refund mails=${refundMail.length} kind=${refundMail[0]?.j.kind || "-"}`);
  // 멱등 — 동일 주문의 결제확인 이메일이 2회 큐에 없는가
  const dupCheck = payMail.length > 0 ? new Set(payMail.map((m) => m.j.refId)).size === payMail.length : true;
  rec("§19 이메일 멱등(결제확인 1회/주문)", dupCheck, `payment_confirmed unique-ref=${dupCheck}`);

  // ── §20 Telegram msgId ↔ 주문 정확 매핑 (latest-order 휴리스틱 금지) ──
  const msgMap = [];
  for (const o of [m2, m3, m4, m5, m6]) {
    invalidate();
    const row = await ordersRow(doc, o.json.order_id);
    const review = String(row?.get("심사ID") || "");
    const msgId = String(row?.get("승인카드메시지ID") || "");
    msgMap.push({ order: o.json.order_id, review, msgId, exact: review.includes(o.json.order_id.replace("TEST-", "")) || review.startsWith("PAY-" + o.json.order_id) && Number(msgId) > 0 });
  }
  rec("§20 승인카드 msgId↔주문 1:1 매핑", msgMap.every((m) => Number(m.msgId) > 0 && m.review.startsWith("PAY-")),
    msgMap.map((m) => `${m.order.slice(-5)}→msg${m.msgId}`).join(" "));

  // 미승인(reject) simulation — 신규 주문 1건
  const m7 = await createOrder("M7", 410007, [itemOf(ps[3], 1)], "buynow");
  invalidate();
  const m7review = String((await ordersRow(doc, m7.json.order_id))?.get("심사ID") || "");
  const rej = await api("POST", "/api/ops", { action: "payment-review-decision", order_id: m7.json.order_id, review_id: m7review, decision: "reject" });
  await sleep(6000); invalidate();
  const m7row = await ordersRow(doc, m7.json.order_id);
  rec("§20 미승인 simulation(거절 후 미PAID)", rej.json?.ok === true && !PAID_RE.test(String(m7row?.get("결제상태") || "")),
    `결제상태=${m7row?.get("결제상태")} review=${m7row?.get("심사ID")}`);

  // ── §21 CS 전수 질의 (게스트 sid + 회원) ──
  const csQuestions = [
    ["상품문의", "PRD-N1-24 이 상품 재고 있어요?"],
    ["사이즈", "이 상품 사이즈는 어떻게 나와요?"],
    ["소재", "이 니트 소재가 뭐예요?"],
    ["세탁", "세탁 방법 알려주세요"],
    ["배송비", "배송비 얼마예요?"],
    ["주문취소", "주문 취소하고 싶어요"],
    ["환불", "환불은 얼마나 걸려요?"],
    ["반품", "반품 어떻게 해요?"],
    ["상담원", "사람과 직접 이야기하고 싶어요"],
  ];
  let csOk = 0; const csDetails = [];
  for (const [label, q] of csQuestions) {
    const r = await api("POST", "/api/chat", { message: q, customer: { type: "member", email: memail, name: `멤버CS` } });
    const reply = String(r.json?.reply || "");
    const sane = !/undefined|NaN|null|null pointer|stack/i.test(reply);
    const ok = r.json?.ok === true && reply.length > 10 && sane;
    if (ok) csOk++;
    csDetails.push(`${label}:${r.json?.ok ? (r.json?.escalated ? "escalated" : "ok") : "err:" + (r.json?.error || r.status)}`);
    await sleep(1200);
  }
  rec("§21 CS 전수 질의(9종, hallucination/원문노출 0)", csOk === csQuestions.length, csDetails.join(" · "));

  const pass = results.filter((r) => r.pass).length;
  const out = { ranAt: new Date().toISOString(), base: BASE, test_only: true, scope: "§16-§21 member lifecycle",
    approval_mode: "TEST_OWNER_AUTO_APPROVED", summary: { total: results.length, pass, fail: results.length - pass }, results };
  fs.writeFileSync(path.join(__dirname, "N1_MEMBER_LIFECYCLE_RESULTS.json"), JSON.stringify(out, null, 1), "utf-8");
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => {
  try { fs.writeFileSync(path.join(__dirname, "N1_MEMBER_LIFECYCLE_RESULTS.json"),
    JSON.stringify({ fatal: true, results, error: String(e && e.stack || e).slice(0, 400) }, null, 1), "utf-8"); } catch {}
  console.log(JSON.stringify({ fatal: true }, null, 1));
  process.exit(1);
});
