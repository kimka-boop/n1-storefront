/**
 * N°1 POLICY MASTER — canonical 정책 콘텐츠 단일 소스 (§10-B)
 *
 * 계약:
 * - 정책 텍스트의 유일한 출처다. Footer·PDP·Checkout·Order Detail·Return Flow·정책 페이지는
 *   전부 이 모듈을 읽는다 — 프런트 컴포넌트에 정책 문구를 하드코딩/복붙하지 않는다.
 * - TERMS·PRIVACY·SHIPPING의 본문은 2026-09-12 미션에서 Owner 승인된 기존 페이지 문면이다
 *   (이 파일로 옮겨온 것 — 내용 변경 없음). RETURN_REFUND는 배송 페이지의 교환·반품·환불 절을
 *   독립 문서로, AI_IMAGE_DISCLOSURE는 2026-09-14 신규 절이다.
 * - legal_review_status: OWNER_APPROVED_20260912(기존 승인) | FACTUAL_DESCRIPTION(구현 동작의
 *   사실 기술 — 법률 검토 전) | OWNER_INPUT_REQUIRED. ZCode는 법률 조항을 창작하지 않는다.
 * - 방어 원칙(§10-A): AI 이미지 고지는 소비자의 법적 권리를 제한하는 문구를 절대 포함하지 않는다.
 */

export type PolicyDocId = "TERMS" | "PRIVACY" | "SHIPPING" | "RETURN_REFUND" | "AI_IMAGE_DISCLOSURE";

export type LegalReviewStatus =
  | "OWNER_APPROVED_20260912"
  | "FACTUAL_DESCRIPTION_PENDING_LEGAL_REVIEW"
  | "OWNER_INPUT_REQUIRED";

export interface PolicySection {
  heading: string;
  paragraphs: string[];
}

export interface PolicyDocument {
  id: PolicyDocId;
  title: string;
  path: string;                 // 정책 전문 페이지 (canonical 렌더 위치)
  version: string;
  effective_at: string;         // YYYY.MM.DD
  last_reviewed_at: string;
  legal_review_status: LegalReviewStatus;
  sections: PolicySection[];
}

export const POLICY_MASTER: Record<PolicyDocId, PolicyDocument> = {
  TERMS: {
    id: "TERMS",
    title: "이용약관",
    path: "/terms",
    version: "terms-v1.1-20260914",
    effective_at: "2026.09.12",
    last_reviewed_at: "2026-09-12",
    legal_review_status: "OWNER_APPROVED_20260912",
    sections: [
      { heading: "제1조 (목적)", paragraphs: ['본 약관은 N°1(이하 "쇼핑몰")이 제공하는 인터넷 관련 서비스(이하 "서비스")를 이용함에 있어 쇼핑몰과 이용자의 권리·의무 및 책임사항을 규정함을 목적으로 합니다.'] },
      { heading: "제2조 (서비스의 성격)", paragraphs: [
        "쇼핑몰은 직접 소매(Direct Retail) 방식으로 상품을 판매하며, 상품은 무재고 운영 방식에 따라 결제 확인 이후 공급처를 통해 발주·직배송됩니다.",
        "상품의 공급처 출고 일정에 따라 배송이 시작되며, 배송이 시작되면 운송장 정보를 안내드립니다. 특정 배송 완료일을 미리 약속하지 않습니다.",
      ] },
      { heading: "제3조 (구매 신청 및 계약 성립)", paragraphs: [
        "이용자가 상품을 주문하면 주문이 접수되고, 무통장입금의 경우 안내된 계좌로 입금기한 내 입금이 확인되면 결제가 확정됩니다.",
        "입금기한 내 입금이 확인되지 않으면 주문이 자동 취소될 수 있습니다.",
        "재고 상황에 따라 주문이 최종 확정되기 전에 판매가 거절될 수 있으며, 이 경우 결제된 금액은 전액 환불됩니다.",
      ] },
      { heading: "제4조 (결제 수단)", paragraphs: [
        "쇼핑몰이 제공하는 결제 수단은 결제 페이지에 표시된 방법(무통장입금, 카드결제 등)을 따릅니다.",
        "서비스 준비 중으로 표시된 결제 수단은 아직 이용할 수 없으며, 준비 중 표시로 결제가 완료 처리되지 않습니다.",
      ] },
      { heading: "제5조 (청약철회 · 반품 · 환불)", paragraphs: [
        "상품 수령일부터 7일 이내 반품을 신청할 수 있습니다. 다만 아래 사유는 제외됩니다: 시간 경과로 재판매가 곤란할 정도로 훼손된 상품, 고객 책임 사유로 상품이 멸실·훼손된 경우, 포장을 개봉하면 재판매에 지장이 있는 상품 중 포장 개봉 사실이 상품 페이지에 명시된 경우.",
        "반품 확인 후 결제 수단별 환불 절차에 따라 환불하며, 무통장입금 주문은 원칙적으로 주문 입금 계좌로 환불됩니다.",
        "배송이 시작되기 전 취소 요청은 주문 상태에 따라 접수될 수 있으며, 이미 공급처 발주가 진행된 경우 취소가 거절될 수 있습니다.",
      ] },
      { heading: "제6조 (개인정보 처리)", paragraphs: [
        "쇼핑몰은 주문·배송·고객 문의 처리를 위해 필요한 최소한의 개인정보를 수집·이용하며, 이에 관한 사항은 개인정보처리방침에 따릅니다.",
      ] },
      { heading: "제7조 (문의)", paragraphs: [
        "서비스 이용 관련 문의는 사이트 하단 고객센터 정보 및 고객센터 위젯을 통해 접수할 수 있습니다.",
      ] },
      { heading: "상품 이미지와 정보 표기 (AI 생성·편집 이미지 포함)", paragraphs: [
        "상품 이미지는 공급처가 제공한 이미지 또는 AI 도구로 생성·편집된 이미지일 수 있으며, 각 상품의 이미지 생성·검증 이력은 내부 기록으로 관리됩니다.",
        "상품의 소재·세탁·실측·원산지 등 정보는 상세 페이지에 수집 출처와 함께 표기하며, 아직 확인되지 않은 정보는 추정값이 아닌 '확인 예정' 등으로 정직하게 표시합니다.",
        "이 고지는 전자상거래법상 청약철회·반품 권리와 민법상 하자 담보책임 등 법이 보장하는 소비자의 권리를 제한하지 않습니다.",
      ] },
      { heading: "직배송·분할배송", paragraphs: [
        "상품은 무재고 운영 방식에 따라 주문 단위로 공급처에 발주되며, 주문한 상품이 여러 공급처에 걸쳐 있으면 상품별로 나누어 배송(분할배송)될 수 있습니다. 분할배송 시 주문 확인 안내에 그 사실을 표시합니다.",
        "이 경우 추가 배송비는 청구하지 않습니다.",
      ] },
    ],
  },

  PRIVACY: {
    id: "PRIVACY",
    title: "개인정보처리방침",
    path: "/privacy",
    version: "privacy-v1.1-20260914",
    effective_at: "2026.09.12",
    last_reviewed_at: "2026-09-12",
    legal_review_status: "OWNER_APPROVED_20260912",
    sections: [
      { heading: "1. 총칙", paragraphs: ["N°1 (이하 \"쇼핑몰\")은 고객의 개인정보를 중요시하며, 개인정보보호법 등 관련 법령을 준수합니다.", "본 방침은 쇼핑몰이 제공하는 서비스에서 수집·이용·보관·파기하는 개인정보의 처리 방식을 설명합니다."] },
      { heading: "2. 수집하는 개인정보 항목", paragraphs: [
        "비회원 주문: 받는 분 성함, 연락처, 배송지 주소(우편번호·도로명·상세), 이메일, 입금자명, 주문 상품·옵션·금액 정보.",
        "회원 가입: 아이디, 이메일, 비밀번호(암호화 저장), 스마트 핏 정보(선호 실루엣 등 선택 입력).",
        "서비스 이용 과정에서 자동 생성·수집: 주문 이력, 문의 이력, 접속 로그, 브라우저 정보.",
      ] },
      { heading: "3. 수집·이용 목적", paragraphs: [
        "주문 상품의 배송·발주 처리, 주문 접수·결제 확인·결제완료 등 거래 정보 안내(이메일), 고객 문의·CS 처리, 반품·교환·환불 처리, 서비스 품질 개선.",
      ] },
      { heading: "4. 개인정보의 제3자 제공", paragraphs: [
        "무재고 직배송 운영 방식에 따라, 결제 확정된 주문에 한해 상품 발주·직배송을 위해 수취인 성함·연락처·배송지 주소를 해당 상품의 공급처(및 배송대행사)에 제공합니다.",
        "이 외에는 법령에 근거가 있는 경우를 제외하고 사전 동의 없이 개인정보를 제공하지 않습니다.",
      ] },
      { heading: "5. 보유 및 이용 기간", paragraphs: [
        "전자상거래 등에서의 소비자보호에 관한 법률에 따라 계약·청약철회 기록은 5년, 결제 기록은 5년, 소비자 불만·분쟁 처리 기록은 3년간 보관합니다.",
        "보관 기간 경과 또는 처리 목적 달성 시 지체 없이 파기합니다. 단, 관련 법령에 따른 보관 의무가 있으면 그 기간 동안 분리 보관합니다.",
      ] },
      { heading: "6. 개인정보 파기 절차 및 방법", paragraphs: [
        "전자적 파일은 복구·재생이 불가능한 방법으로 삭제하며, 종이 문서는 분쇄·소각합니다.",
      ] },
      { heading: "7. 이용자의 권리", paragraphs: [
        "이용자는 언제든지 자신의 개인정보를 열람·정정·삭제·처리정지 요구할 수 있으며, 주문 조회 화면과 고객센터를 통해 행사할 수 있습니다.",
      ] },
      { heading: "8. 개인정보 보호책임자", paragraphs: [
        "개인정보 보호책임자 및 문의는 사이트 하단 고객센터 정보를 통해 확인할 수 있습니다.",
      ] },
      { heading: "현금영수증 발급수단 정보의 처리", paragraphs: [
        "현금영수증 발급을 선택하신 경우 입력한 휴대전화번호 또는 사업자등록번호는 해당 결제의 현금영수증 발급·취소 처리 목적으로만 이용하며, 발급에 필요한 기간 동안만 보관합니다.",
        "해당 정보는 고객에게 공개되는 화면·이메일에서 가려진 형태(예: 010-12**-****, 123-**-*****)로만 표시됩니다.",
      ] },
      { heading: "Smart Fit (선택 입력)", paragraphs: [
        "스마트 핏 정보(선호 실루엣·기준 사이즈 등)는 회원이 선택하여 입력하며, 입력하지 않아도 서비스 이용에 제한이 없습니다. 처리 목적은 사이즈 추천 기능 제공에 한정됩니다.",
      ] },
    ],
  },

  SHIPPING: {
    id: "SHIPPING",
    title: "배송 안내",
    path: "/policies/shipping",
    version: "shipping-v1.1-20260914",
    effective_at: "2026.09.12",
    last_reviewed_at: "2026-09-12",
    legal_review_status: "OWNER_APPROVED_20260912",
    sections: [
      { heading: "배송 안내", paragraphs: [
        "무통장입금 주문은 입금 확인 후 출고 절차가 시작됩니다.",
        "상품은 공급처 출고 일정에 따라 배송되며, 배송 시작 시 운송장 정보를 안내드립니다.",
        "주문한 상품이 여러 공급처에 걸쳐 있으면 분할배송될 수 있으며, 이 경우 추가 배송비는 청구하지 않습니다.",
      ] },
      { heading: "주문 취소", paragraphs: [
        "무통장입금 주문은 안내된 입금기한 내 입금이 확인되지 않으면 주문이 취소될 수 있습니다.",
        "결제 확정 이후 취소는 배송 준비 상태에 따라 접수되며, 이미 공급처 발주가 진행된 경우 취소가 거절될 수 있습니다. 주문 조회 화면에서 취소를 요청할 수 있습니다.",
      ] },
    ],
  },

  RETURN_REFUND: {
    id: "RETURN_REFUND",
    title: "교환·반품·환불 안내",
    path: "/policies/return",
    version: "return-v1.0-20260914",
    effective_at: "2026.09.14",
    last_reviewed_at: "2026-09-14",
    legal_review_status: "FACTUAL_DESCRIPTION_PENDING_LEGAL_REVIEW",
    sections: [
      { heading: "교환·반품", paragraphs: [
        "상품 수령일부터 7일 이내에 주문 조회 화면에서 반품·교환을 신청할 수 있습니다.",
        "다음 사유에는 반품·교환이 제한됩니다.",
        "· 시간 경과로 재판매가 곤란할 정도로 상품이 훼손된 경우 / 고객 책임 사유로 상품이 멸실·훼손된 경우 / 포장 개봉이 재판매에 지장을 주는 상품을 개봉한 경우 (상품 페이지에 명시된 경우에 한함)",
        "단순 변심 반품의 왕복 배송비는 고객 부담입니다. 상품 불량·오배송의 경우 쇼핑몰이 배송비를 부담합니다.",
        "신청 시 선택한 사유(예: 색상·이미지와의 체감 차이)는 처리 분류를 위한 참고 정보이며, 그 사유만으로 고객 책임이 자동으로 확정되지 않습니다. 주문 당시 상품 정보·이미지 고지·제출 증거를 함께 확인해 분류합니다.",
      ] },
      { heading: "환불", paragraphs: [
        "반품 상품이 도착하고 상태 확인이 완료되면 결제 수단별 환불 절차로 환불됩니다.",
        "무통장입금 주문은 원칙적으로 주문 시 입금한 계좌로 환불됩니다.",
        "환불 처리 현황은 주문 조회 화면과 이메일로 안내됩니다.",
        "현금영수증 발급 주문의 환불 시에는 현금영수증도 함께 취소(전액) 또는 금액 조정(부분)됩니다.",
      ] },
    ],
  },

  AI_IMAGE_DISCLOSURE: {
    id: "AI_IMAGE_DISCLOSURE",
    title: "AI 연출 이미지 안내",
    path: "/terms",
    version: "ai-notice-v1.0-20260914",
    effective_at: "2026.09.14",
    last_reviewed_at: "2026-09-14",
    legal_review_status: "FACTUAL_DESCRIPTION_PENDING_LEGAL_REVIEW",
    sections: [
      { heading: "AI 연출 이미지 안내", paragraphs: [
        "일부 상품 이미지는 AI로 생성·편집된 연출 이미지일 수 있습니다.",
        "색감·주름·착용감은 사용 환경과 체형에 따라 실제와 차이가 있을 수 있습니다.",
        "실제 판매되는 상품의 객관적 사양(소재·실측·원산지 등)은 상품 상세정보의 상품정보를 함께 확인해 주세요. 확인되지 않은 정보는 추정값이 아닌 '확인 예정'으로 표시됩니다.",
        "이 안내는 전자상거래법상 청약철회·반품 권리와 하자 담보책임 등 법이 보장하는 소비자의 권리를 제한하지 않습니다.",
      ] },
    ],
  },
};

/** 주문 증거 스냅샷용 — 문서별 버전 세트 */
export function policyVersionSet(): Record<PolicyDocId, string> {
  const out = {} as Record<PolicyDocId, string>;
  for (const id of Object.keys(POLICY_MASTER) as PolicyDocId[]) out[id] = POLICY_MASTER[id].version;
  return out;
}
