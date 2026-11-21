"use client";

/**
 * N°1 PIECES v2 — 테크니컬 아이콘 세트 (1.5px stroke)
 * 기존 Icons.tsx(Search/Cart/Chat)는 그대로 쓰고, v2 내비·카드·프로세스에
 * 필요한 것만 여기에 추가한다. width/height를 명시하지 않으면 0px로 붕괴한다.
 */

type P = { size?: number };

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none" as const,
  stroke: "currentColor",
  strokeWidth: 1.5,
  "aria-hidden": true as const,
  style: { display: "block" as const },
});

export function BellIcon({ size = 18 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
    </svg>
  );
}

export function UserIcon({ size = 18 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
    </svg>
  );
}

export function GridIcon({ size = 14 }: P) {
  return (
    <svg {...base(size)}>
      <rect x="3.75" y="3.75" width="6.5" height="6.5" />
      <rect x="13.75" y="3.75" width="6.5" height="6.5" />
      <rect x="3.75" y="13.75" width="6.5" height="6.5" />
      <rect x="13.75" y="13.75" width="6.5" height="6.5" />
    </svg>
  );
}

export function ListIcon({ size = 14 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5" />
    </svg>
  );
}

export function HeartIcon({ size = 15, filled = false }: P & { filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.5}
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
      />
    </svg>
  );
}

export function CubeIcon({ size = 16 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinejoin="round" d="M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9" />
    </svg>
  );
}

export function ScanChartIcon({ size = 16 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 20.25V15M9 20.25V9.75M14.25 20.25v-7.5M19.5 20.25V4.5" />
    </svg>
  );
}

export function TargetIcon({ size = 16 }: P) {
  return (
    <svg {...base(size)}>
      <circle cx="12" cy="12" r="8.25" />
      <circle cx="12" cy="12" r="3.75" />
      <circle cx="12" cy="12" r="0.75" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LayersIcon({ size = 16 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinejoin="round" d="M12 3.75l8.25 4.5L12 12.75 3.75 8.25 12 3.75z" />
      <path strokeLinejoin="round" d="M3.75 12L12 16.5 20.25 12" />
      <path strokeLinejoin="round" d="M3.75 15.75L12 20.25l8.25-4.5" />
    </svg>
  );
}

export function CloseIcon({ size = 14 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" d="M5.25 5.25l13.5 13.5M18.75 5.25L5.25 18.75" />
    </svg>
  );
}

export function EditIcon({ size = 11 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.651-1.65a2.121 2.121 0 113 3L8.25 19.5H4.5v-3.75L16.862 4.487z" />
    </svg>
  );
}

export function PlusIcon({ size = 13 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" d="M12 5.25v13.5M5.25 12h13.5" />
    </svg>
  );
}

export function ArrowRightIcon({ size = 13 }: P) {
  return (
    <svg {...base(size)}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12h15m0 0l-6-6m6 6l-6 6" />
    </svg>
  );
}
