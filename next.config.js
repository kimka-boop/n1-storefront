/**
 * N1 BUILD/PREVIEW RULE (Owner 지시 2026-11-21)
 * - 배포·프리뷰 서버: `.next` (기본값)
 * - QA·검증·테스트 서버: `NEXT_DIST_DIR=.next-qa` 같은 별도 디렉터리
 *   → 실행 중인 프리뷰 서버의 `.next`를 덮어써 자산이 400/404 나는 충돌을 원천 차단.
 * - dev: N1_DEV_DIST_DIR=1 이면 `.next-dev` (기존 계약 유지, NEXT_DIST_DIR이 우선)
 *
 *   예) NEXT_DIST_DIR=.next-qa npx next build && NEXT_DIST_DIR=.next-qa npx next start -p 3323
 */
const nextConfig = {
  distDir:
    process.env.NEXT_DIST_DIR ||
    (process.env.N1_DEV_DIST_DIR === "1" ? ".next-dev" : ".next"),
  typescript: { ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: true },
};

module.exports = nextConfig;
