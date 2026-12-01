import type { Metadata } from "next";
import { businessIdentity, isConfigured, PENDING_LABEL } from "@/lib/businessIdentity";
import { POLICY_MASTER } from "@/lib/policies/policyMaster";

export const metadata: Metadata = {
  title: "개인정보처리방침 — N°1",
  description: "N°1 개인정보처리방침",
};

/**
 * 개인정보처리방침 (2026-09-12 미션 §26·§27) — 서비스가 실제로 수집하는 항목·목적·
 * 제3자 제공(공급사 직배송)을 정직하게 기술한다. 법정 등록 정보는 businessIdentity
 * 단일 소스에서 렌더하며, 미구성 값은 "기입 예정"으로만 표기한다 (§28).
 */
export default function PrivacyPage() {
  const id = businessIdentity();
  const officer = isConfigured(id.privacyOfficerName) ? id.privacyOfficerName : PENDING_LABEL;
  const contact = isConfigured(id.customerServiceEmail) ? id.customerServiceEmail : PENDING_LABEL;



  const doc = POLICY_MASTER.PRIVACY;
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
      <section className="policy-section">
        <h2>개인정보 보호책임자 (동적 정보)</h2>
        <p>보호책임자: {officer} · 문의: {contact}</p>
        <p>상호: {id.businessName} · 대표자: {id.representativeName} · 사업자등록번호: {isConfigured(id.businessRegistrationNumber) ? id.businessRegistrationNumber : PENDING_LABEL}</p>
      </section>
    </main>
  );
}
