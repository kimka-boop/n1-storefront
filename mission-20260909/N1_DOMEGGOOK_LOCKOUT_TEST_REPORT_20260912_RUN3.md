# N1_DOMEGGOOK_LOCKOUT_TEST_REPORT_20260912_RUN3.md

> **도매꾹 소스 잠금 진단 RUN3 — Owner 재지시 이행 (2026-09-12 저녁)**
> 실행: ZCode · 카탈로그 재구빌드 **미수행** · 도매꾹 발견 호출 **0회** · Sheet 기록 **0건**
> RUN2(17:57) 대비 신규: 잠금 강제 잔여 구멍(RC-6) 5경로 폐쇄 · DOMEMAE 구조 판정 실측 ·
> 라이브 카탈로그 60/60 잠금 호스트 출처 기계 확인 · 신규 실측 추출 121건

---

## 1. 정확 카운트 (요구 양식)

| 항목 | N |
| --- | --- |
| NON-DOMEGGOOK suppliers searched | **4** — OWNERCLAN_DROPSHIP · CONIA_DROPSHIP · DOMEMAE_DROPSHIP(실측→구조적 배제, §4) · VVIC(도달 확인→추출 보류, 사유 §4) |
| NON-DOMEGGOOK suppliers successfully extracted | **2 / 2** (오너클랜 103건 · conia 18건, **에러 0**) |
| NON-DOMEGGOOK product candidates | **121** — 2026-09-12 RUN3 신규 실측 추출, 전 건 source_url=공급사 도메인, 잠금 호스트 참조 **0건**(기계 검증) |
| DROPSHIP-qualified candidates | **0** — 게이트 V2 판정: QUALIFIED 0 · REJECTED 0 · UNVERIFIED 121 |

**판정: FAIL — 자격 단계.** PASS 조건("비도매꾹에서 실제 자격 후보를 독립 생산")은 도달하지 못했다.
발견→수집→후보화→잠금강제는 실측 PASS(121건, 에러 0, 전 건 증거 URL). 자격 0의 원인은 코드 고장이 아니라
**게이트 V2가 요구하는 HERMES/Owner 사업 행위 2종(§5)이 여전히 없기 때문**이다. 무음 채움 없이 그대로
보고한다(제P조). SOURCE_IMPLEMENTATION_FAILURE 요건(후보 N=0)은 해당 없다 — 후보는 121건 실측됐다.

증거 산출물: `mission-20260909/N1_DOMEGGOOK_LOCKOUT_CANDIDATES_20260912_RUN3.json`
(121 레코드 × 요구 필드 19종 **전량 결손 0** — supplier·supplier_channel·supplier_product_id·source_url·
product_name·gender[F57/M46/UNSPEC18·근거 필드 동봉]·category·wholesale_price·colors·sizes·
raw_options[103/121]·dropship_supported·single_unit_supported·direct_customer_shipping[채널 스코어카드
기록값+근거 라벨]·order_api_status·tracking_api_status·qualification_evidence[게이트 판정 전문]·
trend_cluster[60건 적중]·why_this_product=**HERMES_MD_PENDING**).
풀: `sourcing_pool_v2/ownerclan_pool_lockout3_20260912.json`(103) · `conia_pool_lockout3_20260912.json`(18) ·
조사: `domemae_source_survey_20260912_run3.json`.

## 2. Owner 지적 검증 — "카탈로그가 다시 도매꾹에서 왔다"

**기계 확인: 사실이다.** 현재 라이브 카탈로그 `catalog_dropsiph_20260911.json`의 60건 전원 source_url
호스트가 `domeggook.com`이다(60/60, RUN3 산출물 `live_catalog_source_check` 섹션). 채널 라벨은
"DOMEMAE_DROPSHIP"이지만 데이터 출처는 도매꾹 — 라벨과 출처 불일치(RC-2)는 여전하다.
RUN1/RUN2 이후 재구빌드 실행 흔적은 없으며(아티팩트 타임스탬프 실측), 이 카탈로그가 잠금 이전 산출물인데
그대로 라이브라는 점이 "다시 도매꾹"으로 보인 진실이다. **RUN3 신규 잠금으로 이 카탈로그의 시트 재반영은
이제 기계 거부된다**(§3 T7~T9).

## 3. RUN3 코드·라우팅·정책 변경 (전 건 실행 실측 완료)

RUN2까지의 잠금은 "재구빌드 스크립트 + 발견 어댑터 진입점"에만 걸려 있었다. **전수 감사 결과 구 Domeggook
경로 5종이 여전히 잠금 없이 실행 가능했다(RC-6 — RUN2 잔여 구멍).** RUN3에서 폐쇄:

| # | 경로 | 성격 | RUN3 조치 |
| --- | --- | --- | --- |
| 1 | `source_pool.py` | 최초 도매꾹 OpenAPI 수집기 | main() 진입에 `assert_discovery_allowed` — **API 키가 주입돼도 잠금이 먼저 발화**(T4 실측) |
| 2 | `dropship_rebuild.py` (v1) | **현 라이브 카탈로그를 만든 재구빌드 생성기** | discovery + `assert_catalog_rebuild_allowed` 이중 게이트(T2) |
| 3 | `dropship_topup.py` | 카탈로그 보강 추가 경로 | 동일 이중 게이트(T3) |
| 4 | `enrich_details.py` | 도매꾹 상세 페이지 enrichment | fetch_page에 잠금 체크 — 잠금 소스 상세가 발견 입력으로 쓰일 수 없다(T5) |
| 5 | Node 계열(`n1_option_ingest.cjs`·`master_db_dropsiph.cjs`·`n1_final60_sync.cjs`) | 옵션 수집·스테이징·시트 반영 | 신설 **`lockout_guard.cjs`**(정책 SSOT 공용 모듈): 발견 도구 시작 거부 + 카탈로그 JSON의 잠금 호스트 출처 검사 → 시트 반영 거부(T6·T7·T9) |

- **정책 갱신**: `N1_SOURCE_ROUTING_POLICY.json` — locked_hosts에 `domeme.domeggook.com` 추가,
  `DOMEMAE_DROPSHIP_DIRECT` 경로 명시 봉쇄, DOMEMAE 구조 판정 note 기록(§4).
- **거부 시험 10종 전부 실측**(T1~T10): 잠금 경로 9종 전원 `[SOURCE LOCKED]` 즉시 거부,
  허용 채널(OWNERCLAN·CONIA) 정책 통과 확인. 거부는 무음 폴백 없이 중단이다(제P조).
- **경계 판정(문서화)**: `stock_watcher.cjs`(라이브 상품 재고 모니터 — 발견 아님)·탭 롤백 도구
  (`swap_master/swap_dropsiph` — 백업 복원)·감사 도구(candidate_audit·current60_readback)는
  소싱 입력 경로가 아니므로 잠금 대상에서 제외했다. 근거: 잠금 지시는 "product discovery /
  sourcing inputs" 대상 — 운영 복원 경로를 잠그면 롤백 불능 리스크가 크다.

## 4. DOMEMAE_DROPSHIP 구조 판정 — 독립 공급사가 아니었다 (RUN3 신규 실측)

- 웹 실측: 도매매는 **지앤지커머스(도매꾹과 동일 운영사)**가 운영하며 유일 표면은 `domeme.domeggook.com`이다.
- 본 환경 측정: domeme.domeggook.com → HTTP 200 → **`domemedb.domeggook.com` 리다이렉트(이미 잠금 호스트)**.
  `domaemae.co.kr`·`domemae.com`은 DNS 부재 — RUN2의 "DNS 미해석"은 환경 결함이 아니라 도메인 자체가 없기 때문이었다.
- 결론: **DOMEMAE_DROPSHIP는 도매꾹 플랫폼 패밀리의 배송대행 서비스다.** 잠금 기간 중 비도매꾹 발견 채널로
  사용하는 것은 구조적으로 불가하며, 이는 선택이 아니라 측정된 사실이다. 정책에 반영 완료.
- VVIC(www.vvic.com): 도달 확인(200). 그러나 한국 소비자 직배속 드롭십 이행 실적·API 파트너 온보딩 증거가
  없어 Owner 우선순위 1~3(실드롭십·강한 API·저수동) 미충족 — **추출 보류, 사유 기록**(무음 채택 금지).

## 5. 자격 0건의 정확한 원인 — RUN1/RUN2와 동일, 변화 없음

게이트 V2(자격 유일 출처, 제F조) 판정 사유 전문이 121건 전원 `qualification_evidence`에 기록됐다. 표본:
`"channel OWNERCLAN_DROPSHIP onboarding 미확인 — N1_CHANNEL_ONBOARDING.json 필요"` /
`"dropship_supported=EMPTY != TRUE"`. 즉:

1. **채널 온보딩 확인** — `N1_CHANNEL_ONBOARDING.json` 부재(오늘 기준 n1-storefront 전역 검색 0건).
   실제 온보딩(회사정보·약관·토큰 발급) 후 HERMES/Owner가 저자하는 외부 아티팩트. ZCode가 대신 쓰면 허위 기록(제R조).
2. **상품 단위 운영 증거 / 실주문 라이프사이클 시험** — 유료 행위라 ZCode 단독 불가(프로토콜 §4.2).

**잠금 해제 순서(코드 수정 0)**: (a) 오너클랜 온보딩 → `N1_CHANNEL_ONBOARDING.json` 저자 →
(b) 테스트 오더 1건 실주문(주문전송→운송장) → (c) `lockout_candidates_run3.py` 재실행 → 게이트 재판정 →
자격 실수집 확인 후 정책 `catalog_rebuild_allowed` 플립. OWNERCLAN 스코어카드 operability는 HIGH —
온보딩(+0.2)·실주문(+0.2) 충전 시 계산 신뢰도 0.80선 도달이 게이트 산식으로 확인돼 있다.

## 6. 7개 질문에 대한 RUN3 재검증 (코드 수준)

| 질문 | RUN3 답 |
| --- | --- |
| 도매꾹이 유일한 동작 어댑터였나? | 재구빌드 경로 한해 과거사실. 현재는 **경로 자체가 9종 전부 기계 거부**된다(T1~T9). |
| 대안 어댑터가 문서에 불과했나? | 아니오 — ownerclan/conia 어댑터 오늘도 121건·에러 0 실측. RUN3 이전의 진짜 구멍은 어댑터가 아니라 **구 도매꾹 경로 5종이 무잠금**이었다(RC-6 → 폐쇄). |
| HERMES가 모든 검색을 도매꾹으로 라우팅했나? | 정책이 아니라 스크립트 상수 하드와이어였다 — 현재는 정책 파일이 모든 발견·재구빌드·시트반영 경로에서 강제된다. |
| 폴백이 도매꾹을 선호했나? | 구조적 폴백의 정체가 RUN3에서 확정됐다 — "DOMEMAE" 라벨의 실체가 도매꾹 패밀리 표면이었다(§4). |
| 후보 선정이 도매꾹 JSON만 소비했나? | 09-11 카탈로그는 그렇다(60/60 잠금 호스트, §2). 비도매꾹 풀은 아직 선정 단계에 도달한 적 없다 — 자격 0이 상류 병목. |
| 스코어카드가 실행 코드에 무시됐나? | 게이트는 소비한다(121건 전수 판정 확인). 발견 단계는 이제 `allowed_discovery_channels` 정책으로 채널을 강제한다. |
| HERMES 영구 정책이 로드 실패했나? | 실행 정책(`N1_SOURCE_ROUTING_POLICY.json`)은 Python(`source_routing.py`)·Node(`lockout_guard.cjs`) 양 계열이 모두 로드·강제한다 — RUN3 실측 T1~T10. |

## 7. 준수 선언 (기계 검증 포함)

- 도매꾹 발견 호출 0회 — RUN3 아티팩트 121건 전부 source_url 호스트 검증: ownerclan.com 103 ·
  conia.co.kr 18 · 잠금 호스트 **ZERO**.
- 기존 도매꾹 풀/시트 행을 소싱 입력으로 사용 0건 · 도매꾹 제품 Sheet 기록 0건 · 카탈로그 재구빌드 0건
  (정책+게이트+Node 가드 삼중 차단, T1~T9 재시험 완료).
- 121건은 2026-09-12 신규 공개 열람 추출(로그인·봇월 우회 없음) · 전 건 evidence_url 보유 ·
  운영 필드는 채널 스코어카드 기록값으로 라벨링(상품 증거 아님 명시).
- `why_this_product`는 HERMES MD 권한(제G·제O조) — `HERMES_MD_PENDING`.
- SSOT 전문 로드(R-1): N1_PERMANENT_PHILOSOPHY.md 1–195행 · N1_COLLECTION_INVARIANTS_SPEC.md 1–67행 ·
  HERMES_EXTERNAL_ENGINEERING_ARM_PROTOCOL_V1.md 1–435행. 적용 조항 attestation: 제0·A·D·E·F·I·O·P·Q·T.
- 성공 주장 없음: **FAIL — 자격 단계**, 해제 경로는 §5. 브리지 정식 전달: `hermes_bridge/RR-20260912-02`.
