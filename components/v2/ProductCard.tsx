"use client";

/**
 * ProductCard — v2.2 라이트 밴드 카드
 *
 * - 배경 #EAE9E4 / 4px 라운드 / aspect 4:5 미디어
 * - 넘버링(01) · 위시리스트 하트 · 상품명 · 가격
 * - 실제 옵션이 있을 때만: 컬러 스와치 + 핏 라벨
 * - Why This Piece? — 매치 티어·취향 태그에서 생성된 1줄 (서버 전송 없음)
 */
import Link from "next/link";
import type { MatchBand, TasteProduct } from "@/lib/taste";
import { categoryShort, genderKo } from "@/lib/display";
import { HeartIcon } from "./V2Icons";

export interface ProductCardProps {
  product: TasteProduct;
  index: number;
  image: string | null;
  wished: boolean;
  band: MatchBand;
  view: "grid" | "list";
  eager?: boolean;
  swatches: Array<{ label: string; hex: string | null }>;
  fitLabel: string;
  why: string;
  onWish: (id: string) => void;
  onMediaFail: (id: string) => void;
}

const BAND_LABEL: Record<MatchBand, string> = {
  aligned: "Aligned",
  adjacent: "Adjacent",
  exploratory: "Explore",
};

export default function ProductCard({
  product,
  index,
  image,
  wished,
  band,
  view,
  eager,
  swatches,
  fitLabel,
  why,
  onWish,
  onMediaFail,
}: ProductCardProps) {
  const soldOut = product.stockStatus === "품절";
  const seq = String(index + 1).padStart(2, "0");

  return (
    <article className="v2-card" aria-label={product.name}>
      <Link href={`/product/${product.id}`} className="v2-card-hit">
        <div className={`v2-card-media${image ? "" : " empty"}`}>
          {image ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={image}
              alt={`${product.name} 대표 이미지`}
              loading={eager ? "eager" : "lazy"}
              onError={() => onMediaFail(product.id)}
            />
          ) : (
            <span>
              IMAGE
              <br />
              PREPARING
            </span>
          )}
          {soldOut && <span className="v2-card-soldout">SOLD OUT</span>}
        </div>

        <div className="v2-card-info">
          <div className="v2-card-row">
            <span className="v2-card-index">{seq}</span>
            <h3 className="v2-card-name" title={product.name}>
              {product.name}
            </h3>
          </div>
          <span className="v2-card-price">₩{product.price.toLocaleString("ko-KR")}</span>

          {(swatches.length > 0 || fitLabel) && (
            <div className="v2-card-meta">
              {swatches.length > 0 && (
                <span className="v2-swatches" aria-label="색상 옵션">
                  {swatches.map((s) => (
                    <span
                      key={s.label}
                      className={`v2-swatch${s.hex ? "" : " no-hex"}`}
                      title={s.label}
                      style={s.hex ? { background: s.hex } : undefined}
                    >
                      {s.hex ? "" : s.label.slice(0, 1)}
                    </span>
                  ))}
                </span>
              )}
              {fitLabel && <span className="v2-fit-label">{fitLabel}</span>}
            </div>
          )}

          <p className={`v2-why ${band}`} title={why}>
            <span className="v2-why-k">Why</span>
            {why}
          </p>
          <span className="v2-card-cat">
            {[genderKo(product.gender), categoryShort(product.category)].filter(Boolean).join(" · ")}
          </span>
        </div>
      </Link>

      <span className={`v2-card-band ${band}`}>{BAND_LABEL[band]}</span>

      <button
        type="button"
        className={`v2-heart${wished ? " on" : ""}`}
        aria-pressed={wished}
        aria-label={wished ? `${product.name} 찜 해제` : `${product.name} 찜하기`}
        onClick={() => onWish(product.id)}
        data-view={view}
      >
        <HeartIcon size={14} filled={wished} />
      </button>
    </article>
  );
}
