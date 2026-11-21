# N°1 빌드 · 프리뷰 분리 규칙 (Owner 지시 2026-11-21)

## 규칙

| 용도 | distDir | 명령 |
|---|---|---|
| 배포 · 프리뷰 서버 | `.next` (기본) | `npm run build` → `npx next start -p 3322` |
| QA · 검증 · 테스트 서버 | 별도 디렉터리 | `NEXT_DIST_DIR=.next-qa npx next build` → `NEXT_DIST_DIR=.next-qa npx next start -p 3323` |
| 로컬 dev | `.next-dev` | `N1_DEV_DIST_DIR=1 npx next dev` |

우선순위: `NEXT_DIST_DIR` > `N1_DEV_DIST_DIR` > `.next`

## 왜 필요한가 (실측 사고)

`next start`는 기동 시점의 빌드 매니페스트를 메모리에 들고, 정적 자산은 디스크에서 읽는다.
그래서 **켜져 있는 서버가 있는 디렉터리에서 `next build`를 돌리면** 서버가 참조하는 청크가
사라져 자산이 400/404가 된다.

2026-11-21 실측: 3322 포트의 `next start`(11-07 기동)가 서빙하는 buildId
`Px-Pa_7_GOAc-i8oZsj7o` 와 디스크 `.next/BUILD_ID` `80XxEcoWEQNRy_ujzoxbb` 불일치,
참조 청크 `webpack-b599fe9fd5ad7ce1.js` → **HTTP 400**.

## 운용 수칙

1. 프리뷰/배포 서버가 떠 있는 동안 `.next`로 빌드하지 않는다. 검증이 필요하면 `NEXT_DIST_DIR` 사용.
2. 검증 서버는 프리뷰 포트(3322)와 다른 포트를 쓴다.
3. `ops/n1_supervisor.cjs`(Runtime Resilience Supervisor)가 앱 프로세스를 관리한다.
   - 기동: `node ops/n1_supervisor.cjs --port 3322 --dry-run`
   - 자식만 종료하면 슈퍼바이저가 **즉시 재기동**한다(2026-11-21 실측: kill → 새 PID로 respawn).
   - 따라서 빌드 후 반영은 "슈퍼바이저 정지 → 빌드 → 재기동" 순서로 한다.
