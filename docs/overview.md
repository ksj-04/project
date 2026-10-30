# Overview — 구조 / 기술스택 / 파일위치

## 기술 스택
- **언어**: TypeScript 5
- **프레임워크**: Next.js 16.3.5 (Turbopack, App Router)
- **UI**: React 19.2 + Tailwind CSS 4
- **3D**: Three.js ^0.186 (`three/examples/jsm`에서 Loader·PostProcessing 사용)
- **DB(서버, 일부 미사용)**: node:sqlite (`lib/db.ts`), scrypt 인증(`lib/auth.ts`)

## 실행
- `npm run dev` (dev 서버, 기본 포트 3000)
- `npm run build` (프로덕션 빌드 검증용)
- `npx tsc --noEmit` (타입 체크)

## 두 개의 병렬 시스템 (중요)
1. **실제 게임** = `content3d.ts`(캐릭터) + `save3d.ts`(localStorage) + `engine3d.ts`(엔진). **UI(page.tsx)가 이걸 씀.**
2. **서버 DB 시스템** = `meta.ts`/`profile.ts`/`db.ts`/`api/*` + `auth.ts`. **UI에 거의 연결 안 됨**(레거시). 캐릭터 세트도 다름(rookie/gunner...). 건드릴 필요 거의 없음.

## 주요 파일
| 파일 | 역할 |
|---|---|
| `lib/game/engine3d.ts` | 게임 엔진: 렌더 파이프라인(Bloom), 카메라, 플레이어·적·무기·능력, 환경(지형/하늘/프롭), 레벨업, HUD. 최대 파일(~2300줄). |
| `lib/game/modelLoader.ts` | 캐릭터 GLB/FBX 로더 + 애니메이션 상태머신 + 루트모션 제거 + 적 템플릿 + 환경 모델 로더 + 소총 부착. |
| `lib/game/content3d.ts` | 캐릭터 데이터(스탯/무기/능력/등급), 스테이지, 가챠, 강화. `buildEngineOptions`가 엔진 옵션 생성. |
| `lib/game/charModel.ts` | 도형(primitive) 캐릭터 빌더 — 실제 GLB 없을 때 폴백. |
| `lib/game/save3d.ts` | localStorage 저장. 사용자별 키(`setActiveUser`) + 관리자 풀해금(`applyAdmin`). |
| `lib/game/auth3d.ts` | 클라이언트 인증(회원가입/로그인/세션). 관리자 `1234/1234`. |
| `lib/game/content.ts` | 적 정의(ENEMY_DEFS), 무기 스탯(서버계), 스테이지(서버계). |
| `app/page.tsx` | 메인 UI: 인증게이트→메뉴→선택/스테이지/가챠→게임. 상단바(골드·티켓·별·유저/관리자·로그아웃)는 `hudFrames`의 프레임 이미지 컴포넌트 사용. 가챠 화면은 `<GachaScene>`(z-40 풀스크린)로 위임, 결과 모달은 그 위 z-50. |
| `app/_components/hudFrames.tsx` | 캡처 프레임 이미지(`public/ui/*.webp`) 위에 숫자·이름·라벨만 얹는 공용 HUD 컴포넌트. `FrameStat`(숫자칩, `useCountUp`+`maxChars` 자동 폰트축소로 넘침방지), `FramePlate`(유저이름), `FrameBadge`(관리자 등 글자박힌 정적배지), `FrameButton`(size=높이 또는 w=너비, children 라벨 오버레이). `panel`(%)로 글자 영역 지정. `glow`(색)로 프레임 색상 글로우 임팩트(뒤쪽 블러 광채 `.hudGlow` 맥동 + 이미지 drop-shadow). page.tsx 상단바·GachaScene 양쪽에서 재사용. |
| `app/_components/GachaScene.tsx` | 뽑기(소환) 풀스크린 몰입 씬. 배경 `public/gacha-bg.webp`를 **cover 16:9 스테이지**로 깔고, 그 위 **contain 16:9 HUD 스테이지**(어떤 해상도에서도 안 잘림)에 배치. 상단바(재화칩+유저/관리자+로그아웃)·뒤로·뽑기버튼2×2는 `public/ui/*.webp` **프레임 이미지**(hudFrames). 뽑기버튼: 뽑기권=`pull-blue`(중앙 보석 피해 라벨 왼쪽), 골드=`pull-fire`(중앙 라벨). 재화 카운트업, 버튼 누름효과, 뽑기 시 소환 연출(링/플래시) + WebAudio 합성 효과음. 생동감: 패럴럭스·숨쉬기 줌·화톳불/용암/파란횃불·늑대 붉은눈·룬 맥동·불티 canvas. props: gold/tickets/selectorTickets/pullTotal/costs/milestones/odds/user/onPull/onBack/onLogout. 폰트: 로고=`--font-logo`(Black Han Sans), 소환연출=`--font-fantasy`(Cinzel). |
| `app/_components/Game3D.tsx` | 게임 캔버스 + HUD(React) + Engine3D 생성. |
| `app/_components/CharacterPreview.tsx` | 선택화면 3D 프리뷰(모델 로드). |
| `app/_components/MenuScene.tsx` | 메인 메뉴 배경: 정적 아트 `public/menu-bg.png`(원본 18.png을 **sharp로 FHD 1920×1080 + 언샤프 마스크·대비**, 상단바/버튼 영역만 어둡게 — `scratchpad/mkbg.mjs` 참고. "팬더스" 로고·부제는 이미지에 포함돼 선명)를 **16:9 비율 고정 스테이지**(화면 덮도록 `max()`+`shrink-0`, 부모 overflow-hidden 클립 → 레터박스 없음)로 띄움. 유일한 오버레이는 **동적 배지**(선택 캐릭터/스테이지 props, cqw 스케일, 베이크 배지를 덮음). 생동감: 패럴럭스 드리프트·숨쉬기 줌·불티 canvas·안개·글로우·룬 맥동. 상단바는 `page.tsx`. **메뉴 버튼 5개**는 18.png에서 추출·업스케일·샤프닝한 고퀄 보석 타일 WebP(`public/menu-btn/*.webp`, 각 ~12KB, 라벨 포함)를 `<img>`로 — `MenuButton`은 호버 부양+색상 글로우만. 생성: `scratchpad/mkbtns.mjs`(좌표 left=260/360/460/560/660 top=402 w=h=104, 간격 100px). |

## 에셋 폴더
- `public/menu-bg.png`(메뉴 배경), `public/menu-btn/*.webp`(메뉴 버튼), `public/gacha-bg.webp`(뽑기 배경 아트, 1024×572·88q·~83KB. 원본 44.png→sharp 변환).
- `public/ui/*.webp` — HUD 프레임(캡처 46~54.png→검정배경 투명화+코너 워터마크 제거+트림, `scratchpad/proc.cjs` 참고): `chip-gold`/`chip-ticket`/`chip-star`(재화칩), `plate-user`(유저이름판), `badge-admin`(관리자, 글자 박힘), `btn-logout`/`btn-back`(글자 박힘), `pull-fire`/`pull-blue`(뽑기 버튼 프레임).
- `public/models/<charId>/` — 캐릭터: `model.glb` + `idle/run/attack/jump/death.glb`.
- `public/models/env/` — CC0 자연 에셋 62종 (나무·바위·풀 등).
- `public/models/enemies/<id>/` — 적 모델 (goblin).

## 캐릭터 id ↔ 엔진
`content3d.ts`의 각 캐릭터는 `id`와 `ability`가 동일(knight/knight 등). 엔진은 `ability`로 능력 분기, `charId`로 모델 폴더 찾음.
