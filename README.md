<div align="center">

<img src="public/ui/logo-pandus.webp" alt="팬더스 로고" width="560">

# 팬더스 (PANDUS)

**몰려오는 적을 쓰러뜨리며 끝까지 살아남는 3D 로그라이크 생존 액션 게임**
설치 없이 웹 브라우저에서 바로 실행됩니다.

### ▶ [www.goblin-suriver.kr](https://www.goblin-suriver.kr) 에서 바로 플레이

`Next.js 16` · `React 19` · `TypeScript` · `Three.js` · `Neon Postgres` · `Blender`

</div>

---

## 목차

1. [스크린샷](#-스크린샷)
2. [이런 게임입니다](#-이런-게임입니다)
3. [주요 기능](#-주요-기능)
4. [영웅 10종](#-영웅-10종)
5. [전장 8종](#-전장-8종)
6. [기술 스택](#-기술-스택)
7. [구조 — 서버 권한 설계](#-구조--서버-권한-설계)
8. [그래픽 · 성능 최적화](#-그래픽--성능-최적화)
9. [3D 에셋 파이프라인](#-3d-에셋-파이프라인)
10. [직접 실행하기](#-직접-실행하기)
11. [폴더 구조](#-폴더-구조)
12. [자료 출처](#-자료-출처)

---

## 📸 스크린샷

<p align="center">
  <img src="docs/screenshots/gameplay-stage1.jpg" alt="1스테이지 초원에서 수습 기사가 해골·슬라임 무리와 싸우는 장면. 왼쪽 위에 체력·경험치 HUD, 오른쪽 위에 미니맵과 처치 수·보스 타이머" width="100%">
  <br><sub>1스테이지 「초원 평원」 — 수습 기사가 몰려오는 해골·슬라임 무리와 싸우는 장면 (HUD·미니맵·보스 타이머)</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/levelup-cards.jpg" alt="레벨업 시 나타나는 강화 카드 3장 선택 화면"></td>
    <td width="50%"><img src="docs/screenshots/gameplay-lava.jpg" alt="용암 지옥 전장에서 차원파쇄자가 보랏빛 공격을 쓰는 장면"></td>
  </tr>
  <tr>
    <td align="center"><sub>레벨업 — 강화 카드 3장 중 1장 선택 (새로고침 3회)</sub></td>
    <td align="center"><sub>8스테이지 「용암 지옥」 — 신화 영웅 차원파쇄자</sub></td>
  </tr>
</table>

---

## 🎮 이런 게임입니다

### 누구를 위한 게임인가
짧은 시간에 제대로 된 3D 액션을 즐기고 싶지만 **설치가 부담스러운 사람**을 위해 만들었습니다.

| 이런 불편이 있었다면 | 팬더스는 이렇게 해결합니다 |
|---|---|
| 3D 게임은 대용량 다운로드·설치 권한·높은 사양이 필요하다 | **링크 하나로 브라우저에서 바로 실행** — 설치 0 |
| 설치 없는 웹 게임은 대부분 단순한 2D라 금방 질린다 | **실시간 3D 그래픽** + 영웅 10 · 특성 90 · 보스 10의 깊이 |
| PC에서 하던 진행을 휴대폰에서 이어 가기 어렵다 | **계정에 서버 저장** + 모바일 터치 조작(조이스틱·점프 버튼) 지원 |

### 한 판의 흐름
```
영웅 선택 → 전장 입장 → 적 처치·경험치 수집 → 레벨업 카드 선택 → 보스 처치 → 보상으로 영구 성장
```

### 게임 모드
| 모드 | 설명 |
|---|---|
| **스테이지** | 8개 전장을 차례로 해금하며 최종 보스를 쓰러뜨립니다 |
| **오래 생존하기** | 대형 맵에서 얼마나 오래 버티는지 겨룹니다. 전장 이벤트가 수시로 열립니다 |
| **주간 도전** | 매주 바뀌는 지정 영웅·저주·축복으로 전용 맵 「시련의 원형투기장」에서 순위를 겨룹니다 |
| **훈련장** | 교관과 함께 이동·전투·성장을 익히는 14단계 실습 튜토리얼 |

---

## ✨ 주요 기능

### 전투와 성장
- **레벨업 특성 90종** — 영웅마다 전용 스킬 특성(일반 60 + 전설 30). 레벨업 때 카드 3장 중 1장 선택, 한 판에 새로고침 3회 (단축키 `1` `2` `3` · `R`)
- **전설 스킬** — 골드 상자에서만 등장, 영웅당 3종 · 최대 Lv 3. 전부 마스터하면 「초월」
- **룬 각인** — 공용 룬 6종이 각인 Lv 4·7·10에서 조건부 스킬로 각성 (처형자 · 불굴의 의지 · 궁지의 질주 · 전투 광란 · 수호 결계 · 응급 치유)
- **자체 VFX 엔진** — 최대 7,000개 파티클을 draw call 1번으로 처리 (검기 · 충격파 · 마법진 · 번개 · 폭발)

### 몬스터와 보스
- **특수 몬스터 4종** — 해골 궁수(원거리) · 불씨 박쥐(자폭) · 방패 기사(정면 방어·돌진) · 역병 주술사(아군 회복). 바닥 예고선을 보고 피하는 패턴
- **정예 접두어 5종** — 화염 · 분열 · 질풍 · 수호 · 냉기 (5분 이후엔 2개 동시)
- **전장 이벤트 4종** (오래 생존하기) — 저주의 제단 · 보물 고블린 · 결계 수호 · 혈월
- **보스 3D 모델 10종** — 걷기·공격·스킬 애니메이션으로 구동, 10초마다 점프로 피해야 하는 보스 스킬

### 메타 성장 · 라이브 운영
- **차원 소환(뽑기)** — Three.js로 만든 실시간 3D 소환 시네마틱, 천장 시스템(레전드 80회 · 신화 300회째 확정)
- **영웅 수집·강화** — 사본을 모아 해금, 강화 Lv 10까지
- **출석부** — 28일 주기, 7·14·21·28일째 특별 보상
- **임무** — 일일 6종 · 주간 7종, 활동 점수 궤짝
- **주간 도전 · 명예의 전당** — 전체·이번 주·주간 도전 랭킹, 순위 보상 자동 정산 (한국 시각 월요일 0시 기준)
- **튜토리얼 + 메뉴 안내** — 훈련장 14단계, 메뉴 코치 마크 11단계, 처음 완주 보상

### 화면과 편의
- **입장 로딩 연출** — 전장의 아치 문으로 걸어 들어가는 로딩 화면, 테마별 공기 입자(반딧불·모래·눈·불티 등)
- **캐릭터 선택** — 엠블럼 그리드 + 실시간 3D 미리보기
- **사운드** — 녹음 파일 없이 Web Audio로 실시간 합성
- **5개 언어** — 한국어 · English · 中文 · 日本語 · العربية
- **PC · 모바일** — 키보드·마우스, 터치 조이스틱 모두 지원
- **공개 안내 페이지** — 게임 소개 · 영웅 · 전장 · 특성 · 룬 · 가이드 · 생존 모드 · 자료 출처 · 개인정보 처리방침 (사이트맵·RSS 제공)

---

## 🦸 영웅 10종

| 등급 | 영웅 | 특징 | 고유 능력 |
|---|---|---|---|
| 일반 | 수습 기사 | 방어력 최대의 입문 탱커 | 수호 강타 |
| 일반 | 군인 | 소총 사격·수류탄 투척 특화 | 수류탄 투척 |
| 일반 | 견습 궁수 | 사거리·연사 특화 | 연속 사격 |
| 에픽 | 빙설의 소환사 | 빙결·광역 제어 | 빙결 연쇄 |
| 에픽 | 화염술사 | 메테오·화염진 | 작열 강림 |
| 레전드 | 기계공학자 | 자율 전투 포탑 2기 | 자동 포탑 |
| 레전드 | 시공의 방랑자 | 시간 정지·획득 2배 | 시간 정지 |
| 레전드 | 일격의 지배자 | 특성을 모으면 진화해 궁극기 해금 | 지배의 일격 |
| 레전드 | 혈마법사 | 흡혈·처치 누적 성장 | 피의 각인 |
| 신화 | 차원파쇄자 : 아포칼립스 | 균열을 쌓아 한 번에 파쇄, 전장을 소멸 | 시공간 균열 / 차원 붕괴 |

애니메이션은 **상체·하체 2레이어 상태머신**을 직접 만들어, 달리면서 공격해도 다리는 달리기·상체는 공격으로 자연스럽게 섞입니다.

---

## 🗺️ 전장 8종

<table>
  <tr>
    <td align="center"><img src="public/stages/load/plain.webp" width="110" alt="초원 평원"><br><sub>01 초원 평원</sub></td>
    <td align="center"><img src="public/stages/load/desert.webp" width="110" alt="황금 사막"><br><sub>02 황금 사막</sub></td>
    <td align="center"><img src="public/stages/load/snow.webp" width="110" alt="설원 빙하"><br><sub>03 설원 빙하</sub></td>
    <td align="center"><img src="public/stages/load/swamp.webp" width="110" alt="독기 늪지"><br><sub>04 독기 늪지</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="public/stages/load/crystal.webp" width="110" alt="수정 동굴"><br><sub>05 수정 동굴</sub></td>
    <td align="center"><img src="public/stages/load/deadwood.webp" width="110" alt="고목의 숲"><br><sub>06 고목의 숲</sub></td>
    <td align="center"><img src="public/stages/load/badland.webp" width="110" alt="메마른 황야"><br><sub>07 메마른 황야</sub></td>
    <td align="center"><img src="public/stages/load/lava.webp" width="110" alt="용암 지옥"><br><sub>08 용암 지옥</sub></td>
  </tr>
</table>

- 스테이지 카드 아트를 레퍼런스로 **테마마다 완전히 다른 지형**을 설계 — 초승달 사구, 빙판 호수, 용암 강과 화산, 메사 협곡 등
- 랜드마크 — 거대 기사 석상, 계단 피라미드, 화산, 세계수, 바위 거인 등
- **자동 충돌체** — 환경 메시를 스캔해 충돌체를 자동 생성. 9개 맵 × 24,000프레임 검사에서 몸 끼임 0건
- **시련의 원형투기장**(주간 도전 전용) — 지형·건축·텍스처를 외부 이미지 없이 전부 코드로 생성 (횃불 64개 · 관중석 24열 · 거상 석상)

---

## 🛠️ 기술 스택

| 영역 | 사용 기술 | 쓰임 |
|---|---|---|
| 프레임워크 | **Next.js 16** (App Router, Turbopack) | 페이지 · API 서버 · 빌드 |
| UI | **React 19** · **Tailwind CSS 4** | 메뉴 · HUD · 각종 화면 |
| 3D 엔진 | **Three.js 0.186** | 렌더링 · 그림자 · 블룸 · 외곽선 · 물리(자체 구현) |
| 언어 | **TypeScript 5** | 전체 코드 |
| 데이터베이스 | **Neon Postgres** (배포) · **SQLite** `node:sqlite` (로컬) | 계정 · 세이브 · 랭킹 — 같은 SQL로 두 DB 지원 |
| 인증 | scrypt 비밀번호 해시 · 세션 쿠키 · 복구 코드 | 회원가입 · 로그인 · 아이디/비밀번호 찾기 |
| 사운드 | Web Audio API | 효과음 · 배경음 실시간 합성 |
| 3D 제작 | **Blender 5.2** (Python 헤드리스) · Tripo · Meshy · Mixamo | 지형 · 소품 · 몬스터 · 리깅 · 애니메이션 |
| 에셋 최적화 | FBX2glTF · glTF-Transform · meshoptimizer · sharp | 변환 · 메시 단순화 · WebP 텍스처 |
| 배포 | Vercel | 웹 호스팅 |

규모: 직접 작성한 소스 코드 약 **40,000줄** (TS · TSX · Python · CSS 등 139개 파일), 에셋 파일 354개.

---

## 🧱 구조 — 서버 권한 설계

반응성을 위해 **전투는 브라우저에서**, 조작을 막기 위해 **재화·보상·랭킹은 전부 서버에서** 계산합니다. 클라이언트는 세이브를 직접 쓰지 못합니다.

```mermaid
flowchart LR
  subgraph B["브라우저"]
    E["Three.js 게임 엔진<br/>전투 · 물리 · 렌더링"]
    U["React 화면<br/>메뉴 · HUD · 뽑기"]
  end
  subgraph S["Next.js API 서버"]
    A["/api/action<br/>뽑기 · 강화 · 룬 · 임무"]
    R["/api/run<br/>판 시작 · 종료 · 보상"]
    K["/api/ranking · /api/weekly<br/>순위 · 주간 정산"]
  end
  subgraph D["규칙 + 데이터"]
    L["rules.ts<br/>서버·클라 공용 순수 함수"]
    P[("Neon Postgres / SQLite")]
  end
  U --> A
  E --> R
  U --> K
  A --> L
  R --> L
  L --> P
```

- **공용 규칙** — 게임 규칙을 순수 함수(`lib/game/rules.ts`)로 모아 서버와 클라이언트가 같은 코드를 실행
- **판 결과 상한 검사** — 서버가 직접 잰 경과 시간 기준으로 처치 수 · 골드 · 레벨에 상한 적용, 동시 진행으로 보상 불리기 차단
- **저장 충돌 처리** — 세이브 버전(`rev`) 조건부 저장, 충돌 시 재시도
- **요청 횟수 제한** — 로그인 · 가입 · 복구 코드 시도를 IP · 계정별로 제한
- **관리자 계정** — 소스에 비밀번호 해시를 두지 않고 환경 변수로만 설정, 관리자 기록은 랭킹에서 제외
- **오프라인 대비** — 판 결과 전송이 실패하면 브라우저에 보관했다가 다음 로그인 때 다시 전송

---

## ⚡ 그래픽 · 성능 최적화

**렌더 파이프라인**: `WebGLRenderer` → 툰 외곽선(성능 개선판 OutlineEffect) → UnrealBloom → Output, HDR + MSAA, 적응형 해상도(프레임이 느리면 해상도 → MSAA → 그림자 순으로 자동 조절)

측정을 먼저 하고 고쳤습니다. 전용 계측 페이지(`/perfdev`)로 자동 조종하며 프레임 시간 · 셰이더 컴파일 시각 · 롱태스크를 기록했습니다.

| 항목 | 이전 | 이후 | 방법 |
|---|---|---|---|
| 입장 직후 화면 멈춤 | 셰이더 동시 컴파일로 약 8초 | 로딩 화면 동안 예열 | 셰이더 병렬 비동기 컴파일 + 실제 진행률 표시 |
| GPU 텍스처 메모리 (대형 맵) | 630MB | 175MB | 환경 텍스처를 로드 시 1024px로 축소 |
| 프레임당 삼각형 (스테이지 1) | 110만~170만 | 39만~65만 | 56m 칸 분할 컬링 · 그림자 대역 · 인스턴싱 |
| 시작 5초간 끊긴 프레임 (50ms 초과) | 18프레임 | 2~3프레임 | 몬스터 모델 텍스처 미리 업로드 · 예열 |
| 투기장 프레임 간격 p95 | — | 16.8ms (≈60fps) | 셰이더로 바닥 무늬 · 불빛 계산 |

---

## 🧩 3D 에셋 파이프라인

```
확보 (Tripo · Meshy · Mixamo · Blender 절차 생성)
  → 변환 (FBX → GLB: FBX2glTF · Blender 헤드리스)
  → 최적화 (메시 단순화 · WebP 텍스처 · 애니메이션 분리)
  → 적용 (public/models/<id>/ 에 넣으면 코드 수정 없이 자동 로드, 없으면 도형 모델로 대체)
```

| 대상 | 최적화 전 | 최적화 후 |
|---|---|---|
| 군인 영웅 모델 | 93MB | 2.9MB |
| 기사 몬스터 모델 | 47MB | 3MB |
| 떼 몬스터 정점 수 | 11.7만~12.6만 | 2.1만~2.8만 (약 80%↓) |
| 환경 소품 묶음 | 25.7MB | 4.6MB |

지형과 소품 생성 스크립트는 [`tools/mapgen/`](tools/mapgen/)에 있습니다 (`gen_maps.py`, `gen_props.py`, `gen_monsters.py`).

---

## 🚀 직접 실행하기

**필요 환경**: Node.js 22.5 이상 (로컬 DB에 내장 `node:sqlite` 사용), 최신 크롬 또는 엣지

```bash
npm install
npm run dev        # http://localhost:3000
```

DB 연결 정보가 없으면 자동으로 로컬 SQLite(`data/game.db`)를 사용하므로 별도 설정 없이 바로 실행됩니다.

```bash
npm run build      # 프로덕션 빌드 (prebuild 에서 모델 목록 manifest 생성)
npm start
npx tsc --noEmit   # 타입 검사
```

### 환경 변수 (선택)

| 변수 | 설명 |
|---|---|
| `DATABASE_URL` | Neon Postgres 연결 주소. 없으면 로컬 SQLite 사용 |
| `GAME_DB_PATH` | 로컬 SQLite 파일 경로 (기본 `data/game.db`) |
| `ADMIN_USERNAME` | 관리자 아이디 |
| `ADMIN_PASSWORD_HASH` | 관리자 비밀번호 해시 — `node tools/hash-password.mjs "<비밀번호>"` 로 생성 |
| `NEXT_PUBLIC_SITE_URL` | 사이트 주소 (사이트맵 · RSS · 메타데이터용) |

### 개발용 검증 페이지 (개발 모드에서만 열림)

| 주소 | 하는 일 |
|---|---|
| `/uidev?s=<화면>` | 모든 화면을 가짜 계정으로 미리보기 (예: `game-surv`, `gacha`, `summon10`, `load`) |
| `/animdev?c=<영웅>` | 애니메이션 튐 · 발 접지 수치 측정 |
| `/mapdev?t=<테마>` | 로그인 · HUD 없이 맵만 렌더링 (`?trial=1` 투기장) |
| `/perfdev?c=<영웅>&t=<테마>` | 자동 조종 + 무적으로 성능 계측 (`window.__perf`) |
| `/fxdev?c=<영웅>` | 전용 특성을 전부 부여하고 자동 전투 · `/fxdev/cards` 강화 카드 · `/fxdev/icons` 특성 아이콘 |
| `/mondev` · `/bossdev` | 몬스터 · 보스 배치와 전투 확인 |

---

## 📁 폴더 구조

```
app/
  page.tsx              메인 게임 화면 (로그인 → 메뉴 → 영웅 선택/뽑기/전장 → 게임)
  _components/          Game3D(게임+HUD), GachaScene, CharacterSelectScene, LoadingScreen, UpgradeCards …
  api/                  action · run · save · ranking · weekly · auth 서버 API
  about · characters · stages · traits · runes · guide · survival · sources · privacy   공개 안내 페이지
  *dev/                 개발용 검증 페이지
lib/
  game/                 engine3d(게임 엔진) · modelLoader · skills · traits · vfx · stageWorld · trialWorld · rules …
  game/summon/          3D 소환 시네마틱 (장면 · 절차 텍스처 · 합성 사운드)
  server/               db · auth · game · runs · weekly · ratelimit
  i18n/                 5개 언어 사전
public/
  models/               영웅 · 몬스터 · 보스 · 환경 GLB
  stages/ · ui/         전장 아트 · HUD 프레임 이미지
tools/
  mapgen/               Blender 지형 · 소품 · 몬스터 생성 스크립트
docs/                   시스템별 개발 문서 (overview · characters · game-systems · graphics-map · asset-pipeline)
```

---

## 📚 자료 출처

게임 코드, 게임 규칙, 사이트의 글은 전부 직접 작성했습니다. 맵 지형과 석상 · 유적 · 나무 같은 지형물도 대부분 코드로 만들었습니다.

| 분류 | 출처 |
|---|---|
| 캐릭터 · 몬스터 · 보스 3D 모델 | [Tripo](https://www.tripo3d.ai), Meshy로 만든 뒤 크기 · 동작 구간을 손봄 |
| 일부 캐릭터 애니메이션 | [Adobe Mixamo](https://www.mixamo.com) |
| 풀 · 꽃 · 바위 등 소품, 지형 | [Blender](https://www.blender.org) 스크립트로 생성 |
| 나무껍질 · 잎 · 바위 텍스처 | [Poly Haven](https://polyhaven.com) (CC0) |
| 그 밖의 무늬 · 사운드 | 게임 실행 중 코드로 생성 |
| 글꼴 | [나눔명조](https://fonts.google.com/specimen/Nanum+Myeongjo) (SIL OFL), [Geist](https://vercel.com/font) |
| 라이브러리 | [Next.js](https://nextjs.org), [React](https://react.dev), [Three.js](https://threejs.org), [Tailwind CSS](https://tailwindcss.com) |

---

<div align="center">

웹페이지 만들기 수업 프로젝트로 시작한 개인 프로젝트입니다.
**[www.goblin-suriver.kr](https://www.goblin-suriver.kr)** 에서 플레이해 보세요.

</div>
