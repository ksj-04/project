# Overview — 구조 / 기술스택 / 파일위치

## 기술 스택
- **언어**: TypeScript 5
- **프레임워크**: Next.js 16.3.5 (Turbopack, App Router)
- **UI**: React 19.2 + Tailwind CSS 4
- **3D**: Three.js ^0.186 (`three/examples/jsm`에서 Loader·PostProcessing 사용)
- **DB(서버)**: Neon Postgres(배포, `DATABASE_URL`) / 로컬은 node:sqlite `data/game.db` (`lib/server/db.ts`), scrypt 인증(`lib/server/auth.ts`)

## 실행
- `npm run dev` (dev 서버, 기본 포트 3000)
- `npm run build` (프로덕션 빌드 검증용)
- `npx tsc --noEmit` (타입 체크)

## 서버 권한 구조 (중요 — 2026-11-25)
게임 플레이(엔진)는 브라우저, **재화·캐릭터·룬·보상·랭킹은 전부 서버가 계산·저장**. 클라이언트는 세이브를 직접 쓰지 않는다.
- **규칙(순수 함수, 서버·클라 공용)**: `save3d.ts`(op*: 뽑기·강화·선택…), `progress3d.ts`(op*: 룬 각인·티어·판 보상), `questActions.ts`(op*: 출석·임무), 진입점 `rules.ts`(`applyAction` — 신뢰할 수 없는 입력 검증 포함, `applyRunEvent`/`applyRunEnd`).
- **서버**: `/api/action`(행동 1건 → `lib/server/game.ts mutate`: 읽기→규칙 실행→`saves.rev` 조건부 저장, 충돌 시 재시도) / `/api/run`(판 start·event·end — `lib/server/runs.ts clampRun`이 서버가 잰 경과 시간 기준으로 결과 상한 적용 후 점수·골드 계산, 랭킹 등록) / `/api/save`는 GET 전용(PUT 없음) / `/api/ranking`은 GET 전용.
- **클라이언트**: `lib/game/actions.ts` — 요청 직렬화, 응답으로 캐시 갱신(`setSaveCache`/`setProgressCache`), 401→`onSessionExpired`, 연결 실패→`onActionError`(page.tsx 토스트/재로그인 모달), 판 결과 전송 실패 시 localStorage(`pd_pending_runs:<id>`) 보관 후 다음 로그인 때 `flushPendingRuns`. `setLocalMode(true)`(=/uidev)는 서버 없이 같은 규칙을 브라우저에서 실행.
- **날짜**: 출석·임무 초기화는 **한국 시각(KST) 자정 고정**(`quest.ts`) — 서버(UTC)·브라우저 시간대와 무관.
- **요청 제한**(`lib/server/ratelimit.ts`, DB 카운터): 로그인 IP당 30/10분 · (계정+IP) 실패 8/15분 · 계정 실패 50/15분, 가입 IP당 5/시간, 복구 코드 IP당 10/15분, 중복확인 120/10분.
- **관리자 계정**: 환경변수 `ADMIN_USERNAME` + `ADMIN_PASSWORD_HASH`(`node tools/hash-password.mjs "<비밀번호>"`). 소스에 해시 없음. 없으면 DB의 기존 관리자 계정을 건드리지 않음.

## 성능 구조 — 입장 로딩·끊김 (2026-11-25, 측정 기반)
윈도 크롬(D3D 변환)에선 셰이더 프로그램 하나 컴파일이 수십~수백 ms. 예전엔 첫 프레임에 120여 개가 한꺼번에 동기 컴파일돼 입장 시 ~8초 멈춤 + 초반 수백 ms 끊김.
- **첫 화면 예열**(`engine3d prepareFirstFrame`): 첫 렌더 전에 `compileFor(장면)` + `warmCatalog()`(투사체·픽업·절차 몬스터·상자·이펙트 등 플레이 중 처음 나오는 것) + `compilePostFx()`(블룸·출력 — 전체화면 삼각형과 같은 속성) 를 **병렬 비동기 컴파일**, 플레이어 실모델·맵 비동기 구성(`envJobs`, 상한 6~7초)까지 기다린 뒤 한 번 더 컴파일 → 카탈로그를 세워 실제로 그려 그림자 깊이 변형 생성 → `touchPrograms()`(첫 사용 동기 왕복) → 실제 해상도로 3프레임 → `onReady`. 그동안 `Game3D` 로딩 화면(`LoadingScreen` — 아래), 입력 무시. 진행률·단계 문구는 `onLoadProgress(p, label)`로 실제 예열 단계(셰이더 3묶음·영웅 모델·맵 구성)를 따라간다.
- **입장 로딩 화면**(`app/_components/LoadingScreen.tsx`, 2026-11-26): 그 전장의 **아치 문**(스테이지 카드 아트에서 명판만 뗀 것)으로 다가가는 장면 — 흐린 풍경 배경·빛줄기·안개 2겹·테마별 공기 입자(초원 반딧불/사막 모래/설원 눈/늪 포자/수정 빛가루/고목 낙엽/황무지 재/용암 불티)·문 안 맥동광 + 오른쪽 정보 열(전장 번호·각인 제목·설명·위험도 불꽃·주간 시련 메달·출전 영웅 명판) + 하단 금속 홈 진행바(녹은 금 채움·불꽃 끝) + 모험 수칙 순환. 준비가 끝나면 UI가 먼저 걷히고 **문 안으로 걸어 들어가듯 확대**(1.1초) → 게임. 정보는 `page.tsx`가 모드별 `loadInfo`(스테이지/오래 생존하기=초원/주간 도전=투기장 실제 렌더+시련 메달)로 넘긴다(`loadInfo`가 없으면 단순 `LoadingVeil`).
  - **엔진이 메인 스레드를 잡고 있어도 움직이게**: 모든 애니메이션은 transform·opacity 뿐(합성 스레드) — 입자는 이동/흔들림/수명 세 겹 div, 진행바는 `scaleX`. 엔진 생성은 문 그림 디코드(`waitLoadArt`, 최대 0.9초) → 2프레임 뒤라 첫 화면에 그림이 이미 있다. 메뉴에서 고른 스테이지·초원·용암 그림은 `preloadLoadArt`로 미리 받아 둔다.
  - **아트**: `public/stages/load/<id>.webp`(문, ~300KB) / `<id>-bg.webp`(흐린 배경, ~6KB) — `node tools/gen-load-art.mjs`로 `public/stages/<id>.png`에서 생성(원본 그대로, 스테이지 카드 아트를 바꾸면 다시 실행). 실행 중 CSS blur 비용 없음.
  - **미리보기**: `/uidev?s=load&a=<스테이지id>&m=stage|survival|challenge&p=0.62`(`&done=1` 걷힘 상태, `&exitAt=2500` 2.5초 뒤 걷히는 연출), 실제 엔진과 함께 `/uidev?s=game-load`.
- **`compileFor(obj)` 규칙**: 렌더타겟을 합성기 버퍼로 두고 컴파일해야 실제 렌더와 프로그램 키가 같다(화면 대상이면 톤매핑·색공간 변형이 달라 헛컴파일). 외곽선 패스 변형도 `outline.compile`로 함께.
- **늦게 로드되는 모델**(몬스터·고블린·사신·보스): `prewarm()`이 텍스처를 프레임당 1장씩 올리고(`preuploadTextures`) → 컴파일 → 첫 사용 → 한 번 그린 **뒤에** 템플릿 등록(그 전 스폰은 절차적 폴백) — 등장 순간 컴파일 멈춤 없음. 웨이브 보스는 이 Promise 를 기다려 소환.
- **외곽선**: `lib/game/outlineEffect.ts`(three 예제의 성능 개선판). 매 프레임 임시 기록을 Map clear(원본은 객체 uuid 키가 계속 쌓여 플레이 시간에 비례해 느려졌다), 외곽선 꺼진 메시는 레이어로 제외. 렌더 결과는 원본과 동일.
- **텍스처**: 환경 프롭 GLB 텍스처는 로드 시 1024로 축소(`modelLoader capTextures`, createImageBitmap — 원본 파일은 그대로). 대형 맵 GPU 텍스처 ~630MB → ~175MB.
- **모델 존재 확인**: 배포판은 `public/models/manifest.json`(prebuild `tools/gen-model-manifest.mjs`, gitignore)으로 판정 → HEAD 요청 0회. 개발 서버는 HEAD(모델 넣고 빼면 바로 반영).
- **절차 텍스처 캐시**: 초원 지면·랜드마크 텍스처 캔버스는 페이지 세션 동안 재사용(다시 하기 빠름).
- **몬스터 모델(2026-11-27)**: 초반 24초 안에 나오는 몬스터 GLB 는 로딩 화면이 로드·예열(텍스처 업로드·셰이더 링크·한 번 그리기)까지 기다린다(상한 6초, 라벨 "몬스터를 깨우는 중" — 로딩 중에도 `warmStep(true)` 로 예열 큐를 돌림). 몬스터·보스 텍스처는 로드 시 1024 로 축소(`modelLoader capTextures`). 스킨 메시 경계 구/상자는 템플릿에서 한 번만 계산해 복제본에 복사(`rigClone` — 새 적마다 정점별 뼈 변환으로 구하던 비용 제거). 배포판 측정(투기장): 시작 직후 5초 50ms 초과 프레임 18 → 2~3.
- **측정 도구**: `/perfdev?c=<영웅>&t=<테마>` 또는 `&s=1`(오래 생존하기) · `&trial=1`(주간 도전 투기장) — 자동 조종 + 무적, `window.__perf`(시작 시간·프레임 갱신/렌더/간격·롱태스크·셰이더 프로그램 생성 시각·느린 GL 호출 경로). 개발 전용(배포 빌드는 `NEXT_PUBLIC_PERF_HARNESS=1`일 때만).

## 특수 몬스터 · 정예 접두어 · 오래 생존하기 전장 이벤트 (2026-11-27)
이름·수치·설명은 `lib/game/mobs.ts` 한 곳(엔진 동작과 가이드 설명이 함께 읽음). 동작은 `engine3d.ts`의 "특수 몬스터 · 정예 접두어 · 생존 이벤트" 절.
- **특수 몬스터 4종**(모든 모드): 해골 궁수(원거리 — 거리 유지, 바닥 붉은 예고선 0.8초 → 화살, 점프로 넘김) · 불씨 박쥐(자폭 — 곁에서 점화 0.85초, 원 범위 폭발. 먼저 처치하면 플레이어 무해·주변 몬스터 피해) · 방패 기사(정면 피해 75% 감소, 주황 예고선 → 돌진, 이후 2초 휘청 +60%) · 역병 주술사(지원 — 10m 안 몬스터 체력 30% 회복 + 4초 광분). 기존 모델(`base`)을 빌려 소품·색을 입힘(`dressSpecial` — 소품은 정점색으로 구운 메시 1~2개, 그림자 없음). 스폰은 가중치·동시 상한(`weight`·`cap`).
- **정예 접두어 5종**(`AFFIXES`): 화염(불길 장판) · 분열(분신 3) · 질풍(+55%·주기 돌진) · 수호(체력 50% 보호막, 4초 무피격 시 재생) · 냉기(접촉 둔화). 5분 이후 30%로 2개.
- **전장 이벤트 4종**(`SURV_EVENTS`, 오래 생존하기만 — 주간 도전·스테이지 제외): 저주의 제단(3초 의식 → 45초 저주 → 강화 카드+금화) · 보물 고블린(24초 도주, 처치 시 금화+열쇠) · 결계 수호(25초 머물기, 몰려드는 적 → 회복 35%+금화+열쇠) · 혈월(45초 출현↑·경험치/금화 2배). 80초부터 보스가 없을 때 65~95초 간격. HUD `Hud3D.event` → `Game3D EventTracker`(체력창 아래 추적 창) · 미니맵 `t:"v"` 마름모.
- **미리보기·검증**: `/uidev?s=game-surv`(HUD 포함 오래 생존하기) — 개발 콘솔에서 `__eng.startSurvEvent('altar'|'goblin'|'siege'|'bloodmoon')`, `__eng.spawnEnemy('archer'|'bomber'|'shield'|'shaman', {x,z})`.
- **가이드**: `GuideScene` III장 「몬스터와 정예」 신설, V장 「오래 생존하기」에 전장 이벤트·주간 도전. 공개 `/guide` 페이지도 같은 데이터로.

## 주간 도전 전용 맵 「시련의 원형투기장」 (2026-11-27)
`EngineOptions.trial`(주간 도전 `applyChallenge` 가 켬, survival 규칙 그대로) → `engine3d.buildTrialEnvironment` → `lib/game/trialWorld.ts buildTrialWorld`. 지형·건축·텍스처 전부 코드로 생성(외부 이미지·생성형 에셋 없음).
- **구역**: 중앙 흑대리석 단(시련의 심장 수정·룬 고리·빛기둥·오벨리스크 4·사슬) → 동심원 석판(청동 상감 8방향 길·화로 8) → 고른 모래 경기장(거상 석상 4 · 무너진 열주 6 · 무기의 무덤 7 · 쓰러진 거상 머리 · 방책 · 우리·거치대 · 불탄 자국) → 포디움 벽(횃불 64·청동 방패·깃발) · 4대 관문(탑문·아치·박공 일식 문장·쇠창살·어둠 속 붉은 빛) · 계단식 관중석 24열(계단 통로·출입구·무너진 구간 2) · 아케이드(석상·차양 돛대·대형 깃발) · 원경 산맥 · 붉은 일식 하늘.
- **지형**: `trialHeight(x,z)` 해석식(시각 메시와 이동/몬스터 공용). 반경 `TRIAL_ARENA`=112(이동 110).
- **바닥 셰이더**(`groundMat`): 석판·모래·대리석 무늬를 픽셀 셰이더가 월드 좌표로 그림(돌마다 색·기울기·결 오프셋, 닳은 모서리, 금 간 돌, 빠진 판석, 갈퀴 결, 그을린 땅 보로노이 균열 잔불). 큰 무늬(접지 음영·그을음·얼룩·쌓인 모래)는 `paintMask` 1장(512², 0.5m/px, JS 래스터).
- **불빛**: 화로·횃불·심장은 규칙 배치라 셰이더가 '가장 가까운 몇 개'만 계산(`FIRE_GLSL tgFire`, 점광원 없음) → 바닥·벽·석상이 불빛에 물든다. 조명 프리셋 `TRIAL_PRESET`(노을빛 키라이트 ↔ 서늘한 하늘 반사), 해 방향 `TRIAL_SUN_DIR`(그림자 범위 ±78m·깊이 430m), IBL 은 하늘을 PMREM 으로.
- **성능**: 재질별 병합(정점색에 색·접지 음영) · 잔해 인스턴스 · 불꽃 인스턴스 빌보드 · 불티/재 GPU 입자(위치를 셰이더가 시간으로 계산). 손 닿지 않는 원경 구조물은 이름 `nocol_*`(자동 충돌체 스캔 제외). 배포판 측정: 준비 6.9~10초(태초의 왕국 12~14초), 삼각형 100~140만/프레임(태초의 왕국 320~400만), 5초 이후 프레임 간격 p95 16.8ms.
- **텍스처**(`trialTextures.ts`): 매크로 노이즈 4채널 · 트래버틴 석판 · 모래 결 · 마름돌 · 석상 돌 · 나무결 · 의식 문양 · 룬 띠 · 진홍 깃발(일식·교차한 검·가시 왕관) — 고정 시드, 세션 동안 재사용.
- **로딩 아트**: `public/stages/load/trial.webp`(이 맵 북문을 실제 엔진으로 렌더해 아치 모양으로 자름) / `trial-bg.webp`(경기장 전경 렌더를 흐림). 맵을 바꾸면 `/mapdev?trial=1` 에서 다시 렌더해 만든다.
- **미리보기**: `/mapdev?trial=1`(데모 카메라), `/perfdev?c=knight&trial=1`(자동 조종·계측).

## 튜토리얼(훈련장) · 메뉴 안내 (2026-11-28)
글은 `lib/game/tutorial.ts` 한 곳(`TUT_STEPS` 14단계 · `MENU_TOUR` 11단계 · `TUTORIAL_REWARD`), 화면은 `app/_components/TutorialUi.tsx`.
- **언제**: `SaveData.tutorial`(0 안 봄 · 1 건너뜀 · 2 마침). 로그인/세션 복원 시 `page.tsx enter()` 가 0 이면 화면 `"tutorial"` 로. 끝나면 `finishTutorial(done)` → 서버 행동 `{t:"tutorial"}`(`save3d.opTutorial`) — 끝까지 마치면 처음 한 번 뽑기권 10 · 골드 5,000. 가이드 왼쪽 「튜토리얼 다시 하기」로 언제든 다시(보상은 한 번).
- **엔진**(`EngineOptions.tutorial`): 주간 도전 투기장 맵을 그대로 쓰고(trial + survival 규칙, 이름 "훈련장") 자동 스폰·보스·이벤트·고블린/사신/보스 모델 로드를 끔. 몬스터 모델은 해골만. 체력은 30% 아래로 안 내려감(판 기록 없음). 단계 진행 `updateTutorial` — 목표(이동 m · 시점 회전 ° · 질주 초 · 점프 · 처치 · 카드 선택 · 상자 · 일시정지 복귀)를 엔진이 세고, 이루면 1.3초 뒤 다음 단계. 단계에 들어갈 때 교관이 필요한 것만 꺼냄(`tutGo`: 약한 해골 5 · 경험치 보석 · 예고선 궁수 · 열쇠+은색 상자). 사라지거나 못 찾으면 다시 꺼냄. 설명 단계는 화면 「다음」/Enter(`tutNext`). HUD 로 `Hud3D.tut {i, prog, done}`.
- **화면**(Game3D): 교관 대화창(아래 가운데 · 레벨업/일시정지 중엔 위로 한 줄 · 터치 기기는 조이스틱 위), HUD 강조(`data-tut="frame|minimap|stats"` — 설명 단계는 나머지를 어둡게), 「튜토리얼 건너뛰기」(위 가운데 · 좁은 화면은 유닛 프레임 아래, 일시정지의 나가기도 건너뛰기) → 확인 창.
- **메뉴 안내**(`MenuTour`): 훈련을 끝까지 마친 직후 메뉴에서 `data-tour` 요소(재화 · 메뉴 버튼 7 · 출석/임무 · 가이드)를 하나씩 비춤. 복구 코드 · 주간 정산 창이 닫힌 뒤에 뜸. Enter/→ 다음 · ← 이전 · Esc 건너뛰기.
- **미리보기**: `/uidev?s=game-tut`(훈련장, 끝나면 `window.__tutEnd`), `/uidev?s=tour`(메뉴 안내).

## 주요 파일
| 파일 | 역할 |
|---|---|
| `lib/game/engine3d.ts` | 게임 엔진: 렌더 파이프라인(Bloom), 카메라, 플레이어·적·무기·능력, 환경(지형/하늘/프롭), 레벨업, HUD. 최대 파일(~2300줄). |
| `lib/game/modelLoader.ts` | 캐릭터 GLB/FBX 로더 + 애니메이션 상태머신 + 루트모션 제거 + 적 템플릿 + 환경 모델 로더 + 소총 부착. |
| `lib/game/content3d.ts` | 캐릭터 데이터(스탯/무기/능력/등급), 스테이지, 가챠, 강화. `buildEngineOptions`가 엔진 옵션 생성. |
| `lib/game/charModel.ts` | 도형(primitive) 캐릭터 빌더 — 실제 GLB 없을 때 폴백. |
| `lib/game/save3d.ts` | 세이브 규칙(op* 순수 함수, 서버가 실행) + 클라 표시용 캐시(`setActiveUser`/`setSaveCache`/`loadSave`) + 관리자 풀해금(`prepareSave`). |
| `lib/game/actions.ts` | 클라이언트 → 서버 게임 행동/판 기록(위 "서버 권한 구조"). |
| `lib/game/auth3d.ts` | 클라이언트 인증 API 호출(회원가입/로그인/세션 복원/복구 코드). |
| `lib/game/content.ts` | 적 정의(ENEMY_DEFS), 무기 스탯(서버계), 스테이지(서버계). |
| `app/page.tsx` | 메인 UI: 인증게이트→메뉴→선택/스테이지/가챠→게임. 상단바는 `hudFrames` 프레임 이미지. 가챠=`<GachaScene>`(z-40)+`<SummonCinematic>`(z-70, 실시간 3D 소환 시네마틱 — `lib/game/summon/`: `engine.ts` 결정론적 타임라인 장면·카메라·후처리 / `textures.ts` 절차 텍스처(제단 소환진·석재·카드 앞뒷면) / `audio.ts` WebAudio 합성 사운드. 미리보기 `/uidev?s=summon1|summon1e|summon1c|summon10`, dev에선 `window.__summon.seek(t)`). 캐릭터 선택=`<CharacterSelectScene>`(z-40). |
| `app/_components/CharacterSelectScene.tsx` | 캐릭터 선택 풀스크린 씬(70/71.png) — 던전 배경(gacha-bg) + 로고/상단바(hudFrames) + **타이틀 이미지**(`title-charselect.webp`, 75.png) + **엠블럼 그리드**(제공 PNG 에셋 `cemb-0~9.webp`=72.png 슬라이스, 미보유=그레이스케일+🔒). **선택 시** 해당 엠블럼 **뒤로** 불 프레임 이펙트(`emblem-fx.webp`, 74.png)를 엠블럼 위에 겹쳐(엠블럼 z-[1], 불 z-0 width≈166%로 불 프레임 구멍이 엠블럼을 감싸게) + `.emblemFx` 맥동 애니메이션. 엠블럼은 항상 위에 떠서 아이콘이 가려지지 않음 + **우측 상세 패널**(등급/Lv, `<CharacterPreview key={preview}>` 실시간 3D 프리뷰, 스탯바, 고유능력, **자본=gold 바**, 선택/강화 or 해금 버튼=`btn-select`/`btn-upgrade.webp`(73.png) 프레임 이미지 위 라벨 오버레이). props: save/user/preview/grade/onPreview/onSelect/onUpgrade/onClaim/onBack/onLogout. 프리뷰는 preview 변경 시 `key`로 리마운트돼 즉시 교체. |
| `app/_components/SummonReveal.tsx` | 뽑기 초고퀄 소환 연출 — **Three.js(WebGL) 풀3D + UnrealBloom**(68/69.png 참고). **셰이더 소용돌이 포털**(ShaderMaterial 각도/반경 swirl)·입체 마법진(삼위매듭 CanvasTexture)·GPU 파티클 **화염(Points)+방사 스파크(임팩트 1회)**·**코어 십자 라이트플레어**·임팩트 섬광·**카메라 펀치/쉐이크**. 배경(던전) 비치게 radial 비네트 백드롭. **3D 카드**=BoxGeometry(앞=캐릭터 CanvasTexture, 뒤=룬 CanvasTexture), 화염 속에서 상승 후 `rotateY` 플립으로 공개(스태거, 등급색 테두리+블룸, NEW). 완료 시 DOM 오버레이(지정선택권/확인). props: results/getChar/milestonesHit/onClose (+dev `startAt`). 등급색은 내부 `GC` 맵. three import는 engine3d와 동일 패턴. ⚠ 헤드리스 스크린샷은 rAF 클럭이 멈춰 연출 중간이 안 잡힘 → `startAt` prop으로 특정 시점 점프해 검증. |
| `app/_components/hudFrames.tsx` | 캡처 프레임 이미지(`public/ui/*.webp`) 위에 숫자·이름·라벨만 얹는 공용 HUD 컴포넌트. `FrameStat`(숫자칩, `useCountUp`+`maxChars` 자동 폰트축소로 넘침방지), `FramePlate`(유저이름), `FrameBadge`(관리자 등 글자박힌 정적배지), `FrameButton`(size=높이 또는 w=너비, children 라벨 오버레이). `panel`(%)로 글자 영역 지정. `glow`(색)로 프레임 색상 글로우 임팩트(뒤쪽 블러 광채 `.hudGlow` 맥동 + 이미지 drop-shadow). page.tsx 상단바·GachaScene 양쪽에서 재사용. |
| `app/_components/GachaScene.tsx` | 뽑기(차원 소환) 풀스크린 씬. 배경 `public/gacha-bg.webp` **cover 16:9** + 그 위 **contain 16:9 HUD**. 상단바(재화칩+유저/관리자+로그아웃)·뒤로·뽑기버튼2×2는 `public/ui/*.webp` **프레임 이미지**(hudFrames). 중앙 상단부: 로고(`logo-pandus.webp` 이미지, 67.png 고해상도) / **타이틀 이미지**(`title-summon.webp`) / **불 게이지**(`FireGauge`: 프레임 이미지 `gauge-frame.webp` 위에 트랙 내부(`G_L/WID/T/HGT` %, 트랙≈42~76%)로 **실시간 채움** + 채움 끝에 **캔버스 파티클 고퀄 불꽃**(코어 글로우+솟는 불티, head 위치는 fill로 lerp). 마일스톤 균등 위치(`nodePos`), 채움%는 도달 시 해당 위치와 일치(`gaugeFill` 구간 선형), 뽑으면 0.7s 트랜지션 상승) / **마일스톤 박스**(`MilestoneBoxes`: `reward-0~4.webp` 상자 + `nameplate.webp`에 실시간 갯수 `min(pullTotal,m)` + `{m}회` 라벨, 달성=컬러/미달=그레이스케일) / 뽑기버튼(뽑기권=`pull-blue` 라벨왼쪽, 골드=`pull-fire`; 10회 뽑기권엔 `PullFrame ribbon`=대각 금색 BEST 리본) / 확률. 소환 연출(링/플래시)+WebAudio. 생동감: 패럴럭스·숨쉬기줌·화톳불/용암/횃불·늑대눈·룬·불티 canvas. props: gold/tickets/selectorTickets/pullTotal/costs/milestones/odds/user/onPull/onBack/onLogout. |
| `app/_components/Game3D.tsx` | 게임 캔버스 + HUD(React) + Engine3D 생성. `loadInfo`가 있으면 입장 로딩 화면(`LoadingScreen`). |
| `lib/game/mobs.ts` | 특수 몬스터 · 정예 접두어 · 생존 전장 이벤트 데이터(엔진·가이드 공용). |
| `lib/game/trialWorld.ts` · `trialTextures.ts` | 주간 도전 전용 맵 「시련의 원형투기장」(위 절). |
| `lib/game/tutorial.ts` · `app/_components/TutorialUi.tsx` | 튜토리얼 단계·메뉴 안내 글 / 교관 대화창 · HUD 강조 · 건너뛰기 · 메뉴 코치 마크(위 절). |
| `app/_components/LoadingScreen.tsx` | 전장 입장 로딩 화면(위 "성능 구조 — 입장 로딩 화면"). `LoadInfo` 타입, `preloadLoadArt`/`waitLoadArt`. |
| `app/_components/CharacterPreview.tsx` | 선택화면 3D 프리뷰(모델 로드). |
| `app/_components/MenuScene.tsx` | 메인 메뉴 배경: 정적 아트 `public/menu-bg.png`(원본 18.png을 **sharp로 FHD 1920×1080 + 언샤프 마스크·대비**, 상단바/버튼 영역만 어둡게 — `scratchpad/mkbg.mjs` 참고. "팬더스" 로고·부제는 이미지에 포함돼 선명)를 **16:9 비율 고정 스테이지**(화면 덮도록 `max()`+`shrink-0`, 부모 overflow-hidden 클립 → 레터박스 없음)로 띄움. 유일한 오버레이는 **동적 배지**(선택 캐릭터/스테이지 props, cqw 스케일, 베이크 배지를 덮음). 생동감: 패럴럭스 드리프트·숨쉬기 줌·불티 canvas·안개·글로우·룬 맥동. 상단바는 `page.tsx`. **메뉴 버튼 5개**는 18.png에서 추출·업스케일·샤프닝한 고퀄 보석 타일 WebP(`public/menu-btn/*.webp`, 각 ~12KB, 라벨 포함)를 `<img>`로 — `MenuButton`은 호버 부양+색상 글로우만. 생성: `scratchpad/mkbtns.mjs`(좌표 left=260/360/460/560/660 top=402 w=h=104, 간격 100px). |

## 에셋 폴더
- `public/menu-bg.png`(메뉴 배경), `public/menu-btn/*.webp`(메뉴 버튼), `public/gacha-bg.webp`(뽑기 배경 아트, 1024×572·88q·~83KB. 원본 44.png→sharp 변환).
- `public/ui/*.webp` — HUD 프레임(캡처 46~64.png→검정배경 투명화(휘도 알파키)+코너 워터마크 제거+트림, `scratchpad/proc*.cjs`): `chip-gold`/`chip-ticket`/`chip-star`(재화칩), `plate-user`(유저이름판), `badge-admin`(관리자), `btn-logout`(1.91:1 재크롭+페더로 관리자와 대칭)/`btn-back`(글자 박힘), `pull-fire`/`pull-blue`(뽑기 버튼), `title-summon`(차원소환 타이틀, 62.png), `gauge-frame`(게이지 트랙, 61.png), `reward-0~4`(마일스톤 상자, 63.png 슬라이스), `nameplate`(명판, 63.png 슬라이스), `logo-pandus`(팬더스 로고, 67.png 고해상도). **캐릭터 선택(72~75.png)**: `cemb-0~9`(엠블럼 카드+명판 10종, 168x260, 이름 박힘 — `charEmblem(id)`로 참조: 캐릭터 선택 그리드·메뉴 선택 영웅 배지·뽑기 결과 카드 앞면), `btn-select`/`btn-upgrade`(선택/강화 버튼, 73.png), `emblem-fx`(선택 불 프레임 이펙트, 휘도 알파+녹색 룬 제거, 오른쪽은 왼쪽 반전으로 복원, 카드 나무틀에 left -12%/top -4%/width 124.6%로 정렬), `title-charselect`(캐릭터 선택 타이틀, 75.png). 생성: `scratchpad/proc_cs.cjs`(엠블럼/불 프레임은 `scratchpad/proc_cs2.py`).
- `public/models/<charId>/` — 캐릭터: `model.glb` + `idle/run/attack/jump/death.glb`.
- `public/models/env/` — CC0 자연 에셋 62종 (나무·바위·풀 등).
- `public/models/enemies/<id>/` — 적 모델 (goblin).

## 캐릭터 id ↔ 엔진
`content3d.ts`의 각 캐릭터는 `id`와 `ability`가 동일(knight/knight 등). 엔진은 `ability`로 능력 분기, `charId`로 모델 폴더 찾음.
