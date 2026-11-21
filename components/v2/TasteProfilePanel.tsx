"use client";

/**
 * TasteProfilePanel — 취향 패널 본문 (v2.2)
 *
 * 이전 상시 사이드바에서 Drawer/바텀시트 본문으로 이동했다.
 * 타이틀·닫기 버튼은 TasteDrawer 크롬이 담당하므로 여기서는 내용만 렌더한다.
 *  - 태그 칩(× 제거 / + 추가)
 *  - 20칸 세그먼트 메트릭 (Silhouette·Color·Material·Mood)
 *  - Price Range 는 큐레이션된 실제 상품 가격의 최소·최대
 */
import { useState } from "react";
import {
  ALL_TAG_IDS,
  TASTE_TAGS,
  type DimensionMetric,
  type TasteTagId,
} from "@/lib/taste";
import { PlusIcon } from "./V2Icons";

export interface TasteProfilePanelProps {
  tags: TasteTagId[];
  metrics: DimensionMetric[];
  price: { min: number; max: number } | null;
  fitLabel: string;
  onAdd: (id: TasteTagId) => void;
  onRemove: (id: TasteTagId) => void;
  onOpenFit: () => void;
  moodImage: string | null;
}

const SEGMENTS = 20;

export default function TasteProfilePanel({
  tags,
  metrics,
  price,
  fitLabel,
  onAdd,
  onRemove,
  onOpenFit,
  moodImage,
}: TasteProfilePanelProps) {
  const [popover, setPopover] = useState(false);
  const available = ALL_TAG_IDS.filter((id) => !tags.includes(id));

  return (
    <div className="v2-side" id="taste">
      <p className="v2-side-sub">
        당신의 패션 취향을 분석한 프로필이에요. 태그를 바꾸면 20피스 선별과 매치율이 바로 다시 계산됩니다.
      </p>

      <div className="v2-chips">
        {tags.map((id) => (
          <span className="v2-chip" key={id}>
            {TASTE_TAGS[id].label}
            <button
              type="button"
              className="v2-chip-x"
              onClick={() => onRemove(id)}
              aria-label={`${TASTE_TAGS[id].label} 태그 제거`}
            >
              ×
            </button>
          </span>
        ))}
        <button
          type="button"
          className={`v2-chip-add${popover ? " on" : ""}`}
          onClick={() => setPopover((v) => !v)}
          aria-expanded={popover}
          aria-label="취향 태그 추가"
        >
          <PlusIcon size={12} />
        </button>
      </div>

      {popover && (
        <div className="v2-pop" role="group" aria-label="추가할 취향 태그">
          {available.length ? (
            available.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onAdd(id);
                  setPopover(false);
                }}
              >
                {TASTE_TAGS[id].label}
              </button>
            ))
          ) : (
            <button type="button" disabled>
              모든 태그를 선택했어요
            </button>
          )}
        </div>
      )}

      <div className="v2-side-divider" />

      <div className="v2-metrics">
        {metrics.map((m) => {
          const on = Math.max(0, Math.min(SEGMENTS, Math.round(m.value / (100 / SEGMENTS))));
          return (
            <div className="v2-metric" key={m.key} title={m.basis}>
              <span className="v2-metric-label">{m.label}</span>
              <span className="v2-segbar" aria-hidden="true">
                {Array.from({ length: SEGMENTS }).map((_, i) => (
                  <i key={i} className={i < on ? "on" : ""} />
                ))}
              </span>
              <span className="v2-metric-value">{m.value}%</span>
            </div>
          );
        })}

        <div className="v2-metric">
          <span className="v2-metric-label">Price Range</span>
          <span className="v2-metric-value price" style={{ gridColumn: "2 / 4", textAlign: "left" }}>
            {price ? `₩${price.min.toLocaleString("ko-KR")} – ₩${price.max.toLocaleString("ko-KR")}` : "—"}
          </span>
        </div>
      </div>

      <button
        type="button"
        className="v2-look-btn"
        style={{ marginTop: 20, width: "100%", padding: "10px 9px" }}
        onClick={onOpenFit}
      >
        {fitLabel ? `스마트 핏 — ${fitLabel} · 수정하기` : "스마트 핏 설정하기"}
      </button>

      {moodImage && (
        <div className="v2-mood" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={moodImage} alt="" loading="lazy" />
          <span className="v2-mood-cap">Fabric Study / N°1 Archive</span>
        </div>
      )}
    </div>
  );
}
