/**
 * N°1 TRANSACTIONAL EMAILS — 주문 라이프사이클 이벤트 이메일 (미션 §54·§62·§24)
 *
 * - 이벤트 트리거: 주문 접수 / 배송 시작 / 취소 완료 / 환불 완료 (인증 메일은 기존 경로)
 * - 멱등: 시트 마커 컬럼(발송시각·상태)으로 1회만 발송 — 재시도·재폴링이 재발송하지 않는다.
 * - 전송 경계: 실제 제공자 미연결 → bridge 큐(delivery:"bridge") 또는 정직 실패.
 *   이메일 실패는 배송/주문 진실을 바꾸지 않는다 (미션 §24).
 * - 수신자: 회원=주문 스냅샷 이메일, 게스트=체크아웃 이메일 (고객이메일 컬럼 공용).
 */
import { queueBridgeTransactional, type EmailSendResult } from "@/lib/emailProvider";
import { getOrdersSheet, type OrderRecord } from "@/lib/sheets";
import { PDP_SHIPPING_COPY, bankTransferConfig, formatDueLabel } from "@/lib/businessRules";
import type { GoogleSpreadsheet } from "google-spreadsheet";

export type OrderEmailKind =
  | "order_confirmation" // §12 이메일 #1 — [N°1 주문접수]
  | "payment_confirmed"  // §12 이메일 #2 — [N°1 결제완료] (§19 독립 마커)
  | "shipment_started"
  | "cancellation"
  | "refund_completed";

const MARKER_COLUMNS: Record<OrderEmailKind, [string, string]> = {
  order_confirmation: ["주문확인이메일발송시각", "주문확인이메일상태"],
  // §19 — 서로 다른 라이프사이클 이메일은 마커가 절대 서로를 억제하지 않는다
  payment_confirmed: ["결제확인이메일발송시각", "결제확인이메일상태"],
  shipment_started: ["배송이메일발송시각", "배송이메일상태"],
  cancellation: ["취소이메일발송시각", "취소이메일상태"],
  refund_completed: ["환불이메일발송시각", "환불이메일상태"],
};

interface OrderEmailData {
  orderId: string;
  to: string;
  itemsDesc: string;
  subtotal: number;
  shippingFee: number;
  total: number;
  paymentMethod: string;
  recipient: string;
  orderedAt?: string;   // §2 주문일시
  dueLabel?: string;    // §2 입금기한 (무통장)
  deposit?: { bank: string; account: string; holder: string }; // §2 입금계좌
  confirmedAt?: string; // §13 결제확인일시 (이메일 #2)
  carrier?: string;
  trackingNo?: string;
  shippedAt?: string;
  refundAmount?: number;
}

function fmtWon(n: number): string {
  return `${n.toLocaleString("ko-KR")}원`;
}

export function renderOrderEmail(kind: OrderEmailKind, d: OrderEmailData): { subject: string; text: string } {
  const head = `안녕하세요, ${d.recipient || "고객"}님.\n주문번호 ${d.orderId}의 소식을 전해드립니다.`;
  const lines = d.itemsDesc;
  const money = `상품금액 ${fmtWon(d.subtotal)} / 배송비 ${d.shippingFee ? fmtWon(d.shippingFee) : "무료"} / 합계 ${fmtWon(d.total)}`;
  switch (kind) {
    case "order_confirmation":
      // §2 — 첫 고객 메일. 수신함 첫 표기가 "N°1 주문접수"임이 분명해야 한다.
      // 오너 확인 전 '결제 완료' 문구 절대 금지.
      return {
        subject: `[N°1 주문접수] 주문이 정상적으로 접수되었습니다 · ${d.orderId}`,
        text: [
          `안녕하세요, ${d.recipient || "고객"}님.`,
          `주문이 정상적으로 접수되었습니다. (주문번호 ${d.orderId})`,
          "",
          `· 주문일시: ${d.orderedAt ? d.orderedAt.slice(0, 16).replace("T", " ") : "-"}`,
          "",
          "· 주문 상품",
          lines,
          "",
          `· 상품금액: ${fmtWon(d.subtotal)}`,
          `· 배송비: ${d.shippingFee ? fmtWon(d.shippingFee) : "무료"}`,
          `· 총 입금금액: ${fmtWon(d.total)}`,
          `· 결제수단: ${d.paymentMethod}`,
          `· 현재 상태: ${d.paymentMethod === "무통장입금" ? "입금 대기" : "결제 대기"}`,
          ...(d.deposit && d.paymentMethod === "무통장입금"
            ? [
                "",
                "· 입금계좌",
                `  은행: ${d.deposit.bank}`,
                `  계좌번호: ${d.deposit.account}`,
                `  예금주: ${d.deposit.holder}`,
                ...(d.dueLabel ? [`  입금기한: ${d.dueLabel}까지`] : []),
              ]
            : []),
          "",
          "입금 확인 후 결제가 완료되며 배송 준비가 시작됩니다.",
          "",
          PDP_SHIPPING_COPY[0],
          "",
          "— N°1",
        ].join("\n"),
      };
    case "payment_confirmed":
      // §12·§13 — 두 번째 고객 메일. 수신함 첫 표기 "N°1 결제완료"로 #1과 명확히 구분.
      return {
        subject: `[N°1 결제완료] 결제가 확인되었습니다 · ${d.orderId}`,
        text: [
          `안녕하세요, ${d.recipient || "고객"}님.`,
          "결제가 확인되었습니다.",
          "",
          `· 주문번호: ${d.orderId}`,
          `· 결제확인일시: ${d.confirmedAt ? d.confirmedAt.slice(0, 16).replace("T", " ") : "-"}`,
          "",
          "· 주문 상품",
          lines,
          "",
          `· 총 결제금액: ${fmtWon(d.total)}`,
          `· 결제수단: ${d.paymentMethod}`,
          "· 결제상태: 완료",
          "",
          "입금이 확인되어 결제가 완료되었습니다.",
          "이제 상품 배송 준비를 시작합니다.",
          "배송이 시작되면 운송장 정보와 함께 다시 안내드리겠습니다.",
          "",
          "— N°1",
        ].join("\n"),
      };
    case "shipment_started":
      return {
        subject: `[N°1] 주문하신 상품의 배송이 시작되었습니다`,
        text: [
          head,
          "",
          "· 배송 상품",
          lines,
          "",
          `· 택배사: ${d.carrier || "-"}`,
          `· 운송장 번호: ${d.trackingNo || "-"}`,
          `· 배송 시작일: ${(d.shippedAt || "").slice(0, 10) || "-"}`,
          "",
          "— N°1",
        ].join("\n"),
      };
    case "cancellation":
      return {
        subject: `[N°1] 주문이 취소되었습니다 (${d.orderId})`,
        text: [head, "", "· 취소 상품", lines, "", `· 취소 금액: ${fmtWon(d.total)}`, "", "— N°1"].join("\n"),
      };
    case "refund_completed":
      return {
        subject: `[N°1] 환불이 완료되었습니다 (${d.orderId})`,
        text: [
          head,
          "",
          "· 환불 상품",
          lines,
          "",
          `· 환불 금액: ${fmtWon(d.refundAmount ?? d.total)}`,
          "",
          "— N°1",
        ].join("\n"),
      };
  }
}

function itemsDescription(order: OrderRecord): string {
  try {
    const items = JSON.parse(order.itemsJson || "[]") as Array<{ name?: string; sku?: string; color?: string; size?: string; qty?: number }>;
    return items
      .map((i) => `- ${i.name || i.sku}${i.color ? ` (${i.color}${i.size ? ` / ${i.size}` : ""})` : ""} x${i.qty ?? 1}`)
      .join("\n");
  } catch {
    return `- ${order.orderId}`;
  }
}

export interface OrderEmailDispatchResult {
  sent: boolean;
  /** "bridge"=큐 적재 / "sent"=실전송(provider 연결 시) / "skipped"=이미 발송(멱등) / "no_email" / "failed" */
  status: string;
  ref?: string;
  error?: string;
}

/**
 * 멱등 발송 — 마커 컬럼에 기록이 있으면 재발송하지 않는다 (§54: retry 중복 금지).
 * 주문 행을 직접 갱신한다 (이메일 실패가 주문 상태를 바꾸지 않는다 — 상태 변경과 분리).
 */
const emailDispatchInFlight = new Set<string>();

export async function dispatchOrderEmail(
  doc: GoogleSpreadsheet,
  order: OrderRecord,
  kind: OrderEmailKind,
  extra: Partial<Pick<OrderEmailData, "carrier" | "trackingNo" | "shippedAt" | "refundAmount">> = {},
): Promise<OrderEmailDispatchResult> {
  // 동시 발송 경합 차단 — 마커 검사와 기록 사이의 창에서 이중 발송된다 (실측 결함)
  const lockKey = order.orderId + ":" + kind;
  if (emailDispatchInFlight.has(lockKey)) return { sent: false, status: "skipped" };
  emailDispatchInFlight.add(lockKey);
  try {
    return await dispatchOrderEmailInner(doc, order, kind, extra);
  } finally {
    emailDispatchInFlight.delete(lockKey);
  }
}

async function dispatchOrderEmailInner(
  doc: GoogleSpreadsheet,
  order: OrderRecord,
  kind: OrderEmailKind,
  extra: Partial<Pick<OrderEmailData, "carrier" | "trackingNo" | "shippedAt" | "refundAmount">> = {},
): Promise<OrderEmailDispatchResult> {
  const to = String(order.raw?.["고객이메일"] || "").trim();
  if (!to) return { sent: false, status: "no_email", error: "주문에 수신 이메일이 없습니다" };

  const sheet = await getOrdersSheet(doc);
  if (!sheet) return { sent: false, status: "failed", error: "Orders 시트를 찾을 수 없습니다" };

  // 멱등 확인 — 행 단위 마커
  const rows = await sheet.getRows();
  const row = rows.find((r) => String(r.get("주문번호") || "") === order.orderId);
  if (!row) return { sent: false, status: "failed", error: "주문 행을 찾을 수 없습니다" };
  const [tsCol, statusCol] = MARKER_COLUMNS[kind];
  if (String(row.get(tsCol) || "").trim()) {
    return { sent: false, status: "skipped" };
  }

  const itemsDesc = itemsDescription(order);
  const subtotal = Number(String(order.raw?.["상품금액"] || "0").replace(/[^\d]/g, "")) || 0;
  const shippingFee = Number(String(order.raw?.["배송비"] || "0").replace(/[^\d]/g, "")) || 0;
  const total = order.total || subtotal + shippingFee;
  const data: OrderEmailData = {
    orderId: order.orderId,
    to,
    itemsDesc,
    subtotal,
    shippingFee,
    total,
    paymentMethod: order.paymentMethod === "bank_transfer" ? "무통장입금" : order.paymentMethod,
    recipient: order.customerName,
    orderedAt: String(order.raw?.["주문일시"] || "") || undefined,
    dueLabel: formatDueLabel(String(order.raw?.["입금기한"] || "")) || undefined,
    deposit: bankTransferConfig(),
    confirmedAt: String(order.raw?.["결제확정시각"] || "") || undefined,
    carrier: extra.carrier,
    trackingNo: extra.trackingNo,
    shippedAt: extra.shippedAt,
    refundAmount: extra.refundAmount,
  };
  const { subject, text } = renderOrderEmail(kind, data);

  const resolved = resolveSend();
  let result: EmailSendResult;
  if (resolved.mode === "bridge") {
    result = queueBridgeTransactional({ to, subject, text, kind, refId: order.orderId });
  } else {
    result = { ok: false, provider: "no_email_provider", code: "EMAIL_PROVIDER_NOT_CONFIGURED", message: "이메일 발송 준비 중입니다." };
  }

  const now = new Date().toISOString();
  row.set(tsCol, now);
  row.set(
    statusCol,
    result.ok ? (result.delivery === "bridge" ? "BRIDGE_QUEUED" : "SENT") : `FAILED:${result.code || "ERROR"}`,
  );
  try {
    await row.save();
  } catch (e) {
    return { sent: false, status: "failed", error: `마커 기록 실패: ${(e as Error).message}` };
  }
  return result.ok
    ? { sent: true, status: result.delivery === "bridge" ? "bridge" : "sent", ref: result.ref }
    : { sent: false, status: "failed", error: result.message };
}

function resolveSend(): { mode: "bridge" | "none" } {
  const configured = (process.env.N1_EMAIL_PROVIDER || "").trim().toLowerCase();
  return configured === "bridge" ? { mode: "bridge" } : { mode: "none" };
}

/* ── §24 EMAIL_DELIVERY_RETRY — 발송 실패 마커 재시도 스윕 ──
   결제 진실(PAID 등)은 절대 바꾸지 않고, FAILED:* 마커만 정해진 지연 후 재시도한다.
   멱등 유지: 마커를 지우고 dispatchOrderEmail이 다시 판정·기록한다 (성공은 여전히 정확히 1회). */
export async function retryFailedOrderEmails(
  doc: GoogleSpreadsheet,
  opts: { minAgeMinutes?: number } = {},
): Promise<{ retried: number; resent: number }> {
  const minAgeMs = Math.max(1, opts.minAgeMinutes ?? 10) * 60 * 1000;
  const sheet = await getOrdersSheet(doc);
  if (!sheet) return { retried: 0, resent: 0 };
  await sheet.loadHeaderRow();
  const rows = await sheet.getRows();
  let retried = 0;
  let resent = 0;
  const now = Date.now();
  for (const r of rows) {
    for (const [tsCol, statusCol] of Object.values(MARKER_COLUMNS)) {
      const status = String(r.get(statusCol) || "");
      if (!status.startsWith("FAILED:")) continue;
      const ts = String(r.get(tsCol) || "");
      const age = ts ? now - new Date(ts).getTime() : Number.POSITIVE_INFINITY;
      if (Number.isFinite(age) && age < minAgeMs) continue;
      // 마커 해제 → 정규 dispatch 경로로 재발송 시도 (in-flight lock이 이중 재시도를 막는다)
      r.set(tsCol, "");
      r.set(statusCol, `RETRY:${status.slice(7)}`);
      await r.save();
      retried += 1;
      const record = buildRecordFromRow(r, sheet.headerValues);
      const kind = kindForMarkerColumns(tsCol, statusCol);
      if (!kind || !record) continue;
      const res = await dispatchOrderEmail(doc, record, kind);
      if (res.sent) resent += 1;
    }
  }
  return { retried, resent };
}

function kindForMarkerColumns(tsCol: string, statusCol: string): OrderEmailKind | null {
  for (const [kind, [t, s]] of Object.entries(MARKER_COLUMNS) as [OrderEmailKind, [string, string]][]) {
    if (t === tsCol && s === statusCol) return kind;
  }
  return null;
}

function buildRecordFromRow(
  r: { get: (k: string) => unknown },
  headers: string[],
): OrderRecord | null {
  const orderId = String(r.get("주문번호") || "");
  if (!orderId) return null;
  const raw: Record<string, string> = {};
  for (const h of headers) raw[h] = String(r.get(h) ?? "");
  return {
    orderId,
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
