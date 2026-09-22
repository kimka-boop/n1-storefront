#!/usr/bin/env node
/**
 * N°1 POLICY UX GATE — §10-C (HERMES release 전 확인)
 *
 * node mission-20260909/policy_ux_check.cjs
 *
 * 정책이 실제 고객 UI에 연결되어 있는지 소스·와이어링 수준에서 결정론 검사한다.
 * 하나라도 누락되면 POLICY_UX_INCOMPLETE 로 exit 1.
 * 문서(또는 마스터 등록)만 존재하고 UI에 연결되지 않으면 DOCUMENT_ONLY_POLICY_FAILURE.
 * secret 값은 다루지 않는다 — 파일 내 문자열 계약 검사만.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => {
  try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { return ""; }
};
const has = (src, needle) => src.includes(needle);

const checks = [];
const check = (id, pass, detail, docOnly = false) => {
  checks.push({ id, pass: !!pass, detail, docOnly });
  console.log(`${pass ? "PASS" : "FAIL"} | ${id}${docOnly && !pass ? " [DOCUMENT_ONLY_POLICY_FAILURE]" : ""} | ${detail}`);
};

const footer = read("components/SiteFooter.tsx");
const checkout = read("components/CheckoutFlow.tsx");
const pdp = read("app/product/[id]/page.tsx");
const policyMaster = read("lib/policies/policyMaster.ts");
const ordersRoute = read("app/api/orders/route.ts");
const lookup = read("app/api/orders/lookup/route.ts");
const orderReturns = read("components/OrderReturns.tsx");
const returnRequest = fs.existsSync(path.join(ROOT, "app/api/orders/return-request/route.ts"));
const returnPage = read("app/policies/return/page.tsx");

// 1. Footer 정책 링크 5종
check("FOOTER_LINKS",
  has(footer, 'href="/terms"') && has(footer, 'href="/privacy"') &&
  has(footer, 'href="/policies/shipping"') && has(footer, 'href="/policies/return"') &&
  has(footer, 'href="/terms#seller"'),
  "Footer에 이용약관·개인정보처리방침·배송정책·교환반품환불·사업자정보 링크 5종");

// 2. 실제 사업자정보 (businessIdentity 단일 소스 — 가짜 값 금지, 미구성은 기입 예정)
check("BUSINESS_INFO",
  has(footer, "businessIdentity") && has(footer, "businessRegistrationNumber") &&
  has(footer, "mailOrderSalesRegistrationNumber") && has(footer, "customerServicePhone"),
  "Footer 사업자정보는 businessIdentity 단일 소스에서 렌더");

// 3. Checkout 정책 노출 (요약 블록 + 확인 checkbox + 개인정보 고지)
check("CHECKOUT_POLICY_EXPOSURE",
  has(checkout, "PolicySummaryBlocks") && has(checkout, "policyReviewed") &&
  has(checkout, "개인정보처리방침"),
  "Checkout: 정책 요약 블록 + 배송·반품정책 확인 checkbox + 개인정보 고지");

// 4. AI 이미지 고지 (PDP 요약 + Checkout 조건부 checkbox + POLICY_MASTER 문서)
check("AI_IMAGE_DISCLOSURE",
  has(policyMaster, "AI_IMAGE_DISCLOSURE") && has(pdp, "showAiImage") &&
  has(checkout, "aiImageReviewed") && has(checkout, "AI 연출 이미지"),
  "PDP 요약 + Checkout 조건부 확인 + POLICY_MASTER 문서");

// 5. 반품/환불 경로 (API + UI)
check("RETURN_REFUND_PATH",
  returnRequest && has(orderReturns, "반품·교환 요청") && has(returnPage, "POLICY_MASTER.RETURN_REFUND"),
  "return-request API + 주문 화면 요청 CTA + RETURN_REFUND 정책 페이지");

// 6. 정책 version 저장 (주문 생성 시 스냅샷)
check("POLICY_VERSION_SAVED",
  has(ordersRoute, "POLICY_REGISTRY_VERSION") && has(ordersRoute, "정책버전"),
  "주문 생성 시 Orders.정책버전 기록");

// 7. Order snapshot 저장 (§11 핵심 필드)
check("ORDER_SNAPSHOT_SAVED",
  has(ordersRoute, "material:") && has(ordersRoute, "measurements:") &&
  has(ordersRoute, "image_asset_hash") && has(ordersRoute, "ai_image_disclosure_version"),
  "주문항목 불변 스냅샷(소재·실측·이미지 해시·고지 버전 등)");

// 8. Order Detail 노출 (현금영수증 문구 + 정책 링크 + 취소 힌트)
check("ORDER_DETAIL_EXPOSURE",
  has(orderReturns, "cashReceiptView") && has(orderReturns, "POLICY_REGISTRY_VERSION") &&
  has(orderReturns, "cancelHintFor") && has(lookup, "cash_receipt"),
  "주문 상세: 현금영수증 고객 문구·정책 링크·버전·취소 힌트");

// 9. DOCUMENT_ONLY 검사 — POLICY_MASTER의 5 문서가 각각 최소 1개 UI 표면에서 참조되는가
const uiSurfaces = footer + checkout + pdp + orderReturns + returnPage +
  read("app/terms/page.tsx") + read("app/privacy/page.tsx") + read("app/policies/shipping/page.tsx") +
  read("components/PolicyQuickView.tsx"); // modal 렌더 표면 — AI_IMAGE_DISCLOSURE 등의 고객 노출 경로
const docRefs = {
  TERMS: has(uiSurfaces, "POLICY_MASTER.TERMS") || has(uiSurfaces, 'href="/terms"'),
  PRIVACY: has(uiSurfaces, "POLICY_MASTER.PRIVACY") || has(uiSurfaces, 'href="/privacy"'),
  SHIPPING: has(uiSurfaces, "POLICY_MASTER.SHIPPING") || has(uiSurfaces, 'href="/policies/shipping"'),
  RETURN_REFUND: has(uiSurfaces, "POLICY_MASTER.RETURN_REFUND") || has(uiSurfaces, 'href="/policies/return"'),
  AI_IMAGE_DISCLOSURE: has(uiSurfaces, "AI_IMAGE_DISCLOSURE"),
};
const docOnly = Object.entries(docRefs).filter(([, v]) => !v).map(([k]) => k);
check("POLICY_MASTER_WIRED", docOnly.length === 0,
  docOnly.length ? `UI 미연결 문서: ${docOnly.join(", ")}` : "5 문서 전부 UI 표면에서 참조됨", true);

const failed = checks.filter((c) => !c.pass);
const docOnlyFailed = failed.filter((c) => c.docOnly);
console.log("\n=== POLICY UX GATE ===");
if (failed.length === 0) {
  console.log("VERDICT: PASS — 정책이 실제 고객 UI에 연결되어 있다");
  process.exit(0);
}
console.log(`VERDICT: FAIL — POLICY_UX_INCOMPLETE (${failed.length}건)`);
if (docOnlyFailed.length) console.log(`추가 분류: DOCUMENT_ONLY_POLICY_FAILURE (${docOnlyFailed.length}건)`);
process.exit(1);
