"use client";

/**
 * V2Nav — Section 1. Sticky Top Navigation (64px)
 *
 * 기존 SiteHeader 를 홈에서 대체하되, 기능은 하나도 잃지 않는다:
 *  - 로그인/회원가입/로그아웃/스마트 핏 = AuthNav 컴포넌트 그대로 재사용(모달 로직 무변경)
 *  - 장바구니 = CartProvider 의 count/setOpen 그대로
 *  - 고객센터 = 기존 n1:open-cs 이벤트 그대로 (CsWidget 이 수신)
 *  - 마이페이지 = 기존 /orders 라우트
 */
import Link from "next/link";
import AuthNav from "@/components/AuthNav";
import { useAuth } from "@/components/AuthProvider";
import { CartIcon, SearchIcon } from "@/components/Icons";
import { BellIcon, UserIcon } from "./V2Icons";

export interface V2NavProps {
  cartCount: number;
  onSearch: () => void;
  onCart: () => void;
  onCs: () => void;
  onTaste: () => void;
}

export default function V2Nav({ cartCount, onSearch, onCart, onCs, onTaste }: V2NavProps) {
  const { token } = useAuth();
  const openAuth = () => window.dispatchEvent(new Event("n1:open-auth"));

  return (
    <nav className="v2-nav" aria-label="주요 메뉴">
      <div className="v2-wrap v2-nav-inner">
        <Link href="/" className="v2-brand" aria-label="N°1 PIECES 홈">
          <span className="v2-brand-mark">N°1 PIECES</span>
          <span className="v2-brand-sep" aria-hidden="true" />
          <span className="v2-brand-sub">20 Pieces. Selected for You.</span>
        </Link>

        <div className="v2-links">
          <a className="v2-link" href="#curation">
            Shop
          </a>
          <a className="v2-link" href="#looks">
            Curation
          </a>
          <button type="button" className="v2-link" onClick={onTaste}>
            Taste
          </button>
          <a className="v2-link" href="#archive">
            Archive
          </a>
        </div>

        <div className="v2-nav-right">
          <div className="v2-nav-auth">
            <AuthNav />
          </div>

          <div className="v2-icon-row">
            <button type="button" className="v2-icon-btn" onClick={onSearch} aria-label="상품 검색">
              <SearchIcon size={18} />
            </button>
            <button type="button" className="v2-icon-btn" onClick={onCs} aria-label="고객센터 · 주문 알림 열기">
              <BellIcon size={18} />
            </button>
            {token ? (
              <Link href="/orders" className="v2-icon-btn" aria-label="마이페이지 — 주문 조회">
                <UserIcon size={18} />
              </Link>
            ) : (
              <button type="button" className="v2-icon-btn" onClick={openAuth} aria-label="로그인 또는 회원가입">
                <UserIcon size={18} />
              </button>
            )}
            <button
              type="button"
              className="v2-icon-btn"
              onClick={onCart}
              aria-label={`장바구니 열기${cartCount ? ` — ${cartCount}개 상품` : ""}`}
            >
              <CartIcon size={18} />
              {cartCount > 0 && <span className="v2-cart-badge">{cartCount > 99 ? "99+" : cartCount}</span>}
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}
