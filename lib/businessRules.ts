// N°1 CANONICAL BUSINESS RULES — 단일 소스 (미션 §4 영구 불변식)
// 카피·정책·계산이 여기를 벗어나 하드코딩되면 위반으로 본다.

// ── 배송비 (§4C — 서버 권위. lib/checkout.ts getShippingFee가 유일한 계산 경로) ──
export const SHIPPING_FEE = 3000;
export const FREE_SHIPPING_OVER = 50000;
export const SHIPPING_FEE_LABEL = "3,000원";
export const FREE_SHIPPING_LABEL = "무료배송";

// ── 주간 운영 리듬 (§4B) ──
// 트렌드 수집 시작: 금요일 / 분석·소싱·선정·데이터·QA: 금~일 / 릴리즈: 월요일 00:00 KST
// 고객 문구는 반드시 "월요일". "일요일" 표기는 금지.
export const TREND_CYCLE_START_DAY = 5; // 0=Sun … 5=Fri
export const WEEKLY_RELEASE_DAY = 1; // 1=Monday (KST 00:00 신규 컬렉션)
export const WEEKLY_RELEASE_LABEL = "매주 월요일 새로운 컬렉션";
export const WEEKLY_TAGLINE = "매주 월요일, 마음에 드는 몇 벌만 골라 보여드립니다";
export const WEEKLY_CLOSE_LABEL = "이번 컬렉션 마감";
export const WEEKLY_OPEN_LABEL = "매주 월요일 자정에 새 컬렉션이 열립니다";
export const FOOTER_LABEL = "© N°1 — 매주 월요일, 새로운 컬렉션";

// ── 컬렉션 구조 불변식 (Owner 승인 2026-09-11 — N1_COLLECTION_INVARIANTS_SPEC.md) ──
// "20"은 성별별 **피스(개별 상품)** 수다. 추천 코디(페어) 수와 무관하다.
// 추천 코디 count는 DERIVED — 유효 페어 레코드 수를 그대로 표시하며 목표치가 없다.
// 용어: pieces(피스) / gender_piece_target(성별 피스 목표) / recommended_pair_count(추천 코디 수).
// "outfits"라는 모호한 내부 변수는 금지 (semantic correction 2026-09-11).
export const COLLECTION_STRUCTURE = {
  MEN_PIECES_TARGET: 20,
  WOMEN_PIECES_TARGET: 20,
  GENDERLESS_PIECES_TARGET: 20,
  TOTAL_PIECES: 60,
  RECOMMENDED_PAIR_TARGET: null as number | null, // 목표 없음 — DERIVED (품질 기반, 동적)
};
/** 호환 별칭 — 기존 참조용. OUTFITS 개념은 폐기되었다(페어 수 아님, 목표치도 없음). */
export const CATALOG_IDENTITY = { PIECES: COLLECTION_STRUCTURE.TOTAL_PIECES };

// ── 무통장입금 정식 설정 (Owner Bank Transfer Flow §4·§23, 2026-09-11) ──
// 단일 소스: 이 상수들 외에 어디에도(컴포넌트/JSX 포함) 계좌·기한을 두지 않는다.
// 서버(env) 오버라이드만 허용 — 클라이언트는 /api/orders 응답 deposit_info(또는
// /api/payment-channel)로 서버가 준 값만 표시한다. 계좌는 고객 입금 안내에 정당하게
// 공개되는 정보다(관련 없는 뱅킹 자격증명은 프런트에 두지 않는다 — §23).
export const BANK_TRANSFER_PAYMENT_WINDOW_HOURS = 24;

export const BANK_TRANSFER_ACCOUNT = {
  bank: "케이뱅크",
  account: "100127890230",
  holder: "김성빈",
} as const;

/** 서버 측 설정 판독 (env 오버라이드) — 클라이언트 번들은 상수 기본값만 본다 */
export function bankTransferConfig(): {
  bank: string; account: string; holder: string; windowHours: number;
} {
  const env = typeof process !== "undefined" ? process.env : undefined;
  return {
    bank: (env?.N1_BANK_NAME || BANK_TRANSFER_ACCOUNT.bank).trim(),
    account: (env?.N1_BANK_ACCOUNT_NUMBER || BANK_TRANSFER_ACCOUNT.account).trim(),
    holder: (env?.N1_BANK_ACCOUNT_HOLDER || BANK_TRANSFER_ACCOUNT.holder).trim(),
    windowHours: Math.max(1, Number(env?.N1_BANK_TRANSFER_PAYMENT_WINDOW_HOURS || BANK_TRANSFER_PAYMENT_WINDOW_HOURS) || BANK_TRANSFER_PAYMENT_WINDOW_HOURS),
  };
}

/** 주문 생성 시점의 입금기한 산출 — bank_transfer_due_at (§4) */
export function bankTransferDueAt(placedAt: Date = new Date()): Date {
  const { windowHours } = bankTransferConfig();
  return new Date(placedAt.getTime() + windowHours * 60 * 60 * 1000);
}

/** 입금기한 고객 표기 — "YYYY.MM.DD HH:mm" (Telegram/이메일/팝업 공용) */
export function formatDueLabel(v: Date | string): string {
  const d = typeof v === "string" ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ── 배송 안내 정직 카피 (§18 — 검증되지 않은 SLA·할증액 절대 표기 금지) ──
export const PDP_SHIPPING_COPY = [
  "결제 또는 입금 확인 후 공급처 출고 일정에 따라 배송이 시작됩니다. 배송이 시작되면 운송장 정보와 함께 안내해 드립니다.",
  "기본 배송비 3,000원 · 5만원 이상 구매 시 무료배송",
  "도서·산간 지역은 추가 배송비 또는 배송기간이 발생할 수 있으며 주문 확인 후 안내됩니다.",
] as const;

/** PDP 구매 섹션 배송 규칙 한 줄 (Owner repair §7) — 위 상수에서만 파생 */
export const PDP_OPTION_SHIPPING_LINE = `기본 배송비 ${SHIPPING_FEE_LABEL} · ${Math.floor(FREE_SHIPPING_OVER / 10000)}만원 이상 구매 시 ${FREE_SHIPPING_LABEL}`;

export const PDP_RETURN_COPY = [
  "상품 수령 후 7일 이내 마이페이지 또는 고객센터 문의로 신청할 수 있습니다.",
  "택 제거·착용 흔적·세탁 등 상품 가치가 훼손된 경우 교환/반품이 제한될 수 있습니다.",
  "표기·광고 내용과 상이한 상품은 전자상거래법에 따라 청약철회 가능합니다.",
] as const;

// ── 반품 가능 시계 (§26 — 정책 상수. 프론트 산개 하드코딩 금지) ──
// 서버/정책 소스. delivered_at 기준으로 return_deadline을 산출한다.
export const RETURN_WINDOW_DAYS = 7;
