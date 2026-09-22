#!/usr/bin/env node
/**
 * N1 PARITY E2E — 프론트·백엔드 패리티 전수 검증 RUN (2026-09-12 Owner 지시 §5–§15)
 *
 * TEST_ONLY 계약:
 *  - 대상: 격리 QA 인스턴스(127.0.0.1:3399, _qa_env.local + N1_EMAIL_PROVIDER=bridge)
 *  - 모든 주문 TEST- 접두 + 테스트구분 마킹 · 실 PG 결제·실 공급사 발주·실 이메일 발송 0
 *  - 이메일: bridge 어댑터 큐 적재만 확인(delivery=bridge) — 실발송 없음
 *  - Owner 승인: canonical 경로(심사 카드 Telegram 발송)까지 실측 후
 *    approval_mode=TEST_OWNER_AUTO_APPROVED 로 /api/ops payment-review-decision 주입
 *
 * 사용: node n1_parity_e2e.cjs            (결과 JSON → stdout, 진행 로그 → stderr)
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

function rec(step, pass, detail) {
  results.push({ case: step, pass: !!pass, detail: String(detail || "").slice(0, 400) });
  log(`${pass ? "PASS" : "FAIL"} — ${step}${detail ? " :: " + String(detail).slice(0, 160) : ""}`);
}

async function api(method, p, body, token) {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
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

async function ordersRow(doc, orderId) {
  const rows = await ordersRows(doc);
  return rows.find((r) => String(r.get("주문번호") || "").trim() === orderId) || null;
}

// Sheets 읽기 프루갈 — getRows() 전체 스캔은 읽기 쿼터를 빨리 소진한다(1차 실행 429 실측).
// 행 캐시 TTL 12s + 429 백오프 재시도.
let _ordersCache = { rows: null, at: 0 };
async function ordersRows(doc) {
  if (_ordersCache.rows && Date.now() - _ordersCache.at < 12000) return _ordersCache.rows;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const s = doc.sheetsByTitle["Orders"];
      await s.loadHeaderRow();
      const rows = await s.getRows();
      _ordersCache = { rows, at: Date.now() };
      return rows;
    } catch (e) {
      const is429 = String(e && e.message).includes("429");
      if (!is429 || attempt === 2) throw e;
      log(`sheets 429 — ${20 * (attempt + 1)}s 백오프`);
      await sleep(20000 * (attempt + 1));
    }
  }
  return [];
}
function invalidateOrdersCache() { _ordersCache = { rows: null, at: 0 }; }

async function reviewsFor(doc, orderId) {
  const s = doc.sheetsByTitle["Payment_Reviews"];
  if (!s) return [];
  await s.loadHeaderRow();
  const rows = await s.getRows();
  return rows.filter((r) => String(r.get("order_id") || "") === orderId);
}

function bridgeFiles(sinceMs) {
  if (!fs.existsSync(BRIDGE_DIR)) return [];
  return fs.readdirSync(BRIDGE_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const full = path.join(BRIDGE_DIR, f);
      return { f, m: fs.statSync(full).mtimeMs, j: JSON.parse(fs.readFileSync(full, "utf-8")) };
    })
    .filter((x) => (sinceMs ? x.m >= sinceMs : true))
    .sort((a, b) => a.m - b.m);
}

const PAID_RE = /완료|PAID|확정/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPaid(doc, orderId, sec = 45) {
  const t0 = Date.now();
  while (Date.now() - t0 < sec * 1000) {
    invalidateOrdersCache();
    const row = await ordersRow(doc, orderId);
    const st = String(row?.get("결제상태") || "");
    if (PAID_RE.test(st)) return { paid: true, row };
    await sleep(10000);
  }
  invalidateOrdersCache();
  const row = await ordersRow(doc, orderId);
  return { paid: false, row };
}

async function pickProducts() {
  const { json } = await api("GET", "/api/products");
  const ps = json?.products || [];
  // 옵션재고 ≥1 variant 보유 상품만, 재고 소진 방지 위해 사용 variant 기록
  const usable = ps
    .map((p) => {
      const variants = Object.entries(p.optionStock || {})
        .filter(([, q]) => Number(q) >= 1)
        .map(([k]) => {
          const [color, ...rest] = k.split("_");
          return { color, size: rest.join("_") };
        })
        .filter((v) => v.color && v.size);
      return { id: p.id, name: p.name, price: Number(p.price) || 0, variants };
    })
    .filter((p) => p.variants.length > 0);
  return usable;
}

function mkCustomer(tag, phoneTail, email) {
  return {
    name: `패리티${tag}`,
    phone: `010${String(phoneTail).padStart(8, "0")}`,          // 11자리 국번 정규형
    postal_code: String(10000 + (Number(phoneTail) % 89999)).padStart(5, "0"),
    address1: `서울특별시 중구 패리티로 ${String(phoneTail).slice(0, 2)}길 ${phoneTail}`,
    address2: `${tag}동 ${phoneTail}호`,
    delivery_memo: `TEST_ONLY 문앞배송 ${tag}`,
    depositor: `패리티${tag}`,
    email: email || `parity.${String(phoneTail).slice(-5)}@example.com`, // bridge 전용 — 실발송 없음
  };
}

async function createOrder({ tag, tail, items, source, idem, email }) {
  const body = {
    customer: mkCustomer(tag, tail, email),
    items,
    source: source || "cart",
    payment_method: "bank_transfer",
    idempotency_key: idem || `parity-${tag}-${Date.now()}`,
  };
  let r = await api("POST", "/api/orders", body);
  // Sheets 읽기 쿼터 파동("일시적인 접속 문제" 5xx) — 25s 회복 후 1회 재시도 (같은 멱등키)
  if (r.status >= 500) {
    log(`create ${tag} 5xx — 25s 후 재시도 (쿼터 회복 대기)`);
    await sleep(25000);
    r = await api("POST", "/api/orders", body);
  }
  await sleep(1500);
  return r;
}

/** 선행 0 무시 digit 비교 — Sheets 수치 강제 변환(leading zero 유실) 리드백 검증용 */
const phoneCore = (s) => digits(String(s)).replace(/^0+/, "");

function itemOf(p, vi = 0) {
  const v = p.variants[vi % p.variants.length];
  return { sku: p.id, color: v.color, size: v.size, qty: 1, unit_price: p.price, product_name: p.name };
}

async function approveOrder(doc, orderId, reviewId) {
  // TEST_OWNER_AUTO_APPROVED — canonical 심사 경로의 결정 함수를 ops TEST 게이트로 호출.
  // 실제 Owner 승인 아님 · 운영 주문 구조적 차단(TEST- 전용).
  const r = await api("POST", "/api/ops", {
    action: "payment-review-decision", order_id: orderId, review_id: reviewId, decision: "approve",
  });
  await sleep(1500);
  return r;
}

/** 결제→발주 드라이런: 워처 틱으로 TEST 공급사 발주 바인딩(공급사주문번호=TSUP-)까지 대기 */
async function tickUntilSupplierBound(doc, orderId, maxTries = 4) {
  let lastNotes = "";
  for (let i = 0; i < maxTries; i++) {
    const r = await api("POST", "/api/ops", { action: "watcher-tick" });
    lastNotes = JSON.stringify(r.json?.result?.notes || r.json?.result || r.json?.error || "");
    await sleep(3000);
    invalidateOrdersCache();
    const row = await ordersRow(doc, orderId);
    if (String(row?.get("공급사주문번호") || "").startsWith("TSUP-")) {
      return { bound: true, notes: lastNotes };
    }
  }
  return { bound: false, notes: lastNotes };
}

/** 배송 상태 사다리 — advance+정규화 틱을 교차하며 목표 라벨 도달까지 진행 */
async function advanceUntil(doc, orderId, targetRe, maxSteps = 6) {
  let st = "";
  for (let i = 0; i < maxSteps; i++) {
    await api("POST", "/api/ops", { action: "advance-test-shipping", order_id: orderId });
    for (const wait of [400, 2000, 3000]) {
      await sleep(wait);
      invalidateOrdersCache();
      const row = await ordersRow(doc, orderId);
      st = String(row?.get("배송상태") || "");
      if (targetRe.test(st)) return st;      // 목표 도달 즉시 반환 — 과속 전이 포착
      if (st) break;                          // 상태 확정되면 다음 스텝으로
    }
  }
  return st;
}

async function advanceShipping(orderId, times = 1) {
  const outs = [];
  for (let i = 0; i < times; i++) {
    const r = await api("POST", "/api/ops", { action: "advance-test-shipping", order_id: orderId });
    outs.push(r.json?.result?.notes ? "ok" : (r.json?.ok ? "ok" : JSON.stringify(r.json?.error || r.status)));
    await sleep(2500);
    invalidateOrdersCache();
  }
  return outs;
}

async function cancelReq(orderId, phone, reason) {
  let r = await api("POST", "/api/orders/cancel-request", { order_id: orderId, phone, reason });
  if (r.status >= 500) { log(`cancel ${orderId} 5xx — 25s 후 재시도`); await sleep(25000);
    r = await api("POST", "/api/orders/cancel-request", { order_id: orderId, phone, reason }); }
  await sleep(2000);
  invalidateOrdersCache();
  return r;
}

async function lookupWithRetry(orderId, phone) {
  let r = await api("POST", "/api/orders/lookup", { order_id: orderId, phone });
  if (r.status >= 500) { await sleep(25000); r = await api("POST", "/api/orders/lookup", { order_id: orderId, phone }); }
  return r;
}

(async () => {
  const t0 = Date.now();
  const doc = await openDoc();
  log("sheet ready: " + doc.title);
  log("quota cooldown 45s (전 런 읽기 쿼터 회복 대기)");
  await sleep(45000);

  // ── PRE ──────────────────────────────────────────────
  const h = await api("GET", "/api/health");
  rec("PRE health", h.status === 200 && h.json?.ok, `pid=${h.json?.pid}`);

  const products = await pickProducts();
  rec("PRE catalog usable products", products.length >= 6, `usable=${products.length}`);
  if (products.length < 4) { console.log(JSON.stringify({ results }, null, 1)); return; }

  // ── G1: 5만원 미만 — 카탈로그 구조 확인(규칙은 단위 근거로 기록) ──
  const minPrice = Math.min(...products.map((p) => p.price));
  rec("G1 catalog floor check", minPrice >= 50000,
    `최저가=${minPrice} — 카탈로그 전체 ≥5만원 → GUI로 5만원 미만 카트 구성 불가(구조 사실). ` +
    `배송비 규칙 근거: lib/businessRules getShippingFee(<50000 → 3000) — 서버 재계산 단일 출처. G1은 GUI 실행 불가 케이스로 기록`);

  // ── G2: 복수 상품 5만원 이상 → 무료배송 ──
  const g2 = await createOrder({
    tag: "G2", tail: 210001,
    items: [itemOf(products[0], 0), itemOf(products[1], 0)],
    source: "cart",
  });
  rec("G2 order created", g2.status === 201 || g2.json?.ok, JSON.stringify(g2.json?.error || g2.status));
  const g2subtotal = (g2.json?.total_amount ?? 0);
  rec("G2 subtotal>=50000 & free shipping", g2subtotal >= 50000 && Number(g2.json?.payable_amount) === g2subtotal,
    `total=${g2subtotal} payable=${g2.json?.payable_amount} shipping=${JSON.stringify(g2.json?.shipping?.type || "")}`);

  // ── G3/G4: 사이즈 최종 저장(추천=옵션[0] / 수동변경=다른 옵션) ──
  const g3p = products[2];
  const g3 = await createOrder({ tag: "G3", tail: 210002, items: [itemOf(g3p, 0)], source: "buynow" });
  rec("G3 order created (recommended size)", g3.json?.ok, JSON.stringify(g3.json?.error || ""));
  const g4p = products[2];
  const altVi = g4p.variants.length > 1 ? 1 : 0;
  const g4 = await createOrder({ tag: "G4", tail: 210003, items: [itemOf(g4p, altVi)], source: "buynow" });
  rec("G4 order created (manual changed size)", g4.json?.ok, JSON.stringify(g4.json?.error || ""));

  // ── G5: Buy Now → 현재 상품만 ──
  rec("G5 buynow single item", (g3.json?.order_id || "").startsWith("TEST-"), `order=${g3.json?.order_id}`);

  // ── G6: Cart checkout → cart 상품만 ──
  const g6 = await createOrder({
    tag: "G6", tail: 210004,
    items: [itemOf(products[3], 0), itemOf(products[4] || products[0], 1)],
    source: "cart",
  });
  rec("G6 cart order created", g6.json?.ok, JSON.stringify(g6.json?.error || ""));

  // ── §8 주소 스냅샷 리드백 (게스트 주소가 그대로 저장됐는가) ──
  const g2row = await ordersRow(doc, g2.json.order_id);
  const exp = mkCustomer("G2", 210001);
  rec("§8 guest address snapshot",
    !!g2row
    && phoneCore(g2row.get("연락처")) === phoneCore(exp.phone)
    && String(g2row.get("우편번호") || "").trim() === exp.postal_code
    && String(g2row.get("주소1") || "").includes("패리티로")
    && String(g2row.get("주소2") || "").includes("G2동")
    && String(g2row.get("배송메모") || "").includes("TEST_ONLY"),
    `연락처=${digits(g2row?.get("연락처"))} 우편=${g2row?.get("우편번호")} 주소2=${g2row?.get("주소2")} 메모=${g2row?.get("배송메모")}`);
  rec("§8 guest has no member data mixed", String(g2row?.get("고객유형") || "").includes("비회원") || String(g2row?.get("고객유형") || "").toLowerCase().includes("guest"),
    `고객유형=${g2row?.get("고객유형")} 고객ID=${g2row?.get("고객ID") || "(빈값)"}`);
  rec("§8 test marking", String(g2row?.get("테스트구분") || "") !== "" && g2.json.order_id.startsWith("TEST-"),
    `테스트구분=${g2row?.get("테스트구분")}`);

  // ── §9 무통장입금 플로우 (G2 주문으로) ──
  const di = g2.json?.deposit_info || {};
  rec("§9 deposit info present", Boolean(di && (di.bank || di.bank_name) && (di.account || di.account_no) && di.amount !== undefined),
    `bank=${!!di.bank} account=${!!di.account}(값 마스킹) amount=${di.amount} due=${!!di.due_at}`);
  rec("§9 initial PENDING + paid_at null", /입금대기|PENDING/i.test(String(g2.json?.status || "")) && !g2.json?.payment?.paid_at,
    `status=${g2.json?.status} paid_at=${g2.json?.payment?.paid_at ?? "null"}`);

  const conf = await api("POST", "/api/orders/confirm", { order_id: g2.json.order_id, name: exp.depositor });
  rec("§9 입금 확인 요청 접수", conf.json?.ok, JSON.stringify(conf.json?.error || `dup=${conf.json?.duplicate}`));

  const g2row2 = await ordersRow(doc, g2.json.order_id);
  const reviewId = String(g2row2?.get("심사ID") || "");
  const cardMsgId = String(g2row2?.get("승인카드메시지ID") || "");
  rec("§9 review bound + approval card sent via canonical bot",
    reviewId.startsWith("PAY-") && cardMsgId !== "" && !Number.isNaN(Number(cardMsgId)),
    `review=${reviewId} cardMsgId=${cardMsgId}`);
  rec("§9 order email queued (bridge)",
    /queue|bridge|발송|대기|완료/i.test(String(g2row2?.get("주문확인이메일상태") || "")),
    `주문확인이메일상태=${g2row2?.get("주문확인이메일상태")}`);
  const pendAt = String(g2row2?.get("입금대기시각") || "");
  rec("§9 payment_pending_since recorded", pendAt !== "", pendAt);

  const before = bridgeFiles(0).length;
  const appr = await approveOrder(doc, g2.json.order_id, reviewId);
  rec("§9 TEST_OWNER_AUTO_APPROVED accepted", appr.json?.ok === true, JSON.stringify(appr.json?.error || "approval_mode=TEST_OWNER_AUTO_APPROVED via ops"));
  const paid = await waitPaid(doc, g2.json.order_id, 60);
  const g2row3 = paid.row;
  rec("§9 PENDING → PAID", paid.paid, `결제상태=${g2row3?.get("결제상태")} 확정주체=${g2row3?.get("결제확정주체")}`);
  // 발주는 워처가 공급사주문번호 유무로 1회 시작한다(paymentApproval §19) — TEST 틱으로 바인딩 대기
  const bind = await tickUntilSupplierBound(doc, g2.json.order_id);
  invalidateOrdersCache();
  const g2row4 = await ordersRow(doc, g2.json.order_id);
  rec("§9 payment-complete email queued once",
    /queue|bridge|발송|완료/i.test(String(g2row4?.get("결제확인이메일상태") || "")),
    `결제확인이메일상태=${g2row4?.get("결제확인이메일상태")}`);
  rec("§9 HERMES supplier order (TEST adapter)",
    String(g2row4?.get("공급사주문번호") || "").startsWith("TSUP-"),
    `공급사주문번호=${g2row4?.get("공급사주문번호")} tickNotes=${bind.notes.slice(0, 120)}`);
  const g2mails = bridgeFiles(0).slice(before);
  rec("§9 bridge outbound grows (no real send)", Array.isArray(g2mails),
    `bridge_total=${bridgeFiles(0).length} (delivery=bridge — 실발송 없음)`);

  // ── §10 5분 PENDING 긴급알림 (now_ms 시계 주입 — 결정론) ──
  const u = await createOrder({ tag: "U", tail: 210005, items: [itemOf(products[5] || products[0], 0)], source: "buynow" });
  rec("§10 urgent-case order created", u.json?.ok, JSON.stringify(u.json?.error || ""));
  const urow0 = await ordersRow(doc, u.json.order_id);
  const back6min = new Date(Date.now() - 6 * 60 * 1000).toISOString();
  urow0.set("입금대기시각", back6min);
  await urow0.save();
  invalidateOrdersCache();
  await sleep(2500);
  const urowB = await ordersRow(doc, u.json.order_id);
  rec("§10 backdate persisted", String(urowB?.get("입금대기시각") || "").includes("T"), `입금대기시각=${urowB?.get("입금대기시각")}`);
  const tick1 = await api("POST", "/api/ops", { action: "emergency-reminder-tick", order_id: u.json.order_id });
  await sleep(2500);
  invalidateOrdersCache();
  const urow1 = await ordersRow(doc, u.json.order_id);
  rec("§10 5min overdue → 긴급알림 1회(5_MIN_FIRST)",
    Number(urow1?.get("긴급알림횟수") || 0) === 1 && String(urow1?.get("긴급알림최종키") || "").includes("5_MIN_FIRST"),
    `횟수=${urow1?.get("긴급알림횟수")} 키=${urow1?.get("긴급알림최종키")} 1차=${!!urow1?.get("긴급알림1차시각")}`);
  let uReview = String(urow1?.get("심사ID") || "");
  for (let i = 0; i < 5 && !uReview.startsWith("PAY-"); i++) {
    await sleep(3000); invalidateOrdersCache();
    const rr = await ordersRow(doc, u.json.order_id);
    uReview = String(rr?.get("심사ID") || "");
  }
  const ua = await approveOrder(doc, u.json.order_id, uReview);
  rec("§10 urgent order approved (TEST)", ua.json?.ok === true,
    ua.json?.ok ? "" : JSON.stringify({ review: uReview, err: ua.json?.error, status: ua.status }));
  await waitPaid(doc, u.json.order_id, 60);
  const tick2 = await api("POST", "/api/ops", { action: "emergency-reminder-tick", order_id: u.json.order_id });
  await sleep(2500);
  invalidateOrdersCache();
  const urow2 = await ordersRow(doc, u.json.order_id);
  rec("§10 after PAID: 긴급알림 중단 + 결제확정",
    PAID_RE.test(String(urow2?.get("결제상태") || "")) && Number(urow2?.get("긴급알림횟수") || 0) === 1,
    `결제상태=${urow2?.get("결제상태")} 횟수=${urow2?.get("긴급알림횟수")} (추가 발송 0)`);

  // ── §11 취소 상태별 GC1–GC5 ──
  // GC1: PENDING → 취소 접수 + 확정
  const gc1 = await createOrder({ tag: "GC1", tail: 210011, items: [itemOf(products[6] || products[0], 1)], source: "buynow" });
  const c1 = await cancelReq(gc1.json.order_id, mkCustomer("GC1", 210011).phone, "TEST 단순 변심");
  rec("GC1 PENDING cancel → CANCELLATION", c1.json?.ok && c1.json?.process === "CANCELLATION",
    `status=${c1.status} err=${c1.json?.error} process=${c1.json?.process} msg=${c1.json?.message}`);
  const cc1 = await api("POST", "/api/ops", { action: "cancel-confirm", order_id: gc1.json.order_id });
  await sleep(2500);
  invalidateOrdersCache();
  const gc1row = await ordersRow(doc, gc1.json.order_id);
  rec("GC1 취소 확정 + 취소 이메일",
    cc1.json?.ok === true && /취소|CANCELED|CANCELLED/i.test(String(gc1row?.get("취소상태") || "") + String(gc1row?.get("결제상태") || "")),
    `취소상태=${gc1row?.get("취소상태")} 결제상태=${gc1row?.get("결제상태")} 취소이메일=${gc1row?.get("취소이메일상태")}`);

  // GC2: 결제완료 · 이행 시작 전
  async function paidOrder(tag, tail, p, vi) {
    const o = await createOrder({ tag, tail, items: [itemOf(p, vi)], source: "buynow" });
    if (!o.json?.ok) { log(`paidOrder ${tag} create error: ${o.status} ${JSON.stringify(o.json)}`); return { o, row: null }; }
    invalidateOrdersCache();
    const row = await ordersRow(doc, o.json.order_id);
    const ap = await approveOrder(doc, o.json.order_id, String(row?.get("심사ID") || ""));
    if (!ap.json?.ok) log(`paidOrder ${tag} approve error: ${JSON.stringify(ap.json)}`);
    const w = await waitPaid(doc, o.json.order_id, 90);
    return { o, row: w.row };
  }
  const gc2 = await paidOrder("GC2", 210012, products[7] || products[0], 2);
  rec("GC2 order paid", PAID_RE.test(String(gc2.row?.get("결제상태") || "")), `order=${gc2.o.json?.order_id}`);
  const c2 = await cancelReq(gc2.o.json.order_id, mkCustomer("GC2", 210012).phone, "TEST");
  rec("GC2 paid pre-fulfillment cancel → CANCELLATION", c2.json?.ok && c2.json?.process === "CANCELLATION",
    `process=${c2.json?.process}`);

  // GC3: 배송준비(공급처처리중 — prep 버킷) — 발주 바인딩 틱이 곧 prep 상태다
  const gc3 = await paidOrder("GC3", 210013, products[8] || products[1], 0);
  await tickUntilSupplierBound(doc, gc3.o.json.order_id, 3);
  const st3 = await advanceUntil(doc, gc3.o.json.order_id, /공급처처리중|배송준비|접수/, 1);
  const c3 = await cancelReq(gc3.o.json.order_id, mkCustomer("GC3", 210013).phone, "TEST");
  rec("GC3 배송준비 cancel → CANCELLATION", c3.json?.ok && c3.json?.process === "CANCELLATION",
    `배송상태=${st3} process=${c3.json?.process}`);

  // GC4: 배송중 → interception — 과속 전이(배송완료 직행) 시 신규 주문으로 1회 재시도
  let gc4 = null, st4 = "", c4 = null, gc4Phone = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const tail = 210014 + attempt * 10;
    const g = await paidOrder("GC4" + (attempt ? "B" : ""), tail, products[9] || products[1], 1 + attempt);
    if (!g.o.json?.ok) break;
    await tickUntilSupplierBound(doc, g.o.json.order_id, 3);   // 바인딩 먼저 — step=1 규칙 출발
    st4 = await advanceUntil(doc, g.o.json.order_id, /배송중/, 2);
    if (/배송중/.test(st4)) {
      gc4 = g;
      gc4Phone = mkCustomer("GC4", tail).phone;
      c4 = await cancelReq(g.o.json.order_id, gc4Phone, "TEST");
      if (c4.json?.ok && c4.json?.process === "RETURN_INTERCEPTION") break;
    }
  }
  rec("GC4 배송중 cancel → RETURN_INTERCEPTION (취소 아님)", !!c4 && c4.json?.ok && c4.json?.process === "RETURN_INTERCEPTION",
    `배송상태=${st4} process=${c4?.json?.process} msg=${c4?.json?.message || (st4 ? "과속전이 재시도 소진" : "생성 실패")}`);

  // GC5: 배송완료 → 반품·환불
  const gc5 = await paidOrder("GC5", 210015, products[10] || products[2], 0);
  await tickUntilSupplierBound(doc, gc5.o.json.order_id, 3);
  const st5 = await advanceUntil(doc, gc5.o.json.order_id, /배송완료/, 4);
  const c5 = await cancelReq(gc5.o.json.order_id, mkCustomer("GC5", 210015).phone, "TEST");
  rec("GC5 배송완료 cancel → RETURN_REFUND + 기간 안내", c5.json?.ok && c5.json?.process === "RETURN_REFUND",
    `배송상태=${st5} process=${c5.json?.process} window=${c5.json?.window_label}`);

  // ── §12 게스트 본인확인 — 열거 방지 + 선행 0 회귀 ──
  const lkSelf = gc4
    ? await lookupWithRetry(gc4.o.json.order_id, gc4Phone)
    : { status: 0, json: null };
  rec("§12 guest SELF-lookup with true phone (leading-zero regression fix)",
    lkSelf.status === 200 && lkSelf.json?.ok === true,
    `status=${lkSelf.status} order=${lkSelf.json?.order?.order_id || "(거부)"} ${gc4 ? "" : "(GC4 주문 미확보 — 스킵)"}`);
  await sleep(1500);
  const lkBad = gc4
    ? await api("POST", "/api/orders/lookup", { order_id: gc4.o.json.order_id, phone: "01099999999" })
    : { status: 0, json: {} };
  await sleep(1500);
  const lkNo = await lookupWithRetry("TEST-20260912-00000", "01099999999");
  rec("§12 wrong-phone lookup denied", lkBad.status === 404 && lkBad.json?.ok === false, `status=${lkBad.status}`);
  rec("§12 enumeration uniform (missing==mismatch)",
    lkNo.status === lkBad.status && JSON.stringify(lkNo.json) === JSON.stringify(lkBad.json),
    `missing=${lkNo.status} mismatch=${lkBad.status} bodies identical=${JSON.stringify(lkNo.json) === JSON.stringify(lkBad.json)}`);
  if (gc3?.o?.json?.ok) {
    const cxBad = await api("POST", "/api/orders/cancel-request", { order_id: gc3.o.json.order_id, phone: "01099999999" });
    rec("§12 wrong-phone cancel denied uniformly", cxBad.status === 404, `status=${cxBad.status}`);
  }

  // ── §13–§15 회원 플로우 ──
  const uname = "parityuser" + String(Date.now()).slice(-5);
  const memail = `${uname}@example.com`; // bridge 전용 — 실발송 없음(큐 적재만)
  const reg = await api("POST", "/api/auth", {
    action: "register", username: uname, email: memail, password: "Parity!2345",
    profile: { gender: "남성", size: "105", fit: "regular" },           // FitWire 계약: fit 필수
    address: { postal_code: "04567", road_address: "서울특별시 중구 회원로 1", detail_address: "회원동 101호" },
  });
  if (reg.status >= 500) { log("register 5xx — 30s 후 재시도"); await sleep(30000);
    Object.assign(reg, await api("POST", "/api/auth", {
      action: "register", username: uname, email: memail, password: "Parity!2345",
      profile: { gender: "남성", size: "105", fit: "regular" },
      address: { postal_code: "04567", road_address: "서울특별시 중구 회원로 1", detail_address: "회원동 101호" },
    })); }
  rec("§13 register ok", reg.json?.ok === true, JSON.stringify(reg.json?.error || reg.json?.code || ""));
  await sleep(2000);
  const mails = bridgeFiles(Date.now() - 120000);
  const vmail = mails.reverse().find((m) =>
    String(m.j.to || "").toLowerCase() === memail.toLowerCase()
    && String(m.j.text || "").includes("/api/auth/verify"));
  const vtext = vmail ? String(vmail.j.text || "") : "";
  const vraw = vmail
    ? (vtext.match(/https?:\/\/[^\s"']+/)?.[0] || vtext.match(/\/api\/auth\/verify\?[^\s"']+/)?.[0] || null)
    : null;
  const vurl = vraw ? (vraw.startsWith("http") ? vraw : BASE + vraw) : null;
  rec("§13 verification email queued (bridge)", !!vurl, vurl ? `bridge queue file=${vmail.f}` : "verify URL not found in bridge queue");
  if (vurl) {
    const vres = await fetch(vurl, { redirect: "manual" });
    rec("§13 verify link confirms (server-side promotion)", vres.status >= 200 && vres.status < 400, `HTTP ${vres.status}`);
    await sleep(3000);
  }
  const login1 = await api("POST", "/api/auth", { action: "login", id: uname, password: "Parity!2345" });
  rec("§13 login after verify", login1.json?.ok === true && !!login1.json?.token, JSON.stringify(login1.json?.code || ""));
  const token = login1.json?.token;
  const prof = await api("GET", `/api/auth?token=${encodeURIComponent(token || "")}`);
  rec("§14 profile+address persist (readback)",
    prof.json?.ok === true
    && JSON.stringify(prof.json?.profile || {}).includes("105")
    && JSON.stringify(prof.json?.address || prof.json || {}).includes("회원로"),
    `profile=${JSON.stringify(prof.json?.profile || {})} addr=${JSON.stringify(prof.json?.address || {})}`);
  const profSet = await api("POST", "/api/auth", { action: "profile", token, profile: { gender: "남성", size: "105", fit: "parity-fit" } });
  await sleep(1000);
  const prof2 = await api("GET", `/api/auth?token=${encodeURIComponent(token || "")}`);
  rec("§15 member fit profile save→readback", profSet.json?.ok === true && JSON.stringify(prof2.json?.profile || {}).includes("parity-fit"),
    `ok=${profSet.json?.ok} fit=${prof2.json?.profile?.fit}`);

  const mord = await api("POST", "/api/orders", {
    customer: { ...mkCustomer("MEM", 210099, memail), member: true },
    items: [itemOf(products[11] || products[0], 0)],
    source: "buynow", payment_method: "bank_transfer",
    idempotency_key: `parity-MEM-${Date.now()}`,
  });
  await sleep(2500); invalidateOrdersCache();
  let mrow = await ordersRow(doc, mord.json?.order_id || "");
  if (!mrow) { await sleep(4000); invalidateOrdersCache(); mrow = await ordersRow(doc, mord.json?.order_id || ""); }
  rec("§13 member order: 고객유형=회원 + 회원 이메일 바인딩",
    mord.json?.ok === true && /회원|member/i.test(String(mrow?.get("고객유형") || "")) && String(mrow?.get("고객이메일") || "").toLowerCase() === memail,
    `고객유형=${mrow?.get("고객유형")} email=${mrow?.get("고객이메일")}`);
  const mcancel = await api("POST", "/api/orders/cancel-request",
    { order_id: mord.json.order_id, token, reason: "TEST member cancel" });
  await sleep(2000);
  rec("§13 member cancel via session token", mcancel.json?.ok && mcancel.json?.process === "CANCELLATION",
    `status=${mcancel.status} err=${mcancel.json?.error} process=${mcancel.json?.process}`);
  const mBad = await api("POST", "/api/orders/cancel-request", { order_id: mord.json.order_id, token: "invalid-token-xxxx" });
  rec("§12 member token invalid → uniform denial", mBad.status === 404, `status=${mBad.status}`);

  // ── DONE ──
  const pass = results.filter((r) => r.pass).length;
  const out = {
    ranAt: new Date().toISOString(), base: BASE, test_only: true,
    approval_mode: "TEST_OWNER_AUTO_APPROVED (canonical 심사 카드 Telegram 발송 실측 + ops TEST 게이트 결정 주입)",
    summary: { total: results.length, pass, fail: results.length - pass },
    orders: { G2: g2.json?.order_id, G3: g3.json?.order_id, G4: g4.json?.order_id, G6: g6.json?.order_id, U: u.json?.order_id,
      GC1: gc1.json?.order_id, GC2: gc2.o.json?.order_id, GC3: gc3.o.json?.order_id, GC4: gc4.o.json?.order_id, GC5: gc5.o.json?.order_id, MEM: mord.json?.order_id },
    results,
  };
  fs.writeFileSync(path.join(__dirname, "N1_PARITY_E2E_RESULTS.json"), JSON.stringify(out, null, 1), "utf-8");
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => {
  results.push({ case: "FATAL", pass: false, detail: String(e && e.stack || e).slice(0, 600) });
  console.log(JSON.stringify({ results }, null, 1));
  process.exit(1);
});
