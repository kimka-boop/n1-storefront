export interface RetailProduct {
  id: string; name: string; gender?: string; category?: string; price: number;
  stockStatus: string; lookbookStatus: string; lookbookImage: string;
  material?: string; washingInfo?: string; sizeChart?: string; modelInfo?: string;
  origin?: string; fit?: { thickness?: string; stretch?: string; sheer?: string; lining?: string; shape?: string };
  notice?: { manufacturer?: string; madeAt?: string; colorSize?: string; quality?: string; as?: string };
  colorOptions?: string[]; sizeOptions?: string[]; optionStock?: Record<string, number>;
  /** 공급사 원시 옵션 보존 (§10) — 주문 생성용 code·raw 매핑, n1_option_ingest가 기록 */
  rawSupplierOptions?: Array<{ code: string; raw: string; color?: string; size?: string; price?: number; status?: string }>;
}

export function productColors(raw: string[] = []): {value: string; label: string}[] {
  const values = raw.flatMap(value => value.includes('·') ? value.split('·') : value.split(/\s+\/\s+/))
    .map(value => value.trim()).filter(value => value && !/UNKNOWN|상세페이지 참조/i.test(value));
  return Array.from(new Set(values)).map(value => ({ value, label: value.replace(/겨자/g, '머스타드') }));
}

export function quickBuyUrl(id: string, color: string, size: string): string {
  return '/?' + new URLSearchParams({product: id, color, size}).toString();
}

/** 구매 상태 — Owner PDP repair §8 (2026-09-11):
 *  자격 있는 활성 상품은 실제 구매 플로우(ready)로 들어간다 — '문의하기'는 구매 CTA가 아니다.
 *  preparing(옵션 확인 중)은 공급사 옵션 데이터 자체가 없는 이상 상태에만 쓴다. */
export type PurchaseState = 'ready' | 'choose' | 'soldout' | 'preparing';

export function purchaseState(p: Pick<RetailProduct, 'stockStatus'|'colorOptions'|'sizeOptions'|'optionStock'>, color: string, size: string): PurchaseState {
  if (p.stockStatus === '품절') return 'soldout';
  if (p.stockStatus !== '판매중') return 'preparing';
  const colors = productColors(p.colorOptions);
  const sizes = p.sizeOptions ?? [];
  // 공급사가 옵션을 구성하지 않은 단일 옵션 품 — 옵션 선택 없이 주문 가능 (§25)
  if (!colors.length && !sizes.length) return 'ready';
  if (colors.length && !colors.some(c => c.value === color)) return 'choose';
  if (sizes.length && !sizes.includes(size)) return 'choose';
  // 가용 플래그(n1_option_ingest 기록 1/0)가 확인된 옵션만 품절 판정 — 미기록은 시트 판매중 신뢰
  const key = color && size ? `${color}_${size}` : (size || color);
  const stock = p.optionStock?.[key];
  if (typeof stock === 'number' && Number.isFinite(stock) && stock <= 0) return 'soldout';
  return 'ready';
}

export function selectCollection<T extends { name: string; gender?: string; lookbookStatus: string; lookbookImage: string }>(rows: T[], gender = 'all', query = ''): T[] {
  // 2026-09-08 Owner 지시: 컬렉션의 모든 상품(남20/여20/젠더리스20)을 상태와 무관하게 전시한다.
  // 룩북 미생성(대기) 상품은 카드에서 '이미지 준비 중' 플레이스홀더로 정직하게 표시.
  const term = query.trim().toLocaleLowerCase();
  return rows.filter(p =>
    (gender === 'all' || p.gender?.toUpperCase() === gender) &&
    (!term || p.name.toLocaleLowerCase().includes(term)));
}

// ── Top × Bottom 페어 merchandising (N1_PAIRING_POLICY_V1 — 사전 계산 mapping만 소비) ──

export interface CollectionPair {
  pairId: string;
  collectionScope: string;
  scopeLabel: string;
  topProductId: string;
  bottomProductId: string;
  trendClusters: string[];
  pairReasonShort: string;
  /** [PAIR LOOK PREVIEW 2026-09-13 — 미션 §7] 풀 착장 미리보기(생성 에셋) */
  pairPreviewImage?: string;
  pairStatus?: string;
}

export interface PairRow<T> {
  pair: CollectionPair;
  top: T;
  bottom: T;
}

export function buildCollectionPairs<T extends RetailProduct>(
  products: T[],
  pairs: CollectionPair[],
  gender: 'all' | 'MALE' | 'FEMALE' | 'GENDERLESS',
  query = '',
): { rows: PairRow<T>[]; singles: T[] } {
  const byId = new Map(products.map(p => [p.id, p] as const));
  const term = query.trim().toLocaleLowerCase();
  const rows: PairRow<T>[] = [];
  const used = new Set<string>();
  for (const pair of pairs) {
    if (gender !== 'all' && pair.collectionScope !== gender) continue;
    const top = byId.get(pair.topProductId);
    const bottom = byId.get(pair.bottomProductId);
    if (!top || !bottom) continue; // unavailable 상품이 페어를 깨면 조용히 제외 (§38)
    if (term && !(top.name.toLocaleLowerCase().includes(term) || bottom.name.toLocaleLowerCase().includes(term))) continue;
    rows.push({ pair, top, bottom });
    used.add(top.id);
    used.add(bottom.id);
  }
  // 미매칭·미달 페어 상품 — quiet 단품 영역 (§46: 나쁜 조합 강제 금지)
  const singles = selectCollection(products, gender === 'all' ? 'all' : gender, query)
    .filter(p => !used.has(p.id));
  return { rows, singles };
}
