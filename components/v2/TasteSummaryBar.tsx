"use client";

/**
 * TasteSummaryBar — Section 3
 * 사이드바 태그 상태와 같은 소스(tags)를 그대로 받아 즉시 반응한다.
 * 시그널 미터는 매치율을 12칸으로 정규화한 표시일 뿐, 별도 수치를 창작하지 않는다.
 */
import { TASTE_TAGS, type TasteTagId } from "@/lib/taste";

export interface TasteSummaryBarProps {
  tags: TasteTagId[];
  matchRate: number;
  aligned: number;
  adjacent: number;
  exploratory: number;
  loaded: boolean;
}

const SIGNAL_BLOCKS = 12;

export default function TasteSummaryBar({
  tags,
  matchRate,
  aligned,
  adjacent,
  exploratory,
  loaded,
}: TasteSummaryBarProps) {
  const filled = loaded ? Math.round((matchRate / 100) * SIGNAL_BLOCKS) : 0;
  const words = tags.length ? tags.map((id) => TASTE_TAGS[id].label).join(" / ") : "Nothing selected";

  return (
    <div className="v2-tastebar">
      <div className="v2-wrap v2-tastebar-inner">
        <div className="v2-taste-left">
          <span className="v2-taste-label">[ Your Taste Summary ]</span>
          <span className="v2-taste-sep" aria-hidden="true" />
          <span className="v2-taste-words">{words}</span>
          <span className="v2-signal" aria-hidden="true">
            {Array.from({ length: SIGNAL_BLOCKS }).map((_, i) => (
              <i key={i} className={i < filled ? "on" : ""} />
            ))}
          </span>
        </div>

        <div className="v2-taste-right">
          <span className="v2-match">
            <span className="v2-match-label">Match Rate</span>
            <span className="v2-match-value">{loaded ? `${matchRate}%` : "—"}</span>
          </span>
          <span className="v2-taste-sep" aria-hidden="true" />
          <span className="v2-bands">
            <span>
              Aligned <b>{aligned}</b>
            </span>
            <span className="v2-taste-sep" aria-hidden="true" />
            <span>
              Adjacent <b>{adjacent}</b>
            </span>
            <span className="v2-taste-sep" aria-hidden="true" />
            <span>
              Exploratory <b>{exploratory}</b>
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
