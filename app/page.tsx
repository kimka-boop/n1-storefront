"use client";

/**
 * N°1 PIECES v2.0 — 홈 (다크 에디토리얼 × 개인화 큐레이션)
 *
 * 보존 계약 (Owner 지시 §1):
 *  - 상품 데이터: /api/products (Google Sheets Products + Pairs) — 30초 폴링 그대로
 *  - 상품 상세 이동: 카드 → /product/[id] (기존 라우트)
 *  - 장바구니: CartProvider 그대로 (내비 아이콘 + 페어 '세트로 담기')
 *  - 결제/주문: 기존 quick-order 모달(계좌이체) + PDP 구매 CTA 딥링크(?product=&color=&size=)
 *  - 검색: 컬렉션 내 검색(이름) + 성별 탭 세션 저장 + ?tab= 딥링크
 *  - 코디(Pairs): 사전 계산된 TOP×BOTTOM 매핑만 소비, 풀착장 미리보기 유지
 *
 * 새로 추가된 것은 UI 계층과 클라이언트 개인화뿐이다 (서버 계약 변경 없음).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { useCart } from "@/components/CartProvider";
import type { CartItem } from "@/lib/cart";
import { mediaFor } from "@/lib/media";
import { categoryOf, FIT_LABEL, fitPresetSize, preferenceShift } from "@/lib/fit";
import { productColors, purchaseState, buildCollectionPairs, type CollectionPair } from "@/lib/experience";
import { WEEKLY_CLOSE_LABEL, WEEKLY_OPEN_LABEL, WEEKLY_TAGLINE, PDP_SHIPPING_COPY } from "@/lib/businessRules";
import { categoryShort, genderKo, materialText, noticeAsText, originDisplay, washingText } from "@/lib/display";
import { PostcodeSearch, emptyAddress, type AddressValue } from "@/components/PostcodeSearch";
import V2Nav from "@/components/v2/V2Nav";
import CurationHUD from "@/components/v2/CurationHUD";
import TasteSummaryBar from "@/components/v2/TasteSummaryBar";
import ProductCard from "@/components/v2/ProductCard";
import TasteProfileSidebar from "@/components/v2/TasteProfileSidebar";
import EditorialFooter from "@/components/v2/EditorialFooter";
import { SearchIcon as V2SearchIcon } from "@/components/Icons";
import { CloseIcon, GridIcon, ListIcon } from "@/components/v2/V2Icons";
import {
  BUCKET_LABEL,
  bucketCounts,
  bucketOf,
  buildCuration,
  CURATION_SIZE,
  dimensionMetrics,
  loadTasteTags,
  loadWishlist,
  priceRange,
  saveTasteTags,
  saveWishlist,
  type CategoryBucket,
  type TasteTagId,
} from "@/lib/taste";

interface FitInfo {
  thickness: string;
  stretch: string;
  sheer: string;
  lining: string;
  shape: string;
}
interface NoticeInfo {
  manufacturer: string;
  madeAt: string;
  colorSize: string;
  quality: string;
  as: string;
}
interface Product {
  id: string;
  name: string;
  category: string;
  gender?: string;
  price: number;
  stockStatus: string;
  lookbookStatus: string;
  lookbookImage: string;
  material?: string;
  washingInfo?: string;
  sizeChart?: string;
  modelInfo?: string;
  fit?: FitInfo;
  origin?: string;
  notice?: NoticeInfo;
  colorOptions?: string[];
  sizeOptions?: string[];
  optionStock?: Record<string, number>;
  image01?: string;
  image02?: string;
  image03?: string;
  image04?: string;
  image05?: string;
  imageQAStatus?: string;
}

type GenderKey = "all" | "male" | "female" | "genderless";
type CategoryKey = "all" | CategoryBucket;
type ViewMode = "grid" | "list";

const GENDER_API: Record<"male" | "female" | "genderless", "MALE" | "FEMALE" | "GENDERLESS"> = {
  male: "MALE",
  female: "FEMALE",
  genderless: "GENDERLESS",
};

const SHOT_LABELS = ["전체샷", "45도", "90도", "후면", "제품만"];
const CATEGORY_TABS: { key: CategoryKey; label: string }[] = [
  { key: "all", label: "ALL" },
  { key: "outer", label: BUCKET_LABEL.outer },
  { key: "top", label: BUCKET_LABEL.top },
  { key: "bottom", label: BUCKET_LABEL.bottom },
  { key: "acc", label: BUCKET_LABEL.acc },
  { key: "etc", label: BUCKET_LABEL.etc },
];

function orRef(v?: string): string {
  const s = (v || "").trim();
  if (s && s !== "상세페이지 참조") return s;
  return "";
}

function folderIdFromUrl(url: string): string | null {
  const m = (url || "").match(/drive\.google\.com\/drive\/folders\/([\w-]+)/);
  return m ? m[1] : null;
}

function driveImg(fileId: string, w = 1000) {
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w${w}&v=${Math.floor(Date.now() / 600000)}`;
}

function parseSizeChart(chart: string): { cols: string[]; rows: { label: string; vals: string[] }[] } | null {
  if (!chart || !chart.trim()) return null;
  const cleaned = chart.replace(/\s*\((?:한국사이즈|단위)[\s\S]*$/, "").trim();
  const groups = cleaned.split(/\s*\|\s*|\s+(?=[A-Z0-9가-힣]+\(|\d+[-~]\d+)/).filter(Boolean);
  const rows: { label: string; vals: string[] }[] = [];
  const colSet = new Set<string>();
  const parsed = groups
    .map((g) => {
      const m = g.match(/^([^:：-]+)[-:：]\s*([^:：]+)$/);
      if (!m) return null;
      const label = m[1].trim();
      const items: [string, string][] = [];
      for (const part of m[2].split(/[,，·\/|]/)) {
        const kv = part.match(/([가-힣A-Za-z()앞뒤~\s]+?)\s*([0-9]+(?:\.[0-9]+)?(?:-[0-9]+(?:\.[0-9]+)?)?)\s*(?:cm)?\s*$/);
        if (kv) items.push([kv[1].trim(), kv[2].trim()]);
      }
      return { label, items };
    })
    .filter(Boolean) as { label: string; items: [string, string][] }[];
  if (parsed.length < 1 || !parsed.some((p) => p.items.length >= 2)) return null;
  parsed.forEach((p) => p.items.forEach(([k]) => colSet.add(k)));
  const cols = Array.from(colSet);
  parsed.forEach((p) => {
    rows.push({ label: p.label, vals: cols.map((c) => p.items.find(([k]) => k === c)?.[1] ?? "-") });
  });
  return { cols, rows };
}

function SizeChartTable({ chart }: { chart?: string }) {
  const parsed = parseSizeChart(chart || "");
  if (!parsed) {
    const v = orRef(chart);
    return v ? (
      <div className="info-row">
        <span className="nowrap">실측 사이즈</span>
        <b>{v}</b>
      </div>
    ) : null;
  }
  return (
    <div className="size-table-wrap">
      <span className="size-table-title">실측사이즈 (단위 cm)</span>
      <table className="size-table">
        <thead>
          <tr>
            <th>사이즈</th>
            {parsed.cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {parsed.rows.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              {r.vals.map((v, i) => (
                <td key={i}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {chart?.includes("오차") || chart?.includes("차이") ? null : (
        <p className="size-note">· 측정 위치와 방법에 따라 1~3cm의 오차가 있을 수 있습니다</p>
      )}
    </div>
  );
}

function PolicyTabs() {
  const [tab, setTab] = useState<"shipping" | "exchange" | "return">("shipping");
  const TABS = [
    { key: "shipping", label: "배송" },
    { key: "exchange", label: "교환" },
    { key: "return", label: "반품" },
  ] as const;
  return (
    <div className="spec-block">
      <h3 className="spec-title">배송 · 교환 · 반품 안내</h3>
      <div className="policy-tabs">
        {TABS.map((t) => (
          <button key={t.key} className={`policy-tab ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="policy-content">
        {tab === "shipping" && (
          <ul className="policy-list">
            <li>· {PDP_SHIPPING_COPY[0]}</li>
            <li>· {PDP_SHIPPING_COPY[1]}</li>
            <li className="policy-highlight">· {PDP_SHIPPING_COPY[2]}</li>
          </ul>
        )}
        {tab === "exchange" && (
          <ul className="policy-list">
            <li>· 상품 수령 후 7일 이내 고객센터로 신청 가능</li>
            <li>· 사이즈/색상 교환 1회 무료 (재고 있을 시)</li>
            <li>· 왕복 배송비 6,000원 고객 부담 (단순 변심 기준)</li>
            <li>· 택 제거·착용 흔적·세탁·향수 냄새가 있으면 교환이 불가합니다</li>
          </ul>
        )}
        {tab === "return" && (
          <ul className="policy-list">
            <li>· 상품 수령 후 7일 이내 신청 가능</li>
            <li>· 단순 변심 반품 편도 배송비 3,000원 고객 부담</li>
            <li>· 교환/반품 불가: 택 제거·착용 흔적·세탁/향수 냄새 등 상품 가치 훼손 시, 모니터 색상 차이</li>
            <li>· 표기·광고 내용과 상이한 상품은 전자상거래법에 따라 청약철회 가능합니다</li>
          </ul>
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════ */

export default function Home() {
  const { fit } = useAuth();
  const cart = useCart();

  const [products, setProducts] = useState<Product[]>([]);
  const [pairs, setPairs] = useState<CollectionPair[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [failedImg, setFailedImg] = useState<Record<string, true>>({});
  const [error, setError] = useState("");
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [dDay, setDDay] = useState("");

  /* 개인화 (클라이언트 전용, 서버 전송 없음) */
  const [tags, setTags] = useState<TasteTagId[]>([]);
  const [wish, setWish] = useState<string[]>([]);
  const [tagStateReady, setTagStateReady] = useState(false);

  /* 필터/뷰 */
  const [genderTab, setGenderTab] = useState<GenderKey>("all");
  const [category, setCategory] = useState<CategoryKey>("all");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ViewMode>("grid");
  const searchRef = useRef<HTMLInputElement>(null);

  /* 상세 모달 (기존 구매 플로우) */
  const [selected, setSelected] = useState<Product | null>(null);
  const [slide, setSlide] = useState(0);
  const [slideIds, setSlideIds] = useState<string[]>([]);
  const [selColor, setSelColor] = useState("");
  const [selSize, setSelSize] = useState("");
  const [optTouched, setOptTouched] = useState(false);
  const [orderStage, setOrderStage] = useState<"options" | "form" | "done">("options");
  const [orderForm, setOrderForm] = useState({ name: "", phone: "", email: "", depositor: "", memo: "" });
  const [orderAddr, setOrderAddr] = useState<AddressValue>(emptyAddress());
  const [orderResult, setOrderResult] = useState<{
    order_id: string;
    total: number;
    type: string;
    notice?: string;
    bank: string;
    account: string;
    holder: string;
  } | null>(null);
  const [orderError, setOrderError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  /* 페어 풀착장 미리보기 */
  const [previewPairId, setPreviewPairId] = useState<string | null>(null);

  /* 1. 다크 홈 스코프 */
  useEffect(() => {
    document.documentElement.classList.add("n1v2-home");
    return () => document.documentElement.classList.remove("n1v2-home");
  }, []);

  /* 2. 저장된 취향/찜 복원 */
  useEffect(() => {
    setTags(loadTasteTags());
    setWish(loadWishlist());
    setTagStateReady(true);
  }, []);

  /* 3. D-Day (기존 로직) */
  useEffect(() => {
    const calc = () => {
      const now = new Date();
      const day = now.getDay();
      let daysLeft = (8 - day) % 7;
      if (daysLeft === 0) daysLeft = 7;
      const next = new Date(now);
      next.setDate(now.getDate() + daysLeft);
      next.setHours(0, 0, 0, 0);
      const diff = Math.ceil((next.getTime() - now.getTime()) / 86400000);
      setDDay(daysLeft === 0 ? "D-DAY" : `D-${diff}`);
    };
    calc();
    const t = setInterval(calc, 60000);
    return () => clearInterval(t);
  }, []);

  /* 4. 성별 탭 복원 + ?tab= 딥링크 */
  const changeGender = useCallback((t: GenderKey) => {
    setGenderTab(t);
    if (t === "all") localStorage.removeItem("n1_gender_tab");
    else localStorage.setItem("n1_gender_tab", t);
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("tab");
    if (t === "all" || t === "male" || t === "female" || t === "genderless") {
      changeGender(t);
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }
    const saved = localStorage.getItem("n1_gender_tab");
    if (saved === "male" || saved === "female" || saved === "genderless") setGenderTab(saved);
  }, [changeGender]);

  /* 5. 상품 로딩 (30초 폴링) */
  const fetchProducts = useCallback(async () => {
    try {
      const res = await fetch("/api/products", { cache: "no-store" });
      const data = await res.json();
      if (data.ok) {
        setProducts(data.products || []);
        setPairs(data.pairs || []);
        setError("");
      } else {
        setError("지금 상품 목록을 불러오지 못했어요 — 잠시 후 다시 시도해 주세요");
      }
    } catch {
      setError("서버에 연결하지 못했어요 — 잠시 후 다시 시도해 주세요");
    } finally {
      setProductsLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchProducts();
    const t = setInterval(() => void fetchProducts(), 30_000);
    return () => clearInterval(t);
  }, [fetchProducts]);

  const loadThumb = useCallback(async (p: Product) => {
    const fid = folderIdFromUrl(p.lookbookImage);
    if (!fid) return;
    try {
      const res = await fetch(`/api/lookbook-files?folder=${fid}`);
      const data = await res.json();
      if (data.ok && data.thumb) setThumbs((prev) => (prev[p.id] ? prev : { ...prev, [p.id]: data.thumb }));
    } catch {
      /* 썸네일 실패는 조용히 — imageOf 의 다음 소스가 이어받는다 */
    }
  }, []);

  useEffect(() => {
    const pending = products.filter((p) => !thumbs[p.id] && folderIdFromUrl(p.lookbookImage));
    pending.slice(0, 4).forEach((p) => void loadThumb(p));
  }, [products, thumbs, loadThumb]);

  const imageOf = useCallback(
    (p: Product): string | null => {
      if (failedImg[p.id]) return null;
      const media = mediaFor(p.id, p.lookbookImage, p);
      return media?.thumb || media?.front || thumbs[p.id] || null;
    },
    [failedImg, thumbs],
  );

  const markFail = useCallback((id: string) => setFailedImg((f) => (f[id] ? f : { ...f, [id]: true })), []);

  /* 6. 개인화 큐레이션 */
  const curation = useMemo(
    () => buildCuration({ products, tags, gender: genderTab, query }),
    [products, tags, genderTab, query],
  );

  const counts = useMemo(() => bucketCounts(curation.curated), [curation.curated]);

  /**
   * [A5] SKU가 0건인 카테고리 탭은 UI에서 숨긴다.
   *  - CATEGORY_TABS / BUCKET_LABEL 매핑 코드는 그대로 유지 (삭제 금지)
   *  - 시트에 OUTER·ACC·ETC 상품이 추가되면 counts > 0 이 되어 자동으로 다시 노출된다.
   */
  const visibleTabs = useMemo(
    () => CATEGORY_TABS.filter((t) => t.key === "all" || counts[t.key] > 0),
    [counts],
  );

  // 선택 중이던 카테고리가 0건이 된 경우(태그 변경·성별 전환) 전체로 안전 복귀
  useEffect(() => {
    if (category !== "all" && counts[category] === 0) setCategory("all");
  }, [counts, category]);

  const visible = useMemo(
    () => (category === "all" ? curation.curated : curation.curated.filter((s) => bucketOf(s.product) === category)),
    [curation.curated, category],
  );

  const metrics = useMemo(() => dimensionMetrics(curation.curated, tags), [curation.curated, tags]);
  const prices = useMemo(() => priceRange(curation.curated), [curation.curated]);

  const indexOf = useMemo(() => {
    const m = new Map<string, number>();
    curation.curated.forEach((s, i) => m.set(s.product.id, i));
    return m;
  }, [curation.curated]);

  /* 7. 태그/찜 */
  const addTag = (id: TasteTagId) => {
    setTags((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      saveTasteTags(next);
      return next;
    });
  };
  const removeTag = (id: TasteTagId) => {
    setTags((prev) => {
      const next = prev.filter((x) => x !== id);
      saveTasteTags(next);
      return next;
    });
  };
  const toggleWish = (id: string) => {
    setWish((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      saveWishlist(next);
      return next;
    });
  };

  /* 8. 코디 (기존 정책 함수 그대로) */
  const lookRows = useMemo(() => {
    const scope = genderTab === "all" ? "all" : GENDER_API[genderTab];
    const { rows } = buildCollectionPairs(products, pairs, scope, query);
    return rows.slice(0, 8);
  }, [products, pairs, genderTab, query]);

  const previewRow = previewPairId ? lookRows.find((r) => r.pair.pairId === previewPairId) ?? null : null;

  const closePreview = useCallback(() => setPreviewPairId(null), []);

  useEffect(() => {
    if (!previewPairId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePreview();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewPairId, closePreview]);

  /* 9. PDP 구매 CTA 딥링크 → 모달 자동 오픈 */
  const openDetail = useCallback(
    async (p: Product, preset?: { color?: string; size?: string }) => {
      const fid = folderIdFromUrl(p.lookbookImage);
      const colors = productColors(p.colorOptions);
      const apply = () => {
        setSelColor(preset?.color || (colors.length === 1 ? colors[0].value : ""));
        const kind = categoryOf({ name: p.name, category: p.category });
        const baseSize = (kind === "bottom" ? fit?.bottomSize : fit?.topSize) || "";
        const presetSize = fitPresetSize(p.name, baseSize, fit?.preferredFit || "", p.sizeOptions || []);
        setSelSize(preset?.size || presetSize || (p.sizeOptions?.length === 1 ? p.sizeOptions[0] : ""));
        setOptTouched(false);
        setOrderStage("options");
        setOrderResult(null);
        setOrderError("");
      };
      if (!fid) {
        setSelected(p);
        setSlide(0);
        setSlideIds([]);
        apply();
        return;
      }
      try {
        const res = await fetch(`/api/lookbook-files?folder=${fid}`);
        const data = await res.json();
        if (data.ok) setSlideIds(data.files.map((f: { id: string }) => f.id));
        setSelected(p);
        setSlide(0);
        apply();
      } catch {
        setSelected(p);
        setSlide(0);
        setSlideIds([]);
        apply();
      }
    },
    [fit],
  );

  useEffect(() => {
    if (!products.length) return;
    const sp = new URLSearchParams(window.location.search);
    const pid = sp.get("product");
    if (!pid) return;
    const p = products.find((x) => x.id === pid);
    if (p) {
      void openDetail(p, { color: sp.get("color") || undefined, size: sp.get("size") || undefined });
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [products, openDetail]);

  const colorPairs = selected ? productColors(selected.colorOptions) : [];
  const buyState = selected ? purchaseState(selected, selColor, selSize) : "choose";
  const variantStock = (() => {
    if (!selected?.optionStock) return null;
    const os = selected.optionStock;
    const pairKey = selColor && selSize ? `${selColor}_${selSize}` : "";
    const pairKeyNs = pairKey.replace(/\s/g, "");
    if (pairKey && os[pairKey] !== undefined) return os[pairKey];
    if (pairKeyNs && os[pairKeyNs] !== undefined) return os[pairKeyNs];
    if (selSize && os[selSize] !== undefined) return os[selSize];
    if (selColor && os[selColor] !== undefined) return os[selColor];
    return null;
  })();
  const lowStock = variantStock !== null && variantStock > 0 && variantStock <= 5;
  const quickOrderReady = Boolean(
    orderForm.name.trim() &&
      orderForm.phone.trim() &&
      orderAddr.postalCode &&
      orderAddr.roadAddress &&
      orderAddr.detailAddress.trim(),
  );

  const submitOrder = useCallback(async () => {
    if (!selected) return;
    setSubmitting(true);
    setOrderError("");
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: {
            name: orderForm.name,
            phone: orderForm.phone,
            email: orderForm.email.trim() || undefined,
            postal_code: orderAddr.postalCode,
            address1: orderAddr.roadAddress,
            address2: orderAddr.detailAddress,
            delivery_memo: orderForm.memo.trim() || undefined,
            depositor: orderForm.depositor || orderForm.name,
          },
          items: [
            {
              sku: selected.id,
              color: selColor,
              colorIndex: (selected.colorOptions || []).reduce<number>((acc, raw, i) => {
                const parts = raw.includes("·") ? raw.split("·") : raw.split(/\s+\/\s+/);
                const hit = parts.map((s) => s.trim()).find((s) => s === selColor);
                return hit !== undefined ? i : acc;
              }, -1),
              size: selSize,
              qty: 1,
            },
          ],
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setOrderResult({
          order_id: data.order_id,
          total: data.total_amount,
          type: data.shipping.type,
          notice: data.shipping.notice,
          bank: data.deposit_info.bank,
          account: data.deposit_info.account,
          holder: data.deposit_info.holder,
        });
        setOrderStage("done");
        void fetchProducts();
      } else {
        setOrderError(data.error || "주문 처리 중 오류가 발생했습니다");
      }
    } catch {
      setOrderError("서버 연결 실패 — 잠시 후 다시 시도해주세요");
    } finally {
      setSubmitting(false);
    }
  }, [selected, orderForm, orderAddr, selColor, selSize, fetchProducts]);

  const addPairToCart = (openDrawer: boolean) => {
    if (!previewRow) return;
    for (const p of [previewRow.top, previewRow.bottom]) {
      const item: CartItem = {
        sku: p.id,
        name: p.name,
        color: "",
        size: "",
        qty: 1,
        unit_price: p.price,
        image: imageOf(p) || undefined,
      };
      cart.add(item);
    }
    if (openDrawer) cart.setOpen(true);
    closePreview();
  };

  const pairAddable =
    previewRow !== null &&
    [previewRow.top, previewRow.bottom].every((p) => !(p.colorOptions || []).length && !(p.sizeOptions || []).length);

  const focusSearch = () => {
    document.getElementById("curation")?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => searchRef.current?.focus(), 380);
  };
  const openCs = () => window.dispatchEvent(new Event("n1:open-cs"));
  const openFit = () => window.dispatchEvent(new Event("n1:open-fit"));
  const scrollToTaste = () => document.getElementById("taste")?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <main className="n1v2">
      <V2Nav
        cartCount={cart.count}
        onSearch={focusSearch}
        onCart={() => cart.setOpen(true)}
        onCs={openCs}
        onTaste={scrollToTaste}
      />

      {/* ═══ SECTION 2 — HERO ═══ */}
      <section className="v2-hero" aria-label="N°1 PIECES 소개">
        <div className="v2-hero-media" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/editorial-media/PRD-W-52/01_front.jpg" alt="" />
          <span className="v2-hero-scrim" />
          <span className="v2-hero-grain" />
        </div>

        <div className="v2-wrap v2-hero-inner">
          <div className="v2-hero-copy">
            <p className="v2-hero-kicker">[ Personal Edition ]</p>
            <h1 className="v2-hero-title">
              <span>20 Pieces.</span>
              <span>Selected</span>
              <span>
                For{" "}
                <span className="v2-hero-you">
                  You.
                  <svg className="v2-hero-underline" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
                    <path
                      d="M3 14 C 40 6, 78 5, 116 9 S 172 15, 197 8"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </span>
            </h1>
            <p className="v2-hero-sub">당신의 취향을 학습해 선별한 이번 주의 20가지 아이템.</p>

            <a className="v2-hero-cta" href="#curation">
              Your 20 Pieces <span aria-hidden="true">→</span>
            </a>

            <p className="v2-hero-meta">
              <span>
                {WEEKLY_CLOSE_LABEL} <b>{dDay || "—"}</b>
              </span>
              <span>
                <b>{products.length}</b> Pieces
              </span>
              <span>
                <b>{pairs.length}</b> Looks
              </span>
            </p>
          </div>

          <CurationHUD
            productCount={products.length}
            pairCount={pairs.length}
            curationSize={CURATION_SIZE}
            ready={productsLoaded}
          />
        </div>

        <span className="v2-tape" aria-hidden="true">
          N°1 — Selected Weekly
        </span>
      </section>

      {/* ═══ SECTION 3 — TASTE SUMMARY ═══ */}
      <TasteSummaryBar
        tags={tags}
        matchRate={curation.matchRate}
        aligned={curation.aligned}
        adjacent={curation.adjacent}
        exploratory={curation.exploratory}
        loaded={productsLoaded && tagStateReady}
      />

      {error && (
        <div className="v2-wrap">
          <div className="error" role="alert" style={{ padding: "20px 0" }}>
            ⚠️ {error}
            <br />
            <button type="button" className="error-retry" onClick={() => void fetchProducts()}>
              다시 시도
            </button>
          </div>
        </div>
      )}

      {/* ═══ SECTION 4 — CURATION GRID + TASTE SIDEBAR ═══ */}
      <div className="v2-main">
        <div className="v2-col-main">
          <section id="curation" className="v2-anchor" aria-label="개인 큐레이션">
            <header className="v2-sec-head">
              <p className="v2-sec-kicker">[ Personal Curation ]</p>
              <h2 className="v2-sec-title">Your {CURATION_SIZE} Pieces</h2>
              <p className="v2-sec-sub">
                지금, 당신을 위한 {curation.curated.length || CURATION_SIZE}개의 큐레이션.
                {curation.candidateCount > CURATION_SIZE
                  ? ` 전체 ${curation.candidateCount}개 중 적합도 상위 ${curation.curated.length}개입니다.`
                  : ""}
              </p>
            </header>

            <div className="v2-filterbar">
              <div className="v2-cats" role="tablist" aria-label="카테고리 필터">
                {visibleTabs.map((t) => {
                  const n = t.key === "all" ? counts.all : counts[t.key];
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={category === t.key}
                      className={`v2-cat${category === t.key ? " on" : ""}`}
                      onClick={() => setCategory(t.key)}
                    >
                      {t.label} <em>({n})</em>
                    </button>
                  );
                })}
              </div>

              <div className="v2-tools">
                <span className="v2-gender">
                  <label htmlFor="v2-gender-select" className="v2-taste-label">
                    FIT
                  </label>
                  <select
                    id="v2-gender-select"
                    value={genderTab}
                    onChange={(e) => changeGender(e.target.value as GenderKey)}
                    aria-label="성별 컬렉션"
                  >
                    <option value="all">전체</option>
                    <option value="male">남성</option>
                    <option value="female">여성</option>
                    <option value="genderless">젠더리스</option>
                  </select>
                </span>

                <span className="v2-search">
                  <V2SearchIcon size={13} />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="SEARCH"
                    aria-label="컬렉션 내 검색"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery("")} aria-label="검색어 지우기">
                      <CloseIcon size={11} />
                    </button>
                  )}
                </span>

                <div className="v2-view" role="group" aria-label="보기 방식">
                  <button
                    type="button"
                    className={view === "grid" ? "on" : ""}
                    aria-pressed={view === "grid"}
                    aria-label="그리드 보기"
                    onClick={() => setView("grid")}
                  >
                    <GridIcon size={14} />
                  </button>
                  <button
                    type="button"
                    className={view === "list" ? "on" : ""}
                    aria-pressed={view === "list"}
                    aria-label="리스트 보기"
                    onClick={() => setView("list")}
                  >
                    <ListIcon size={14} />
                  </button>
                </div>
              </div>
            </div>

            {visible.length ? (
              <div className={`v2-grid${view === "list" ? " is-list" : ""}`}>
                {visible.map(({ product, band }, i) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    index={indexOf.get(product.id) ?? i}
                    image={imageOf(product)}
                    wished={wish.includes(product.id)}
                    band={band}
                    view={view}
                    eager={i < 5}
                    onWish={toggleWish}
                    onMediaFail={markFail}
                  />
                ))}
              </div>
            ) : !productsLoaded ? (
              <p className="v2-empty">
                <b>CURATING</b>
                불러오는 중 — 잠시만 기다려 주세요.
              </p>
            ) : query ? (
              <p className="v2-empty">
                <b>NO MATCH</b>
                검색 결과가 없습니다 — 다른 이름으로 찾아보세요.
              </p>
            ) : (
              <p className="v2-empty">
                <b>EMPTY</b>
                이 조건에는 상품이 없습니다 — 필터를 바꿔 보세요.
              </p>
            )}
          </section>

          {/* CURATED LOOKS — 기존 Pairs 자산 보존 */}
          {lookRows.length > 0 && (
            <section id="looks" className="v2-looks v2-anchor" aria-label="추천 코디">
              <div className="v2-looks-head">
                <p className="v2-looks-title">[ Curated Looks ]</p>
                <p className="v2-looks-sub">상의 · 하의로 미리 맞춰 둔 조합 {lookRows.length}쌍</p>
              </div>
              <div className="v2-looks-rail">
                {lookRows.map(({ pair, top, bottom }) => (
                  <article className="v2-look" key={pair.pairId}>
                    <div className="v2-look-pair">
                      <div className="v2-look-shot">
                        <Link href={`/product/${top.id}`} aria-label={top.name}>
                          {imageOf(top) ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={imageOf(top)!} alt={top.name} loading="lazy" />
                          ) : (
                            <span>준비 중</span>
                          )}
                        </Link>
                        <span aria-hidden="true">TOP</span>
                      </div>
                      <div className="v2-look-shot">
                        <Link href={`/product/${bottom.id}`} aria-label={bottom.name}>
                          {imageOf(bottom) ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={imageOf(bottom)!} alt={bottom.name} loading="lazy" />
                          ) : (
                            <span>준비 중</span>
                          )}
                        </Link>
                        <span aria-hidden="true">BOTTOM</span>
                      </div>
                    </div>
                    <p className="v2-look-names">
                      <b>{top.name}</b>
                      <br />
                      {bottom.name}
                    </p>
                    <div className="v2-look-actions">
                      <span className="v2-look-total">₩{(top.price + bottom.price).toLocaleString("ko-KR")}</span>
                      {pair.pairPreviewImage && pair.pairStatus !== "PENDING_PREVIEW" ? (
                        <button type="button" className="v2-look-btn" onClick={() => setPreviewPairId(pair.pairId)}>
                          풀 착장 보기
                        </button>
                      ) : (
                        <span className="v2-look-btn" style={{ opacity: 0.4, cursor: "default" }}>
                          미리보기 준비 중
                        </span>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* SIDEBAR */}
        <aside className="v2-col-side">
          <TasteProfileSidebar
            tags={tags}
            metrics={metrics}
            price={prices}
            fitLabel={
              fit ? `${FIT_LABEL[fit.preferredFit] ?? fit.preferredFit} · ${fit.topSize || fit.bottomSize || ""}` : ""
            }
            onAdd={addTag}
            onRemove={removeTag}
            onOpenFit={openFit}
            moodImage="/editorial-media/PRD-M-51/04_back.jpg"
          />
        </aside>
      </div>

      {/* ═══ SECTION 5 ═══ */}
      <EditorialFooter
        onOpenTaste={() => {
          scrollToTaste();
          openFit();
        }}
      />

      {/* 페어 풀착장 미리보기 (기존 기능 유지) */}
      {previewRow && (
        <div className="pair-preview pinned" role="dialog" aria-modal="true" aria-label="코디 풀 착장 미리보기">
          <div className="pair-preview-backdrop" onClick={closePreview} />
          <div className="pair-preview-card">
            <button type="button" className="pair-preview-close" onClick={closePreview} aria-label="미리보기 닫기">
              <CloseIcon size={14} />
            </button>
            <div className="pair-preview-media">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewRow.pair.pairPreviewImage}
                alt={`${previewRow.top.name} · ${previewRow.bottom.name} 풀 착장 미리보기`}
              />
            </div>
            <div className="pair-preview-body">
              <p className="pair-preview-kicker">
                {previewRow.pair.scopeLabel} 코디
                {previewRow.pair.pairReasonShort ? ` · ${previewRow.pair.pairReasonShort}` : ""}
              </p>
              <ul className="pair-preview-items">
                {(["top", "bottom"] as const).map((slot) => {
                  const p = previewRow[slot];
                  return (
                    <li key={p.id} className="pair-preview-item">
                      <span className="pp-slot">{slot === "top" ? "상의" : "하의"}</span>
                      <Link href={`/product/${p.id}`} onClick={closePreview} className="pp-name">
                        {p.name}
                      </Link>
                      <span className="pp-price">₩{p.price.toLocaleString("ko-KR")}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="pair-preview-total">
                합계 ₩{(previewRow.top.price + previewRow.bottom.price).toLocaleString("ko-KR")}
              </p>
              <div className="pair-preview-actions">
                <Link href={`/product/${previewRow.top.id}`} onClick={closePreview} className="pp-btn ghost">
                  상의 보기
                </Link>
                <Link href={`/product/${previewRow.bottom.id}`} onClick={closePreview} className="pp-btn ghost">
                  하의 보기
                </Link>
                <button type="button" className="pp-btn" disabled={!pairAddable} onClick={() => addPairToCart(false)}>
                  둘 다 장바구니
                </button>
                <button type="button" className="pp-btn solid" disabled={!pairAddable} onClick={() => addPairToCart(true)}>
                  세트로 담기
                </button>
              </div>
              {!pairAddable && (
                <p className="pair-preview-note">
                  색상·사이즈 선택이 필요한 상품이 포함되어 있어, 각 상품 페이지에서 옵션을 선택해 담아주세요.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 구매 모달 (PDP 딥링크 / 기존 계좌이체 플로우) */}
      {selected && (
        <div className="modal" onClick={() => setSelected(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelected(null)} aria-label="닫기">
              ✕
            </button>
            <div className="slider">
              {slideIds[slide] ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  key={slide}
                  src={driveImg(slideIds[slide], 1000)}
                  alt={`${selected.name} — ${SHOT_LABELS[slide]}`}
                  className="slide-img"
                />
              ) : imageOf(selected) ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={imageOf(selected)!} alt={`${selected.name} — 대표컷`} className="slide-img" />
              ) : (
                <span className="slide-empty">이미지 준비 중</span>
              )}
              {slideIds.length > 1 && (
                <>
                  <button
                    className="nav prev"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlide((s) => (s - 1 + slideIds.length) % slideIds.length);
                    }}
                    aria-label="이전"
                  >
                    ‹
                  </button>
                  <button
                    className="nav next"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlide((s) => (s + 1) % slideIds.length);
                    }}
                    aria-label="다음"
                  >
                    ›
                  </button>
                  <div className="slide-label">
                    {SHOT_LABELS[slide]} ({slide + 1}/{slideIds.length})
                  </div>
                </>
              )}
            </div>

            <div className="detail-info">
              <p className="category">
                {[genderKo(selected.gender), categoryShort(selected.category)].filter(Boolean).join(" · ")}
              </p>
              <h2>{selected.name}</h2>
              <p className="detail-price">₩{selected.price.toLocaleString("ko-KR")}</p>

              <div className="buy-box">
                {colorPairs.length > 0 && (
                  <div className="option-row">
                    <span className="option-label">색상</span>
                    <div className="option-chips" role="group" aria-label="색상 선택">
                      {colorPairs.map((c) => (
                        <button
                          key={c.value}
                          type="button"
                          className={`option-chip ${selColor === c.value ? "selected" : ""}`}
                          aria-pressed={selColor === c.value}
                          onClick={() => {
                            setSelColor(c.value);
                            setOptTouched(true);
                          }}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {selected.sizeOptions && selected.sizeOptions.length > 0 && (
                  <div className="option-row">
                    <span className="option-label">사이즈</span>
                    {fit && selSize && (
                      <span className="fit-badge">
                        평소{" "}
                        {(categoryOf({ name: selected.name, category: selected.category }) === "bottom"
                          ? fit.bottomSize
                          : fit.topSize) ||
                          fit.topSize ||
                          fit.bottomSize}{" "}
                        기준 —{" "}
                        {(() => {
                          const shift = preferenceShift(selected.name, fit.preferredFit);
                          return shift === 0 ? "평소 사이즈 그대로" : shift === 1 ? "한 치수 여유 있게" : "두 치수 여유 있게";
                        })()}
                      </span>
                    )}
                    <div className="option-chips" role="group" aria-label="사이즈 선택">
                      {selected.sizeOptions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          className={`option-chip ${selSize === s ? "selected" : ""}`}
                          aria-pressed={selSize === s}
                          onClick={() => {
                            setSelSize(s);
                            setOptTouched(true);
                          }}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {buyState === "ready" && lowStock && <p className="stock-alert">품절 임박! 남은 수량: {variantStock}개</p>}

                {orderStage === "options" && (
                  <>
                    <div className="stock-line">
                      <span className={`stock-badge ${selected.stockStatus === "판매중" ? "in" : "out"}`}>
                        {buyState === "preparing" ? "옵션 확인 중" : selected.stockStatus}
                      </span>
                    </div>
                    {buyState === "ready" ? (
                      <button className="buy-btn" onClick={() => setOrderStage("form")}>
                        구매하기
                      </button>
                    ) : buyState === "soldout" ? (
                      <button className="buy-btn" disabled>
                        일시 품절
                      </button>
                    ) : buyState === "choose" ? (
                      <button className="buy-btn" disabled>
                        {optTouched ? "옵션을 선택해 주세요" : "옵션 선택"}
                      </button>
                    ) : (
                      <div className="unconfirmed-box">
                        <p className="unconfirmed-note">공급 옵션 확인이 필요한 상품이에요 — 잠시 후 다시 열어봐 주세요.</p>
                      </div>
                    )}
                    {buyState === "ready" && <p className="buy-note">결제 완료 후 신속하게 출고됩니다</p>}
                  </>
                )}

                {orderStage === "form" && (
                  <div className="order-form">
                    <h4 className="order-form-title">주문 정보 입력</h4>
                    <input
                      className="order-input"
                      placeholder="받는 분 성함"
                      value={orderForm.name}
                      onChange={(e) => setOrderForm({ ...orderForm, name: e.target.value })}
                    />
                    <input
                      className="order-input"
                      placeholder="연락처 (010-0000-0000)"
                      type="tel"
                      value={orderForm.phone}
                      onChange={(e) => setOrderForm({ ...orderForm, phone: e.target.value })}
                    />
                    <input
                      className="order-input"
                      placeholder="이메일 (주문 안내 발송용)"
                      type="email"
                      value={orderForm.email}
                      onChange={(e) => setOrderForm({ ...orderForm, email: e.target.value })}
                    />
                    <PostcodeSearch value={orderAddr} onChange={setOrderAddr} compact />
                    <input
                      className="order-input"
                      placeholder="배송 메모 (선택)"
                      value={orderForm.memo}
                      onChange={(e) => setOrderForm({ ...orderForm, memo: e.target.value })}
                    />
                    <input
                      className="order-input"
                      placeholder="입금자명 (주문자명과 같으면 비워도 됨)"
                      value={orderForm.depositor}
                      onChange={(e) => setOrderForm({ ...orderForm, depositor: e.target.value })}
                    />
                    <p className="order-summary">
                      {selected.name} · {colorPairs.find((c) => c.value === selColor)?.label ?? selColor}
                      {selSize && ` / ${selSize}`} · <b>₩{selected.price.toLocaleString("ko-KR")}</b>
                    </p>
                    {orderError && <p className="stock-alert">{orderError}</p>}
                    <div className="order-form-btns">
                      <button className="order-btn-back" onClick={() => setOrderStage("options")}>
                        ← 이전
                      </button>
                      <button
                        className="buy-btn order-btn-submit"
                        disabled={submitting || !quickOrderReady}
                        onClick={() => void submitOrder()}
                      >
                        {submitting ? "처리 중..." : "주문하기 (계좌이체)"}
                      </button>
                    </div>
                  </div>
                )}

                {orderStage === "done" && orderResult && (
                  <div className="order-done">
                    <p className="order-done-title">✓ 주문이 접수되었습니다</p>
                    <div className="deposit-box">
                      <div className="info-row">
                        <span>주문번호</span>
                        <b>{orderResult.order_id}</b>
                      </div>
                      <div className="info-row">
                        <span>입금 금액</span>
                        <b>₩{orderResult.total.toLocaleString("ko-KR")}</b>
                      </div>
                      <div className="info-row">
                        <span>입금 계좌</span>
                        <b>
                          {orderResult.bank} {orderResult.account}
                        </b>
                      </div>
                      <div className="info-row">
                        <span>예금주</span>
                        <b>{orderResult.holder}</b>
                      </div>
                      <div className="info-row">
                        <span>입금 기한</span>
                        <b>24시간 이내</b>
                      </div>
                    </div>
                    <p className="buy-note">입금 확인 후 출고됩니다. 주문번호를 보관해주세요.</p>
                    {orderResult.notice && <p className="split-notice">📦 {orderResult.notice}</p>}
                  </div>
                )}
              </div>

              <div className="info-rows">
                <div className="info-row">
                  <span>품번</span>
                  <b>{selected.id}</b>
                </div>
                <div className="info-row">
                  <span>배송</span>
                  <b>공급처 출고 일정에 따라 배송 시작 · 운송장 안내</b>
                </div>
              </div>

              <div className="spec-block">
                <h3 className="spec-title">소재 &amp; 핏</h3>
                {orRef(materialText(selected.material)) ? (
                  <div className="info-row">
                    <span>소재</span>
                    <b className="material-inline">{materialText(selected.material)}</b>
                  </div>
                ) : null}
                {selected.fit && (
                  <div className="fit-grid">
                    {(
                      [
                        ["두께감", selected.fit.thickness],
                        ["신축성", selected.fit.stretch],
                        ["비침", selected.fit.sheer],
                        ["안감", selected.fit.lining],
                        ["핏감", selected.fit.shape],
                      ] as const
                    ).map(([k, v]) =>
                      orRef(v) ? (
                        <div className="fit-cell" key={k}>
                          <span>{k}</span>
                          <b>{orRef(v)}</b>
                        </div>
                      ) : null,
                    )}
                  </div>
                )}
                {washingText(selected.washingInfo) ? (
                  <div className="info-row">
                    <span>세탁/취급</span>
                    <b>{washingText(selected.washingInfo)}</b>
                  </div>
                ) : null}
                <SizeChartTable chart={selected.sizeChart} />
                {orRef(selected.modelInfo) ? (
                  <div className="info-row">
                    <span>모델착용</span>
                    <b>{selected.modelInfo}</b>
                  </div>
                ) : null}
              </div>

              <div className="spec-block">
                <h3 className="spec-title">상품정보제공고시</h3>
                <div className="notice-table">
                  {orRef(materialText(selected.material)) ? (
                    <div className="info-row">
                      <span>제품 소재</span>
                      <b className="material-inline">{materialText(selected.material)}</b>
                    </div>
                  ) : null}
                  {colorPairs.length ? (
                    <div className="info-row">
                      <span>색상</span>
                      <b>{colorPairs.map((c) => c.label).join(", ")}</b>
                    </div>
                  ) : null}
                  {selected.sizeOptions?.length ? (
                    <div className="info-row">
                      <span>치수</span>
                      <b>{selected.sizeOptions.join(", ")}</b>
                    </div>
                  ) : null}
                  {orRef(selected.notice?.manufacturer) ? (
                    <div className="info-row">
                      <span>제조자(수입자)</span>
                      <b>{selected.notice!.manufacturer}</b>
                    </div>
                  ) : null}
                  {originDisplay(selected.origin) ? (
                    <div className="info-row">
                      <span>제조국(원산지)</span>
                      <b>{originDisplay(selected.origin)}</b>
                    </div>
                  ) : null}
                  {orRef(selected.notice?.madeAt) ? (
                    <div className="info-row">
                      <span>제조연월</span>
                      <b>{selected.notice!.madeAt}</b>
                    </div>
                  ) : null}
                  <div className="info-row">
                    <span>품질보증기준</span>
                    <b className="quality-tip">
                      수령 후 7일 이내 청약철회 가능
                      <span className="tooltip">
                        수령 후 7일 이내에 청약철회를 요청하실 수 있습니다. 이미 사용했거나 훼손된 상품은 청약철회 대상에서
                        제외됩니다. 전자상거래법상 소비자 청약철회 가능 범위를 준수합니다.
                      </span>
                    </b>
                  </div>
                  <div className="info-row">
                    <span>A/S 책임자</span>
                    <b>{noticeAsText(selected.notice?.as) || "N°1 고객센터"}</b>
                  </div>
                </div>
              </div>

              <PolicyTabs />

              <div className="thumbs">
                {slideIds.map((fid, n) => (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    key={fid}
                    src={driveImg(fid, 200)}
                    alt={SHOT_LABELS[n]}
                    className={`thumb ${n === slide ? "active" : ""}`}
                    onClick={() => setSlide(n)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <p
        className="v2-wrap"
        style={{ paddingBottom: 28, color: "var(--v2-muted)", fontSize: 11, letterSpacing: "0.04em" }}
      >
        {WEEKLY_TAGLINE} · {WEEKLY_OPEN_LABEL}
      </p>
    </main>
  );
}
