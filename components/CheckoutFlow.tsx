"use client";

/**
 * [체크아웃 플로우] PG-ready 결제 UX (미션 §9–§13)
 *
 * /checkout           — ①상품 확인 ②주문자/배송 정보 ③결제 정보 ④최종 주문 검토
 * /checkout/payment   — 무통장입금 안내 + [입금 완료 및 확인 요청]
 * /checkout/pending   — 입금 확인 중 (운영자 승인 대기)
 *
 * - 소스: cart(전체 카트) 또는 buynow(PDP 바로 구매 — 현재 선택만, 카트 미포함)
 * - 주문 생성 = POST /api/orders (서버가 금액·재고 재검증) → 생성 시점에 카트 비움
 * - PG는 미연결: fake payment success 없음, 카드 결제는 "결제 시스템 연결 준비 중" 표시
 * - 회원이면 이메일 prefill(수정 가능), 배송 정보는 account profile과 분리된 주문 snapshot
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useCart } from "@/components/CartProvider";
import { PostcodeSearch, emptyAddress, type AddressValue } from "@/components/PostcodeSearch";
import { colorDisplayLabel } from "@/lib/cart";
import { getShippingFee, takeBuyNow, clearBuyNow } from "@/lib/checkout";
import { getPaymentMethods } from "@/lib/payments";

interface CheckoutLine {
  sku: string;
  name: string;
  color: string;
  size: string;
  qty: number;
  unit_price: number;
  image?: string;
  /** 공급사 원시 옵션 (Owner repair §10·§36) — CartItem에서 그대로 전달 */
  raw_supplier_option?: { code: string; raw: string };
}

const PENDING_ORDER_KEY = "n1_pending_order";
// [Session C §7] 체크아웃 시도 단위 멱등키 — 더블 클릭/제출 실패 재시도에서 동일 키를 재사용하고,
// 주문 생성 성공 시 폐기한다. 서버(lib/idempotency + Orders.멱등키 컬럼)가 최종 방어선.
const CHECKOUT_IDEM_KEY = "n1_checkout_idem";

function currentIdempotencyKey(): string {
  try {
    let key = sessionStorage.getItem(CHECKOUT_IDEM_KEY);
    if (!key) {
      key =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `ck_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(CHECKOUT_IDEM_KEY, key);
    }
    return key;
  } catch {
    return `ck_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function consumeIdempotencyKey(): void {
  try {
    sessionStorage.removeItem(CHECKOUT_IDEM_KEY);
  } catch {}
}

type Source = "cart" | "buynow";

interface CheckoutForm {
  name: string;
  phone: string;
  postal_code: string;
  address1: string;
  address2: string;
  delivery_memo: string;
  depositor: string;
  email?: string;
}

const EMPTY_FORM: CheckoutForm = {
  name: "", phone: "", postal_code: "", address1: "", address2: "", delivery_memo: "", depositor: "", email: "",
};

interface DepositInfo {
  bank: string;
  account: string;
  holder: string;
  amount?: number;
  depositor?: string;
  due_at?: string;
  due_label?: string;
}

interface PendingOrder {
  items: CheckoutLine[];
  form: CheckoutForm;
  order_id: string;
  total: number;
  source: Source;
  status?: string;
  splitNotice?: string;
  /** §23 — 서버(/api/orders deposit_info)가 내려준 계좌·기한. 컴포넌트 하드코딩 없음 */
  deposit_info?: DepositInfo;
}

function won(n: number): string {
  return `₩${n.toLocaleString("ko-KR")}`;
}

function loadPending(): PendingOrder | null {
  try {
    const raw = localStorage.getItem(PENDING_ORDER_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d?.order_id || !Array.isArray(d.items)) return null;
    // 구 저장본(form.address 문자열) 하위호환 — 구조화 필드로 이동, 배송지 문자열은 주소1로 승격
    const f = d.form || {};
    const form: CheckoutForm = {
      ...EMPTY_FORM,
      ...f,
      address1: f.address1 || f.address || "",
    };
    return { ...d, form } as PendingOrder;
  } catch {
    return null;
  }
}

export default function CheckoutFlow({ stage }: { stage: "form" | "payment" | "pending" }) {
  const router = useRouter();
  const { token: authToken, email: authEmail } = useAuth();
  const { items: cartItems, clear: clearCart, ready: cartReady } = useCart();

  const [lines, setLines] = useState<CheckoutLine[]>([]);
  const [source, setSource] = useState<Source>("cart");
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState<CheckoutForm>(EMPTY_FORM);
  // §11 — 우편번호 찾기(다음 우편번호) 연동 구조화 주소. 필드는 직접 수정 가능.
  const [addr, setAddr] = useState<AddressValue>(emptyAddress());
  const [payMethod, setPayMethod] = useState("bank_transfer");
  const [reviewed, setReviewed] = useState(false); // ④ 최종 주문 검토 확인
  const [submitting, setSubmitting] = useState(false);
  // §3 — 주문 생성 직후 즉시 뜨는 무통장입금 안내 모달 (에러 다이얼로그 아님)
  const [justOrdered, setJustOrdered] = useState<null | { orderId: string; total: number; deposit: DepositInfo }>(null);
  // §23 폴백 — 저장된 pending에 deposit_info 없는 과거 주문 재열람용 공개 계좌
  const [channelInfo, setChannelInfo] = useState<DepositInfo | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false); // [SESSION L] 복사 실패를 성공으로 덮지 않는다

  // ── 소스 결정: buynow stash 우선(직전 PDP 진입), 없으면 카트 — 위 두 화면은 pending 저장본
  // cartReady 게이팅: CartProvider의 localStorage 로드는 부모 이펙트라 자식보다 늦는다 (직접 진입 레이스 방지)
  useEffect(() => {
    if (stage === "form" && !cartReady) return;
    if (stage !== "form") {
      const pending = loadPending();
      if (pending) {
        setLines(pending.items);
        setSource(pending.source || "cart");
        setForm(pending.form || form);
      }
      setLoaded(true);
      return;
    }
    const buyNow = takeBuyNow();
    if (buyNow) {
      setLines([buyNow]);
      setSource("buynow");
    } else {
      setLines(
        cartItems.map((i) => ({
          sku: i.sku, name: i.name, color: i.color, size: i.size,
          qty: i.qty, unit_price: i.unit_price, image: i.image,
          raw_supplier_option: i.raw_supplier_option,
        })),
      );
      setSource("cart");
    }
    // 회원 prefill은 별도 이펙트 (로그인 시점 변화에도 반응)
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, cartReady]);

  // 회원이면 계정 이메일을 주문 정보에 prefill — 사용자 수정 가능 (미션 §13)
  useEffect(() => {
    if (stage === "form" && authToken && authEmail) {
      setForm((f) => (f.email ? f : { ...f, email: authEmail }));
    }
  }, [stage, authToken, authEmail]);

  // §23 — 무통장 재열람(pending에 deposit_info 없는 과거 주문)용 공개 계좌 채널
  useEffect(() => {
    if (stage !== "payment" || channelInfo) return;
    const pending = loadPending();
    if (pending?.deposit_info) return;
    fetch("/api/payment-channel")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.ok) setChannelInfo({ bank: d.bank, account: d.account, holder: d.holder }); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  // 구조화 주소 폼 동기화 — pending 복원(legacy flat) 이후에도 우편번호 검색 컴포넌트가 값을 공유
  useEffect(() => {
    if (stage !== "form") return;
    setAddr((a) =>
      a.postalCode === form.postal_code && a.roadAddress === form.address1
        ? a
        : { postalCode: form.postal_code, roadAddress: form.address1, jibunAddress: "", detailAddress: form.address2 }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, loaded]);

  const subtotal = useMemo(() => lines.reduce((s, i) => s + i.unit_price * i.qty, 0), [lines]);
  const fee = getShippingFee(subtotal);
  const finalTotal = subtotal + fee;
  const methods = getPaymentMethods();

  const submitOrder = async () => {
    setSubmitting(true);
    setError("");
    try {
      const isMember = Boolean(authToken && form.email);
      // §13 — 게스트도 주문 확인 이메일 수신용 이메일을 필수로 수집한다
      const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim());
      if (!emailOk) {
        setError("주문 안내를 받을 이메일 주소를 입력해 주세요.");
        setSubmitting(false);
        return;
      }
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: {
            name: form.name,
            phone: form.phone,
            postal_code: addr.postalCode,
            address1: addr.roadAddress,
            address2: addr.detailAddress,
            delivery_memo: form.delivery_memo,
            depositor: form.depositor || form.name,
            email: form.email, // 게스트도 주문 이메일은 저장 (§13·§15·§62)
            member: isMember,
          },
          items: lines.map((i) => ({
            sku: i.sku, color: i.color, size: i.size, qty: i.qty,
            ...(i.raw_supplier_option ? { option_code: i.raw_supplier_option.code, option_raw: i.raw_supplier_option.raw } : {}),
          })),
          source,
          payment_method: payMethod, // 서버가 어댑터 상태로 최종 결정 (클라이언트는 요청일 뿐)
          idempotency_key: currentIdempotencyKey(), // 동일 시도 재제출 = 동일 키 → 서버가 1회만 생성
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        // [Session H · TASK 13] 409 = 결제 개시 직전 재고 게이트가 확정 품절/수량부족으로 중단.
        // 서버 메시지를 그대로(truthful) 보여주고, 카트는 성공 경로에서만 비워지므로 유지된다.
        // [Commerce Mission §17] PG 미연결 거절은 고객용 문구 그대로 — 위장된 성공 없음.
        setError(
          res.status === 409
            ? `${data.error} — 장바구니는 그대로 유지됩니다.`
            : data.error || "주문 처리에 실패했어요 — 잠시 후 다시 시도해 주세요",
        );
        return;
      }
      consumeIdempotencyKey(); // 성공 — 다음 주문은 새 멱등키로
      // 주문 생성 성공 — 소스 비움 (재고는 서버가 이미 차감; PG 주문은 검증 후 차감 예약)
      if (source === "cart") clearCart();
      clearBuyNow();
      const pending: PendingOrder = {
        items: lines,
        form: { ...form, depositor: form.depositor || form.name },
        order_id: data.order_id,
        // 최종 결제대금은 서버 계약 — payable_amount 가 단일 기준 (구 응답 하위호환 폴백)
        total: typeof data.payable_amount === "number"
          ? data.payable_amount
          : data.total_amount + getShippingFee(data.total_amount),
        source,
        status: "입금 대기",
        splitNotice: data.shipping?.notice,
      };

      // PG 결제 요청이 함께 성공한 경우 — 결제창 URL을 받아 이동한다 (PG 연결 후 활성 경로).
      // 현재(pre-PG)는 pg_card 선택이 UI에서 차단되어 이 분기는 자연적으로 닫혀 있다.
      if (data.payment?.ok && data.payment.checkout_url) {
        localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(pending));
        window.location.href = data.payment.checkout_url as string;
        return;
      }

      localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(pending));
      window.dispatchEvent(new Event("n1_order_update"));
      // §3 — 주문 생성 즉시 고객 입금안내 모달 (에러 다이얼로그 아님, N°1 언어).
      //      계좌·기한은 서버 응답 deposit_info만 사용한다 (§23).
      const dep = data.deposit_info as DepositInfo | undefined;
      if (dep) {
        pending.deposit_info = dep;
        localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(pending));
        setJustOrdered({ orderId: data.order_id, total: pending.total, deposit: dep });
      } else {
        router.push("/checkout/payment");
      }
    } catch {
      setError("서버 연결 실패 — 잠시 후 다시 시도해주세요");
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDeposit = async () => {
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/orders/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: loadPending()?.order_id, name: form.name }),
      });
      const data = await res.json();
      if (!data.ok) {
        // 확인 요청 실패는 사실대로 안내 — 상태를 완료로 바꾸지 않는다
        setError("확인 요청이 접수되지 않았습니다. 잠시 후 다시 시도해주세요.");
        return;
      }
      const pending = loadPending();
      if (pending) {
        pending.status = "입금확인중";
        localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(pending));
      }
      window.dispatchEvent(new Event("n1_order_update"));
      router.push("/checkout/pending");
    } catch {
      setError("서버 연결 실패 — 잠시 후 다시 시도해주세요");
    } finally {
      setSubmitting(false);
    }
  };

  // [SESSION L · TASK 29] 복사 결과를 실제로 확인한다 — 실패를 "✓ 복사됨"으로 위장 금지
  const copyAccount = async () => {
    try {
      const dep = loadPending()?.deposit_info ?? channelInfo;
      if (!dep?.account) return;
      await navigator.clipboard.writeText(dep.account);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
    setTimeout(() => { setCopied(false); setCopyFailed(false); }, 2000);
  };

  // ══════════ 화면 1: 상품 확인 → 정보 입력 → 결제 정보 → 최종 검토 ══════════
  if (stage === "form") {
    return (
      <main className="checkout-page">
        <h1 className="checkout-title">결제하기</h1>
        <div className="checkout-box">
          {!loaded ? (
            <p className="checkout-empty">불러오는 중</p>
          ) : lines.length === 0 ? (
            <p className="checkout-empty">
              결제할 상품이 없습니다.{" "}
              <Link href="/" className="checkout-link">컬렉션에서 상품을 선택해주세요 →</Link>
            </p>
          ) : (
            <>
              {/* ① 상품 확인 */}
              <section className="checkout-section">
                <h2 className="checkout-step">1 · 상품 확인{source === "buynow" ? " — 바로 구매" : ""}</h2>
                <div className="checkout-cart">
                  {lines.map((i, n) => (
                    <div className="checkout-item" key={`${i.sku}-${i.color}-${i.size}-${n}`}>
                      <span>
                        {i.name.slice(0, 24)} · {i.color ? colorDisplayLabel(i.color) : ""}
                        {i.size ? `${i.color ? " / " : ""}${i.size}` : ""} × {i.qty}
                      </span>
                      <b>{won(i.unit_price * i.qty)}</b>
                    </div>
                  ))}
                </div>
                {source === "buynow" && (
                  <p className="checkout-note">
                    바로 구매 상품만 결제합니다 — 장바구니의 다른 상품은 포함되지 않습니다.
                  </p>
                )}
              </section>

              {/* ② 주문자 / 배송 정보 — 구조화 주소 (미션 §6·§13·§14) */}
              <section className="checkout-section">
                <h2 className="checkout-step">2 · 주문자 · 배송 정보</h2>
                <div className="checkout-fields">
                  <input placeholder="받는 분 성함" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <input placeholder="연락처 (010-0000-0000)" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  {/* §11 — 우편번호 찾기 → 공식 주소 선택 → 상세 직접 입력 (필드 직접 수정 가능) */}
                  <PostcodeSearch
                    value={addr}
                    onChange={(next) => {
                      setAddr(next);
                      setForm((f) => ({ ...f, postal_code: next.postalCode, address1: next.roadAddress, address2: next.detailAddress }));
                    }}
                  />
                  <input placeholder="배송 메모 (선택 — 문 앞 배송 등)" value={form.delivery_memo} onChange={(e) => setForm({ ...form, delivery_memo: e.target.value })} />
                  <input
                    placeholder={authToken ? "이메일 (회원 계정)" : "이메일 (필수 — 주문 확인 안내용)"}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                  <input placeholder="입금자명 (주문자명과 같으면 비워도 됨)" value={form.depositor} onChange={(e) => setForm({ ...form, depositor: e.target.value })} />
                </div>
                {authToken && (
                  <p className="checkout-note">회원 계정으로 주문합니다 — 주문 내역을 계정과 연결해 드려요.</p>
                )}
              </section>

              {/* ③ 결제 정보 — PG-ready 경계 */}
              <section className="checkout-section">
                <h2 className="checkout-step">3 · 결제 정보</h2>
                <div className="pay-methods" role="radiogroup" aria-label="결제 수단">
                  {methods.map((m) => (
                    <label
                      key={m.id}
                      className={`pay-method ${payMethod === m.id ? "on" : ""} ${m.available ? "" : "off"}`}
                    >
                      <input
                        type="radio"
                        name="pay-method"
                        value={m.id}
                        disabled={!m.available}
                        checked={payMethod === m.id}
                        onChange={() => m.available && setPayMethod(m.id)}
                      />
                      <span className="pay-name">
                        {m.name}
                        {!m.available && <em className="pay-wait"> — {m.unavailableReason}</em>}
                      </span>
                      <span className="pay-desc">{m.description}</span>
                    </label>
                  ))}
                </div>
              </section>

              {/* ④ 최종 주문 검토 */}
              <section className="checkout-section">
                <h2 className="checkout-step">4 · 최종 주문 검토</h2>
                <div className="checkout-total">
                  <span>상품금액 ({lines.reduce((s, i) => s + i.qty, 0)}개)</span><b>{won(subtotal)}</b>
                  <span>배송비</span><b>{fee ? won(fee) : "무료"}</b>
                  <span>할인</span><b>₩0</b>
                  <span className="total-label">최종 결제금액</span><b className="total-val">{won(finalTotal)}</b>
                </div>
                <label className="checkout-confirm">
                  <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                  <span>주문 상품, 배송 정보, 결제 금액을 확인했습니다.</span>
                </label>
                {error && <p className="stock-alert">{error}</p>}
                <button
                  className="checkout-btn"
                  disabled={
                    submitting || !reviewed || !form.name || !form.phone || !form.email.trim() ||
                    !/^\d{5}$/.test(addr.postalCode) || !addr.roadAddress ||
                    !methods.find((m) => m.id === payMethod)?.available
                  }
                  onClick={submitOrder}
                >
                  {submitting ? "처리 중..." : `주문 생성 → ${won(finalTotal)}`}
                </button>
                <p className="checkout-note">
                  주문 생성 후 무통장입금 안내로 이동합니다 — 재고·금액은 주문 생성 시점에 서버에서 최종 확인됩니다.
                </p>
              </section>
            </>
          )}
        </div>

        {/* ── §3 주문 생성 직후 무통장입금 안내 모달 — 에러 다이얼로그가 아닌 N°1 안내.
              계좌·기한은 서버 응답 deposit_info만 사용한다 (§23 하드코딩 금지). ── */}
        {justOrdered && (
          <div className="bt-modal-overlay" role="dialog" aria-modal="true" aria-label="무통장입금 안내">
            <div className="bt-modal">
              <p className="bt-modal-kicker">Payment</p>
              <h2 className="bt-modal-title">무통장입금 안내</h2>
              <div className="deposit-box-lg">
                <div className="deposit-row"><span>주문번호</span><b>{justOrdered.orderId}</b></div>
                <div className="deposit-row highlight"><span>입금금액</span><b>{won(justOrdered.total)}</b></div>
                <div className="deposit-row"><span>은행</span><b>{justOrdered.deposit.bank}</b></div>
                <div className="deposit-row">
                  <span>계좌번호</span>
                  <b className="account-num">
                    {justOrdered.deposit.account}
                    <button
                      className="copy-btn"
                      onClick={async () => {
                        try { await navigator.clipboard.writeText(justOrdered.deposit.account); setCopied(true); }
                        catch { setCopyFailed(true); }
                      }}
                    >
                      {copied ? "✓ 복사됨" : "복사"}
                    </button>
                  </b>
                </div>
                <div className="deposit-row"><span>예금주</span><b>{justOrdered.deposit.holder}</b></div>
                {justOrdered.deposit.due_label ? (
                  <div className="deposit-row"><span>입금기한</span><b>{justOrdered.deposit.due_label}까지</b></div>
                ) : null}
              </div>
              <p className="bt-modal-note">
                입금기한까지 입금해 주세요.<br />
                입금 확인 후 결제가 완료되며 배송 준비가 시작됩니다.
              </p>
              <div className="bt-modal-actions">
                <Link href="/orders" className="bt-modal-btn ghost">주문내역 확인</Link>
                <button
                  type="button"
                  className="bt-modal-btn solid"
                  onClick={() => {
                    setJustOrdered(null);
                    router.push("/checkout/pending");
                  }}
                >
                  확인
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  // ══════════ 화면 2: 무통장입금 안내 ══════════
  if (stage === "payment") {
    const pending = lines.length ? null : loadPending();
    // §23 — 계좌는 서버 권위 값(deposit_info 우선, 없으면 공개 채널 API)
    const deposit: DepositInfo | null =
      pending?.deposit_info ?? channelInfo ?? null;
    // [SESSION L · TASK 29] pending 주문 없는 직접 진입(저장 만료·타 기기)에서
    // ₩0 입금 화면(무의미한 상태)을 렌더하지 않는다 — 실제 상태를 안내한다.
    if (!lines.length && !pending) {
      return (
        <main className="checkout-page">
          <div className="checkout-box pending-box">
            <h1 className="checkout-title">진행 중인 결제가 없습니다</h1>
            <p className="pending-text">
              이 화면은 주문 접수 후 생성된 결제 안내예요.<br />
              주문이 완료되었거나 결제 정보가 만료되었을 수 있습니다.
            </p>
            <p className="buy-note">
              <Link href="/" style={{ color: "inherit", textDecoration: "underline" }}>
                컬렉션으로 →
              </Link>
              {"　"}
              <Link href="/orders" style={{ color: "inherit", textDecoration: "underline" }}>
                주문 조회 · 반품/교환 →
              </Link>
            </p>
          </div>
        </main>
      );
    }
    const total = pending?.total ?? finalTotal;
    return (
      <main className="checkout-page">
        <h1 className="checkout-title">주문 내역 확인 &amp; 계좌이체</h1>
        <div className="checkout-box">
          <div className="checkout-cart">
            {(lines.length ? lines : pending?.items || []).map((i, n) => (
              <div className="checkout-item" key={n}>
                <span>
                  {i.name.slice(0, 24)} · {i.color ? colorDisplayLabel(i.color) : ""}
                  {i.size ? `${i.color ? " / " : ""}${i.size}` : ""} × {i.qty}
                </span>
                <b>{won(i.unit_price * i.qty)}</b>
              </div>
            ))}
          </div>
          <div className="checkout-total">
            <span className="total-label">입금하실 금액</span><b className="total-val">{won(total)}</b>
          </div>

          {/* §31 — 초기 상태 안내: '결제 성공' 아님. 입금 확인 후 결제 완료. */}
          <div className="deposit-emphasis">
            주문이 접수되었습니다.<br />
            아래 계좌로 입금기한까지 입금해 주세요.<br />
            입금 확인 후 결제가 완료되며 배송 준비가 시작됩니다.
          </div>

          <div className="deposit-box-lg">
            <div className="deposit-row"><span>주문번호</span><b>{pending?.order_id || "-"}</b></div>
            {deposit ? (
              <>
                <div className="deposit-row"><span>은행</span><b>{deposit.bank}</b></div>
                <div className="deposit-row">
                  <span>계좌번호</span>
                  <b className="account-num">
                    {deposit.account}
                    <button className="copy-btn" onClick={copyAccount}>{copied ? "✓ 복사됨" : copyFailed ? "복사 실패" : "복사"}</button>
                  </b>
                </div>
                <div className="deposit-row"><span>예금주</span><b>{deposit.holder}</b></div>
                {deposit.due_label ? (
                  <div className="deposit-row"><span>입금기한</span><b>{deposit.due_label}까지</b></div>
                ) : null}
              </>
            ) : (
              <div className="deposit-row"><span>계좌</span><b>계좌 안내를 불러오는 중…</b></div>
            )}
            <div className="deposit-row"><span>입금자명</span><b>{form.depositor || form.name || "-"}</b></div>
            <div className="deposit-row highlight"><span>입금 금액</span><b>{won(total)}</b></div>
          </div>

          {error && <p className="stock-alert">{error}</p>}
          <button className="checkout-btn big" disabled={submitting} onClick={confirmDeposit}>
            {submitting ? "처리 중..." : "[ 입금 완료 및 확인 요청 ]"}
          </button>
        </div>
      </main>
    );
  }

  // ══════════ 화면 3: 입금 확인 중 ══════════
  const pending = loadPending();
  // [SESSION L · TASK 29] pending 없는 직접 진입 — ₩0·"-" 확인 화면 대신 실제 상태 안내
  if (!pending) {
    return (
      <main className="checkout-page">
        <div className="checkout-box pending-box">
          <h1 className="checkout-title">진행 중인 결제가 없습니다</h1>
          <p className="pending-text">
            주문이 완료되었거나 결제 정보가 만료되었을 수 있습니다.
          </p>
          <p className="buy-note">
            <Link href="/" style={{ color: "inherit", textDecoration: "underline" }}>
              컬렉션으로 →
            </Link>
            {"　"}
            <Link href="/orders" style={{ color: "inherit", textDecoration: "underline" }}>
              주문 조회 · 반품/교환 →
            </Link>
          </p>
        </div>
      </main>
    );
  }
  return (
    <main className="checkout-page">
      <div className="checkout-box pending-box">
        <div className="pending-icon">⏳</div>
        <h1 className="checkout-title">결제 확인 중입니다</h1>
        <p className="pending-text">
          입금 확인 후 순차적으로 처리됩니다. <br />
          확인이 완료되면 주문 상태가 <b>'결제 완료 및 출고 준비 중'</b>으로 전환됩니다.
        </p>
        <div className="deposit-box-lg">
          <div className="deposit-row"><span>주문번호</span><b>{pending?.order_id || "-"}</b></div>
          <div className="deposit-row"><span>입금 금액</span><b>{won(pending?.total ?? finalTotal)}</b></div>
          <div className="deposit-row">
            <span>입금 계좌</span>
            <b>{(() => { const d = pending?.deposit_info ?? channelInfo; return d ? `${d.bank} ${d.account}` : "-"; })()}</b>
          </div>
          {pending?.deposit_info?.due_label ? (
            <div className="deposit-row"><span>입금기한</span><b>{pending.deposit_info.due_label}까지</b></div>
          ) : null}
        </div>
        <p className="buy-note">이 페이지를 닫아도 우측 하단 장바구니 아이콘의 '결제 진행 현황'에서 상태를 확인할 수 있습니다.</p>
        {/* [Session I] 주문 조회·반품/교환 진입 — 회원 주문내역 / 게스트 주문번호+연락처 조회 */}
        <p className="buy-note">
          <Link href="/orders" style={{ color: "inherit", textDecoration: "underline" }}>
            주문 조회 · 반품/교환 요청 →
          </Link>
        </p>
      </div>
    </main>
  );
}
