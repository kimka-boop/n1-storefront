"use client";

/**
 * TasteDrawer — 온디맨드 취향 패널 (v2.2)
 *
 * 데스크탑: 우측에서 슬라이드되는 35% 폭 다크 Drawer
 * 모바일: 아래에서 올라오는 75vh 바텀시트 (같은 컴포넌트, CSS만 분기)
 *
 * - 열려 있을 때만 body 스크롤을 잠근다(overflow hidden) — 닫으면 원복.
 * - ESC 닫기, 스크림 클릭 닫기, 닫힌 상태에서는 visibility:hidden 으로 탭 순서에서 제외.
 */
import { useEffect, type ReactNode } from "react";
import { CloseIcon } from "./V2Icons";

export interface TasteDrawerProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

export default function TasteDrawer({ open, onClose, children }: TasteDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  return (
    <div className={`v2-drawer${open ? " is-open" : ""}`} aria-hidden={!open}>
      <button type="button" className="v2-drawer-scrim" onClick={onClose} tabIndex={-1} aria-label="취향 설정 닫기" />
      <aside className="v2-drawer-panel" role="dialog" aria-modal="true" aria-label="Your Taste Profile">
        <div className="v2-drawer-head">
          <span className="v2-drawer-grip" aria-hidden="true" />
          <h2 className="v2-drawer-title">Your Taste Profile</h2>
          <button type="button" className="v2-drawer-close" onClick={onClose} aria-label="취향 설정 닫기">
            <CloseIcon size={15} />
          </button>
        </div>
        <div className="v2-drawer-body">{children}</div>
      </aside>
    </div>
  );
}
