/**
 * N°1 TELEGRAM OPS APPROVAL (미션 §42–§43)
 *
 * 오너 승인 요청 — 결제발주센터 봇(N1_PAYMENT_BOT)으로 compact 요청 카드 발송.
 * [승인] / [거절] / [확인 필요] inline 버튼(callback_query)으로 응답받는다.
 *
 * 경계:
 *  - [승인] = RETURN_APPROVED 까지다. 환불이 아니다 (§43).
 *  - callback은 결정론 매핑(callback_data에 request_id 포함) — "최근 채팅" 휴리스틱 금지 (§52).
 *  - 고객 전체 주소는 요청 카드에 넣지 않는다 (§42).
 *  - 콜백 처리기는 허용된 callback_data 접두사만 해석하고, 나머지는 조용히 무시한다.
 *    (Telegram 인바운드가 주문 상태를 함부로 바꾸지 않는다 — §53 검증 원칙)
 */
import { getTelegramUpdates, sendTelegramMessage, sendMessageWithKeyboard, answerCallbackQuery } from "@/lib/telegram";
import { applyReturnTransition, stateFromLabel, RETURN_STATE_LABEL, type ReturnLifecycleState } from "@/lib/returnLifecycle";

const APPROVAL_PREFIX = "n1ret";
const PAYMENT_PREFIX = "n1pay"; // Owner Bank Transfer Flow §7 — 결제 승인 결정론 매핑

export type OpsDecision = "approve" | "reject" | "check";

export function approvalCallbackData(requestId: string, decision: OpsDecision): string {
  return `${APPROVAL_PREFIX}:${decision}:${requestId}`;
}

export function paymentCallbackData(reviewId: string, decision: "approve" | "reject"): string {
  return `${PAYMENT_PREFIX}:${decision}:${reviewId}`;
}

/** §7 — 콜백 → (심사ID, 결정) 결정론 복원. "최근 주문/최근 메시지" 휴리스틱 금지. */
export function parsePaymentCallback(data: string): { decision: "approve" | "reject"; reviewId: string } | null {
  const parts = (data || "").split(":");
  if (parts.length !== 3 || parts[0] !== PAYMENT_PREFIX) return null;
  const decision = parts[1];
  if (decision !== "approve" && decision !== "reject") return null;
  const reviewId = parts[2].trim();
  if (!reviewId.startsWith("PAY-")) return null;
  return { decision, reviewId };
}

/** §8 — 오너 승인 채팅 검증: 승인 계열 콜백/답장은 구성된 채팅에서만 수용한다. */
export function isAuthorizedOpsChat(chatId: number | string | undefined | null): boolean {
  const configured = String(process.env.N1_PAYMENT_CHAT_ID || "").trim();
  if (!configured || chatId === undefined || chatId === null) return false;
  return String(chatId) === configured;
}

export function parseApprovalCallback(data: string): { decision: OpsDecision; requestId: string } | null {
  const parts = (data || "").split(":");
  if (parts.length !== 3 || parts[0] !== APPROVAL_PREFIX) return null;
  const decision = parts[1] as OpsDecision;
  if (!["approve", "reject", "check"].includes(decision)) return null;
  const requestId = parts[2].trim();
  if (!requestId.startsWith("RET-")) return null;
  return { decision, requestId };
}

/** inline keyboard를 붙인 전송 — 전용 fetch (공용 헬퍼는 reply_markup 미지원) */
async function sendApprovalCard(
  token: string,
  chatId: string,
  text: string,
  requestId: string,
): Promise<boolean> {
  const body = {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [
        [
          { text: "[승인]", callback_data: approvalCallbackData(requestId, "approve") },
          { text: "[거절]", callback_data: approvalCallbackData(requestId, "reject") },
          { text: "[확인 필요]", callback_data: approvalCallbackData(requestId, "check") },
        ],
      ],
    },
  };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface ApprovalRequestInput {
  requestId: string;
  orderId: string;
  customerType: string;
  productDesc: string;
  amount: number;
  shipStatus: string;
  deliveredAt: string;
  requestedAt: string;
  customerReason: string;
  hermesVerdict: string;
}

/** §42 compact 승인 카드 — 주소 미포함 */
export function renderApprovalCard(i: ApprovalRequestInput): string {
  return [
    "[N°1 반품 승인 요청]",
    `주문: ${i.orderId}`,
    `회원/비회원: ${i.customerType}`,
    `상품: ${i.productDesc}`,
    `결제금액: ${i.amount.toLocaleString("ko-KR")}원`,
    `배송상태: ${i.shipStatus}`,
    i.deliveredAt ? `배송완료일: ${i.deliveredAt.slice(0, 10)}` : "",
    `반품 요청일: ${i.requestedAt.slice(0, 10)}`,
    `고객 사유: ${i.customerReason.slice(0, 120)}`,
    `HERMES 판정: ${i.hermesVerdict}`,
    `요청번호: ${i.requestId}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function sendReturnApprovalRequest(input: ApprovalRequestInput): Promise<boolean> {
  const token = process.env.N1_PAYMENT_BOT_TOKEN || "";
  const chatId = process.env.N1_PAYMENT_CHAT_ID || "";
  if (!token || !chatId) return false; // 봇 미구성 — 승인 카드 없이 운영 시트 경로로 진행
  return sendApprovalCard(token, chatId, renderApprovalCard(input), input.requestId);
}

/* ── Owner Bank Transfer Flow (2026-09-11) — 결제 승인 카드 §5·§7 ──
   [승인]/[미승인] 인라인 버튼. 발송 성공 시 message_id 반환 → Payment_Reviews에
   telegram_message_id로 바인딩한다 (답장 매핑 앵커 §9). 전송은 lib/telegram의
   호스트 고정 가드(sendMessageWithKeyboard)를 경유한다. */
export async function sendPaymentApprovalCard(
  text: string,
  reviewId: string,
): Promise<{ ok: boolean; messageId?: number }> {
  const token = process.env.N1_PAYMENT_BOT_TOKEN || "";
  const chatId = process.env.N1_PAYMENT_CHAT_ID || "";
  if (!token || !chatId) return { ok: false };
  return sendMessageWithKeyboard(token, chatId, text, [
    [
      { text: "[승인]", callback_data: paymentCallbackData(reviewId, "approve") },
      { text: "[미승인]", callback_data: paymentCallbackData(reviewId, "reject") },
    ],
  ]);
}

/** §9 — 자유 텍스트 답장 결정 (승인/미승인/O/X). 정확한 승인 카드 message_id에 대한 답장만. */
export function decisionFromReplyText(text: string): "approve" | "reject" | null {
  const t = (text || "").trim().replace(/\s+/g, "").toUpperCase();
  if (t === "승인" || t === "O") return "approve";
  if (t === "미승인" || t === "X") return "reject";
  return null;
}

// ── callback_query/message 폴링 처리기 — ops 런타임(N1_SHIPPING_WATCHER_ENABLED)과 함께 구동 ──

let opsPollStarted = false;
let lastUpdateId = 0;

export function ensureOpsApprovalRuntime(openDoc: () => Promise<import("google-spreadsheet").GoogleSpreadsheet>): boolean {
  if (opsPollStarted) return true;
  const token = process.env.N1_PAYMENT_BOT_TOKEN || "";
  if (!token) return false;
  opsPollStarted = true;
  const poll = async () => {
    try {
      const res = await getTelegramUpdates(token, lastUpdateId ? lastUpdateId + 1 : 0, 0);
      if (res && res.updates) {
        for (const u of res.updates) {
          const uid = Number(u.update_id || 0);
          if (uid > lastUpdateId) lastUpdateId = uid;
          await processOpsUpdate(openDoc, u);
        }
      }
    } catch {
      // 폴링 실패 — 다음 틱에서 재시도
    }
  };
  setInterval(poll, 5_000).unref?.();
  console.log("[telegramOps] 승인 콜백 폴링 구동 (5s)");
  return true;
}

/**
 * 단일 Telegram update 처리 — 폴링 루프와 E2E 검증(§29)이 같은 경로를 쓴다.
 * §8: 승인 계열 콜백/답장은 구성된 오너 채팅(N1_PAYMENT_CHAT_ID)에서만 수용.
 * 미허용 접두사·타 채팅 콜백·매핑 없는 답장은 조용히 무시한다 (상태 변이 없음).
 */
export async function processOpsUpdate(
  openDoc: () => Promise<import("google-spreadsheet").GoogleSpreadsheet>,
  u: import("@/lib/telegram").TelegramUpdate,
): Promise<void> {
  const token = process.env.N1_PAYMENT_BOT_TOKEN || "";
  const chatId = process.env.N1_PAYMENT_CHAT_ID || "";
  if (!token || !chatId) return;

  const cb = u.callback_query;
  if (cb?.data) {
    // §8 — 오너 채팅 검증 (버튼이 포워딩되면 chat이 달라진다 → 거부)
    if (!isAuthorizedOpsChat(cb.message?.chat?.id)) {
      console.warn("[telegramOps] 미승인 채팅 콜백 무시 (§8)");
      return;
    }

    // ── 무통장입금 결제 승인 (n1pay) ──
    const pay = parsePaymentCallback(cb.data);
    if (pay) {
      const { handlePaymentDecision } = await import("@/lib/paymentApproval");
      const ack = await handlePaymentDecision(openDoc, pay.reviewId, pay.decision, { via: "callback" });
      await answerCallbackQuery(token, cb.id, ack.replace(/\n+/g, " "));
      if (cb.message?.message_id) {
        await sendTelegramMessage(token, chatId, ack, cb.message.message_id);
      }
      return;
    }

    // ── 반품 승인 (n1ret — 기존 경로) ──
    const parsed = parseApprovalCallback(cb.data);
    if (!parsed) return; // 미허용 콜백 — 조용히 무시 (검증 없는 변이 없음)
    const verdict = await handleOwnerDecision(openDoc, parsed.requestId, parsed.decision);
    if (cb.message?.message_id) {
      // 승인 결과를 같은 카드 스레드에 기록 (결정론: callback이 온 메시지에 회신)
      await sendTelegramMessage(token, chatId, verdict, cb.message.message_id);
    }
    return;
  }

  // ── §9 자유 텍스트 답장: 정확한 승인 카드 message_id + 오너 채팅 + 결정 단어 ──
  const msg = u.message;
  if (!msg?.text || !msg.reply_to_message?.message_id) return;
  if (!isAuthorizedOpsChat(msg.chat?.id)) return;
  const decision = decisionFromReplyText(msg.text);
  if (!decision) return;
  const { resolveReviewByTelegramMessage } = await import("@/lib/paymentApproval");
  const review = await resolveReviewByTelegramMessage(openDoc, msg.reply_to_message.message_id);
  if (!review) return; // 매핑 없는 답장 — 무시 (§8)
  const { handlePaymentDecision } = await import("@/lib/paymentApproval");
  const ack = await handlePaymentDecision(openDoc, review, decision, { via: "reply", replyFromMessageId: msg.message_id });
  await sendTelegramMessage(token, chatId, ack, msg.reply_to_message.message_id);
}

function chatOfToken(_token: string): string | null {
  return process.env.N1_PAYMENT_CHAT_ID || null;
}

/** 오너 결정 → 라이프사이클 전이 (결정 검증은 applyReturnTransition이 한다) */
export async function handleOwnerDecision(
  openDoc: () => Promise<import("google-spreadsheet").GoogleSpreadsheet>,
  requestId: string,
  decision: OpsDecision,
): Promise<string> {
  const doc = await openDoc();
  const sheet = doc.sheetsByTitle["Return_Requests"];
  let currentLabel = "";
  if (sheet) {
    const rows = await sheet.getRows();
    const row = rows.find((r) => String(r.get("request_id") || "") === requestId);
    currentLabel = String(row?.get("상태") || "");
  }
  const from = stateFromLabel(currentLabel);
  if (!from) return `처리 불가 — 요청 ${requestId} 상태 판독 실패`;

  let to: ReturnLifecycleState | null = null;
  if (decision === "approve") to = RETURN_APPROVED_TARGET(from);
  else if (decision === "reject") to = "RETURN_REJECTED";
  else if (decision === "check") to = "RETURN_REVIEW";

  if (!to) return `처리 불가 — ${from} 상태에서 거절할 수 없습니다`;
  if (decision === "approve" && to === "RETURN_APPROVED" && !["RETURN_REQUESTED", "RETURN_REVIEW"].includes(from)) {
    return `처리 불가 — 현재 ${RETURN_STATE_LABEL[from]} 상태입니다`;
  }
  const result = await applyReturnTransition(openDoc, requestId, to, { actor: "owner_telegram" });
  if (!result.ok) return `처리 불가 — ${result.error}`;
  if (result.externalFallback) {
    return `승인 기록 완료 → 공급사 반품 어댑터 미연결로 외부조치필요 전환 (수동 반품 접수 태스크 생성됨). 환불 아님.`;
  }
  return `기록 완료: ${RETURN_STATE_LABEL[from]} → ${RETURN_STATE_LABEL[to]}${decision === "approve" ? " (승인 — 환불 아님, §43)" : ""}`;
}

function RETURN_APPROVED_TARGET(from: ReturnLifecycleState): ReturnLifecycleState {
  return from === "RETURN_REQUESTED" || from === "RETURN_REVIEW" ? "RETURN_APPROVED" : from;
}
