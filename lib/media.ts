/**
 * N°1 Editorial Media — 챕터별 실제 샷 바인딩 (2026-09-08)
 *
 * 출처: n1_md/media_pipeline/runs 기존 생성물을 public/editorial-media/로 압축 복사.
 * (변환 상세와 원본 해시는 public/editorial-media/manifest.json 참조 — 원본 불변)
 *
 * 상품별 주의사항(핸드오프 §9):
 * - PRD-M-51: 02_45deg는 라운드넥으로 확정 정면(V넥)과 불일치 → 각도 시퀀스에서 제외.
 * - PRD-W-52: 05는 1024×4096 4컷 스트립이었음 → 변환 시 첫 프레임(1024×1024)만 선택.
 * - G-50/M-55 원본 모델컷은 발이 잘림 → "전신" 표현 금지, 착용 컷으로만 표기.
 * - AI 이미지는 스타일링 참고용 — 실측·소재 증거 아님(상세 영역에 고지).
 */

export interface ViewShot {
  key: "front" | "deg45" | "side" | "back" | "product";
  label: string;
  src: string;
}

export interface ProductMedia {
  front: string;
  /** 목록 썸네일 전용(IMAGE 01) — 생성 세트가 없으면 front와 동일한 의미로 미사용 */
  thumb?: string;
  views: ViewShot[]; // 사용 가능한 각도만 (M-51은 45° 제외)
  productOnly?: string;
  unavailableNote?: string;
}

const shot = (pid: string, name: string) => `/editorial-media/${pid}/${name}`;

export const EDITORIAL_MEDIA: Record<string, ProductMedia> = {
  "PRD-W-52": {
    front: shot("PRD-W-52", "01_front.jpg"),
    views: [
      { key: "front", label: "정면", src: shot("PRD-W-52", "01_front.jpg") },
      { key: "deg45", label: "45°", src: shot("PRD-W-52", "02_45deg.jpg") },
      { key: "side", label: "옆면", src: shot("PRD-W-52", "03_side.jpg") },
      { key: "back", label: "후면", src: shot("PRD-W-52", "04_back.jpg") },
    ],
    productOnly: shot("PRD-W-52", "05_product.jpg"),
  },
  "PRD-G-50": {
    front: shot("PRD-G-50", "01_front.jpg"),
    views: [
      { key: "front", label: "정면", src: shot("PRD-G-50", "01_front.jpg") },
      { key: "deg45", label: "45°", src: shot("PRD-G-50", "02_45deg.jpg") },
      { key: "side", label: "옆면", src: shot("PRD-G-50", "03_side.jpg") },
      { key: "back", label: "후면", src: shot("PRD-G-50", "04_back.jpg") },
    ],
    productOnly: shot("PRD-G-50", "05_product.jpg"),
  },
  "PRD-M-51": {
    front: shot("PRD-M-51", "01_front.jpg"),
    views: [
      { key: "front", label: "정면", src: shot("PRD-M-51", "01_front.jpg") },
      { key: "side", label: "옆면", src: shot("PRD-M-51", "03_side.jpg") },
      { key: "back", label: "후면", src: shot("PRD-M-51", "04_back.jpg") },
    ],
    productOnly: shot("PRD-M-51", "05_product.jpg"),
    unavailableNote: "45° 각도 컷은 확정된 디자인과 일치하지 않아 제공하지 않습니다.",
  },
  "PRD-M-55": {
    front: shot("PRD-M-55", "01_front.jpg"),
    views: [
      { key: "front", label: "정면", src: shot("PRD-M-55", "01_front.jpg") },
      { key: "deg45", label: "45°", src: shot("PRD-M-55", "02_45deg.jpg") },
      { key: "side", label: "옆면", src: shot("PRD-M-55", "03_side.jpg") },
      { key: "back", label: "후면", src: shot("PRD-M-55", "04_back.jpg") },
    ],
    productOnly: shot("PRD-M-55", "05_product.jpg"),
  },
};

/** 상품의 에디토리얼 미디어 — 없으면 API lookbookImage로 폴백 (미생성 상품 등)
 *
 * [이미지 파일럿 2026-09-13] 생성 이미지 세트 우선 체인:
 * imageQAStatus === "PASS"인 생성 세트(01~05)가 있면 그것만 쓰고 공급사 CDN 폴백에
 * 도달하지 않는다 (제R조 — supplier leak 차단). 순서 계약: 목록 썸네일=01,
 * 상세 갤러리 02→03→04→05(제품 단독).
 */
export interface GeneratedImageSet {
  image01?: string;
  image02?: string;
  image03?: string;
  image04?: string;
  image05?: string;
  imageQAStatus?: string;
}

export function mediaFor(pid: string, fallback?: string, generated?: GeneratedImageSet): ProductMedia | null {
  if (generated && (generated.imageQAStatus || "").toUpperCase() === "PASS" && generated.image02) {
    const views: ViewShot[] = [
      { key: "front", label: "정면", src: generated.image02 },
      ...(generated.image03 ? [{ key: "deg45" as const, label: "45°", src: generated.image03 }] : []),
      ...(generated.image04 ? [{ key: "back" as const, label: "후면", src: generated.image04 }] : []),
      ...(generated.image05 ? [{ key: "product" as const, label: "제품", src: generated.image05 }] : []),
    ];
    return {
      front: generated.image02,
      thumb: generated.image01 || generated.image02,
      views,
      productOnly: generated.image05,
    };
  }
  const m = EDITORIAL_MEDIA[pid];
  if (m) return m;
  const src = (fallback || "").trim();
  // Drive 폴더 링크는 이미지가 아니라 폴더 목록 — img src로 쓰면 깨진다.
  if (!src || /drive\.google\.com\/drive\/folders/.test(src)) return null;
  return {
    front: src,
    views: [{ key: "front", label: "정면", src }],
  };
}
