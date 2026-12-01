import type { Metadata } from "next";
import { businessIdentity, isConfigured, PENDING_LABEL } from "@/lib/businessIdentity";
import { POLICY_MASTER } from "@/lib/policies/policyMaster";

export const metadata: Metadata = {
  title: "이용약관 — N°1",
  description: "N°1 이용약관",
};

/**
 * 이용약관 (2026-09-12 미션 §26 제정 · §10-B 2026-09-14 소스화)
 * 본문은 lib/policies/policyMaster POLICY_MASTER.TERMS 단일 소스를 렌더한다 —
 * 컴포넌트에 정책 문구를 두지 않는다. 사업자 식별 정보만 businessIdentity에서
 * 동적으로 렌더하며, 미구성 값은 "기입 예정"으로 표기한다 (가짜 값 금지).
 */
export default function TermsPage() {
  const id = businessIdentity();
  const reg = isConfigured(id.businessRegistrationNumber) ? id.businessRegistrationNumber : PENDING_LABEL;
  const doc = POLICY_MASTER.TERMS;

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
      <section className="policy-section" id="seller">
        <h2>판매자 (사업자) 정보</h2>
        <p>
          상호: {id.businessName} · 대표자: {id.representativeName} · 사업자등록번호: {reg}
        </p>
        <p>주소: {id.businessAddress}</p>
      </section>
    </main>
  );
}
