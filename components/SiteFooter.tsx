/**
 * [SiteFooter] — 법정 사업자정보 푸터 (2026-09-12 미션 Part B §23–§32)
 *
 * - 사이트 전역 상주(레이아웃 마운트). 마켓플레이스식 미니멀 푸터가 아니라
 *   **판매자를 명확히 식별하는** 직접 소매 커머스 푸터다 (§23).
 * - 값의 유일한 출처: lib/businessIdentity (§31 단일 소스). 이 컴포넌트는 값을 창작하지
 *   않는다 — 미구성 값은 §32의 Owner 지시에 따라 "기입 예정"으로만 표기되거나
 *   (통신판매업·사업자등록번호), 행 자체를 렌더하지 않는다 (고객센터·구매안전서비스).
 * - §26 정책 링크 3종은 실제 페이지(/terms·/privacy·/policies/shipping)로 연결 — 죽은 링크 금지.
 *   사업자정보확인은 공식 검증 URL(N1_BUSINESS_VERIFY_URL)이 구성된 경우에만 링크다.
 * - §30 N°1 시각 언어: 조용하고 낮은 시각 무게, 그러나 읽을 수 있게. 데스크톱은
 *   구조화된 행, 모바일은 세로 스택 — 넘침·클리핑·극단 저대비 없음.
 * - 서버 컴포넌트: env(N1_*)을 렌더 시 읽고, 클라이언트 번들로 값이 나가지 않는다.
 */
import Link from "next/link";
import { businessIdentity, isConfigured, PENDING_LABEL } from "@/lib/businessIdentity";

export default function SiteFooter() {
  const id = businessIdentity();
  // §32 — 사업자 정보 한 줄 (작은 폰트·중앙 정렬). 등록번호 2종은 Owner 지시대로 "기입 예정".
  const regNumberText = isConfigured(id.businessRegistrationNumber)
    ? id.businessRegistrationNumber
    : PENDING_LABEL;
  const mailOrderText = isConfigured(id.mailOrderSalesRegistrationNumber)
    ? id.mailOrderSalesRegistrationNumber
    : PENDING_LABEL;
  // §10-A — 통신판매업 신고기관 (미구성 시 행 표기 생략)
  const mailOrderAuthority = isConfigured(id.mailOrderSalesRegistrationAuthority)
    ? id.mailOrderSalesRegistrationAuthority
    : "";

  return (
    <footer className="site-footer">
      {/* §10-A 정책 링크 5종 — 전 페이지 공통. 실제 페이지로 연결 (죽은 링크 금지).
          교환·반품·환불은 §10-B RETURN_REFUND 단일 문서(/policies/return)로 연결된다. */}
      <nav className="site-footer-links" aria-label="정책">
        <Link href="/terms">이용약관</Link>
        <span aria-hidden="true">·</span>
        <Link href="/privacy">개인정보처리방침</Link>
        <span aria-hidden="true">·</span>
        <Link href="/policies/shipping">배송정책</Link>
        <span aria-hidden="true">·</span>
        <Link href="/policies/return">교환·반품·환불정책</Link>
        <span aria-hidden="true">·</span>
        <Link href="/terms#seller">사업자정보</Link>
      </nav>

      {/* §32 사업자 정보 — 작은 폰트·중앙 정렬 */}
      <p className="site-footer-business">
        {id.businessName}
        {" | "}대표자 : {id.representativeName}
        {" | "}주소 : {id.businessAddress}
        {" | "}호스팅사업자 : {id.hostingProvider}
        {" | "}통신판매업 : {mailOrderText}
        {mailOrderAuthority ? ` (${mailOrderAuthority})` : ""}
        {" | "}사업자등록번호 : {regNumberText}
        {id.businessVerifyUrl ? (
          <>
            {" "}
            <a href={id.businessVerifyUrl} target="_blank" rel="noopener noreferrer">(사업자정보확인)</a>
          </>
        ) : (
          "(사업자정보확인)"
        )}
      </p>

      {/* §25 고객센터·구매안전서비스 — 구성된 값만 렌더한다 (미구성 행 숨김, 가짜 값 없음) */}
      {(isConfigured(id.customerServicePhone) || isConfigured(id.customerServiceEmail) || isConfigured(id.businessHours)) && (
        <p className="site-footer-business">
          고객센터
          {isConfigured(id.customerServicePhone) ? ` : ${id.customerServicePhone}` : ""}
          {isConfigured(id.customerServiceEmail) ? ` · 이메일 : ${id.customerServiceEmail}` : ""}
          {isConfigured(id.businessHours) ? ` · 운영시간 : ${id.businessHours}` : ""}
        </p>
      )}
      {id.purchaseSafetyServiceEnabled && isConfigured(id.purchaseSafetyProvider) && (
        <p className="site-footer-business">
          구매안전서비스 : {id.purchaseSafetyProvider}
          {isConfigured(id.escrowRegistrationNumber) ? ` (가입확인번호 : ${id.escrowRegistrationNumber})` : ""}
        </p>
      )}

      <p className="site-footer-copy">© {id.brand} ALL RIGHTS RESERVED</p>
    </footer>
  );
}
