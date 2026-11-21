"use client";

/**
 * CurationHUD — Section 2 우측 플로팅 위젯 (CURATION ENGINE v2.0)
 *
 * 표시되는 카운트는 실제 데이터에서 나온다 (지어낸 진행률 없음):
 *  - Analyzing  : 수집된 상품 수
 *  - Matching   : 사전 계산된 코디(Pairs) 수
 *  - Selecting  : 이번 주 큐레이션 20피스
 */

export interface CurationHUDProps {
  productCount: number;
  pairCount: number;
  curationSize: number;
  ready: boolean;
}

const LAYERS = [
  { key: "l1", cy: 150, fill: "url(#v2isoGlow)", stroke: "rgba(204,255,0,0.55)" },
  { key: "l2", cy: 112, fill: "url(#v2isoGlow2)", stroke: "rgba(204,255,0,0.35)" },
  { key: "l3", cy: 74, fill: "url(#v2isoBase)", stroke: "rgba(255,255,255,0.28)" },
];

export default function CurationHUD({ productCount, pairCount, curationSize, ready }: CurationHUDProps) {
  return (
    <aside className="v2-hud" aria-label="큐레이션 엔진 상태">
      <span className="v2-hud-corner tl" aria-hidden="true" />
      <span className="v2-hud-corner tr" aria-hidden="true" />
      <span className="v2-hud-corner bl" aria-hidden="true" />
      <span className="v2-hud-corner br" aria-hidden="true" />

      <div className="v2-hud-head">
        <span>Curation Engine</span>
        <span className="v2-hud-version">
          v2.0
          <span className="v2-hud-ring" aria-hidden="true" />
        </span>
      </div>

      <ul className="v2-hud-log">
        <li>
          <span className="v2-hud-cmd">&gt; Analyzing your taste...</span>
          <span className="v2-hud-mark done" aria-label="완료">
            ✓
          </span>
        </li>
        <li>
          <span className="v2-hud-cmd">&gt; Matching style patterns...</span>
          <span className="v2-hud-mark done" aria-label="완료">
            ✓
          </span>
        </li>
        <li className={ready ? "" : "active"}>
          <span className="v2-hud-cmd">&gt; Selecting {curationSize} pieces...</span>
          <span className={`v2-hud-mark ${ready ? "done" : "pulse"}`} aria-label={ready ? "완료" : "진행 중"}>
            {ready ? "✓" : "○"}
          </span>
        </li>
      </ul>

      <svg className="v2-hud-iso" viewBox="0 0 300 200" role="img" aria-label="취향 분석 레이어 시각화">
        <defs>
          <linearGradient id="v2isoGlow" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ccff00" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#ccff00" stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id="v2isoGlow2" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#ccff00" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.05" />
          </linearGradient>
          <linearGradient id="v2isoBase" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {LAYERS.slice()
          .reverse()
          .map((l, i) => (
            <g key={l.key} className={`v2-iso-layer ${i === 0 ? "l1" : i === 1 ? "l2" : "l3"}`}>
              <polygon
                points={`40,${l.cy} 150,${l.cy - 62} 260,${l.cy} 150,${l.cy + 62}`}
                fill={l.fill}
                stroke={l.stroke}
                strokeWidth="1"
              />
              <path
                d={`M 95,${l.cy} L 150,${l.cy + 31} L 205,${l.cy}`}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="0.8"
              />
              <path
                d={`M 150,${l.cy - 62} L 150,${l.cy + 62}`}
                fill="none"
                stroke="rgba(255,255,255,0.10)"
                strokeWidth="0.8"
              />
            </g>
          ))}
      </svg>

      <p className="v2-mono" style={{ fontSize: 9, letterSpacing: "0.14em", color: "var(--v2-muted)", marginTop: 6 }}>
        {ready ? `${productCount} SKU · ${pairCount} LOOKS INDEXED` : "INDEXING…"}
      </p>
    </aside>
  );
}
