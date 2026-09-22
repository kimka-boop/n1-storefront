#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1_PRELAUNCH_FINAL_ACCEPTANCE_REV2.pdf 빌더 (Semantic Correction §40·§41)

§41 판정 규칙:
  - STRUCTURAL PRODUCT COUNT(20/20/20=60)와 RECOMMENDED PAIRING(동적 N쌍)을 구분한다.
  - PAIR_COUNT != 20을 실패로 표기하지 않는다.
  - 내부 차단잔여 시 PRELAUNCH_READY_WITH_EXTERNAL_DEPENDENCIES를 쓰지 않는다:
    supplier qualification 0/60 · why_this_product 27/60 · weekly evidence 워크플로 미완 · Telegram 미전송
  → REV2 판정: NOT_READY (페어 의미 정정과 무관한 내부 차단 잔존)

실행 위치: mission-20260909/
"""
import json

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, PageBreak, PageTemplate,
                                Paragraph, Spacer, Table, TableStyle)

OUT = "N1_PRELAUNCH_FINAL_ACCEPTANCE_REV2.pdf"
AUDIT = json.load(open("collection_audit/semantic_audit.json", encoding="utf-8"))
GATES = json.load(open("collection_audit/release_gate_test_results.json", encoding="utf-8"))["results"]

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
    kicker=ParagraphStyle("kicker", fontName="N1SansB", fontSize=8.5, leading=13, textColor=MUTED, spaceAfter=4),
    h1=ParagraphStyle("h1", fontName="N1SansB", fontSize=19, leading=26, textColor=TEXT, spaceBefore=6, spaceAfter=3),
    h2=ParagraphStyle("h2", fontName="N1SansB", fontSize=12.5, leading=18, textColor=TEXT, spaceBefore=12, spaceAfter=5),
    body=ParagraphStyle("body", fontName="N1Sans", fontSize=9.5, leading=16, textColor=TEXT, spaceAfter=6),
    quiet=ParagraphStyle("quiet", fontName="N1Sans", fontSize=8.5, leading=13, textColor=MUTED, spaceAfter=4),
    cell=ParagraphStyle("cell", fontName="N1Sans", fontSize=8.2, leading=11.5, textColor=TEXT),
    cellm=ParagraphStyle("cellm", fontName="N1Sans", fontSize=7.6, leading=10.5, textColor=MUTED),
)


def on_page(canv, doc):
    canv.saveState()
    canv.setFillColor(PAGE_BG)
    canv.rect(0, 0, W, H, stroke=0, fill=1)
    canv.setFillColor(MUTED)
    canv.setFont("N1Sans", 7.5)
    canv.drawString(M, H - 12 * mm, "N°1 — PRELAUNCH FINAL ACCEPTANCE REV2")
    canv.drawRightString(W - M, H - 12 * mm, "2026-09-11 · semantic correction")
    canv.restoreState()


def table(rows, widths, header=True):
    t = Table(rows, colWidths=widths, repeatRows=1 if header else 0)
    t.setStyle(TableStyle([
        ("ROWBACKGROUNDS", (0, 1 if header else 0), (-1, -1), [colors.white, TABLE_BG]),
        ("BACKGROUND", (0, 0), (-1, 0), HEADER_FILL) if header else ("BOX", (0, 0), (-1, -1), 0.5, BORDER),
        ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("INNERGRID", (0, 0), (-1, -1), 0.3, BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 3.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
    ]))
    return t


def build():
    doc = BaseDocTemplate(OUT, pagesize=A4, leftMargin=M, rightMargin=M,
                          topMargin=16 * mm, bottomMargin=14 * mm,
                          title="N1 Prelaunch Final Acceptance REV2")
    doc.addPageTemplates([PageTemplate(id="p", frames=[Frame(M, 14 * mm, W - 2 * M, H - 30 * mm, id="f")], onPage=on_page)])
    el = []
    st = AUDIT["structure"]

    # ── 표지·판정 ──
    el.append(Paragraph("N°1 PRELAUNCH ACCEPTANCE", ParagraphStyle("c", parent=S["h1"], fontSize=24, leading=32)))
    el.append(Paragraph("REV2 — 시맨틱 정정 반영 최종 판정 (§40·§41)", S["h1"]))
    el.append(Paragraph("2026-09-11 · 본 REV2는 이전 수용 보고서의 “20 Outfits 미달” 해석을 대체한다 (§30)", S["quiet"]))
    el.append(Spacer(1, 8))
    el.append(Paragraph(
        f"<font color='{FAIL_R}'><b>FINAL VERDICT: NOT_READY</b></font><br/>"
        "내부 차단이 잔존한다(공급사 자격 0/60 · why_this_product 27/60 · 주간 증거 워크플로 미완 · "
        "Telegram 전송 미완). 내부 차단 잔존 시 조건부 준비 표현(PRELAUNCH_READY_WITH_EXTERNAL_DEPENDENCIES)은 "
        "사용하지 않는다 (§41). <b>단, 이 판정은 추천 코디 17쌍과는 무관하다</b> — 페어 수는 실패 조건이 아니다.", S["body"]))
    el.append(PageBreak())

    # ── 1. 시맨틱 정정 요약 (§30) ──
    el.append(Paragraph("1. 이전 수용 보고서 정정 (§30)", S["h2"]))
    el.append(Paragraph("이전 보고서는 “17 추천 페어”를 “20 Outfit 목표 미달”로 기술했다. Owner 확정에 따르면 “20”은 "
                        "<b>성별별 피스 수</b>였다. 올바른 해석: <b>제품 구조 20 MEN + 20 WOMEN + 20 GENDERLESS = 60</b>, "
                        "<b>페어링 결과 17 추천 코디</b> — 서로 다른 두 사실이다. 따라서 17쌍이라는 이유만으로 카탈로그가 "
                        "NOT_READY였던 것은 아니며, 본 REV2는 그 해석을 공식 대체한다.", S["body"]))
    st_rows = [[Paragraph("<b>개념</b>", S["cellm"]), Paragraph("<b>정의</b>", S["cellm"]),
                Paragraph("<b>현재값</b>", S["cellm"]), Paragraph("<b>판정 성격</b>", S["cellm"])]]
    for name, defi, val, nat in [
        ("TOTAL_PIECES", "컬렉션 전체 피스", f"{st['TOTAL']['count']}/60", "하드 불변식"),
        ("MEN_PIECES", "남성 피스", f"{st['MEN']['count']}/20", "하드 불변식"),
        ("WOMEN_PIECES", "여성 피스", f"{st['WOMEN']['count']}/20", "하드 불변식"),
        ("GENDERLESS_PIECES", "젠더리스 피스", f"{st['GENDERLESS']['count']}/20", "하드 불변식"),
        ("RECOMMENDED_PAIR_COUNT", "유효 추천 코디 수 — 파생값", "17쌍", "정보 제공용 — 목표 없음"),
    ]:
        st_rows.append([Paragraph(name, S["cell"]), Paragraph(defi, S["cell"]),
                        Paragraph(val, S["cell"]),
                        Paragraph(nat, S["cellm"])])
    el.append(table(st_rows, [44 * mm, 52 * mm, 26 * mm, 54 * mm]))
    el.append(Paragraph(f"구조 판정: <b>{st['verdict']}</b> — 페어 수와 무관하게 성립 (§19)", S["quiet"]))

    # ── 2. 감사 요약 ──
    el.append(Paragraph("2. 전수 재감사 결과 (§5·§14·§18)", S["h2"]))
    sm = AUDIT["summary"]
    a_rows = [[Paragraph("<b>항목</b>", S["cellm"]), Paragraph("<b>결과</b>", S["cellm"]),
               Paragraph("<b>판정</b>", S["cellm"]), Paragraph("<b>비고</b>", S["cellm"])]]
    for item, res, verdict, note, col in [
        ("구조 20/20/20=60", f"{st['MEN']['count']}/{st['WOMEN']['count']}/{st['GENDERLESS']['count']} = {st['TOTAL']['count']}",
         "PASS", "§19 — STRUCTURAL PRODUCT COUNT", PASS_G),
        ("트렌드 증거 체인", f"{sm['trend_evidence_pass']}/60", "PASS", "클러스터→증거(73)→출처 역추적", PASS_G),
        ("why_this_product", f"{sm['why_pass']}/60", "REPAIR", f"중복 템플릿 {sm['why_repair_duplicated']}건 (§10)", WARN_B),
        ("공급사 자격", f"{sm['supplier_qualified']}/60 QUALIFIED", "BLOCKED", "UNVERIFIED 60 — 채널 온보딩 선행 (§17)", FAIL_R),
        ("추천 코디 품질", f"{sm['pairs_pass']} PASS / {sm['pairs_repair']} REPAIR / {sm['pairs_removed_below_threshold']} REMOVE",
         "REPAIR", f"active {sm['pairs_active']}쌍 · 클러스터 주석 보충 대상", WARN_B),
    ]:
        a_rows.append([Paragraph(item, S["cell"]), Paragraph(res, S["cell"]),
                       Paragraph(f"<font color='{col}'><b>{verdict}</b></font>", S["cell"]),
                       Paragraph(note, S["cellm"])])
    el.append(table(a_rows, [34 * mm, 40 * mm, 22 * mm, 80 * mm]))

    # ── 3. 릴리즈 게이트·음성시험 ──
    el.append(Paragraph("3. 릴리즈 게이트 시험 (§35 음성 · §36 양성)", S["h2"]))
    exp = {"A": ("HOLD", "성별 피스 불균형 19/21/20 — 총합 60이어도 HOLD"),
           "B": ("HOLD", "증거 1건 누락 → HOLD"),
           "C": ("HOLD", "공급사 자격 보류 → HOLD"),
           "D": ("READY", "17쌍 + 나머지 완전 → 실패 아님 (§35 CASE D)"),
           "E": ("READY", "0쌍 → 머천다이징 경고만 (§35 CASE E)"),
           "F": ("HOLD", "Telegram 실패 → 미션 DONE 아님"),
           "G": ("HOLD", "UI 하드코딩 '20 Outfits' → SEMANTIC QA FAIL"),
           "POSITIVE": ("READY", "§36 WEEKLY_COLLECTION_READY (TEST_ONLY)")}
    g_rows = [[Paragraph("<b>케이스</b>", S["cellm"]), Paragraph("<b>기대</b>", S["cellm"]),
               Paragraph("<b>실측</b>", S["cellm"]), Paragraph("<b>시나리오</b>", S["cellm"])]]
    for k in ("A", "B", "C", "D", "E", "F", "G", "POSITIVE"):
        r = GATES[k]
        e = exp[k][0]
        okc = PASS_G if r["release"] == e else FAIL_R
        g_rows.append([Paragraph(f"CASE {k}", S["cell"]), Paragraph(e, S["cell"]),
                       Paragraph(f"<font color='{okc}'><b>{r['release']}</b></font>", S["cell"]),
                       Paragraph(exp[k][1], S["cellm"])])
    el.append(table(g_rows, [26 * mm, 24 * mm, 24 * mm, 102 * mm]))
    el.append(Paragraph("현 라이브 상태 게이트: HOLD — 사유는 why 미완(33건)·공급사 0/60·PDF/Telegram 체인 미완. "
                        "페어 수는 HOLD 사유에 포함되지 않는다.", S["quiet"]))
    el.append(PageBreak())

    # ── 4. 내부 차단 잔존 ──
    el.append(Paragraph("4. 잔존 내부 차단 (§31 — 과잉 교정 금지)", S["h2"]))
    el.append(Paragraph("페어 의미 정정이 사이트를 준비 완료로 만들지는 않는다. 다음 내부 차단이 잔존한다:", S["body"]))
    b_rows = [[Paragraph("<b>차단</b>", S["cellm"]), Paragraph("<b>상태</b>", S["cellm"]),
               Paragraph("<b>해제 조건</b>", S["cellm"])]]
    for blk, stat, fix in [
        ("공급사 드롭십 자격", "UNVERIFIED 60 — 발행·프로모션 동결 유지",
         "오너클랜/도매매 온보딩 → 상품 단위 거래구조 증거 → 게이트 재판정"),
        ("why_this_product 중복", "27/60 PASS (33건 템플릿 중복)",
         "HERMES MD 주간 수선 — 품목별 고유 사유 재생성"),
        ("페어 클러스터 주석", "17쌍 중 9쌍 trend_clusters 미표기",
         "pairs 주석 보강 — 재계산 스왑은 자격화 후 재요청"),
        ("주간 증거 워크플로", "재구성 PDF는 생성 — 주간 상시화 계약 대기",
         "N1_WEEKLY_EVIDENCE_REPORT_CONTRACT.md → HERMES 주간 스케줄 등록"),
        ("Telegram 전송", "REPORT_DELIVERY_PENDING",
         "HERMES Master가 본문서·재구성 PDF를 Owner에게 전송 (§34·§40)"),
    ]:
        b_rows.append([Paragraph(blk, S["cell"]), Paragraph(stat, S["cell"]),
                       Paragraph(fix, S["cellm"])])
    el.append(table(b_rows, [36 * mm, 62 * mm, 78 * mm]))

    # ── 5. 판정 ──
    el.append(Paragraph("5. 최종 판정 (§41)", S["h2"]))
    el.append(Paragraph(
        f"<font color='{FAIL_R}'><b>REV2 VERDICT: NOT_READY</b></font><br/>"
        "STRUCTURAL PRODUCT COUNT: <b>PASS</b> (MEN 20 · WOMEN 20 · GENDERLESS 20 · TOTAL 60)<br/>"
        "RECOMMENDED PAIRING: <b>17 valid pairs</b> (동적 — 판정 대상 아님)<br/>"
        "PAIR_COUNT != 20은 실패로 표기하지 않았다 (§41).<br/>"
        "내부 차단 잔존으로 조건부 준비 표현은 사용하지 않았다 (§41).", S["body"]))
    el.append(Paragraph("다음 단계: ① 공급사 채널 온보딩(Owner/HERMES) ② 자격 증거 충전·게이트 재판정(ZCode) "
                        "③ why 수선·페어 주석(HERMES/ZCode) ④ 주간 워크플로 상시화·Telegram 전송(HERMES) — "
                        "이후 Acceptance REV3 재실행. 본 미션은 프로덕션 배포 없이 종결한다 (§43 PHASE 17).", S["quiet"]))
    doc.build(el)
    print("BUILT", OUT)


if __name__ == "__main__":
    build()
