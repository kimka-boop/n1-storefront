/**
 * N°1 BUSINESS IDENTITY — 법정 사업자 정보 단일 소스 (2026-09-12 미션 Part B §24·§28·§29·§31)
 *
 * - 푸터·체크아웃·주문 이메일·고객센터·정책 페이지·무통장 안내가 **이 모듈 하나만** 읽는다 (§31).
 *   값은 서버 env 오버라이드(N1_*) — 클라이언트 번들은 이 모듈을 직접 가져가지 않는다
 *   (서버 컴포넌트가 렌더 시 주입). 계좌 등 고객에게 정당히 공개되는 정보만 내려간다.
 * - §28 무허위 원칙: Owner가 아직 제공하지 않은 값(등록번호·신고번호·연락처 등)은
 *   빈 문자열로 보관한다. 표시 계층은 §32의 Owner 지시에 따라 해당 두 필드를
 *   "기입 예정"으로만 렌더하고, 그 외 미구성 값은 아예 렌더하지 않는다.
 *   000-00-00000류 가짜 값은 어디에도 없다.
 * - §29 게이트: businessInfoReadiness() — 필수 필드 미구성이면 ready=false.
 *   LIVE 커머스 시작 전 release 판정에서 LEGAL_BUSINESS_INFO_INCOMPLETE 로 차단 근거가 된다.
 *
 * ⚠️ §32 리터럴에 대한 DOCTRINE_CONFLICT 상신 (보고서 참조): 상호 "(주) 무신사" 표기는
 * Owner 지시문 §32의 문자 그대로다 — §28 무허위 원칙과 긴장이 있으므로 Owner가
 * 실제 등록 상호를 확인·확정해야 하며, env(N1_BUSINESS_NAME)로 즉시 교체 가능하다.
 */

export const BRAND_NAME = "N°1";

/** 미구성 표시 마커 — §32 Owner 지시 문구 (가짜 값 아님: "나중에 기입"의 정직한 표기) */
export const PENDING_LABEL = "기입 예정";

export interface BusinessIdentity {
  brand: string;
  /** 상호 */
  businessName: string;
  representativeName: string;
  businessRegistrationNumber: string; // "" = 미구성 (§28 — 가짜 값 금지)
  mailOrderSalesRegistrationNumber: string;
  mailOrderSalesRegistrationAuthority: string;
  businessAddress: string;
  hostingProvider: string;
  customerServicePhone: string;
  customerServiceEmail: string;
  businessHours: string;
  privacyOfficerName: string;
  /** §18 구매안전서비스/에스크로 — Owner 확인 전까지 false·빈값 (법적 가정 하드코딩 금지) */
  purchaseSafetyServiceEnabled: boolean;
  purchaseSafetyProvider: string;
  escrowRegistrationNumber: string;
  /** §26 사업자정보확인 — 정식 공식 검증 URL이 설정된 경우에만 링크로 렌더 (죽은 링크 금지) */
  businessVerifyUrl: string;
}

/** §24 슬롯 — Owner가 값을 주는 즉시 env로 확정된다 (코드 수정·재설계 없음) */
export function businessIdentity(env: Partial<Record<string, string | undefined>> = process.env): BusinessIdentity {
  const val = (key: string, fallback = "") => String(env[key] ?? "").trim() || fallback;
  return {
    brand: BRAND_NAME,
    // §32 Owner 지시 리터럴 — 실제 등록 상호 확정 전까지의 표기 (DOCTRINE_CONFLICT 상신 참조)
    businessName: val("N1_BUSINESS_NAME", "(주) 무신사"),
    representativeName: val("N1_REPRESENTATIVE_NAME", "김성빈"),
    businessRegistrationNumber: val("N1_BUSINESS_REGISTRATION_NUMBER"),
    mailOrderSalesRegistrationNumber: val("N1_MAIL_ORDER_SALES_REGISTRATION_NUMBER"),
    mailOrderSalesRegistrationAuthority: val("N1_MAIL_ORDER_SALES_REGISTRATION_AUTHORITY"),
    // §32 원문의 주소 중복("서울특별시 영등포구" 2회)은 명백한 기입 중복으로 판단해 1회로 정리했다
    businessAddress: val("N1_BUSINESS_ADDRESS", "서울특별시 영등포구 선유로 248-15"),
    hostingProvider: val("N1_HOSTING_PROVIDER", "엔원피시즈"),
    customerServicePhone: val("N1_CUSTOMER_SERVICE_PHONE"),
    customerServiceEmail: val("N1_CUSTOMER_SERVICE_EMAIL"),
    businessHours: val("N1_BUSINESS_HOURS"),
    privacyOfficerName: val("N1_PRIVACY_OFFICER_NAME"),
    purchaseSafetyServiceEnabled: val("N1_PURCHASE_SAFETY_SERVICE_ENABLED").toLowerCase() === "true",
    purchaseSafetyProvider: val("N1_PURCHASE_SAFETY_PROVIDER"),
    escrowRegistrationNumber: val("N1_ESCROW_REGISTRATION_NUMBER"),
    businessVerifyUrl: val("N1_BUSINESS_VERIFY_URL"),
  };
}

/** 값이 실제로 구성됐는지 (빈값·NOT_CONFIGURED 모두 미구성으로 판정 — §28) */
export function isConfigured(v: string): boolean {
  const s = (v || "").trim();
  return Boolean(s) && s.toUpperCase() !== "NOT_CONFIGURED";
}

/** §29 라이브 커머스 필수 필드 — 하나라도 없으면 LEGAL_BUSINESS_INFO_INCOMPLETE */
export const BUSINESS_INFO_REQUIRED_FIELDS = [
  "businessName",
  "representativeName",
  "businessRegistrationNumber",
  "businessAddress",
  "customerServicePhone",
  "customerServiceEmail",
  "mailOrderSalesRegistrationNumber",
  "mailOrderSalesRegistrationAuthority",
] as const;

export interface BusinessInfoReadiness {
  ready: boolean;
  gate: "OK" | "LEGAL_BUSINESS_INFO_INCOMPLETE";
  missing: string[];
}

export function businessInfoReadiness(
  identity: BusinessIdentity = businessIdentity(),
): BusinessInfoReadiness {
  const missing = BUSINESS_INFO_REQUIRED_FIELDS.filter(
    (f) => !isConfigured(identity[f] as string),
  );
  return {
    ready: missing.length === 0,
    gate: missing.length === 0 ? "OK" : "LEGAL_BUSINESS_INFO_INCOMPLETE",
    missing,
  };
}
