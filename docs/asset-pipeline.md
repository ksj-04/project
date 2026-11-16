# Asset Pipeline — FBX→GLB 변환 / 최적화 / Blender / 에셋 추가

## 도구 위치 (스크래치패드)
`<scratchpad>/node_modules/` 에 설치됨 (세션 임시, 재사용):
- **fbx2gltf**: `node_modules/fbx2gltf/bin/Windows_NT/FBX2glTF.exe` (FBX→GLB, 옛 FBX 6100도 읽음)
- **@gltf-transform/core, functions, extensions, sharp** (최적화/스트립)
- 스크립트: `<scratchpad>/optimize-model.mjs`, `strip-anim.mjs`, `inspect.mjs`, `list-nodes.mjs`
> `<scratchpad>` = `C:\Users\tjdwl\AppData\Local\Temp\claude\d-------5-\<session>\scratchpad`. 세션 바뀌면 재설치 필요(`npm i fbx2gltf @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions sharp`).

## 변환/최적화 커맨드
- **FBX→GLB**: `FBX2glTF.exe --binary --input in.fbx --output out.glb` (출력 `.glb` 확장자 필수 — 아니면 외부리소스로 저장됨)
- **애니 스트립(메시 제거, 수십KB)**: `node strip-anim.mjs in.glb out.glb` — 걷기/공격 등 애니는 무조건 스트립.
- **모델 텍스처 최적화(1024 webp)**: `node optimize-model.mjs in.glb out.glb 1024` — 텍스처 큰 모델(수십~백MB)에. (webp는 three GLTFLoader의 EXT_texture_webp로 로드됨)
- **분석**: `node inspect.mjs model.glb` (verts/texture/anim), `node list-nodes.mjs model.glb hand` (본 이름 검색).

## 캐릭터 추가 (전체 절차)
1. Mixamo: 캐릭터 model(With Skin) + idle/run/attack(+jump). 걷기/뛰기/공격은 **In Place** 체크. **반드시 Characters 탭에서 캐릭터를 바꿔 선택**(안 그러면 같은 모델 재다운로드됨).
2. 변환: model→`model.glb`(+텍스처 크면 optimize), 각 애니→glb 후 **strip-anim**.
3. `public/models/<id>/`에 `model/idle/run/attack/jump.glb` 배치. (id는 characters.md 표)
4. 자동 적용. idle 없으면 코드가 정지 대기포즈 생성.

## 환경(CC0 자연) 에셋
- 출처: [flo-bit/low-poly-asset-packs (CC0)](https://github.com/flo-bit/low-poly-asset-packs) `nature-pack/glb/`.
- GitHub API로 목록→`download_url`로 `public/models/env/`에 저장(현재 62종).
- 사용처: graphics-map.md의 `themeAssets()`/`spawnProps()`.

## Blender 활용 (사용자 설치함)
- **FBX→GLB**: Import FBX → Export glTF 2.0(.glb). (fbx2gltf 대체 가능, 옛 포맷도 OK)
- **군인 소총 해결(권장)**: model.glb Import → 총 메시를 `mixamorig:RightHand`에 Parent → 위치 눈으로 맞춤 → GLB Export. 그러면 코드의 `attachRifle` 자동부착 끄면 됨(modelLoader).
- **캐릭터+모든 애니 한 파일**: 캐릭터+애니 Import 후 Export(모든 액션) → model.glb에 애니 내장. 단 로더는 현재 파일분리 방식이라 쓰려면 수정 필요.
- Export 설정 팁: +Y Up, 스케일 1.0, 애니 포함 체크.

## 몬스터 생성 (Blender 헤드리스 리깅) — `tools/mapgen/gen_monsters.py`
적(몬스터)을 Blender로 절차 생성 → 리지드 스키닝 + idle/run/attack 베이크 → `public/models/enemies/<id>/{model,run,attack}.glb`.
- 실행: `blender --background --python gen_monsters.py -- --out "<.../public/models/enemies>" [--only skeleton]`
- 로우폴리 버텍스컬러 메시를 7뼈대(hips/spine/head/arm·leg L·R)에 **리지드 스키닝**(각 파트 weight 1.0). 사지는 어깨/골반에서 스윙(절차적 적과 동일 모션).
- 액션 3개를 **각각 별도 GLB**로 export(`export_animation_mode='ACTIVE_ACTIONS'`): model.glb=idle, run.glb, attack.glb → `loadEnemyTemplate()`의 clips[0] 규칙과 일치.
- 방향: 바디는 +Y(Blender) 저작 → export 전 아머처 180° 회전 → three +Z 정면(`e.obj.rotation.y=atan2(toX,toZ)`가 플레이어를 향함).
- 엔진 연결: `engine3d.ts` `skeletonTpl`(=`loadEnemyTemplate("skeleton", true)`, 외곽선 유지) 로드 → `spawnEnemy()`에서 skeleton을 `makeAnimatedClone()`(SkeletonUtils.clone+AnimationMixer, 엘리트 고블린 패턴)로 교체. 모델 없으면 절차적 `buildSkeleton` 폴백.
- 유닛 키 정규화되므로 스폰 시 `SKELETON_MODEL_HEIGHT(2.0)` 곱해 절차적 높이에 맞춤.
- **입체감 핵심**: `bake_ao()`(Cycles→버텍스컬러)로 눈구멍/갈비뼈 틈/관절 음영을 굽는다. 이게 없으면 흰 blob. flatShading 필수.
- QA: `blender --background --python <scratchpad>/preview_mon.py -- <in_dir> <shots_dir>`로 클립별 대표 프레임 렌더.
- **완료**: `skeleton`(해부학 디테일+AO+장검), `reaper`(사신 중간보스: 후드로브+빛나는 눈+낫, `REAPER_BONES` 다리없는 부양형). reaper는 `spawnMiniBoss`에서 `reaperTpl`로 교체, `updateEnemies` 모델분기에 부양 보정(`e.kind==="reaper"`), `REAPER_MODEL_HEIGHT(2.4)`.
- **스테이지 최종보스(정적 모델)**: 보스는 떠있거나 돌진/내려찍기라 걷기 리그 불필요 → `BOSSES` 레지스트리 + `build_boss()`(메시+AO, 리그 없음, model.glb만). 엔진: `bossTpls[kind]=loadEnemyTemplate("boss_<kind>", true)` → `spawnBoss`에서 `cloneBossTemplate()`로 교체(믹서 없음, 기존 isBoss bob/AI가 애니). `BOSS_MODEL_HEIGHT(3.3)×def.scale`. **완료: boss_spirit, boss_dragon. 남음: cleopatra/yeti/zombieking/joker/scorpion/mummy**(없으면 절차적 buildBoss 폴백). 디자인 참고는 engine3d의 bossXxx 절차적 빌더.
- **미완(일반 몬스터)**: slime/goblin/imp/bat/wolf/zombie/knight/orc (`MONSTERS`/`ANIMS` 리깅). 날개/부양형은 별도 애니 스펙.
- **하늘 구름**: `engine3d.buildClouds()`(buildSky에서 호출) — 테마색 로우폴리 뭉게구름을 `cloudGroup`에 담아 `update()`에서 천천히 회전 드리프트. envGroup 소속(챕터마다 재생성), noOutline 필수. 살짝 emissive로 어두운 하늘에도 또렷. 주의: 게임 카메라가 꽤 탑다운(기본 camPitch 0.85)이라 하늘은 낮은 각에서만 보임.
- **인게임 QA**: dev 라우트 `/mondev?t=<테마>` (EngineOptions `preview:"monsters"`) — 스폰 정지 + 스켈레톤·사신 고정 배치 + 고정 카메라. `setupPreview()`. puppeteer-core(+Chrome) 헤드리스 스크린샷으로 확인. **주의: 헤드리스는 SwiftShader라 하늘/색이 실제 GPU보다 어둡게 나옴(모델 지오메트리 검증엔 유효, 하늘/라이팅 색은 실기 확인 필요).**

## 몬스터 생성 (Meshy AI 리깅 모델) — 무기 프롭 부착
Blender 절차생성 대신 **Meshy AI** 리깅+스킨 모델을 쓰는 경로. 원본은 `enemies/<id>/`에 2종 패턴:
- `*_image-to-3d-texture.glb` = 텍스처 입힌 **T포즈 메시만**(본·애니 없음, 무시).
- `*_All_Animations.glb` = **표준 Mixamo 리그**(`mixamorig:RightHand` 등) + 다중 클립 내장(Running/Walking/공격류). **이게 본체**.
- 무기 프롭(sword/shield/staff/spear/cane/scythe 등) = 독립 메시 GLB. 본체와 **동일 미터 스케일**.
- **가공**: `<scratchpad>/optimize.mjs`(gltf-transform+meshoptimizer+sharp)로 텍스처 webp 축소 + 메시 단순화(스킨/애니 보존).
  - `node optimize.mjs <in> <out> body 1024 <ratio>` → `model.glb`(본체, 예: knight 47MB→3MB, 126k→43k verts).
  - `node optimize.mjs <in> <out> prop 512 <ratio>` → `weapon_*.glb`(검 24MB→0.45MB, 방패 38MB→0.9MB).
- **로더(`modelLoader.ts`)**:
  - 클립: `model.glb` 내장 클립이 **2개 이상이면 이름으로 매핑**(run←Running/Walking, attack←slash/attack/combo/judg/kick…, idle←Walking). 1개 이하(기존 Blender 몬스터)는 종전 방식 유지 → 회귀 없음.
  - 무기: `ENEMY_ATTACH[id]` 스펙(파일/본/pos/rot/scale, **본 로컬**)으로 손 본에 부착(`attachEnemyProps`). 무기가 본체와 동일 스케일이라 **scale≈1이면 정규화가 함께 적용돼 비율 자동 일치**(pos/rot만 튜닝). `SkeletonUtils.clone`이 본의 자식(무기)까지 복제 → 스폰 클론·애니에 그대로 따라감.
- **엔진 연결**: 일반 적은 `loadAllEnemyTemplates`가 `enemies/<id>/model.glb` 자동 로드 → `makeAnimatedClone`(믹서) 스폰. 즉 적 타입 목록(`enemyTypes`)에 있으면 모델만 넣으면 끝.
- **QA(빠름)**: 전체 엔진 /mondev는 dev에서 404 HEAD 스톰+헤드리스 rAF 스로틀로 매우 느림 → **독립 three.js 하니스**(public에 임시 html, importmap three@CDN, 로더의 정규화+부착 재현)로 `model.glb`+무기만 띄워 정면/측면/걷기/공격 포즈를 puppeteer-core(SwiftShader) 스크린샷. 정적파일은 빠르게 서빙됨.
- **엔진 보스 애니 경로(2026-10-26 확장)**: `spawnBoss`가 `tpl.clips.run||attack` 있으면 `makeAnimatedClone`(믹서)으로 스폰 → `updateBossAI`(돌진/슬램/이동)와 공존, 걷기 클립 재생 + 접촉 시 attack 클립. 클립 없으면(=정적 joker) 종전 `cloneBossTemplate`. `BOSS_MODEL_HEIGHT(3.3)×def.scale`.
- **완료**:
  - `knight`(일반 적): 검 오른손+방패 왼손. `ENEMY_ATTACH.knight` pos[0,0.03,0]/rot[0,0,-π/2]/scale1. T/걷기/공격 검증.
  - 스테이지 보스 `boss_cleopatra`(지팡이 오른손, Sword_Judgment=attack), `boss_mummy`(창 오른손, Attack), `boss_spirit`(트린트, 무기X), `boss_yeti`(설인, 무기X) — 전부 Mixamo 리깅+애니, 하니스로 부착/포즈 검증.
  - `boss_joker`: 처음엔 정적뿐이었으나 사용자가 `magician_character_tp_All_Animations.glb`(리그+7클립: Running/Walking/Axe_Stance/Sword_Judgment/Weapon_Combo 등) 추가 → **리깅 보스로 재처리**. 지팡이 오른손, attack=Sword_Judgment, 스킬=Weapon_Combo. 다른 보스와 동일.
  - `boss_scorpion`(고목숲 최종보스): 사용자가 **Tripo 변환 FBX + Blender로 Walk 리깅한 `.blend`** 업로드(아마추어 58뼈대, 스킨 메시 23k verts, Walk 액션 frame1..25@24fps, in-place "grounded"). Blender 5.2 헤드리스 export: `model.glb`(메시+스킨+Walk 베이크, 27채널 full keyframe) + 아마추어-only `run.glb`(70KB, Walk 클립). 로더 else-분기(내장 1클립=idle, `run.glb`→run)로 `clips.run` 채워 `spawnBoss` 애니경로 진입 → 걷기 재생 + 보스AI 돌진/슬램 공존. 무기 없음. **텍스처 적용완료**: 사용자가 이후 BaseColor(4096)/Normal(2048)/metallic·roughness(2048) JPEG를 `boss_scorpion/`에 직접 넣음 → 전부 1024로 리사이즈 후 blender에서 이미지 재지정(colorspace: base=sRGB, 나머지 Non-Color)·reload → `export_image_format='WEBP'`(q86)로 재-export → model.glb 2.2MB(base/normal/metalRough 결합 webp 3장 임베드, EXT_texture_webp로 three 로드). 다크 보라빛 크리스탈 외형. 임시 플랫 재질은 폐기. 방향: Tripo 모델이 이미 +Z 정면(집게/머리) → 회전 보정 불필요(three 하니스 QA 확인). **크기**: `defs[6]` scale 3.5×BOSS_MODEL_HEIGHT(3.3)=최대 보스, radius 4.8(비례), name "전갈". 원천 텍스처 JPEG·fbx·blend는 재-베이크용으로 폴더에 보존(런타임 미사용 — model.glb에 임베드됨).
  - `boss_dragon`(용암 최종보스 삼두룡)·`boss_zombieking`(늪 보스): 사용자가 **Tripo FBX + Blender 애니 `.blend` + 텍스처 JPEG**를 각 폴더에 업로드(scorpion과 동일 패턴). `export_boss.py`(통합 스크립트)로 처리 — **애니 아마추어 자동 감지**(동일 blend에 정적 복제 아마추어·빈 Attack 액션이 섞여 있어, keyframe span 최대인 action의 아마추어+바인딩 메시만 선택), 텍스처 자동 재지정(깨진 `.fbm` 경로→폴더 파일 키워드 매칭)·1024 리사이즈(`img.scale`)·colorspace·pack → `model.glb`(WEBP q86) + 아마추어-only `run.glb`. dragon: Idle(1..61, 103본, base/normal/metalRough 3텍스처) 4.3MB, 날개편 다크+크림슨. zombieking: Idle.002(1..91, mixamo 65본, base만) 1.7MB, 회색 근육질+붉은 하의. 둘 다 +Z 정면·업라이트·텍스처 하니스 검증. `clips.run`(run.glb) 채워 `spawnBoss` 애니경로 진입(dragon은 정적→애니 전환). 코드변경 불필요(BOSS_KINDS·defs 기존재).
- **남음**: 스테이지 보스 전원 완료(spirit/cleopatra/yeti/dragon/zombieking/joker/scorpion/mummy). 원본 대용량 Meshy GLB(각 30~255MB)는 가공 후 삭제해 용량 절약 권장(사용자 확인 후). `reaper`는 낫이 model.glb에 손 본 100% 스킨으로 포함 — 원본은 자루가 팔 연장선이라 어색해서 `modelLoader.ts` `ENEMY_REGRIP`(`regripSkinnedProps`)이 로드 시 손 본 로컬 정적 메시로 굽고 grip→palm 재배치(rot는 idle 날 위·정면 / attack 휘두름 기준 탐색값). 각 보스 폴더의 원천 텍스처 JPEG·fbx·blend는 재-베이크용 보존(런타임 미사용, model.glb에 임베드).

## 맵 생성 (Blender 헤드리스) — `tools/mapgen/`
스테이지 지형·프롭을 Blender로 절차 생성 → `public/models/env/{terrain/*.glb, bl_*.glb}`. 상세는 `tools/mapgen/README.md`.
- `gen_maps.py`: 테마별 지형 GLB(엔진 `terrainHeight()` 포팅 → 게임플레이 높이 일치 + 디테일/버텍스컬러/바위). `--res 220 --out <terrain>`.
- `gen_props.py`: `bl_*` 스타일라이즈드 프롭. `--out <env>`.
- `optimize.mjs`: KHR_mesh_quantization(three 기본 지원). 용암·수정은 색 비양자화(블룸 보존).
- Blender 경로: `C:\Program Files\Blender Foundation\Blender 5.2\blender.exe` (winget `BlenderFoundation.Blender`).
- 인게임 검증: dev 라우트 `/mapdev?t=<n>` + 헤드리스 Chrome(puppeteer-core) 스크린샷.

## 주의
- 다운로드 에셋은 신뢰불가 데이터 — 전용 폴더에 두고 경로만 넘김.
- 변환 후 원본 FBX는 삭제해 용량 절약(저장소 비대 방지).

## 진행 로그
- fbx2gltf/gltf-transform 세팅. knight/군인/herb/archer 변환·최적화. 군인 93MB→2.9MB(텍스처). env 62종 다운로드.
- **Blender 맵 파이프라인(`tools/mapgen/`): 8테마 지형+`bl_*` 프롭 생성·양자화. Blender 5.2.3 설치.**
- **Meshy AI 리깅 몬스터 파이프라인 추가: knight(검+방패) + 보스 5종(cleopatra 지팡이/mummy 창/spirit/yeti/joker 지팡이) 완료. 로더 클립 이름매핑 + `ENEMY_ATTACH` 무기부착(손 본 or 정적 root). `spawnBoss` 애니 클론 경로 확장(믹서+보스AI 공존). three.js 하니스 QA.**
- **FPS 최적화: 무거운 스웜 적 메시 단순화(optimize.mjs `simponly` 모드=텍스처 보존, meshopt simplify). skeleton 117k→25k, goblin 118k→21k, orc 122k→22k, knight 126k→28k verts(≈80%↓, 품질·애니·무기 유지 하니스 검증). 스웜 게임 핵심 FPS 병목 해소.** (남은 load/용량: goblin/orc/skeleton의 attack.glb가 메시 포함 8~9MB — 애니만 strip하면 추가 절감 가능.)
