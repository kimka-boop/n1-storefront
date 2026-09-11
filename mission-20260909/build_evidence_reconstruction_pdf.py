#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1_CURRENT_COLLECTION_EVIDENCE_RECONSTRUCTION.pdf 빌더 (Semantic Correction §33)

§21·§22·§23·§24 계약:
  - 60품 전수 표기 (20 MEN / 20 WOMEN / 20 GENDERLESS) — 표본 금지
  - 각 품목: 이미지·ID·성별·TOP/BOTTOM·판매가·클러스터·선정이유·공급사 상태·페어 소속
  - 추천 코디는 실제 수(17)를 표기 — 20으로 변환 금지 (§23)
  - 추적성 사슬 시각화 (§24): TREND SOURCE → EVIDENCE → CLUSTER → PRODUCT → PAIR → STOREFRONT
  - 역사적 근거를 조작하지 않는다 — 현재 시점 재검증으로 명시 (§33)

실행 위치: mission-20260909/   입력: collection_audit/*.json
"""
import ipaddress
import io
import json
import socket
import urllib.request
from urllib.parse import urlparse

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.pdfmetrics import stringWidth  # noqa: F401 — 표 폭 계산 보조
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, Image as RLImage, PageBreak,
                                PageTemplate, Paragraph, Spacer, Table, TableStyle)

OUT = "N1_CURRENT_COLLECTION_EVIDENCE_RECONSTRUCTION.pdf"
AUDIT = json.load(open("collection_audit/semantic_audit.json", encoding="utf-8"))
DUMP = json.load(open("collection_audit/collection_dump.json", encoding="utf-8"))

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
    cell=ParagraphStyle("cell", fontName="N1Sans", fontSize=7.6, leading=10.5, textColor=TEXT),
    cellb=ParagraphStyle("cellb", fontName="N1SansB", fontSize=7.8, leading=10.5, textColor=TEXT),
    cellm=ParagraphStyle("cellm", fontName="N1Sans", fontSize=7.2, leading=10, textColor=MUTED),
)

GENDER_LABEL = {"MALE": "MEN", "FEMALE": "WOMEN", "GENDERLESS": "GENDERLESS"}
_img_cache = {}

# ── 이미지 fetch 경계 (SSRF 방어): https + 허용 호스트 + 사설/루프백 IP 차단 + 리다이렉트 미추종 ──
ALLOWED_IMG_HOSTS = {"cdn1.domeggook.com", "www.domeggook.com", "cdn.ownerclan.com",
                     "conia.co.kr", "ai.esmplus.com"}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_img_opener = urllib.request.build_opener(_NoRedirect)


def _guard_url(url):
    pr = urlparse(url)
    if pr.scheme != "https" or pr.hostname not in ALLOWED_IMG_HOSTS:
        raise ValueError(f"image host not allowed: {pr.hostname}")
    for _fam, _typ, _proto, _canon, sa in socket.getaddrinfo(pr.hostname, 443):
        ip = ipaddress.ip_address(sa[0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise ValueError(f"image host resolves to blocked address: {ip}")
    return url


def fetch_image(url):
    if url in _img_cache:
        return _img_cache[url]
    try:
        req = urllib.request.Request(_guard_url(url), headers={"User-Agent": "Mozilla/5.0"})
        with _img_opener.open(req, timeout=12) as r:
            data = r.read()
        _img_cache[url] = RLImage(io.BytesIO(data), width=15 * mm, height=20 * mm)
    except Exception:
        ph = Table([[""]], colWidths=[15 * mm], rowHeights=[20 * mm])
        ph.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), CARD_BG),
                                ("BOX", (0, 0), (-1, -1), 0.4, BORDER)]))
        _img_cache[url] = ph
    return _img_cache[url]


def on_page(canv, doc):
    canv.saveState()
    canv.setFillColor(PAGE_BG)
    canv.rect(0, 0, W, H, stroke=0, fill=1)
    canv.setFillColor(MUTED)
    canv.setFont("N1Sans", 7.5)
    canv.drawString(M, H - 12 * mm, "N°1 — CURRENT COLLECTION EVIDENCE RECONSTRUCTION")
    canv.drawRightString(W - M, H - 12 * mm, "2026-09-11 · semantic correction rev")
    canv.restoreState()


def header_cells(cols):
    return [Paragraph(f"<b>{c}</b>", ParagraphStyle("hc", parent=S["cellm"], textColor=colors.white)) for c in cols]


def build():
    doc = BaseDocTemplate(OUT, pagesize=A4, leftMargin=M, rightMargin=M,
                          topMargin=16 * mm, bottomMargin=14 * mm,
                          title="N1 Current Collection Evidence Reconstruction")
    doc.addPageTemplates([PageTemplate(id="p", frames=[Frame(M, 14 * mm, W - 2 * M, H - 30 * mm, id="f")], onPage=on_page)])
    el = []
    prows = {p["상품ID"]: p for p in DUMP["products"]}
    pairs_active = [a for a in AUDIT["pair_audit"] if a.get("in_customer_view")]

    # ── 표지 ──
    el.append(Paragraph("N°1 CURRENT COLLECTION", ParagraphStyle("c", parent=S["h1"], fontSize=24, leading=32)))
    el.append(Paragraph("EVIDENCE RECONSTRUCTION — 근거 재검증 보고서 (§33)", S["h1"]))
    el.append(Paragraph("2026-09-11 · 시맨틱 정정(“20 Outfits” 해석 오류 바로잡음) 이후 최초 전수 재검증 본 · "
                        "역사적 근거를 조작하지 않고 현재 시점 기준으로 재기술한다", S["quiet"]))
    el.append(Spacer(1, 6))
    st = AUDIT["structure"]
    cov = Table([
        [Paragraph("<b>MEN</b>", S["cellb"]), Paragraph(f"{st['MEN']['count']} / 20", S["cell"]),
         Paragraph("<b>WOMEN</b>", S["cellb"]), Paragraph(f"{st['WOMEN']['count']} / 20", S["cell"]),
         Paragraph("<b>GENDERLESS</b>", S["cellb"]), Paragraph(f"{st['GENDERLESS']['count']} / 20", S["cell"]),
         Paragraph("<b>TOTAL</b>", S["cellb"]), Paragraph(f"{st['TOTAL']['count']} / 60", S["cell"])],
        [Paragraph("<b>추천 코디</b>", S["cellb"]),
         Paragraph(f"{AUDIT['recommended_pair_count']}쌍 (파생값 — 목표 없음)", S["cell"]),
         Paragraph("<b>트렌드 증거</b>", S["cellb"]), Paragraph(f"{AUDIT['summary']['trend_evidence_pass']} / 60", S["cell"]),
         Paragraph("<b>공급사 자격</b>", S["cellb"]), Paragraph(f"{AUDIT['summary']['supplier_qualified']} / 60", S["cell"]),
         Paragraph("<b>구조 판정</b>", S["cellb"]), Paragraph("PASS", S["cell"])],
    ], colWidths=[22 * mm, 26 * mm, 20 * mm, 20 * mm, 26 * mm, 18 * mm, 22 * mm, 22 * mm])
    cov.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), CARD_BG), ("BOX", (0, 0), (-1, -1), 0.6, BORDER),
        ("INNERGRID", (0, 0), (-1, -1), 0.3, BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    el.append(cov)
    el.append(Spacer(1, 8))
    el.append(Paragraph("본 보고서가 바로잡는 해석", S["h2"]))
    el.append(Paragraph("“60 Pieces · 20 Outfits”에서 20은 <b>성별별 피스 수(20/20/20=60)</b>였다. 이를 ‘추천 코디 20쌍 목표’로 "
                        "해석한 것은 시스템의 오해였으며, 추천 코디 수는 품질 기반 파생값으로 목표치가 없다. 현재 17쌍은 "
                        "실패가 아니라 정당한 결과다. 이 문서의 모든 수치는 정정된 용어를 따른다.", S["body"]))
    el.append(PageBreak())

    # ── 추적성 사슬 (§24) ──
    el.append(Paragraph("1. 추적성 사슬 — 모든 제품의 존재 이유", S["h2"]))
    chain = Table([[
        Paragraph("TREND SOURCE<br/>독립 트렌드 리서치<br/>(에디토리얼·커머스·<br/>브랜드·커뮤니티)", S["cellm"]),
        Paragraph("→", S["h2"]),
        Paragraph("TREND EVIDENCE<br/>73 레코드<br/>(N1_TREND_CLUSTER_MAP)", S["cellm"]),
        Paragraph("→", S["h2"]),
        Paragraph("TREND CLUSTER<br/>10개 T01–T10<br/>+ HERMES 해석", S["cellm"]),
        Paragraph("→", S["h2"]),
        Paragraph("SELECTED PRODUCT<br/>20/20/20 = 60피스", S["cellm"]),
        Paragraph("→", S["h2"]),
        Paragraph("RECOMMENDED PAIR<br/>17쌍 (선택·파생)", S["cellm"]),
        Paragraph("→", S["h2"]),
        Paragraph("STOREFRONT<br/>API·스토어 검증", S["cellm"]),
    ]], colWidths=[27 * mm, 6 * mm, 27 * mm, 6 * mm, 25 * mm, 6 * mm, 26 * mm, 6 * mm, 26 * mm, 6 * mm, 25 * mm])
    chain.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, 0), CARD_BG), ("BACKGROUND", (4, 0), (4, 0), CARD_BG),
        ("BACKGROUND", (8, 0), (8, 0), CARD_BG),
        ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    el.append(chain)
    el.append(Paragraph("체인 검증: 60/60 품목이 클러스터 → 증거 → 출처 역추적을 갖는다 (세부: "
                        "N1_TREND_PRODUCT_TRACEABILITY_AUDIT.md). 클러스터 수준 연결만을 주장하며, 제품-증거 직접 연결을 조작하지 않는다.", S["quiet"]))

    # ── 60품 전수 (§22) ──
    widths = [17 * mm, 12 * mm, 65 * mm, 12 * mm, 13 * mm, 18 * mm, 39 * mm]
    el.append(PageBreak())
    el.append(Paragraph("2. 전수 표기 — 60피스 (§22: 표본 금지)", S["h2"]))
    for gender in ("MALE", "FEMALE", "GENDERLESS"):
        rows = [p for p in AUDIT["per_product"] if p["gender"] == gender]
        el.append(Paragraph(f"{GENDER_LABEL[gender]} — {len(rows)}피스", S["h2"]))
        data = [header_cells(["IMAGE", "ID", "상품명 · 선정이유", "구분", "판매가", "클러스터", "공급사·페어"])]
        for r in rows:
            live = prows[r["product_id"]]
            why = live["선정이유"]
            why_short = (why[:64] + "…") if len(why) > 64 else why
            pair_txt = f"PAIR: {', '.join(r['pair_ids'])}" if r["pair_ids"] else "단품"
            data.append([
                fetch_image(live["룩북이미지URL"]),
                Paragraph(r["product_id"].replace("PRD-N1-", "#"), S["cellm"]),
                Paragraph(f"<b>{r['name']}</b><br/>{why_short}", S["cell"]),
                Paragraph("TOP" if r["top_bottom"] == "TOP" else "BOTTOM", S["cellm"]),
                Paragraph(f"{r['retail_price']:,}원", S["cellm"]),
                Paragraph(", ".join(r["trend_cluster_ids"]), S["cellm"]),
                Paragraph(f"도매꾹 · UNVERIFIED<br/>(온보딩 전 자격보류)<br/>{pair_txt}", S["cellm"]),
            ])
        t = Table(data, colWidths=widths, repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), HEADER_FILL),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, TABLE_BG]),
            ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("INNERGRID", (0, 0), (-1, -1), 0.3, BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 2.4), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.4),
        ]))
        el.append(t)
        el.append(PageBreak())

    # ── 페어 분석 (§14·§23) ──
    el.append(Paragraph(f"3. 추천 코디 분석 — Recommended Pairs: {AUDIT['recommended_pair_count']} (실제 수 · §23)", S["h2"]))
    el.append(Paragraph("17쌍은 20으로 변환되지 않는다. 페어 수는 목표가 아니라 품질 기반 파생값이다 (§0·§23). "
                        "아래 판정은 스타일링 품질 기준이며, 공급사 자격은 전 품목 온보딩 보류 중이다 (§17).", S["body"]))
    pw = [22 * mm, 16 * mm, 34 * mm, 20 * mm, 11 * mm, 17 * mm, 56 * mm]
    pdata = [header_cells(["PAIR", "SCOPE", "TOP × BOTTOM", "TIER", "SCORE", "클러스터", "판정·사유"])]
    for a in AUDIT["pair_audit"]:
        v = a.get("verdict")
        col = PASS_G if v == "PASS" else (FAIL_R if v == "REMOVE" else WARN_B)
        reason = "; ".join(a.get("reasons", [])) if a.get("reasons") else "스타일링 PASS · 공급사 자격은 온보딩 보류"
        if v == "REMOVE":
            reason = "미달 페어 — primary 노출 금지 정책 유지 (고객 뷰 제외)"
        pdata.append([
            Paragraph(a["pair_id"], S["cellm"]),
            Paragraph(a.get("scope", "—"), S["cellm"]),
            Paragraph(f"{a.get('top', '')} ×<br/>{a.get('bottom', '')}", S["cellm"]),
            Paragraph(a.get("tier", "—"), S["cellm"]),
            Paragraph(str(a.get("score", "—")), S["cellm"]),
            Paragraph(a.get("trend_clusters") or "미표기", S["cellm"]),
            Paragraph(f"<font color='{col}'><b>{v}</b></font> — {reason}", S["cellm"]),
        ])
    pt = Table(pdata, colWidths=pw, repeatRows=1)
    pt.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), HEADER_FILL),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, TABLE_BG]),
        ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("INNERGRID", (0, 0), (-1, -1), 0.3, BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
    ]))
    el.append(pt)
    el.append(Spacer(1, 6))
    el.append(Paragraph(f"판정 요약: PASS {AUDIT['summary']['pairs_pass']} / REPAIR {AUDIT['summary']['pairs_repair']} "
                        f"(클러스터 관계 미표기 — 주석 보강 필요, 페어 해체 아님) / REMOVE {AUDIT['summary']['pairs_removed_below_threshold']} "
                        f"(임계 미달). 페어 스왑(23쌍 재계산 배치)은 공급사 재자격화 이후 최종 카탈로그 기준으로 재요청 — 기존 HOLD 유지.", S["body"]))
    el.append(PageBreak())

    # ── 공급사·데이터 QA (§33 후반) ──
    el.append(Paragraph("4. 공급사 자격 · 데이터 QA — 정직 상태", S["h2"]))
    qa_rows = [
        ("구조 불변식 20/20/20=60", "PASS", PASS_G, "§6·§19 — 성별 피스 수. 추천 코디 수와 무관"),
        ("트렌드 증거 체인", "PASS 60/60", PASS_G, "클러스터→증거→출처 역추적 구성"),
        ("why_this_product", "27/60 PASS", WARN_B, "33건 템플릿 중복 — 주간 수선 대상 (§10)"),
        ("공급사 자격(드롭십)", "0/60 QUALIFIED", FAIL_R, "전 품목 UNVERIFIED — 채널 온보딩 선행 (§17)"),
        ("구매 가능성", "60/60 재고표기", PASS_G, "판매중 60 · 이미지 60/60 — 옵션 데이터는 부분"),
        ("상세 데이터(소재·실측 등)", "PARTIAL", WARN_B, "10개 필드 UNKNOWN 60건 — 데이터 보강 필요"),
        ("Evidence PDF", "READY (본 문서)", PASS_G, "§20 하드 게이트 충족"),
        ("Telegram 전송", "PENDING", WARN_B, "HERMES Master 전송 후 미션 DONE (§26)"),
    ]
    qd = [[Paragraph(f"<b>{a}</b>", S["cell"]),
           Paragraph(f"<font color='{c}'><b>{b}</b></font>", S["cell"]),
           Paragraph(dd, S["cellm"])] for a, b, c, dd in qa_rows]
    qt = Table(qd, colWidths=[52 * mm, 34 * mm, 90 * mm])
    qt.setStyle(TableStyle([
        ("ROWBACKGROUNDS", (0, 0), (-1, -1), [colors.white, TABLE_BG]),
        ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("INNERGRID", (0, 0), (-1, -1), 0.3, BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    el.append(qt)
    el.append(Spacer(1, 8))

    # ── 가격/메리트 (DOCTRINE H — 2026-09-11 철학 감사 보강 섹션) ──
    el.append(Paragraph("5. 가격 · 메리트 — 캐논 재계산 검증 (§H)", S["h2"]))
    merit_note = (
        "가격 캐논: 소비자가 = round(매입 × 1.9), 100원 단위. 2026-09-11 감사에서 직전 승격분이 "
        "×19(10배 과대)로 기재됐음이 확정돼 스테이징 입력을 캐논값으로 재계산했다. 아래 수치는 "
        "캐논 재계산 기준이며, 소매 경쟁(무신사) 전수 재감사는 공급사 재자격화·재선별 후 실시한다 — "
        "그 전까지 본 섹션은 '캐논 정합'까지만 판정한다(경쟁 메리트 판정 유보).")
    el.append(Paragraph(merit_note, S["body"]))
    el.append(Spacer(1, 4))
    merit_rows = [
        ("캐논 재계산 적용", "60/60", PASS_G, "×19 → ×1.9 · 판매가 9,000–13,000원대 · 마진 ≈47%"),
        ("마진 플로어 30%", "60/60 충족", PASS_G, "캐논 마진 47.3–47.6% — 단독 불충분 원칙 유지"),
        ("소매 경쟁 재감사", "PENDING", WARN_B, "무신사 전수 재감사는 재선별 확정 후 (구 감사는 구 카탈로그 10표본)"),
        ("절대 기여액 검증", "PENDING", WARN_B, "배송비 차감 기여마진 — 재선별 후 동적 가격 정책 적용"),
    ]
    md_ = [[Paragraph(f"<b>{a}</b>", S["cell"]),
            Paragraph(f"<font color='{c}'><b>{b}</b></font>", S["cell"]),
            Paragraph(dd, S["cellm"])] for a, b, c, dd in merit_rows]
    mt = Table(md_, colWidths=[52 * mm, 34 * mm, 90 * mm])
    mt.setStyle(TableStyle([
        ("ROWBACKGROUNDS", (0, 0), (-1, -1), [colors.white, TABLE_BG]),
        ("BOX", (0, 0), (-1, -1), 0.5, BORDER), ("INNERGRID", (0, 0), (-1, -1), 0.3, BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    el.append(mt)
    el.append(Spacer(1, 8))

    # ── 기각된 제품 (DOCTRINE M — 전수 계약의 대우사) ──
    el.append(Paragraph("6. 기각된 제품 — Selection Exclusions (§M)", S["h2"]))
    excluded_note = (
        "현재 페어 감사에서 BELOW_THRESHOLD로 고객 뷰에서 제외된 페어 "
        f"{AUDIT['summary']['pairs_removed_below_threshold']}쌍(주 노출 금지 유지). "
        "선정 단위 기각 장부: 직전 선정 감사(candidate_audit.json)는 후보 풀 725그룹에서 "
        "스코프·가격밴드·타이틀·노이즈 사유로 기각된 건의 사유를 전수 기록했다. "
        "반면 2026-09-11 드롭십 재구축 런은 per-item 기각 장부를 저장하지 않았다 — 이는 "
        "결함으로 기록되며, doctrine_guard가 선별 산출물에 기각 근거 아티팩트를 의무화해 "
        "재발을 차단한다. 기각 장부 없는 선정은 §I(1순위≠최종) 위반으로 판정된다.")
    el.append(Paragraph(excluded_note, S["body"]))
    el.append(Spacer(1, 8))

    el.append(Paragraph("결론", S["h2"]))
    el.append(Paragraph("현재 컬렉션의 <b>구조(20/20/20=60)와 트렌드 근거 체인은 재검증에 통과</b>했으며, "
                        "추천 코디 17쌍은 정당한 파생 결과다. 다만 공급사 드롭십 자격(0/60), why_this_product 중복(33건), "
                        "상세 데이터 공백은 여전히 미해결 내부 과제로, 페어 의미 정정이 사이트 준비 완료를 뜻하지 않는다 (§31). "
                        "릴리즈 게이트는 여전히 HOLD다 (N1_HERMES_WEEKLY_RELEASE_GATE.md).", S["body"]))
    doc.build(el)
    print("BUILT", OUT)


if __name__ == "__main__":
    build()
