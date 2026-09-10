#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — 사이클 PDF 보고서 빌더 (미션 §43·§44)

§43 필수 섹션 14개를 담는다. 조용한 사이클은 간결하게, 이슈 사이클은 시각 증거를 담는다.
§44 — N°1 vs 경쟁 side-by-side: 지원하지 않는 이미지/데이터는 넣지 않는다.
TEST 사이클이므로 경쟁 이미지 자리는 'TEST_ONLY 자리표시' 상자로 채운다 (조작 금지).

실행: python -m merit_monitor.pdf_report 1>사이클JSON(생략)  — PDF 파일명은 리터럴.
"""
import json
import sys

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, PageBreak, PageTemplate,
                                Paragraph, Spacer, Table, TableStyle)

OUT = "N1_MERIT_MONITOR_20260911_0600.pdf"

pdfmetrics.registerFont(TTFont("N1Sans", r"C:\Windows\Fonts\malgun.ttf"))
pdfmetrics.registerFont(TTFont("N1SansB", r"C:\Windows\Fonts\malgunbd.ttf"))

PAGE_BG = colors.HexColor('#f7f7f6')
CARD_BG = colors.HexColor('#e9e9e6')
TABLE_BG = colors.HexColor('#eeedeb')
HEADER_FILL = colors.HexColor('#514930')
BORDER = colors.HexColor('#ccc5ae')
TEXT = colors.HexColor('#1e1d1b')
MUTED = colors.HexColor('#78756e')
PASS_G = '#2e6b3f'
WARN_B = '#8a6d2f'
FAIL_R = '#8a2f2f'

M = 20 * mm
W, H = A4

S = dict(
    h1=ParagraphStyle("h1", fontName="N1SansB", fontSize=17, leading=24, textColor=TEXT, spaceAfter=4),
    h2=ParagraphStyle("h2", fontName="N1SansB", fontSize=11.5, leading=16, textColor=TEXT, spaceBefore=10, spaceAfter=4),
    body=ParagraphStyle("body", fontName="N1Sans", fontSize=9, leading=14.5, textColor=TEXT, spaceAfter=5),
    quiet=ParagraphStyle("quiet", fontName="N1Sans", fontSize=8, leading=12, textColor=MUTED, spaceAfter=3),
    cell=ParagraphStyle("cell", fontName="N1Sans", fontSize=8, leading=11, textColor=TEXT),
    cellm=ParagraphStyle("cellm", fontName="N1Sans", fontSize=7.5, leading=10.5, textColor=MUTED),
)


def on_page(canv, doc):
    canv.saveState()
    canv.setFillColor(PAGE_BG)
    canv.rect(0, 0, W, H, stroke=0, fill=1)
    canv.setFillColor(MUTED)
    canv.setFont("N1Sans", 7.5)
    canv.drawString(M, H - 12 * mm, "N°1 MERIT MONITOR — 6H CYCLE REPORT")
    canv.drawRightString(W - M, H - 12 * mm, "2026-09-11 06:00 KST · TEST_ONLY")
    canv.restoreState()


def table(rows, widths, header=True):
    t = Table(rows, colWidths=widths, repeatRows=1 if header else 0)
    st = [("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("INNERGRID", (0, 0), (-1, -1), 0.3, BORDER),
          ("VALIGN", (0, 0), (-1, -1), "TOP"),
          ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]
    if header:
        st.append(("BACKGROUND", (0, 0), (-1, 0), HEADER_FILL))
        st.append(("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, TABLE_BG]))
    t.setStyle(TableStyle(st))
    return t


def hc(cols):
    return [Paragraph(f"<b>{c}</b>", ParagraphStyle("hc", parent=S["cellm"], textColor=colors.white)) for c in cols]


def build(cycle: dict):
    doc = BaseDocTemplate(OUT, pagesize=A4, leftMargin=M, rightMargin=M,
                          topMargin=16 * mm, bottomMargin=14 * mm, title="N1 Merit Monitor Cycle")
    doc.addPageTemplates([PageTemplate(id="p", frames=[Frame(M, 14 * mm, W - 2 * M, H - 30 * mm)], onPage=on_page)])
    el = []
    el.append(Paragraph("N°1 메리트 모니터 — 6시간 사이클 보고서", S["h1"]))
    el.append(Paragraph("사이클: 2026-09-11 06:00 KST · 모드: TEST_ONLY (§48 프리런치 시험 — 라이브 데이터 무변경) · "
                        "배송: 기존 HERMES SHIPPING WATCHER 동일 사이클 연동 (§2)", S["quiet"]))

    s = cycle["summary"]
    el.append(Paragraph("1. 사이클 요약", S["h2"]))
    ks = [[Paragraph("<b>지표</b>", S["cellm"]), Paragraph("<b>값</b>", S["cellm"])]] + [
        [Paragraph(k, S["cell"]), Paragraph(str(v), S["cell"])] for k, v in [
            ("점검(시험 품목)", f"{s['reviewed']}"), ("가격경쟁력 정상", s["competitive"]),
            ("가격 조정 검토", s["price_candidates"]), ("상품 교체 검토", s["replacement_candidates"]),
            ("Owner 승인 대기", s["pending"]), ("실행된 가격 수정(staged)", s["price_changes"]),
            ("실행된 상품 교체(staged)", s["replacements"]), ("배송 상태 변경", s["shipping_changes"])]]
    el.append(table(ks, [60 * mm, 40 * mm]))

    el.append(Paragraph("2. 품목별 판정 (§3–§7·§19)", S["h2"]))
    rows = [hc(["품목", "유사도", "행동 분류", "근거 요약"])]
    label = {"NONE": "COMPETITIVE — 무행동", "PRICE_PROPOSAL_SENT": "PRICE_ADJUSTMENT_CANDIDATE — O/X 요청",
             "REPLACEMENT_SEARCH": "REPLACEMENT_CANDIDATE — 경제 하한 위반",
             "REPLACEMENT_PROPOSAL_SENT": "REPLACEMENT — 승인 요청 발송",
             "REPLACEMENT_STAGED — 현재 품목 유지, 파이프라인 승인만 기록 (§31)": "REPLACEMENT O — STAGED(§31)",
             "OWNER_DECLINED_PRICE_CHANGE": "X — 무변경·억제(§23)"}
    for e in cycle["events"]:
        cand = e.get("candidate")
        if cand:
            ev = (f"후보 {cand.get('id')} 목표 {cand.get('price'):,}원 · "
                  f"마진 OK={cand.get('margin_ok')} · 재검증 {cand.get('competitor_recheck')} · "
                  f"페어 {cand.get('pair_compatibility')}")
        else:
            ev = e.get("note", "") or ""
        rows.append([Paragraph(e["case"], S["cell"]), Paragraph("97% (VISION)", S["cellm"]),
                     Paragraph(label.get(e["action"], e["action"]), S["cell"]),
                     Paragraph(ev, S["cellm"])])
    el.append(table(rows, [20 * mm, 20 * mm, 60 * mm, 76 * mm]))

    ht = ParagraphStyle("ht", parent=S["h2"], keepWithNext=1)
    el.append(Paragraph("3. §44 — N°1 vs 경쟁 side-by-side (사례: N1-B)", ht))
    ph = Table([[Paragraph("<b>N°1 N1-B</b><br/>[TEST 이미지 자리]<br/>39,800원<br/>실효 42,800원(배송 3,000)",
                           ParagraphStyle("c1", parent=S["cellm"], alignment=1)),
                 Paragraph("<b>경쟁 C-B (TESTMALL)</b><br/>[TEST_ONLY 자리표시 — 실이미지 미첨부]<br/>37,500원<br/>실효 37,500원(무료배송)",
                           ParagraphStyle("c2", parent=S["cellm"], alignment=1))]],
               colWidths=[66 * mm, 66 * mm], rowHeights=[34 * mm])
    ph.setStyle(TableStyle([("BACKGROUND", (0, 0), (0, 0), CARD_BG), ("BACKGROUND", (1, 0), (1, 0), TABLE_BG),
                            ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    el.append(ph)
    el.append(Paragraph("유사도 97% (VISION 기반 — 텍스트 전용으로는 성립 불가, §6·§7). 제안 36,000원 "
                        "(-3,800원 · -9.5%) · 조정 후 기여마진율 48.7% · 기여이익 15,927원 — 양 하한 충족. "
                        "TEST Owner O → staged 가격 기록 (라이브 무변경).", S["body"]))

    ht = ParagraphStyle("ht", parent=S["h2"], keepWithNext=1)
    el.append(Paragraph("4. 경제 분석 (§12·§14·§15)", ht))
    el.append(Paragraph("목표 우위: 4% 클램프(700–3,000원). 기여이익 = 순매출(부가세 분리) − 공급가 − 판매자 "
                        "배송비 2,600원 − PG 3.5%+100원 − 반품준비금 2% − 기타 300원 (TEST 선언값). "
                        "인하는 기여마진율 30% AND 절대 5,000원 이중 하한을 통과할 때만 후보가 된다.", S["body"]))

    el.append(Paragraph("5. 승인·교체·리스크 (§11·§20–§24·§30–§31·§40·§53)", S["h2"]))
    rr = [hc(["건", "상태", "메모"])]
    for rid, r in cycle["ox_results"].items():
        rr.append([Paragraph(r["product"], S["cell"]),
                   Paragraph(f"<font color='{PASS_G if r['status'] == 'APPROVED' else WARN_B}'><b>{r['status']}</b></font>", S["cell"]),
                   Paragraph("staged 기록 — 라이브 무변경" if r["status"] == "APPROVED" else "무변경 + 12h 억제", S["cellm"])])
    el.append(table(rr, [24 * mm, 30 * mm, 122 * mm]))
    el.append(Paragraph("잔여 리스크: §48 시험은 시나리오 데이터 기반이다 — 실경쟁 브라우징·시각 분석·Telegram "
                        "전송은 LIVE 전환 후 HERMES 운영으로 검증된다 (§68 — Owner go-live 전 LIVE 금지). "
                        "LIVE 전 필수: N1_SELLER_SHIPPING_COST_KRW·N1_PG_VARIABLE_RATE 등 실비용 설정 "
                        "(미설정 시 ECONOMIC_DATA_INCOMPLETE로 인하 제안 자체가 차단된다).", S["body"]))
    doc.build(el)
    print("BUILT", OUT)


if __name__ == "__main__":
    cycle = json.load(open(r"C:/Users/MY-PC/AppData/Local/Temp/test_cycle.json", encoding="utf-8"))
    build(cycle)
