/**
 * GET /api/payment-channel — 고객 입금 안내에 정당하게 공개되는 계좌 정보만 제공 (§23).
 *
 * 단일 소스: lib/businessRules bankTransferConfig (env 오버라이드는 서버에서만).
 * 관련 없는 뱅킹 자격증명·내부 값은 포함하지 않는다. 무한 캐시 불가(계좌 변경 가능) —
 * no-store로 항상 서버 권위 값을 내려준다.
 */
import { NextResponse } from "next/server";
import { bankTransferConfig } from "@/lib/businessRules";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = bankTransferConfig();
  return NextResponse.json(
    {
      ok: true,
      method: "bank_transfer",
      bank: cfg.bank,
      account: cfg.account,
      holder: cfg.holder,
      window_hours: cfg.windowHours,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
