/**
 * N°1 CANONICAL POLICY SOURCE — 버전화 정책 레지스트리 (Pre-PG Finance Mission §10)
 *
 * 성격:
 * - 2026-09-12 미션(§26)에서 제정된 이용약관·개인정보처리방침·배송/교환/반품/환불 정책 페이지는
 *   Owner가 승인한 기존 문면이다. 이 모듈은 그 문면을 대체하지 않고 **버전과 신규 절을 등록**해
 *   정책의 단일 참조점을 만든다.
 * - 신규 절(현금영수증·AI 이미지·분할배송·Smart Fit)은 서비스의 **실제 동작을 기술하는 사실 문장**만
 *   담는다. 법적 판단이 필요한 문구는 OWNER_INPUT_REQUIRED 슬롯으로 남긴다 — ZCode가 법률 조항을
 *   창작하지 않는다 (제O조).
 * - 방어 구조 계약: AI 이미지 고지는 소비자의 법적 권리(청약철회·하자 담보책임)를 제한하는 문구를
 *   절대 포함하지 않는다. 분쟁 방어는 고지가 아니라 **증거 보존**(아래 DEFENSE_EVIDENCE_MAP)으로 한다.
 * - 주문 시점 증거: 주문 생성 시 이 모듈의 버전을 Orders.정책버전에, 상품 이미지 자산의
 *   생성방식·검증시각을 주문항목 스냅샷에 기록한다 (captureOrderTimePolicyEvidence).
 */

export const POLICY_REGISTRY_VERSION = "2026-09-14.1";

/** §11 — PDP 구현 버전 (주문 증거 스냅샷용). PDP 구조/고지 변경 시 갱신 의무. */
export const PDP_VERSION = "pdp-v1.1-20260914";
/** §11 — AI 이미지 고지 버전 (정책 소스의 '상품 이미지와 정보 표기' 절과 동기화) */
export const AI_IMAGE_DISCLOSURE_VERSION = "ai-notice-v1.0-20260914";

export interface PolicyDocumentMeta {
  id: "terms" | "privacy" | "shipping" | "checkout_disclosure";
  title: string;
  path: string;
  version: string;          // 버전 — 주문 시점 스냅샷·분쟁 대조의 기준값
  effectiveDate: string;    // YYYY.MM.DD
  source: "MISSION_20260912_OWNER_APPROVED" | "FINANCE_MISSION_20260914_FACTUAL" | "OWNER_INPUT_REQUIRED";
}

export const POLICY_DOCUMENTS: PolicyDocumentMeta[] = [
  { id: "terms", title: "이용약관", path: "/terms", version: "v1.1", effectiveDate: "2026.09.12", source: "MISSION_20260912_OWNER_APPROVED" },
  { id: "privacy", title: "개인정보처리방침", path: "/privacy", version: "v1.1", effectiveDate: "2026.09.12", source: "MISSION_20260912_OWNER_APPROVED" },
  { id: "shipping", title: "배송·교환·반품·환불 안내", path: "/policies/shipping", version: "v1.1", effectiveDate: "2026.09.12", source: "MISSION_20260912_OWNER_APPROVED" },
  { id: "checkout_disclosure", title: "결제·현금영수증 고지 (체크아웃 동반)", path: "/checkout", version: "v1.0", effectiveDate: "2026.09.14", source: "FINANCE_MISSION_20260914_FACTUAL" },
];

/**
 * §10 신규 반영 절 — 실제 구현 동작의 사실 기술만. 각 문장이 어느 코드 동작과 1:1로
 * 대응하는지 근거를 함께 둔다 (정책과 동작의 어긋남 방지 — PDP_SHIPPING_COPY 선례).
 */
export const POLICY_ADDENDUM_20260914: Array<{ doc: PolicyDocumentMeta["id"]; title: string; paragraphs: string[]; basis: string }> = [
  {
    doc: "shipping",
    title: "현금영수증",
    basis: "lib/finance/cashReceipt.ts 발급·취소 구현과 1:1 (Pre-PG Finance Mission §C·§F)",
    paragraphs: [
      "무통장입금 주문 시 주문 화면에서 현금영수증(소득공제용·지출증빙용) 발급을 선택할 수 있으며, 선택하지 않은 경우에도 주문이 가능합니다.",
      "현금영수증은 입금이 확인되어 결제가 확정된 이후에 발급되며, 발급 결과(승인번호)는 주문 안내를 통해 확인할 수 있습니다.",
      "전액 환불 시 현금영수증을 취소하고, 부분 환불 시 금액을 줄여 처리(부분 취소)합니다. 현금영수증 취소 처리가 지연되더라도 환불 자체의 완료 여부에 영향을 주지 않습니다.",
      "발급을 위해 입력한 휴대전화번호·사업자등록번호는 현금영수증 발급 목적으로만 이용·보관하며, 운영 화면에는 일부를 가려서(마스킹) 표시합니다.",
    ],
  },
  {
    doc: "terms",
    title: "상품 이미지와 정보 표기 (AI 생성·편집 이미지 포함)",
    basis: "Products image_generation_method·imageQAStatus 기록 체계 + PDP UNKNOWN 폴백 계약(제K조)과 1:1",
    paragraphs: [
      "상품 이미지는 공급처가 제공한 이미지 또는 AI 도구로 생성·편집된 이미지일 수 있으며, 각 상품의 이미지 생성·검증 이력은 내부 기록으로 관리됩니다.",
      "상품의 소재·세탁·실측·원산지 등 정보는 상세 페이지에 수집 출처와 함께 표기하며, 아직 확인되지 않은 정보는 추정값이 아닌 '확인 예정' 등으로 정직하게 표시합니다.",
      "이 고지는 전자상거래법상 청약철회·반품 권리와 민법상 하자 담보책임 등 법이 보장하는 소비자의 권리를 제한하지 않습니다.",
    ],
  },
  {
    doc: "terms",
    title: "직배송·분할배송",
    basis: "Orders 배송유형(단일/분리배송) 판정 + 주문 확인 이메일 분할배송 안내와 1:1",
    paragraphs: [
      "상품은 무재고 운영 방식에 따라 주문 단위로 공급처에 발주되며, 주문한 상품이 여러 공급처에 걸쳐 있으면 상품별로 나누어 배송(분할배송)될 수 있습니다. 분할배송 시 주문 확인 안내에 그 사실을 표시합니다.",
      "이 경우 추가 배송비는 청구하지 않습니다.",
    ],
  },
  {
    doc: "privacy",
    title: "현금영수증 발급수단 정보의 처리",
    basis: "Payments.cash_receipt_identity 목적 제한 저장 + 마스킹 표시 계약(§B·§4)과 1:1",
    paragraphs: [
      "현금영수증 발급을 선택하신 경우 입력한 휴대전화번호 또는 사업자등록번호는 해당 결제의 현금영수증 발급·취소 처리 목적으로만 이용하며, 발급에 필요한 기간 동안만 보관합니다.",
      "해당 정보는 고객에게 공개되는 화면·이메일에서 가려진 형태(예: 010-12**-****, 123-**-*****)로만 표시됩니다.",
    ],
  },
  {
    doc: "privacy",
    title: "Smart Fit (선택 입력)",
    basis: "Users 탭 스마트 핏 필드(선택 입력) 실제 수집 범위와 1:1 — 2026-09-12 방침 §2에서 정의",
    paragraphs: [
      "스마트 핏 정보(선호 실루엣·기준 사이즈 등)는 회원이 선택하여 입력하며, 입력하지 않아도 서비스 이용에 제한이 없습니다. 처리 목적은 사이즈 추천 기능 제공에 한정됩니다.",
    ],
  },
];

/**
 * §10 방어 증거 지도 — 악성/억지 분쟁 방어는 고지 문구가 아니라 아래 증거의 보존으로 수행한다.
 * 각 증거가 어느 시스템 기록에 남는지의 대응표다 (snapshot 캡처 경로 포함).
 */
export const DEFENSE_EVIDENCE_MAP: Array<{ evidence: string; where: string; status: "ACTIVE" | "STRUCTURE_READY" | "OWNER_INPUT_REQUIRED" }> = [
  { evidence: "주문 당시 정책 버전", where: "Orders.정책버전 (주문 생성 시 POLICY_REGISTRY_VERSION 기록)", status: "ACTIVE" },
  { evidence: "주문 당시 PDP/product spec snapshot", where: "Orders.주문항목 JSON — 상품ID·옵션·단가(서버 판매가 판독)·이미지 생성방식·이미지 검증시각 스냅샷", status: "ACTIVE" },
  { evidence: "정책 문서 버전", where: "POLICY_DOCUMENTS 버전 레지스트리(본 모듈) + 각 정책 페이지 버전 표기", status: "ACTIVE" },
  { evidence: "이미지 자산 버전", where: "주문항목 스냅샷 image_method·image_verified_at + Products image_05_origin·imageLastVerifiedAt", status: "ACTIVE" },
  { evidence: "고객 확인(주문 전 검토 동의)", where: "CheckoutFlow 최종 주문 검토 체크(§19) + 주문 행 기록", status: "STRUCTURE_READY" },
  { evidence: "이행 증거(fulfillment evidence)", where: "Orders 공급사주문번호·출고/배송 타임스탬프 + HERMES_Events", status: "ACTIVE" },
  { evidence: "정책 원문의 Owner 승인 이력", where: "N1_BUSINESS_LEGAL_FOOTER_IMPLEMENTATION.md (2026-09-12 미션) — 승인 레코드는 Owner/HERMES 보관", status: "OWNER_INPUT_REQUIRED" },
];

/** 주문 생성 시점의 정책 증거 캡처 — orders route가 주문행·주문항목 스냅샷에 사용한다 */
export function captureOrderTimePolicyEvidence(): { policyVersion: string } {
  return { policyVersion: POLICY_REGISTRY_VERSION };
}
