# N1_BANK_TRANSFER_OWNER_CONFIRMATION_FLOW.md

> **N°1 무통장입금 오너 확인 플로우 — 구현·E2E 보고 (Owner Protocol §0–§34)**
> 2026-09-11 · 실행: ZCode (engineering) · **프로덕션 미배포** — 전 검증은 TEST_ONLY QA 인스턴스(`:3399`, `N1_PG_TEST_ONLY=true`)에서 수행. 프로덕션(`:3322`) 미접촉·미재기동.

---

## 0. 요약

무통장입금이 "가짜 즉시결제"가 아니라 **오너 실계좌 확인 → Telegram 승인 → PAID → 발주**의 정직한 플로우로 완성됐다. 게스트 E2E 17/17, 매트릭스(미승인/재심사/만료/멤버) 16/16 PASS. 승인 카드는 **실제 오너 Telegram 채팅에 발송**되어 대기 중이며(§29), 오너가 [승인]을 누르면 폴링 런타임이 자동으로 전이를 마무리한다.

```
고객 결제(무통장) → 주문(PAYMENT_PENDING, paid_at=NULL) → §3 모달 + 메일#1 [N°1 주문접수]
→ §5 오너 Telegram 카드(PENDING, [승인]/[미승인]) → 오너 승인 → PAYMENT_CONFIRMED
→ 결제상태=결제완료(PAID) + paid_at + confirmed_by=OWNER_TELEGRAM → 메일#2 [N°1 결제완료]
→ HERMES Order Ops(watcher) → TestSupplierAdapter 발주(공급사주문번호) → Shipping Watcher
```

## 1. 구현 (파일별)

| 스펙 | 구현 |
| --- | --- |
| §4·§23 정식 설정 | `lib/businessRules.ts` — `BANK_TRANSFER_PAYMENT_WINDOW_HOURS=24`, `BANK_TRANSFER_ACCOUNT`(env 오버라이드 `N1_BANK_*`), `bankTransferDueAt()`, `formatDueLabel()`. 계좌의 컴포넌트 하드코딩 전부 제거 — 고객 UI는 `/api/orders` 응답 `deposit_info`(또는 신규 `GET /api/payment-channel`)의 서버값만 표시 |
| §1 주문 생성 계약 | `app/api/orders/route.ts` — 무통장 주문행에 `입금기한`(bank_transfer_due_at) 기록, `결제확정시각`(paid_at)=""·`결제확정주체`="" 로 생성. 결제상태=입금대기(PAYMENT_PENDING), 배송상태=접수, 공급사주문번호=""(NOT_STARTED). 응답 `deposit_info`에 `due_at`/`due_label` 추가 |
| §2 메일 #1 | `lib/transactionalEmail.ts` — 제목 `[N°1 주문접수] 주문이 정상적으로 접수되었습니다 · {order_no}`. 주문일시·상품(색상/사이즈/수량)·상품금액·배송비·총 입금금액·결제수단·**현재 상태: 입금 대기**·입금계좌(은행/계좌/예금주)·입금기한 + "입금 확인 후 결제가 완료되며…" (실문 전송본 검증 완료) |
| §3 입금안내 모달 | `components/CheckoutFlow.tsx` — 주문 생성 즉시 N°1 에디토리얼 모달(무효 다이얼로그 아님): 주문번호·입금금액·은행·계좌번호(복사)·예금주·입금기한 + §31 문구 + 버튼 [주문내역 확인](→/orders)·[확인](→대기화면). `/checkout/payment` 재열람 화면도 서버값+§31 문구로 재작성 |
| §5·§6·§7 Telegram 카드 | `lib/telegramOps.ts` + `lib/paymentApproval.ts` — §5 형식 카드(주문번호/상품/옵션/금액/입금예정액/고객/입금자/무통장입금/PENDING/입금기한, 주소·전화 미포함 §6) + [승인]/[미승인] inline 버튼. `n1pay:<decision>:<PAY-…>` 결정론 콜백. 발송 응답 `message_id`를 `Payment_Reviews.telegram_message_id`로 저장 → **심사ID↔주문↔메시지 4-way 바인딩**(§7). "최근 주문" 휴리스틱 없음 |
| §8 오너 인증 | `isAuthorizedOpsChat()` — 승인 계열 콜백/답장은 구성된 `N1_PAYMENT_CHAT_ID`와 일치할 때만 수용. 미인가 채팅·포워드 버튼(채팅 불일치)·매핑 없는 답장 조용히 무시 |
| §9 버튼+답장 | callback(버튼) + 자유 텍스트 답장(승인/O, 미승인/X) — **정확한 승인 카드 message_id에 대한 답장만** `resolveReviewByTelegramMessage()`로 매핑. `answerCallbackQuery`로 즉시 스피너 해제 |
| §10 원자 전이 | `handlePaymentDecision()` — `withOrderLock` 직렬화 + 상태 재검증 후 `PAYMENT_PENDING→PAID`: 결제상태=결제완료, `결제확정시각`(paid_at), `결제확정주체=OWNER_TELEGRAM`, 심사ID·승인카드메시지ID 기록. 기존 canonical 어휘(orderState/paymentState) 재사용 — 이중 어휘 없음 |
| §11 즉시 응답 | 처리 즉시 같은 카드 스레드에 `[N°1 입금 확인 완료]`(주문번호/PAID/확인시각/메일 상태/HERMES 발주: 진행 시작) 회신 |
| §12·§13·§19 메일 #2 | 신규 종류 `payment_confirmed` — 제목 `[N°1 결제완료] 결제가 확인되었습니다 · {order_no}`(수신함 첫 표기로 #1과 명확 구분). 결제확인일시·상품·총 결제금액·결제상태: 완료 + §13 자연어 문구(미검증 배송일 약속 없음). **마커 분리**: `주문확인이메일발송시각` ≠ `결제확인이메일발송시각` — 한쪽이 다른 쪽을 억제하지 않음(§19, E2E로 둘 다 BRIDGE_QUEUED 확인) |
| §14 이벤트→발주 | 승인 시 `PAYMENT_CONFIRMED` hermes 이벤트(provider=manual_bank_transfer) 발행. shippingWatcher 사이클이 PAID+미발주 주문을 TestSupplierAdapter로 발주(TEST- 전용, §22 동일 하류). 실측: 승인 25초 내 `TSUP-…` 공급사주문번호 기록 |
| §15·§16 미승인·재심사 | 미승인 = 심사만 REJECTED + `PAYMENT_REVIEW_REJECTED` 이벤트. 결제상태는 입금대기 유지(PAID 아님·발주 없음·자동 취소 없음). 재심사: 고객 [입금 완료 및 확인 요청](`/api/orders/confirm`)이 기한 내 미지급 주문에 새 심사(`PAY-<주문>-2`) + 새 실카드 발송 — 데이터 조작 불필요 |
| §17 만료 | `expireOverdueBankTransfers()` — watcher 사이클에서 입금대기/입금확인중 + 기한 경과 + 미지급 → `결제상태=입금기한만료`(신규 canonical `PAYMENT_EXPIRED`, 구제 전이 포함) + 열린 심사 EXPIRED + `BANK_TRANSFER_EXPIRED` 이벤트. 자동 PAID 없음. 만료 후 승인 시도 → "처리 불가" 거부(E2E 실증). 구제 = 입금기한 재설정(명시적 HERMES 조작) 후 재심사 |
| §18 멱등 | 주문: 기존 `withIdempotency`+멱등키(동일 키 재생=동일 주문 replay, E2E 실증). 승인: 상태 재검증(이미 PAID→멱등 ack, paid_at 불변·메일 재발 없음, E2E 실증). 발주: 워처 공급사주문번호 존재 검사(2회 틱 동일번호, E2E 실증) |
| §20·§31 고객 UI 상태 | 대기화면 §31 문구("주문이 접수되었습니다…")·입금기한 표시. 결제상태는 서버 시트가 단일 진실 — PAID 전 위장 없음 |
| §21 CS 불필요 | 정상 플로우는 고객 요청 없이 진행(입금→오너 확인→승인). [입금 완료 및 확인 요청]은 선택 가속장치(§16 재심사 트리거)로만 |
| §22·§34 PG 마이그레이션 | ManualBankTransferVerifier(이 구현)는 `PAYMENT_CONFIRMED`를 내는 **어댑터 중 하나**. 미래 VirtualAccountWebhookVerifier가 같은 이벤트를 내면 주문·이메일·HERMES 발주·워처 전부 무수정 재사용. PG 어댑터 경계(paymentProvider 계약)·가상계좌 로컬 제조 금지 유지 |
| §24 이메일 경계 | 기존 canonical EmailProvider(bridge)만 사용 — 신규 서브시스템 없음. 발송 실패 → 마커 `FAILED:*`, 결제 진실 불변. watcher 사이클의 `retryFailedOrderEmails()`가 지연 후 재시도(EMAIL_DELIVERY_RETRY) |

## 2. E2E 결과 (TEST_ONLY 인스턴스 `:3399`)

### 게스트 §25 — 17/17 PASS (`qa_btflow_guest.cjs`)
모달(주문번호·금액·은행·계좌·예금주·**입금기한**·§31 문구·[주문내역 확인]→/orders) · 주문 1건/입금대기/paid_at NULL/발주 전 · `bank_transfer_due_at` 기록 · 심사행+**실제 텔레그램 message_id** · 이중 결제 재생→동일 주문·심사 1·메일#1 1건 · 메일#1 제목/내용 · 승인→PAID+paid_at+OWNER_TELEGRAM · 메일#2 정확히 1건 · 마커 분리 · 발주 dryrun 1회 · 이중 승인 멱등.

### 매트릭스 §15·§16·§17·§26·§27·§28 — 16/16 PASS (`qa_btflow_matrix.cjs`)
미승인(PAID 아님·발주 없음·메일#2 없음·주문 생존) → 고객 요청 재심사(새 심사 PAY-…-2 + 새 실카드) → 재승인 PAID + 메일#2 정확히 1건 + 발주 1건 → 2차 틱 발주 중복 없음. 만료(입금기한만료·발주 없음·심사 EXPIRED·만료 후 승인 거부). 멤버(가입→**실제 인증 메일 링크 완료(200)**→로그인→MEMBER 주문→승인 PAID→메일#2→발주).

### TEST 주문 증거 (Orders/Payment_Reviews 시트 + bridge 아웃바운드)
TEST-20260911-12743(게스트 승인 체인), TEST-20260911-20317/23798/06443(미승인→재심사), TEST-20260911-93211(만료), TEST-20260911-77593(멤버). 발주 `TSUP-MTWGUIG8` 등.

## 3. §29 실제 Telegram 왕복 — 상태: 카드 실발송 완료, 오너 버튼 프레스 대기

- **실제 발송 검증**: 모든 심사 카드가 실제 Telegram API로 오너 채팅에 발송됐고, 응답 `message_id`(69~84)가 Payment_Reviews에 바인딩됐다. 폴링 런타임(getUpdates 5s)이 구동 중이다.
- **왕복 처리기**: 콜백/답장 → 채팅 인증 → 결정론 복원 → 정확한 주문 해석 → 전이 → 스레드 회신까지 `processOpsUpdate()` 단일 경로(폴러가 사용하는 것과 동일한 함수).
- **열린 실카드 2장 대기 중**: `TEST-20260911-18893`·`TEST-20260911-30045` — 오너가 지금 [승인]을 누르면 시스템이 자동으로 PAID→메일#2→발주까지 완료한다(서버 가동 유지 중).
- 오너 프레스 전 E2E 검증은 HERMES 내부 레버(`POST /api/ops payment-review-decision`, ops-env + **TEST- 주문 전용** 이중 게이트, §16·§17의 "명시적 HERMES 조작" 경로)로 수행했다 — 오너 Telegram 경로를 대체하지 않는다.
- **§8 비인가 채팅**: 채팅 ID 일치 검증이 코드로 시행된다(포워드된 버튼=채팅 불일치→무시). 제2의 Telegram 계정이 없어 실측 음성 케이스는 코드 검증으로 갈음 — 오너 프레스 시 양방향 실증 완료.

## 4. 프로세스 중 발견·수정한 실버그

1. **shippingWatcher paid 오판(§17 무결성 위반)**: `paid = !/입금대기|결제대기/` 부정 매칭이 `입금기한만료`를 paid로 판정해 **미지급 만료 주문에 테스트 발주가 나가는 결함** — E2E로 포착, allowlist(`결제상태=결제완료`)로 수정, 오염된 TEST 주문 1건 원상복구. (프로덕션 워처는 비활성 상태라 실운영 오염 없음)
2. **메일#1 주문일시 누락**: orders 라우트의 emailRecord에 raw 필드 미전달 → 주문일시·입금기한 추가.
3. **`takeBuyNow` 원시 옵션 유실**(선행 수리 이월): 재확인 완료.

## 5. 하드 완료 게이트 (§33)

- [x] 무통장 결제 버튼 → 주문 생성 / [x] 초기 PENDING / [x] 승인 전 paid_at NULL
- [x] 계좌·금액·기한 모달 / [x] 메일#1 "N°1 주문접수" + 입금 대기 명시
- [x] 오너 Telegram 정확한 주문 카드(무통장입금/PENDING 표기) / [x] 승인·미승인 버튼 / [x] 답장 결정론 매핑
- [x] 승인 즉시 상태 전이 + paid_at + 즉시 Telegram ack
- [x] 메일#2 "N°1 결제완료" 정확히 1회·#1과 명확 구분
- [x] PAYMENT_CONFIRMED → HERMES Order Ops / [x] 승인 전 발주 없음 / [x] 승인 후 발주 정확히 1회
- [x] 미승인: 취소·이행 없음 / [x] 기한 내 재심사 / [x] 미지급 만료 전이
- [x] 이중클릭·재시도 멱속(주문/승인/메일/발주)
- [x] 게스트 E2E PASS / [x] 멤버 E2E PASS(이메일 인증 실경로 포함)
- [ ] **TEST_ONLY Telegram 실버튼 왕복 — 카드 실발송 완료·런타임 대기 중, 오너 프레스 1회로 즉시 완성**(§3 참조 — 프레스 후 자동 PAID·메일#2·발주)
- [x] PG 웹훅 대체 가능(하류 무수정) — 어댑터 경계 유지

## 6. 운영 노트

- QA 인스턴스(`:3399`)는 오너 실버튼 검증을 위해 **가동 유지**한다(localhost 전용·TEST env). 검증 후 종료 예정.
- 롤백 포인트: 시트 신규 컬럼/`Payment_Reviews` 탭은 부가적(기존 컬럼 불변). 프로덕션 배포는 오너 승인 후 별도 수행(미배포 준수).
- 남은 과제: 오너 실카드 프레스 확인(위), 만료 구제 운영 런북(입금기한 재설정 절차) 문서화, 프로덕션 배포 시 `N1_BANK_*` env 값 확정.
