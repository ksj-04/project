# 맵 생성 파이프라인 (Blender 헤드리스)

스테이지 지형·프롭을 Blender로 절차적으로 구워 `public/models/env/`에 GLB로 내보낸다.
엔진(`lib/game/engine3d.ts`)은 테마별 지형 GLB와 `bl_*` 프롭을 로드한다. **GLB가 없으면 절차적 폴백**이 뜨므로 리포에 GLB가 있어야 고퀄로 보인다.

## 전제
- Blender 5.2+ (headless). 예: `C:\Program Files\Blender Foundation\Blender 5.2\blender.exe`
- 최적화: Node + `@gltf-transform/{core,functions,extensions}` (양자화).

## 1) 지형 (`gen_maps.py`)
```
blender --background --python gen_maps.py -- \
  --res 220 --out "<repo>/public/models/env/terrain" [--themes 0 3 5] [--preview --shots <dir>]
```
- `engine3d.ts`의 `terrainHeight()` 공식을 그대로 포팅 → **게임플레이 지면 높이와 일치**(캐릭터/적/프롭 안 뜸). 거시 형태는 동일, 미세 노이즈·버텍스컬러·바위 노두만 추가.
- 축: Blender에서 높이를 **Y축**에 저작 → `export_yup=False`로 three 좌표 그대로 내보냄.
- 코너 급락은 -32로 클램프(벽에 가려짐, bbox 비대 방지).
- 테마별 파일명: `grassland/desert/snow/lava/swamp/crystal/ancient/wasteland.glb` (engine `TERRAIN_FILES` 순서).

## 2) 프롭 (`gen_props.py`)
```
blender --background --python gen_props.py -- --out "<repo>/public/models/env" [--only bl_tree1 bl_cactus1]
```
- 나무/침엽수/야자/고사목/덤불/바위/풀/꽃/버섯/선인장/수정/얼음/용암석/그루터기. 전부 버텍스컬러, 툰/외곽선 친화.
- Blender 네이티브 Z-up 저작 + `export_yup=True` → three Y-up. `loadEnvModel()`이 유닛 높이로 정규화 후 `envScale()`로 크기.
- 엔진 연결: `themeAssets()`(테마별 big/deco 목록) + `envScale()`(이름→크기).
- 발광(수정/얼음/용암석): 버텍스컬러를 1.0 초과로 밝게 → 블룸(threshold 0.78)이 잡음.

## 3) 최적화 (`optimize.mjs`)
```
node optimize.mjs "<repo>/public/models/env/terrain" [lava.glb crystal.glb]
```
- KHR_mesh_quantization(three가 기본 지원). 위치14/노멀10/색8bit.
- **주의**: 색 양자화는 [0,1]로 클램프 → 블룸용 초과밝기가 깎임. `lava.glb`/`crystal.glb`는 `KEEP_COLOR`로 **색 양자화 제외**(위치·노멀만).

## 미리보기 (인게임)
- dev 라우트 `app/mapdev/page.tsx` → `/mapdev?t=<테마인덱스>` (인증/HUD 없이 풀 파이프라인, dev 전용).
- 헤드리스 Chrome/puppeteer-core로 스크린샷해 룩 검증.
