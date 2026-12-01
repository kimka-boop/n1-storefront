import type { Metadata } from "next";
import { POLICY_MASTER } from "@/lib/policies/policyMaster";

export const metadata: Metadata = {
  title: "교환·반품·환불 안내 — N°1",
  description: "N°1 교환·반품·환불 정책",
};

/**
 * 교환·반품·환불 정책 (§10-A 독립 정책 페이지 · §10-B 소스화)
 * 본문은 POLICY_MASTER.RETURN_REFUND 단일 소스. Footer·PDP·Checkout·Order Detail의
 * "교환·반품·환불정책" 링크는 모두 이 페이지(또는 동일 문서의 modal)를 가리킨다 —
 * 화면마다 다른 환불규정이 존재하지 않는다.
 */
export default function ReturnPolicyPage() {
  const doc = POLICY_MASTER.RETURN_REFUND;
  return (
    <main className="policy-page">
      <h1 className="policy-title">{doc.title}</h1>
      <p className="policy-meta">시행: {doc.effective_at} · {doc.version}</p>
      {doc.sections.map((s) => (
        <section key={s.heading} className="policy-section">
          <h2>{s.heading}</h2>
          {s.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
        </section>
      ))}
      <p className="policy-meta">관련 문서: <a href="/policies/shipping">배송 안내</a> · <a href="/terms">이용약관 제5조 (청약철회·반품·환불)</a></p>
    </main>
  );
}
