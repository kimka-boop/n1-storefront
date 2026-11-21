/**
 * N°1 PIECES v2 — 취향 큐레이션 엔진 (Curation Engine v2.0)
 *
 * 원칙:
 *  - 새 API도, 새 DB도 만들지 않는다. 이미 /api/products 가 주는 실제 필드
 *    (상품명·카테고리·핏감·소재·색상옵션·가격·재고상태)만으로 계산한다.
 *  - 없는 데이터를 추정하지 않는다. 근거가 없으면 neutral(0.35~0.5)로 두고
 *    "확인된 축"과 "미확인 축"을 구분해 표시한다.
 *  - 순수 함수 — 네트워크·비용·부작용 없음. 렌더 중 반복 호출해도 안전하다.
 */

export type TasteTagId =
  | "minimal"
  | "relaxed"
  | "monochrome"
  | "utility"
  | "oversized"
  | "classic"
  | "street"
  | "soft";

export type TasteDimension = "silhouette" | "color" | "material" | "mood";

export interface TasteTagDef {
  id: TasteTagId;
  label: string;
  ko: string;
  /** 이 태그가 실제로 판단 근거를 갖는 축 — 사이드바 메트릭 산출에 쓰인다 */
  dims: TasteDimension[];
}

export const TASTE_TAGS: Record<TasteTagId, TasteTagDef> = {
  minimal: { id: "minimal", label: "Minimal", ko: "미니멀", dims: ["silhouette", "mood"] },
  relaxed: { id: "relaxed", label: "Relaxed", ko: "릴랙스", dims: ["silhouette"] },
  monochrome: { id: "monochrome", label: "Monochrome", ko: "모노톤", dims: ["color"] },
  utility: { id: "utility", label: "Utility", ko: "유틸리티", dims: ["material", "mood"] },
  oversized: { id: "oversized", label: "Oversized", ko: "오버사이즈", dims: ["silhouette"] },
  classic: { id: "classic", label: "Classic", ko: "클래식", dims: ["material", "mood"] },
  street: { id: "street", label: "Street", ko: "스트리트", dims: ["mood"] },
  soft: { id: "soft", label: "Soft", ko: "소프트", dims: ["material"] },
};

export const DEFAULT_TAGS: TasteTagId[] = ["minimal", "relaxed", "monochrome", "utility", "oversized"];
export const ALL_TAG_IDS: TasteTagId[] = Object.keys(TASTE_TAGS) as TasteTagId[];

export interface TasteProduct {
  id: string;
  name: string;
  category?: string;
  gender?: string;
  price: number;
  stockStatus?: string;
  material?: string;
  colorOptions?: string[];
  sizeOptions?: string[];
  fit?: { thickness?: string; stretch?: string; sheer?: string; lining?: string; shape?: string };
}

/* ─────────────────────────────────────────────
 * 1. 사실 추출 — 텍스트에서 확인 가능한 신호만
 * ───────────────────────────────────────────── */

const RE_OVERSIZED = /(오버핏|오버\s*사이즈|oversized|빅\s*핏|빅핏|박시|루즈\s*핏|루즈핏)/i;
const RE_RELAXED = /(세미\s*(오버|와이드)|루즈|여유|릴랙스|relaxed|와이드|일자|배기|스트레이트|레귤러)/i;
const RE_SLIM = /(슬림|정핏|타이트|스키니|slim|핏\s*티|베이직\s*핏)/i;
const RE_UTILITY = /(카고|워크|유틸|utility|포켓|아웃도어|밀리터리|점퍼|재킷|자켓|jacket|조거|jogger)/i;
const RE_STREET = /(후드|맨투맨|스웨트|스트리트|street|카고|조거|오버\s*핏|그래픽|프린트)/i;
const RE_SOFT = /(니트|knit|스웨트|플리스|기모|벨벳|코듀로이|소프트|울|캐시미어|모달|텐셀)/i;
const RE_CLASSIC = /(셔츠|shirt|슬랙스|slacks|트라우저|코트|블레이저|자켓|재킷|베이직|클래식|classic)/i;
const RE_MINIMAL = /(무지|베이직|심플|simple|미니멀|minimal|솔리드|단색|기본)/i;
const RE_MONO = /(블랙|화이트|그레이|그레이지|차콜|아이보리|크림|오트밀|모노|black|white|grey|gray|charcoal|ivory)/i;
const RE_WARM = /(옐로|머스타드|카키|베이지|브라운|버건디|레드|오렌지|핑크|코랄|겨자)/i;
const RE_COOL = /(블루|네이비|스카이|민트|그린|올리브|퍼플|라벤더|청)/i;

const RE_MAT_COTTON = /(면|cotton|코튼|데님|denim|저지|jersey)/i;
const RE_MAT_WOOL = /(울|wool|캐시미어|cashmere|모\b|알파카|모헤어)/i;
const RE_MAT_SYNTH = /(나일론|nylon|폴리|poly|아크릴|아크릴|스판|elastane|우레탄)/i;
const RE_MAT_LEATHER = /(가죽|레더|leather|스웨이드|suede)/i;
const RE_MAT_LINEN = /(린넨|linen|마\b)/i;
const RE_MAT_UNKNOWN = /(UNKNOWN|상세\s*페이지|미확인|확인\s*불가)/i;

/** 시트의 '핏감' 컬럼은 실루엣이 아니라 의류 종류 코드다 (TSHIRT/SHIRT/KNIT…) */
export type GarmentCode = string;

export function garmentCode(p: TasteProduct): GarmentCode {
  return (p.fit?.shape || "").trim().toUpperCase();
}

export function silhouetteOf(p: TasteProduct): "oversized" | "relaxed" | "slim" | "unknown" {
  const n = p.name || "";
  if (RE_OVERSIZED.test(n)) return "oversized";
  if (RE_RELAXED.test(n)) return "relaxed";
  if (RE_SLIM.test(n)) return "slim";
  return "unknown";
}

export function colorMoodOf(p: TasteProduct): "mono" | "warm" | "cool" | "unknown" {
  const raw = (p.colorOptions || []).join(" ");
  const known = raw && !RE_MAT_UNKNOWN.test(raw);
  if (known && RE_MONO.test(raw)) return "mono";
  if (known && RE_WARM.test(raw)) return "warm";
  if (known && RE_COOL.test(raw)) return "cool";
  if (RE_MONO.test(p.name)) return "mono";
  return "unknown";
}

export function materialOf(p: TasteProduct): "cotton" | "wool" | "synthetic" | "leather" | "linen" | "unknown" {
  const m = (p.material || "").trim();
  if (!m || RE_MAT_UNKNOWN.test(m)) {
    // 소재는 모달에서 확인 가능하지만 카드 판정에는 쓰지 않는다 (미확인 = unknown)
    return "unknown";
  }
  if (RE_MAT_LEATHER.test(m)) return "leather";
  if (RE_MAT_WOOL.test(m)) return "wool";
  if (RE_MAT_LINEN.test(m)) return "linen";
  if (RE_MAT_SYNTH.test(m)) return "synthetic";
  if (RE_MAT_COTTON.test(m)) return "cotton";
  return "unknown";
}

/* ─────────────────────────────────────────────
 * 2. 태그 적합도 (0..1) — 근거 없으면 중립
 * ───────────────────────────────────────────── */

const t = (v: boolean, strong: number, weak: number) => (v ? strong : weak);

export function tagAffinity(p: TasteProduct, tag: TasteTagId): number {
  const sil = silhouetteOf(p);
  const col = colorMoodOf(p);
  const mat = materialOf(p);
  const name = p.name || "";
  const code = garmentCode(p);

  switch (tag) {
    case "oversized":
      return t(sil === "oversized", 0.95, sil === "relaxed" ? 0.55 : 0.18);
    case "relaxed":
      return t(sil === "oversized" || sil === "relaxed", sil === "relaxed" ? 0.92 : 0.74, sil === "slim" ? 0.2 : 0.42);
    case "minimal":
      return t(RE_MINIMAL.test(name), 0.9, T_MINIMAL_CODE.has(code) ? 0.62 : 0.4);
    case "monochrome":
      return col === "mono" ? 0.94 : col === "unknown" ? 0.45 : 0.22;
    case "utility":
      return t(RE_UTILITY.test(name) || T_UTILITY_CODE.has(code), 0.92, mat === "synthetic" ? 0.6 : 0.3);
    case "street":
      return t(RE_STREET.test(name) || T_STREET_CODE.has(code), 0.9, 0.34);
    case "classic":
      return t(RE_CLASSIC.test(name) || T_CLASSIC_CODE.has(code), 0.9, 0.36);
    case "soft":
      return t(RE_SOFT.test(name) || mat === "wool", 0.92, mat === "cotton" ? 0.62 : 0.3);
    default:
      return 0.4;
  }
}

const T_MINIMAL_CODE = new Set(["TSHIRT", "SHIRT", "KNIT", "SLACKS"]);
const T_UTILITY_CODE = new Set(["CARGO", "JOGGER", "SWEATPANTS"]);
const T_STREET_CODE = new Set(["TSHIRT", "SWEATSHIRT", "JOGGER", "CARGO", "JEANS"]);
const T_CLASSIC_CODE = new Set(["SHIRT", "SLACKS", "KNIT", "JEANS"]);

/** 활성 태그들에 대한 상품 적합도 (0..1)
 *
 *  단순 평균은 태그가 늘수록 모든 상품 점수를 균일하게 끌어내려 변별력이 사라진다.
 *  취향 프로필은 "가장 강하게 맞는 축 → 그 다음 축"의 순서로 읽는 것이 맞으므로
 *  상위 3개 태그 적합도를 가중 합산한다 (0.6 / 0.3 / 0.1).
 *  → 태그가 적을 때도, 많을 때도 판단 근거의 강도가 그대로 점수에 남는다.
 */
export function productMatch(p: TasteProduct, tags: TasteTagId[]): number {
  if (!tags.length) return 0.5;
  const a = tags.map((id) => tagAffinity(p, id)).sort((x, y) => y - x);
  const score = 0.6 * a[0] + 0.3 * (a[1] ?? 0.2) + 0.1 * (a[2] ?? 0.2);
  return Math.max(0, Math.min(1, score));
}

export type MatchBand = "aligned" | "adjacent" | "exploratory";

export function bandOf(score: number): MatchBand {
  if (score >= 0.72) return "aligned";
  if (score >= 0.5) return "adjacent";
  return "exploratory";
}

/* ─────────────────────────────────────────────
 * 3. 카테고리 버킷 — 기존 카테고리 필드 + 상품명 신호
 * ───────────────────────────────────────────── */

export type CategoryBucket = "outer" | "top" | "bottom" | "acc" | "etc";

const RE_OUTER = /(아우터|재킷|자켓|코트|패딩|점퍼|집업|블레이저|파카|베스트|조끼)/i;
const RE_ACC = /(가방|백|bag|벨트|belt|모자|캡|cap|양말|삭스|스카프|머플러|장갑|지갑|선글라스|주얼리|목걸이|귀걸이|반지)/i;

export function bucketOf(p: TasteProduct): CategoryBucket {
  const name = p.name || "";
  const cat = (p.category || "").replace(/\s/g, "");
  if (RE_OUTER.test(name) || /아우터|외투/.test(cat)) return "outer";
  if (RE_ACC.test(name) || /잡화|액세서리/.test(cat)) return "acc";
  if (/하의/.test(cat)) return "bottom";
  if (/상의/.test(cat)) return "top";
  // 카테고리 필드가 비어 있을 때만 이름으로 보조 판정 (창작 아님)
  if (/(팬츠|바지|슬랙스|데님|진|스커트|쇼츠|반바지)/.test(name)) return "bottom";
  if (/(티셔츠|셔츠|니트|맨투맨|후드|블라우스|탑|스웨트)/.test(name)) return "top";
  return "etc";
}

export const BUCKET_LABEL: Record<CategoryBucket, string> = {
  outer: "OUTER",
  top: "TOP",
  bottom: "BOTTOM",
  acc: "ACC",
  etc: "ETC",
};

/* ─────────────────────────────────────────────
 * 4. 큐레이션 — 20피스 선별 + 대역 분포 + 매치율
 * ───────────────────────────────────────────── */

export interface CurationInput<T extends TasteProduct> {
  products: T[];
  tags: TasteTagId[];
  gender?: "all" | "male" | "female" | "genderless";
  query?: string;
}

export interface Scored<T> {
  product: T;
  score: number;
  band: MatchBand;
}

export interface CurationResult<T> {
  /** 큐레이션된 20피스 (적합도 내림차순) */
  curated: Scored<T>[];
  /** 전체 후보 수 (필터 적용 후, 20 상한 전) */
  candidateCount: number;
  aligned: number;
  adjacent: number;
  exploratory: number;
  /** 0~100 정수 */
  matchRate: number;
}

const GENDER_ENUM: Record<"male" | "female" | "genderless", string> = {
  male: "MALE",
  female: "FEMALE",
  genderless: "GENDERLESS",
};

/** N°1의 약속은 "20 Pieces" — 선별 상한 */
export const CURATION_SIZE = 20;

export function buildCuration<T extends TasteProduct>({
  products,
  tags,
  gender = "all",
  query = "",
}: CurationInput<T>): CurationResult<T> {
  const term = query.trim().toLowerCase();
  const pool = products.filter((p) => {
    if (gender !== "all" && (p.gender || "").toUpperCase() !== GENDER_ENUM[gender]) return false;
    if (term && !(p.name || "").toLowerCase().includes(term)) return false;
    return true;
  });

  const ranked = pool
    .map((product) => ({ product, score: productMatch(product, tags) }))
    // 동점은 상품ID로 고정 — 새로고침마다 순서가 흔들리지 않는다(결정적)
    .sort((a, b) => b.score - a.score || a.product.id.localeCompare(b.product.id));

  const top = ranked.slice(0, CURATION_SIZE);

  /**
   * 큐레이션 티어 (순위 기반)
   * 절대 점수는 시트의 코어스 필드(핏감 코드·색상 옵션)에서 나오므로 상품 간 편차가
   * 좁다. 그래서 'Aligned / Adjacent / Exploratory' 는 이번 큐레이션 안에서의
   * 선별 상위군(60%)·인접군(25%)·탐색군(15%) 구간으로 표기한다 — 판매 서열이 아니라
   * "당신의 취향에 얼마나 가까운가"의 3단 구분이다.
   */
  const alignedCut = Math.ceil(top.length * 0.6);
  const adjacentCut = Math.ceil(top.length * 0.85);
  const curated: Scored<T>[] = top.map((s, i) => ({
    ...s,
    band: i < alignedCut ? "aligned" : i < adjacentCut ? "adjacent" : "exploratory",
  }));

  const aligned = curated.filter((s) => s.band === "aligned").length;
  const adjacent = curated.filter((s) => s.band === "adjacent").length;
  const exploratory = curated.filter((s) => s.band === "exploratory").length;
  const matchRate = curated.length
    ? Math.round((curated.reduce((acc, s) => acc + s.score, 0) / curated.length) * 100)
    : 0;

  return { curated, candidateCount: pool.length, aligned, adjacent, exploratory, matchRate };
}

/** 카테고리 탭 카운트 — 큐레이션된 피스 기준 (화면에 실제로 있는 수) */
export function bucketCounts(curated: { product: TasteProduct }[]): Record<"all" | CategoryBucket, number> {
  const counts: Record<"all" | CategoryBucket, number> = { all: curated.length, outer: 0, top: 0, bottom: 0, acc: 0, etc: 0 };
  for (const { product } of curated) counts[bucketOf(product)] += 1;
  return counts;
}

/* ─────────────────────────────────────────────
 * 5. 프로필 메트릭 — "확인된 근거의 강도"
 * ───────────────────────────────────────────── */

export interface DimensionMetric {
  key: TasteDimension;
  label: string;
  /** 0~100 */
  value: number;
  /** 어떤 근거로 계산됐는지 (UI 툴팁/보조 설명) */
  basis: string;
}

const DIM_LABEL: Record<TasteDimension, string> = {
  silhouette: "Silhouette",
  color: "Color",
  material: "Material",
  mood: "Mood",
};

/** 축별로 상품 하나가 태그 취향에 얼마나 부합하는지 (0..1) */
function dimensionHit(p: TasteProduct, tags: TasteTagId[], dim: TasteDimension): number | null {
  const dimTags = tags.filter((id) => TASTE_TAGS[id].dims.includes(dim));
  if (dimTags.length) {
    return dimTags.reduce((acc, id) => acc + tagAffinity(p, id), 0) / dimTags.length;
  }
  // 해당 축에 태그가 없으면 "데이터가 확인된 비율"을 정직하게 보여준다
  switch (dim) {
    case "silhouette":
      return silhouetteOf(p) === "unknown" ? null : 1;
    case "color":
      return colorMoodOf(p) === "unknown" ? null : 1;
    case "material":
      return materialOf(p) === "unknown" ? null : 1;
    case "mood":
      return garmentCode(p) ? 1 : null;
  }
}

export function dimensionMetrics(curated: { product: TasteProduct }[], tags: TasteTagId[]): DimensionMetric[] {
  const dims: TasteDimension[] = ["silhouette", "color", "material", "mood"];
  return dims.map((dim) => {
    const values = curated
      .map(({ product }) => dimensionHit(product, tags, dim))
      .filter((v): v is number => v !== null);
    const value = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) : 0;
    const active = tags.some((id) => TASTE_TAGS[id].dims.includes(dim));
    const basis = active
      ? "선택한 태그와 상품 데이터의 일치도"
      : values.length
        ? `확인된 데이터 ${values.length}/${curated.length}건`
        : "확인된 데이터 없음";
    return { key: dim, label: DIM_LABEL[dim], value, basis };
  });
}

export function priceRange(curated: { product: TasteProduct }[]): { min: number; max: number } | null {
  const prices = curated.map((c) => c.product.price).filter((n) => Number.isFinite(n) && n > 0);
  if (!prices.length) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

/* ─────────────────────────────────────────────
 * 6. 저장소 — 찜(위시리스트) · 취향 태그 (localStorage, 서버 전송 없음)
 * ───────────────────────────────────────────── */

export const WISH_KEY = "n1_wish_v2";
export const TASTE_KEY = "n1_taste_v2";

export function loadWishlist(): string[] {
  try {
    const raw = localStorage.getItem(WISH_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function saveWishlist(ids: string[]): void {
  try {
    localStorage.setItem(WISH_KEY, JSON.stringify(ids));
  } catch {
    /* 저장 실패는 조용히 — 찜은 구매 경로가 아니다 */
  }
}

export function loadTasteTags(): TasteTagId[] {
  try {
    const raw = localStorage.getItem(TASTE_KEY);
    const arr = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(arr)) return [...DEFAULT_TAGS];
    const valid = arr.filter((v): v is TasteTagId => typeof v === "string" && v in TASTE_TAGS);
    return valid.length ? valid : [...DEFAULT_TAGS];
  } catch {
    return [...DEFAULT_TAGS];
  }
}

export function saveTasteTags(tags: TasteTagId[]): void {
  try {
    localStorage.setItem(TASTE_KEY, JSON.stringify(tags));
  } catch {
    /* noop */
  }
}

/** 태그 변경 시 큐레이션 변동을 사용자에게 알리는 짧은 문장 (과장 없음) */
export function tasteNarrative(tags: TasteTagId[]): string {
  if (!tags.length) return "선택한 취향이 없습니다 — 전체 컬렉션에서 고르고 있어요";
  return tags.map((id) => TASTE_TAGS[id].ko).join(" · ");
}

/* ─────────────────────────────────────────────
 * 7. 카드 파생 정보 — 실제 옵션/이름에서만 뽑는다 (창작 금지)
 * ───────────────────────────────────────────── */

/** 색상명 → 스와치 색. 매핑에 없으면 hex 없이 라벨만 (색을 지어내지 않는다) */
const COLOR_HEX: Array<[string, string]> = [
  ["블랙", "#111315"],
  ["black", "#111315"],
  ["차콜", "#3A3D40"],
  ["화이트", "#F7F6F2"],
  ["white", "#F7F6F2"],
  ["아이보리", "#EFE9DB"],
  ["크림", "#EFE9DB"],
  ["그레이", "#9A9AA0"],
  ["gray", "#9A9AA0"],
  ["grey", "#9A9AA0"],
  ["네이비", "#22304A"],
  ["navy", "#22304A"],
  ["블루", "#3B5B8A"],
  ["blue", "#3B5B8A"],
  ["베이지", "#D9CBB3"],
  ["beige", "#D9CBB3"],
  ["카키", "#8A8B5C"],
  ["khaki", "#8A8B5C"],
  ["브라운", "#6B4B3A"],
  ["brown", "#6B4B3A"],
  ["그린", "#4B6B4B"],
  ["green", "#4B6B4B"],
  ["올리브", "#6E7048"],
  ["레드", "#A33B33"],
  ["red", "#A33B33"],
  ["버건디", "#5E2A33"],
  ["핑크", "#E2A7B4"],
  ["pink", "#E2A7B4"],
  ["머스타드", "#C9A227"],
  ["옐로", "#E0C356"],
  ["yellow", "#E0C356"],
  ["퍼플", "#6B5B95"],
  ["purple", "#6B5B95"],
  ["민트", "#A9D6C8"],
  ["오렌지", "#D9834A"],
  ["orange", "#D9834A"],
  ["스카이", "#B9D3E6"],
];

function hexFor(label: string): string | null {
  const key = label.toLowerCase();
  const hit = COLOR_HEX.find(([k]) => key.includes(k.toLowerCase()));
  return hit ? hit[1] : null;
}

const COLOR_NOISE = /(UNKNOWN|상세\s*이미지|상세페이지|미확인)/i;

/** 카드 컬러 스와치 — 실제 색상 옵션이 있을 때만 (최대 4개) */
export function swatchesOf(p: TasteProduct): Array<{ label: string; hex: string | null }> {
  const raw = (p.colorOptions || []).filter((v) => v && !COLOR_NOISE.test(v));
  const out: Array<{ label: string; hex: string | null }> = [];
  for (const chunk of raw) {
    const parts = chunk.includes("·") ? chunk.split("·") : chunk.split(/\s*\/\s*/);
    for (const part of parts) {
      const label = part.trim();
      if (!label || COLOR_NOISE.test(label)) continue;
      if (out.some((o) => o.label === label)) continue;
      if (out.length >= 4) break;
      out.push({ label, hex: hexFor(label) });
    }
    if (out.length >= 4) break;
  }
  return out;
}

/** 상품명에서 확인되는 실루엣만 라벨로 (근거 없으면 빈 문자열) */
export function fitLabelOf(p: TasteProduct): string {
  const s = silhouetteOf(p);
  if (s === "oversized") return "Oversized Fit";
  if (s === "relaxed") return "Relaxed Fit";
  if (s === "slim") return "Slim Fit";
  return "";
}

/** Why This Piece? — 매치 티어 + 가장 강하게 맞는 태그에서 생성 (동적, 근거 기반) */
export function whyFor(p: TasteProduct, tags: TasteTagId[], band: MatchBand): string {
  if (!tags.length) return "Weekly trend pick";
  const best = tags
    .map((id) => ({ id, a: tagAffinity(p, id) }))
    .sort((x, y) => y.a - x.a)[0];
  if (!best) return "Weekly trend pick";
  const def = TASTE_TAGS[best.id];
  const label = def.label.toLowerCase();
  if (band === "aligned") {
    return def.dims.includes("silhouette") ? `Matches your ${label} silhouette` : `Matches your ${label} taste`;
  }
  if (band === "adjacent") return `Adjacent to your ${label} edit`;
  return "A step beyond your usual edit";
}
