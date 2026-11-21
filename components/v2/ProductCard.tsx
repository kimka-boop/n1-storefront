"use client";

/**
 * ProductCard — Section 4 상품 카드
 *
 * 계약:
 *  - 카드 전체는 기존 상품 상세 라우트(/product/[id])로 이동한다 (구매 경로 보존).
 *  - 찜(하트)은 카드 링크 바깥의 형제 버튼이다 — 링크 안에 버튼을 중첩하지 않는다.
 *  - 이미지가 없거나 로드에 실패하면 '이미지 준비 중'으로 정직하게 폴백한다.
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
          <span className="v2-card-index">{seq}</span>
          <h3 className="v2-card-name" title={product.name}>
            {product.name}
          </h3>
          <span className="v2-card-price">₩{product.price.toLocaleString("ko-KR")}</span>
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
