/**
 * N°1 PAYMENT APPROVAL — 무통장입금 오너 승인 (Owner Bank Transfer Flow, 2026-09-11)
 *
 * 단일 진실:
 *  - Orders.결제상태 (입금대기 → 결제완료 / 입금기한만료) — lib/orderState canonical 계약
 *  - Payment_Reviews 시트 — 심사 이력: payment_review_id ↔ order_id ↔ telegram_message_id (§7)
 *
 * 원칙:
 *  - §10 승인은 "사업자 계좌 실제 입금을 확인했다"는 오너 선언이다. 그 순간에만
 *    PAYMENT_PENDING → PAID 원자 전이가 일어난다 (withOrderLock + 상태 재검증).
 *  - §15 미승인은 PAID도 발주도 아니다 — 심사만 REJECTED로 기록, 주문은 입금대기 유지.
 *  - §16 기한 내 재심사(새 심사 행)는 언제든 가능 — 데이터 조작 없이 정상 경로로.
 *  - §17 기한 경과 + 미지급 → 입금기한만료 (PAYMENT_EXPIRED). 자동 PAID 없음.
 *  - §18 멱등: 이미 PAID면 두 번째 승인은 재전이 없이 멱등 응답. 이메일 #2는
 *    독립 마커(§19)로 정확히 1회. 발주는 워처가 공급사주문번호 유무로 1회만 시작.
 *  - §22 ManualBankTransferVerifier(이 모듈)는 PAYMENT_CONFIRMED 이벤트를 발행하는
 *    하나의 확인 어댑터다 — 미래 PG 웹훅이 같은 이벤트를 내면 하류는 그대로 재사용된다.
 */
import type { GoogleSpreadsheet } from "google-spreadsheet";
import { getOrdersSheet } from "@/lib/sheets";
import { toCanonicalStatus, displayLabel } from "@/lib/orderState";
import { withOrderLock } from "@/lib/orderLock";
import { emitHermesEvent } from "@/lib/hermesEvents";
import { dispatchOrderEmail } from "@/lib/transactionalEmail";
import { formatDueLabel } from "@/lib/businessRules";
import { sendPaymentApprovalCard } from "@/lib/telegramOps";
import type { OrderRecord } from "@/lib/sheets";

export const PAYMENT_REVIEWS_SHEET = "Payment_Reviews";
export const PAYMENT_REVIEW_HEADERS = [
  "payment_review_id",
  "order_id",
  "telegram_message_id",
  "status", // PENDING_REVIEW | APPROVED | REJECTED | EXPIRED
  "created_at",
  "decided_at",
  "decided_by", // OWNER_TELEGRAM
  "chat_id",
  "note",
] as const;

export type PaymentReviewStatus = "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "EXPIRED";

type SheetRow = { get: (k: string) => unknown; set: (k: string, v: string) => void; save: () => Promise<void> };

export async function ensurePaymentReviewsSheet(doc: GoogleSpreadsheet): Promise<void> {
  let sheet = doc.sheetsByTitle[PAYMENT_REVIEWS_SHEET];
  if (!sheet) {
    sheet = await doc.addSheet({ title: PAYMENT_REVIEWS_SHEET, headerValues: [...PAYMENT_REVIEW_HEADERS] });
  }
}

async function getReviewsSheet(doc: GoogleSpreadsheet) {
  await ensurePaymentReviewsSheet(doc);
  const sheet = doc.sheetsByTitle[PAYMENT_REVIEWS_SHEET];
  await sheet.loadHeaderRow();
  return sheet;
}

function rowToOrderRecord(row: SheetRow, headers: string[]): OrderRecord {
  const raw: Record<string, string> = {};
  for (const h of headers) raw[h] = String(row.get(h) ?? "");
  return {
    orderId: raw["주문번호"] || "",
    orderTime: raw["주문일시"] || "",
    paymentMethod: raw["결제수단"] || "",
    paymentStatus: raw["결제상태"] || "",
    depositor: raw["입금자명"] || "",
    customerName: raw["고객명"] || "",
    customerPhone: raw["연락처"] || "",
    customerAddress: raw["배송지"] || "",
    customerId: raw["고객ID"] || "",
    itemsJson: raw["주문항목"] || "[]",
    total: Number(String(raw["총결제금액"] || "0").replace(/[^\d]/g, "")) || 0,
    shipType: raw["배송유형"] || "",
    shipStatus: raw["배송상태"] || "",
    carrier: raw["택배사"] || "",
    trackingNo: raw["송장번호"] || "",
    csMemo: raw["CS메모"] || "",
    raw,
  };
}

async function findOrderRow(doc: GoogleSpreadsheet, orderId: string) {
  const sheet = await getOrdersSheet(doc);
  if (!sheet) return null;
  await sheet.loadHeaderRow();
  const rows = (await sheet.getRows()) as unknown as SheetRow[];
  const row = rows.find((r) => String(r.get("주문번호") || "") === orderId);
  return row ? { row, headers: sheet.headerValues, rows } : null;
}

/* ── §5 승인 카드 문안 — 검증에 필요한 최소 정보만 (§6: 주소·전화·내부 데이터 없음) ── */
export function buildPaymentCardText(input: {
  orderId: string;
  itemsDesc: string; // "상품명 (색상 / 사이즈) ×수량"
  subtotal: number;
  shippingFee: number;
  total: number;
  customerName: string;
  depositor: string;
  dueLabel: string;
}): string {
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  return [
    "[N°1 무통장입금 주문 접수]",
    "",
    `주문번호: ${input.orderId}`,
    `상품: ${input.itemsDesc}`,
    `수량: 1건 (주문 항목 상세는 위 상품 참조)`,
    `상품금액: ${won(input.subtotal)}`,
    `배송비: ${input.shippingFee ? won(input.shippingFee) : "무료"}`,
    `입금 예정액: ${won(input.total)}`,
    `고객: ${input.customerName}`,
    `입금자명: ${input.depositor || input.customerName}`,
    "결제수단: 무통장입금",
    "입금 상태: PENDING",
    `입금기한: ${input.dueLabel}`,
    "",
    "실제 사업자계좌 입금 확인 후 아래에서 처리해 주세요.",
  ].join("\n");
}

function ackApproved(input: { orderId: string; confirmedLabel: string; emailSent: boolean }): string {
  return [
    "[N°1 입금 확인 완료]",
    "",
    `주문번호: ${input.orderId}`,
    "결제상태: PAID (결제완료)",
    `확인: ${input.confirmedLabel}`,
    `결제완료 메일: ${input.emailSent ? "전송 완료" : "전송 중 (실패 시 자동 재시도)"}`,
    "HERMES 발주: 진행 시작",
  ].join("\n");
}

function ackRejected(orderId: string, dueLabel: string): string {
  return [
    "[N°1 입금 미확인]",
    "",
    `주문번호: ${orderId}`,
    "결제상태: 입금 미확인 (PAID 아님)",
    "발주: 시작하지 않음",
    "",
    `기한(${dueLabel}) 내에 입금이 확인되면 [입금 완료 및 확인 요청] 또는 재심사로 다시 승인할 수 있어요.`,
  ].join("\n");
}

/* ── 심사 생성 (주문 생성 시점 · 고객 확인 요청 재개 시점 §16) ── */
export async function createPaymentReviewForOrder(
  openDoc: () => Promise<GoogleSpreadsheet>,
  orderId: string,
): Promise<{ ok: boolean; reviewId?: string; duplicate?: boolean; reason?: string }> {
  const doc = await openDoc();
  const found = await findOrderRow(doc, orderId);
  if (!found) return { ok: false, reason: "주문을 찾을 수 없습니다" };
  const { row, headers, rows } = found;
  const record = rowToOrderRecord(row, headers);
  const canonical = toCanonicalStatus({ paymentStatus: record.paymentStatus, shipStatus: record.shipStatus });

  if (record.paymentMethod !== "bank_transfer") return { ok: false, reason: "무통장입금 주문이 아닙니다" };
  if (canonical === "PAID" || canonical === "PREPARING" || canonical === "SHIPPED" || canonical === "DELIVERED") {
    return { ok: true, duplicate: true, reason: "이미 결제가 완료된 주문입니다" };
  }
  if (canonical === "PAYMENT_EXPIRED") return { ok: false, reason: "입금기한이 만료된 주문입니다" };
  if (canonical !== "PAYMENT_PENDING") return { ok: false, reason: `현재 상태(${displayLabel(canonical)})에서는 심사를 만들 수 없습니다` };

  const reviewsSheet = await getReviewsSheet(doc);
  const reviewRows = (await reviewsSheet.getRows()) as unknown as SheetRow[];
  const open = reviewRows.find(
    (r) => String(r.get("order_id") || "") === orderId && String(r.get("status") || "") === "PENDING_REVIEW",
  );
  if (open) return { ok: true, duplicate: true, reviewId: String(open.get("payment_review_id") || "") };

  // §16 재심사 — 같은 주문의 기존 심사 수 + 1로 결정론 시퀀스
  const seq = reviewRows.filter((r) => String(r.get("order_id") || "") === orderId).length + 1;
  const reviewId = `PAY-${orderId}-${seq}`;

  const subtotal = Number(String(record.raw?.["상품금액"] || "0").replace(/[^\d]/g, "")) || record.total;
  const shippingFee = Number(String(record.raw?.["배송비"] || "0").replace(/[^\d]/g, "")) || 0;
  const dueLabel = formatDueLabel(String(record.raw?.["입금기한"] || "")) || "-";
  let itemsDesc = record.orderId;
  try {
    const items = JSON.parse(record.itemsJson || "[]") as Array<{ name?: string; sku?: string; color?: string; size?: string; qty?: number }>;
    if (Array.isArray(items) && items.length) {
      itemsDesc = items
        .map((i) => `${i.name || i.sku}${i.color ? ` (${i.color}${i.size ? ` / ${i.size}` : ""})` : ""}${i.qty && i.qty > 1 ? ` ×${i.qty}` : ""}`)
        .join(", ");
    }
  } catch { /* 주문항목 파싱 실패 — 주문번호로 대체 (창작 없음) */ }

  const card = buildPaymentCardText({
    orderId,
    itemsDesc,
    subtotal,
    shippingFee,
    total: record.total || subtotal + shippingFee,
    customerName: record.customerName,
    depositor: record.depositor,
    dueLabel,
  });
  const sent = await sendPaymentApprovalCard(card, reviewId);

  const chatId = String(process.env.N1_PAYMENT_CHAT_ID || "");
  await reviewsSheet.addRow({
    payment_review_id: reviewId,
    order_id: orderId,
    telegram_message_id: sent.messageId !== undefined ? String(sent.messageId) : "",
    status: "PENDING_REVIEW",
    created_at: new Date().toISOString(),
    decided_at: "",
    decided_by: "",
    chat_id: chatId,
    note: sent.ok ? "" : "CARD_SEND_FAILED",
  });
  // §7 바인딩을 주문 행에도 기록 — 심사ID·승인카드메시지ID
  row.set("심사ID", reviewId);
  if (sent.messageId !== undefined) row.set("승인카드메시지ID", String(sent.messageId));
  await row.save();
  void rows; // rows 참조는 가독성용 — findOrderRow 계약상 반환
  return { ok: sent.ok, reviewId, reason: sent.ok ? undefined : "Telegram 카드 발송 실패(봇/채팅 구성 확인 필요) — 심사 행은 기록됨" };
}

/** §9 — 답장 매핑: 정확히 이 승인 카드 message_id에 대응하는 열린 심사만 */
export async function resolveReviewByTelegramMessage(
  openDoc: () => Promise<GoogleSpreadsheet>,
  messageId: number,
): Promise<string | null> {
  const doc = await openDoc();
  const sheet = await getReviewsSheet(doc);
  const rows = (await sheet.getRows()) as unknown as SheetRow[];
  const hit = rows.find(
    (r) => String(r.get("telegram_message_id") || "") === String(messageId) && String(r.get("status") || "") === "PENDING_REVIEW",
  );
  return hit ? String(hit.get("payment_review_id") || "") : null;
}

/* ── §10 오너 결정 — 원자·멱등 전이 ── */
export async function handlePaymentDecision(
  openDoc: () => Promise<GoogleSpreadsheet>,
  reviewId: string,
  decision: "approve" | "reject",
  _ctx: { via: "callback" | "reply" | "ops"; replyFromMessageId?: number } = { via: "callback" },
): Promise<string> {
  return withOrderLock(async () => {
    const doc = await openDoc();
    const reviewsSheet = await getReviewsSheet(doc);
    const reviewRows = (await reviewsSheet.getRows()) as unknown as SheetRow[];
    const review = reviewRows.find((r) => String(r.get("payment_review_id") || "") === reviewId);
    if (!review) return `처리 불가 — 알 수 없는 심사 요청입니다 (${reviewId})`;
    const orderId = String(review.get("order_id") || "");
    const status = String(review.get("status") || "");

    const found = orderId ? await findOrderRow(doc, orderId) : null;
    if (!found) return `처리 불가 — 심사가 가리키는 주문(${orderId})을 찾을 수 없습니다`;
    const { row, headers } = found;
    const record = rowToOrderRecord(row, headers);
    const canonical = toCanonicalStatus({ paymentStatus: record.paymentStatus, shipStatus: record.shipStatus });
    const dueLabel = formatDueLabel(String(record.raw?.["입금기한"] || "")) || "-";

    // §18 멱등 — 이미 PAID면 재전이 없이 동일 성공 응답 (이메일/발주도 재실행 없음)
    if (decision === "approve" && (canonical === "PAID" || canonical === "PREPARING" || canonical === "SHIPPED" || canonical === "DELIVERED")) {
      return ackApproved({
        orderId,
        confirmedLabel: formatDueLabel(String(record.raw?.["결제확정시각"] || "")) || new Date().toISOString(),
        emailSent: true, // 마커가 이미 성공을 기록했으므로 재발송 없음
      });
    }
    if (canonical === "PAYMENT_EXPIRED") {
      return `처리 불가 — 입금기한이 만료된 주문입니다 (${orderId}). 구제가 필요하면 입금기한을 재설정한 뒤 재심사해 주세요 (§17).`;
    }
    if (canonical !== "PAYMENT_PENDING") {
      return `처리 불가 — 현재 주문 상태(${displayLabel(canonical)})에서는 승인할 수 없습니다`;
    }
    // 기한 경과 확인 (스위퍼 전 접수 분기)
    const dueAt = new Date(String(record.raw?.["입금기한"] || ""));
    if (!Number.isNaN(dueAt.getTime()) && Date.now() > dueAt.getTime()) {
      await expireOverdueBankTransfers(openDoc, doc);
      return `처리 불가 — 입금기한(${dueLabel})이 경과했습니다. 주문을 입금기한 만료로 전환했습니다.`;
    }
    // 종결된 심사 행 재사용 금지 — §16 재심사는 새 심사 행으로만
    if (status === "APPROVED") return `처리 불가 — 이미 승인된 심사입니다 (주문 상태 확인: ${displayLabel(canonical)})`;
    if (status === "REJECTED") {
      return decision === "approve"
        ? `처리 불가 — 미승인 종결된 심사입니다. 재심사가 필요하면 고객 [입금 완료 및 확인 요청] 또는 신규 심사 경로를 사용해 주세요 (${orderId}).`
        : ackRejected(orderId, dueLabel);
    }
    if (status === "EXPIRED") return `처리 불가 — 만료된 심사입니다 (${orderId}).`;

    const now = new Date().toISOString();

    if (decision === "reject") {
      // §15 — PAID 아님·발주 없음·주문 취소 없음. 심사만 REJECTED.
      review.set("status", "REJECTED");
      review.set("decided_at", now);
      review.set("decided_by", "OWNER_TELEGRAM");
      await review.save();
      await emitHermesEvent(openDoc, {
        eventType: "PAYMENT_REVIEW_REJECTED",
        orderId,
        payload: { review_id: reviewId, by: "OWNER_TELEGRAM", via: _ctx.via },
      });
      return ackRejected(orderId, dueLabel);
    }

    // ── 승인: PAYMENT_PENDING → PAID 원자 전이 (§10) ──
    row.set("결제상태", "결제완료"); // canonical PAID — lib/orderState 계약 표기
    row.set("결제확정시각", now); // paid_at
    row.set("결제확정주체", "OWNER_TELEGRAM"); // payment_confirmed_by
    row.set("심사ID", reviewId);
    const msgId = String(review.get("telegram_message_id") || "");
    if (msgId) row.set("승인카드메시지ID", msgId);
    await row.save();

    review.set("status", "APPROVED");
    review.set("decided_at", now);
    review.set("decided_by", "OWNER_TELEGRAM");
    await review.save();

    // §14/§22 — 어댑터 공통 이벤트: 이후 HERMES 발주·워처는 이 이벤트 하류에서만 움직인다
    await emitHermesEvent(openDoc, {
      eventType: "PAYMENT_CONFIRMED",
      orderId,
      provider: "manual_bank_transfer",
      amount: record.total,
      payload: { review_id: reviewId, by: "OWNER_TELEGRAM", via: _ctx.via, telegram_message_id: msgId },
    });

    // §12 — 이메일 #2 (독립 마커 §19, 실패가 PAID를 바꾸지 않음 §24)
    let emailSent = false;
    try {
      const res = await dispatchOrderEmail(doc, rowToOrderRecord(row, headers), "payment_confirmed");
      emailSent = Boolean(res.sent);
    } catch { /* 이메일 실패 — PAID 진실 불변, 마커 FAILED → 재시도 스윕 */ }

    return ackApproved({ orderId, confirmedLabel: formatDueLabel(now), emailSent });
  });
}

/* ── §17 기한 만료 스윕 ── */
export async function expireOverdueBankTransfers(
  openDoc: () => Promise<GoogleSpreadsheet>,
  preloadedDoc?: GoogleSpreadsheet,
): Promise<{ expired: number; reviewsExpired: number }> {
  const doc = preloadedDoc ?? (await openDoc());
  const sheet = await getOrdersSheet(doc);
  if (!sheet) return { expired: 0, reviewsExpired: 0 };
  await sheet.loadHeaderRow();
  const rows = (await sheet.getRows()) as unknown as SheetRow[];
  const now = Date.now();
  let expired = 0;
  const expiredOrderIds: string[] = [];
  for (const r of rows) {
    const pay = String(r.get("결제상태") || "");
    if (pay !== "입금대기" && pay !== "입금확인중") continue;
    if (String(r.get("결제확정시각") || "").trim()) continue; // 이미 지급 확정 — 만료 대상 아님
    const due = new Date(String(r.get("입금기한") || ""));
    if (Number.isNaN(due.getTime()) || now <= due.getTime()) continue;
    r.set("결제상태", "입금기한만료");
    await r.save();
    expired += 1;
    expiredOrderIds.push(String(r.get("주문번호") || ""));
    await emitHermesEvent(openDoc, {
      eventType: "BANK_TRANSFER_EXPIRED",
      orderId: String(r.get("주문번호") || ""),
      payload: { due_at: String(r.get("입금기한") || "") },
    }).catch(() => {});
  }
  // 열린 심사 만료 처리
  let reviewsExpired = 0;
  if (expiredOrderIds.length) {
    const reviewsSheet = await getReviewsSheet(doc);
    const reviewRows = (await reviewsSheet.getRows()) as unknown as SheetRow[];
    for (const rv of reviewRows) {
      if (String(rv.get("status") || "") !== "PENDING_REVIEW") continue;
      if (!expiredOrderIds.includes(String(rv.get("order_id") || ""))) continue;
      rv.set("status", "EXPIRED");
      rv.set("decided_at", new Date().toISOString());
      rv.set("decided_by", "SYSTEM_DEADLINE");
      await rv.save();
      reviewsExpired += 1;
    }
  }
  return { expired, reviewsExpired };
}
