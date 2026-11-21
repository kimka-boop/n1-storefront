"use client";

/**
 * EditorialFooter — Section 5
 * 좌: 에디토리얼 카드 / 중: INSIGHT · ARCHIVE 2단 / 우: How We Select 4단계.
 * 모든 링크는 실제로 존재하는 목적지(앵커 또는 /product 목록 섹션)만 가리킨다.
 */
import { ArrowRightIcon, CubeIcon, LayersIcon, ScanChartIcon, TargetIcon } from "./V2Icons";

const STEPS = [
  { key: "collect", name: "Collect", desc: "트렌드·아이템 수집", Icon: CubeIcon },
  { key: "analyze", name: "Analyze", desc: "취향 데이터 학습", Icon: ScanChartIcon },
  { key: "match", name: "Match", desc: "스타일 적합도 계산", Icon: TargetIcon },
  { key: "curate", name: "Curate", desc: "20개 큐레이션", Icon: LayersIcon },
];

export default function EditorialFooter({ onOpenTaste }: { onOpenTaste: () => void }) {
  return (
    <section className="v2-bottom" id="archive" aria-label="에디토리얼 · 인사이트 · 선별 과정">
      <div className="v2-wrap">
        <div className="v2-bottom-grid">
          {/* Column 1 */}
          <a className="v2-ed-hero" href="#curation">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/editorial-media/PRD-W-52/04_back.jpg" alt="" aria-hidden="true" loading="lazy" />
            <span className="v2-ed-kicker">[ Editorial ]</span>
            <h2 className="v2-ed-title">
              This Week&apos;s
              <br />
              Curation
            </h2>
            <p className="v2-ed-desc">지금 주목할 트렌드와 스타일 인사이트.</p>
            <span className="v2-ed-arrow" aria-hidden="true">
              <ArrowRightIcon size={18} />
            </span>
          </a>

          {/* Column 2 */}
          <div className="v2-ed-stack">
            <a className="v2-ed-small" href="#curation">
              <span className="v2-ed-copy">
                <span>
                  <span className="v2-ed-kicker">[ Insight ]</span>
                  <span className="v2-ed-title" style={{ display: "block" }}>
                    Utility Reloaded
                  </span>
                  <span className="v2-ed-desc" style={{ display: "block" }}>
                    기능성과 실루엣이 만나는 이번 시즌의 핵심 트렌드.
                  </span>
                </span>
                <span className="v2-ed-small-arrow" aria-hidden="true">
                  <ArrowRightIcon size={14} />
                </span>
              </span>
              <span className="v2-ed-small-shot">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/editorial-media/PRD-M-55/03_side.jpg" alt="" aria-hidden="true" loading="lazy" />
              </span>
            </a>

            <a className="v2-ed-small" href="#looks">
              <span className="v2-ed-copy">
                <span>
                  <span className="v2-ed-kicker">[ Archive ]</span>
                  <span className="v2-ed-title" style={{ display: "block" }}>
                    N°1 Picks
                  </span>
                  <span className="v2-ed-desc" style={{ display: "block" }}>
                    에디터가 선택한 시즌 베스트 20.
                  </span>
                </span>
                <span className="v2-ed-small-arrow" aria-hidden="true">
                  <ArrowRightIcon size={14} />
                </span>
              </span>
              <span className="v2-ed-small-shot">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/editorial-media/PRD-G-50/04_back.jpg" alt="" aria-hidden="true" loading="lazy" />
              </span>
            </a>
          </div>

          {/* Column 3 */}
          <div className="v2-process">
            <div className="v2-process-head">
              <h2 className="v2-process-title">How We Select</h2>
              <span className="v2-help" tabIndex={0} role="img" aria-label="선별 기준 안내">
                ?
                <span>
                  수집한 상품의 실측·소재·재고 데이터를 확인하고, 고객님이 고른 취향 태그와의 적합도를 계산해 20개만
                  남깁니다. 근거가 없는 값은 표시하지 않습니다.
                </span>
              </span>
            </div>
            <p className="v2-process-desc">
              N°1 PIECES는 다음의 과정을 통해
              <br />
              당신에게 가장 적합한 20개를 제안합니다.
            </p>

            <div className="v2-steps">
              {STEPS.map((s, i) => (
                <span key={s.key} style={{ display: "contents" }}>
                  <div className={`v2-step${s.key === "curate" ? " on" : ""}`}>
                    <s.Icon size={16} />
                    <span className="v2-step-name">{s.name}</span>
                    <span className="v2-step-desc">{s.desc}</span>
                  </div>
                  {i < STEPS.length - 1 && (
                    <span className="v2-step-arrow" aria-hidden="true">
                      →
                    </span>
                  )}
                </span>
              ))}
            </div>

            <button type="button" className="v2-look-btn" style={{ marginTop: 18 }} onClick={onOpenTaste}>
              내 취향 다시 설정
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
