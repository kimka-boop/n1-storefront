# -*- coding: utf-8 -*-
"""
N°1 MONTHLY FINANCE REPORT PDF builder (Pre-PG Finance Mission §Q)
입력: python ops/build_monthly_finance_pdf.py <summary.json> <out.pdf>
요약 JSON은 lib/finance/monthlyClose.ts가 작성한다. 이 스크립트는 표기만 한다 —
수치를 재계산·창작하지 않는다. 모든 세액 표기는 summary가 준 라벨(ESTIMATED/UNKNOWN)을
그대로 쓴다.

보안: 경로 인자에서 마지막 파일명 성분만 취한 뒤 화이트리스트 정규식으로 검증하고,
허용 디렉터리(ops/reports)에 조립해 realpath 재검증한다. 원시 경로 문자열은 절대
파일 시스템 함수에 직접 넣지 않는다 — 경로 탐색은 구조적으로 불가능하다.
"""
import json
import os
import re
import sys

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

pdfmetrics.registerFont(TTFont("N1Sans", r"C:\Windows\Fonts\malgun.ttf"))
pdfmetrics.registerFont(TTFont("N1SansB", r"C:\Windows\Fonts\malgunbd.ttf"))

W, H = A4

APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALLOWED_DIR = os.path.realpath(os.path.join(APP_ROOT, "ops", "reports"))
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$")


def guard_path(raw, suffix):
    """마지막 성분만 추출 + 화이트리스트 검증 + 허용 디렉터리 조립 + realpath 재검증."""
    normalized = str(raw).replace("\\", "/")
    name = normalized.rsplit("/", 1)[-1].strip()
    if not SAFE_NAME.match(name):
        raise SystemExit(f"REJECTED: 파일명이 화이트리스트 정규식을 통과하지 못함: {name!r}")
    if not name.endswith(suffix):
        raise SystemExit(f"REJECTED: 허용되지 않는 확장자 ({suffix} 필요)")
    full = os.path.join(ALLOWED_DIR, name)
    real = os.path.realpath(full)
    if not real.startswith(ALLOWED_DIR + os.sep):
        raise SystemExit(f"REJECTED: 허용 디렉터리 밖 경로 ({ALLOWED_DIR})")
    return real


def won(v):
    if isinstance(v, str):
        return v
    return f"{int(v):,}원"


def main():
    if len(sys.argv) < 3:
        print("usage: build_monthly_finance_pdf.py <summary.json> <out.pdf>", file=sys.stderr)
        sys.exit(2)
    summary_path = guard_path(sys.argv[1], ".json")
    out_path = guard_path(sys.argv[2], ".pdf")
    with open(summary_path, "r", encoding="utf-8") as f:
        s = json.load(f)
    os.makedirs(ALLOWED_DIR, exist_ok=True)

    c = canvas.Canvas(out_path, pagesize=A4)
    y = H - 30 * mm

    def title(t, size=16):
        nonlocal y
        c.setFont("N1SansB", size)
        c.drawString(25 * mm, y, t)
        y -= size + 6

    def line(t, size=10, bold=False):
        nonlocal y
        if y < 30 * mm:
            c.showPage()
            y = H - 30 * mm
        c.setFont("N1SansB" if bold else "N1Sans", size)
        c.drawString(25 * mm, y, t)
        y -= size + 5

    title(f"N°1 월간 재무 보고서 — {s.get('period', 'UNKNOWN')}", 18)
    line("ESTIMATED — 확정 세액 아님 (모든 세액 표기는 추계)", 10, bold=True)
    y -= 4

    rows = [
        ("매출 (gross)", won(s.get("gross_sales", 0))),
        ("환불", won(s.get("refunds", 0))),
        ("순매출", won(s.get("net_sales", 0))),
        ("매입 (공급 원가)", won(s.get("purchases", 0))),
        ("공제불확실 매입 (별도 표시)", won(s.get("deduction_uncertain_purchases", 0))),
        ("경비", won(s.get("expenses", 0))),
        ("영업손익", won(s.get("operating_profit", 0))),
        ("ESTIMATED BUSINESS INCOME", won(s.get("estimated_business_income", 0))),
        ("ESTIMATED INCOME TAX RANGE", s.get("estimated_income_tax_range", "UNKNOWN")),
        ("ESTIMATED VAT", won(s.get("estimated_vat", "UNKNOWN"))),
        ("과세유형", s.get("taxpayer_type", "UNKNOWN")),
        ("가격 VAT 기준", s.get("vat_basis", "UNKNOWN")),
        ("현금영수증 발급 합계", won(s.get("cash_receipt_issued_total", 0))),
        ("은행입금(매칭) 합계", won(s.get("bank_deposit_matched_total", 0))),
        ("미매칭 은행 거래", f"{s.get('unmatched_bank_tx_count', 0)}건"),
        ("미증빙 비용", f"{s.get('no_evidence_expense_count', 0)}건"),
    ]
    for k, v in rows:
        line(f"{k}:  {v}")

    y -= 6
    line("비고", 11, bold=True)
    for n in s.get("notes", []):
        line(f"· {n}")
    line("생성: N1 finance_auto / PDF 증거 — 전송은 HERMES Master 권한 (제N조)")
    line("이 보고서는 원장(SALES_LEDGER·BANK_TRANSACTIONS·PURCHASES·EXPENSES)의 집계 표기이며,")
    line("원천증빙(은행·현금영수증사업자·세금계산서·주문DB)을 대체하지 않는다.")

    c.save()
    print(f"OK {out_path}")


if __name__ == "__main__":
    main()
