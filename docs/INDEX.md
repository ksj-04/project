# 프로젝트 문서 인덱스 (토큰 경량화용)

> **읽는 법**: 작업 전 이 인덱스만 보고, **해당 작업의 문서 1개만** 열람한다. 전체를 읽지 않는다.
> **쓰는 법**: 작업을 끝낼 때마다 관련 문서를 갱신한다 (done 로그 + todo 반영).

## 게임 요약
3D 서바이벌(뱀서류). **Next.js 16(Turbopack) + React 19 + TypeScript + Three.js**. 게임 로직은 `lib/game/engine3d.ts`, 저장은 localStorage(`save3d.ts`). 서버 DB 인증도 있으나 UI엔 클라 인증(`auth3d.ts`) 사용.

## 문서 맵 — 작업 종류 → 읽을 문서

| 작업 종류 | 읽을 문서 |
|---|---|
| 프로젝트 구조·기술스택·파일 위치 | [overview.md](overview.md) |
| 캐릭터(스탯/능력/3D모델/애니메이션) 추가·수정 | [characters.md](characters.md) |
| 맵/환경 그래픽(하늘·바닥·프롭·블룸·조명) | [graphics-map.md](graphics-map.md) |
| 능력/무기/특성/적/인증·관리자 등 게임 시스템 | [game-systems.md](game-systems.md) |
| FBX→GLB 변환·최적화·에셋 추가·Blender | [asset-pipeline.md](asset-pipeline.md) |
| 남은 할 일·미해결·결정대기 | [todo.md](todo.md) |

## 핵심 파일 빠른참조 (상세는 overview.md)
- `lib/game/engine3d.ts` — 게임 엔진(렌더·물리·적·능력·환경). 최대 파일.
- `lib/game/modelLoader.ts` — 3D 모델/애니/환경 에셋 로더.
- `lib/game/content3d.ts` — 캐릭터 데이터·스탯·스테이지.
- `lib/game/charModel.ts` — 도형(폴백) 캐릭터 빌더.
- `lib/game/save3d.ts` / `auth3d.ts` — 저장 / 클라 인증.
- `app/page.tsx` / `app/_components/*` — UI.
- `public/models/<id>/` — 캐릭터 GLB. `public/models/env/` — CC0 자연 에셋. `public/models/enemies/<id>/` — 적.

## 규칙
1. 작업 전 **이 인덱스 → 해당 문서 1개**만 열람.
2. 코드 수정 후 **반드시** 해당 문서의 "진행 로그"/"TODO" 갱신.
3. 큰 변경은 `tsc --noEmit` + `getDiagnostics`로 검증, 중요하면 `npm run build`.
