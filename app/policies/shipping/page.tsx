import type { Metadata } from "next";
import { SHIPPING_FEE, FREE_SHIPPING_OVER, PDP_SHIPPING_COPY } from "@/lib/businessRules";
import { POLICY_MASTER } from "@/lib/policies/policyMaster";

export const metadata: Metadata = {
  title: "배송·교환·반품·환불 — N°1",
  description: "N°1 배송·교환·반품·환불 정책",
};

/**
 * 배송 + 교환·반품·환불 정책 (2026-09-12 제정 · §10-B 2026-09-14 소스화)
 * 본문은 POLICY_MASTER.SHIPPING / RETURN_REFUND 단일 소스. 동적 요금(배송비·무료배송 기준)만
 * lib/businessRules 상수에서 렌더한다 — 정책 문구의 복붙은 없다 (§10-B).
 */
export default function ShippingPolicyPage() {
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  const shipping = POLICY_MASTER.SHIPPING;
  const refund = POLICY_MASTER.RETURN_REFUND;
  return (
    <main className="policy-page">
      <h1 className="policy-title">배송·교환·반품·환불 안내</h1>
      <p className="policy-meta">배송 {shipping.version} · 교환반품 {refund.version}</p>

      <section className="policy-section">
        <h2>배송비 · 무료배송</h2>
        <p>기본 배송비는 {won(SHIPPING_FEE)}이며, 상품금 {won(FREE_SHIPPING_OVER)} 이상 구매 시 무료배송입니다.</p>
        <p>도서·산간 지역은 추가 배송비가 발생할 수 있으며 주문 확인 후 안내드립니다.</p>
        {PDP_SHIPPING_COPY.map((c, i) => <p key={i}>{c}</p>)}
      </section>

      {shipping.sections.map((s) => (
        <section key={s.heading} className="policy-section">
          <h2>{s.heading}</h2>
          {s.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
        </section>
      ))}

      <section className="policy-section">
        <h2>{refund.title}</h2>
        {refund.sections.map((s) => (
          <div key={s.heading}>
            <h3 className="policy-sub">{s.heading}</h3>
            {s.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          </div>
        ))}
      </section>
      <p className="policy-meta">관련 문서: <a href="/policies/return">교환·반품·환불 안내</a> · <a href="/terms">이용약관</a></p>
    </main>
  );
}
