"use client";

/**
 * TasteSummaryBar — v2.2 전폭 다크 상태 바
 *
 * 태그를 여기서 바로 제거할 수 있고(×), [ Edit Taste ] 버튼이 취향 Drawer/바텀시트를 연다.
 * 수치는 모두 실제 큐레이션에서 나온 값 (매치율·3단 티어) — 창작 없음.
 * 모바일에서는 GNB 바로 아래에 sticky 로 고정된다 (CSS).
 */
import { TASTE_TAGS, type TasteTagId } from "@/lib/taste";
import { EditIcon } from "./V2Icons";

export interface TasteSummaryBarProps {
  tags: TasteTagId[];
  matchRate: number;
  aligned: number;
  adjacent: number;
  exploratory: number;
  loaded: boolean;
  onRemove: (id: TasteTagId) => void;
  onEdit: () => void;
}

export default function TasteSummaryBar({
  tags,
  matchRate,
  aligned,
  adjacent,
  exploratory,
  loaded,
  onRemove,
  onEdit,
}: TasteSummaryBarProps) {
  return (
    <div className="v2-tastebar">
      <div className="v2-wrap v2-tastebar-inner">
        <div className="v2-taste-left">
          <span className="v2-taste-label">[ Your Taste Summary ]</span>
          <div className="v2-taste-chips">
            {tags.length ? (
              tags.map((id) => (
                <span className="v2-taste-chip" key={id}>
                  {TASTE_TAGS[id].label}
                  <button
                    type="button"
                    className="v2-taste-chip-x"
                    onClick={() => onRemove(id)}
                    aria-label={`${TASTE_TAGS[id].label} 태그 제거`}
                  >
                    ×
                  </button>
                </span>
              ))
            ) : (
              <span className="v2-taste-empty">No tags selected</span>
            )}
          </div>
        </div>

        <div className="v2-taste-right">
          <span className="v2-match">
            <span className="v2-match-label">Match Rate</span>
            <span className="v2-match-value">{loaded ? `${matchRate}%` : "—"}</span>
          </span>
          <span className="v2-bands">
            <span>
              Aligned <b>{aligned}</b>
            </span>
            <span className="v2-dot" aria-hidden="true">
              ·
            </span>
            <span>
              Adjacent <b>{adjacent}</b>
            </span>
            <span className="v2-dot" aria-hidden="true">
              ·
            </span>
            <span>
              Exploratory <b>{exploratory}</b>
            </span>
          </span>
          <button type="button" className="v2-edit-taste" onClick={onEdit}>
            Edit Taste <EditIcon size={11} />
          </button>
        </div>
      </div>
    </div>
  );
}
