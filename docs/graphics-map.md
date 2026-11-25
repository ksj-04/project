# Graphics & Map — 렌더 파이프라인 / 맵 그래픽

방향: **고퀄 스타일라이즈드** (툰 외곽선·셀셰이딩 유지 + 하늘/텍스처/3D프롭/블룸으로 극대화). 사실적 전환은 선택 안 함.

## 렌더 파이프라인 (`engine3d.ts`)
- `WebGLRenderer` + `OutlineEffect`(검은 툰 외곽선) + 툰 램프(`gradMap`).
- **포스트프로세싱**: `EffectComposer` → `OutlineRenderPass`(커스텀, 외곽선 씬 렌더) → `UnrealBloomPass`(strength 0.72, radius 0.6, threshold 0.78) → `OutputPass`. HDR(HalfFloat)+MSAA 4x.
- `setupPostFx()`에서 구성. 렌더는 `loop()`의 `this.composer.render()`.
- 그림자: PCFShadowMap, sun shadow 2048, bias 조정.
- `toonify()`: MeshStandardMaterial→MeshToonMaterial 변환(map·vertexColors·flatShading·emissive 보존). 외곽선은 material.userData.outlineParameters로 on/off(`noOutline`).

## 전투 이펙트
- 검기 궤적 `spawnSlash()` (근접 공격 시, 가산 발광 → 블룸).
- 회전 보호막 돔 `shieldDome` (shield>0일 때).
- 궁수 화살: `fire()`에서 `ability==="archer"` + bolt/spread면 화살 메시(`arrowGeo`), 진행방향 정렬.

## 맵 환경 (`buildEnvironment()`)
테마 8종 `THEMES[]`(초원/사막/설원/용암/늪/수정/고목/황야). 각 theme: sky,fog,ground,accent,prop,propColor,tAmp/tFreq,feats(언덕),water.

### 1단계 — 분위기/조명 (완료)
- `buildSky()`: **그라데이션 하늘돔**(ShaderMaterial, 천정 sky→지평선 fog) + **빛나는 태양**(MeshBasic, fog:false → 블룸) + 헤일로. envGroup에 담김.
- 테마별 조명: `hemi`(하늘/땅 색), `sun`(색·강도, 용암=붉게 설원=푸르게).
- 지형 **버텍스 음영**: 낮은곳 어둡게/높은곳 강조색 (color attribute, vertexColors).

### 2단계 — 바닥 텍스처 (완료)
- `makeGroundTexture()`: 캔버스 절차 생성(다운로드X). 테마별 — 모래물결/눈반짝임/용암균열/잔디결. `terrainMat.map`, 타일링 repeat ARENA/3.

### 3단계 — 프롭 (Blender 생성으로 교체, 완료)
- `public/models/env/bl_*.glb` = **Blender 생성 스타일라이즈드 프롭**(나무/침엽수/야자/고사목/덤불/바위/풀/꽃/버섯/선인장/수정/얼음/용암석/그루터기). 생성기 `tools/mapgen/gen_props.py`.
- `themeAssets()`: 테마별 big(나무/큰것)·deco(풀/꽃/돌) `bl_*` 이름 목록. `envScale(name)`로 종류별 크기(이름 키워드 기반).
- `spawnProps(useGLB)`: `propGroup`에 배치. 도형(폴백) 즉시 → `ensureEnvModels()`가 로드 후 GLB로 교체(`toonify` 적용, **데모/메뉴/프리뷰에서도 로드**). `envCache`에 템플릿 캐시, `tpl.clone(true)`로 복제.
- `loadEnvModel(name)` (`modelLoader.ts`): env GLB 유닛 높이 정규화 템플릿. (CC0 62종도 `public/models/env/`에 아직 남아있으나 미사용)

### 4단계 — Blender 고퀄 지형 (완료)
- 8테마 지형을 **Blender 헤드리스로 구워** `public/models/env/terrain/<theme>.glb`. 생성기 `tools/mapgen/gen_maps.py`.
- **핵심 제약**: `terrainHeight()`가 게임플레이 지면 기준 → Blender 메시는 같은 공식으로 거시형태를 굽고 **미세노이즈·버텍스컬러(경사/고도/야생화)·바위 노두**만 추가. 캐릭터/적/프롭 안 뜸.
- 엔진: `buildEnvironment()`가 절차적 평면을 즉시 띄우고 `ensureTerrainModel()`(테마별 GLB 비동기 로드)이 교체. **GLB 없으면 절차적 폴백 유지**. 지형 메시는 `noOutline`, 바위는 외곽선 유지.
- 용량: KHR_mesh_quantization로 ~1.7MB/테마(용암·수정은 블룸 보존 위해 색 비양자화 ~2.1MB). `tools/mapgen/optimize.mjs`.
- 발광(용암 균열·수정): 버텍스컬러 1.0 초과 → 블룸.
- 미리보기: dev 라우트 `/mapdev?t=<n>`(dev 전용) — 인증/HUD 없이 풀 파이프라인.
- 도형 폴백 빌더 유지: `buildProp()` / `buildGroundDeco()`.

## 성능 메모
프롭 ~390개 clone → 저사양에서 무거울 수 있음. 렉 시 **InstancedMesh**로 전환 또는 밀도↓ (TODO 후보).

## 조정 포인트(수치)
- 블룸: `setupPostFx` UnrealBloomPass 인자.
- 하늘/태양: `buildSky()` (expo, 태양 크기/색/위치).
- 프롭 밀도/크기: `spawnProps()` 카운트, `envScale()`.

## 진행 로그
- 포스트 Bloom + 검기 + 실드 + 화살 적용.
- 맵 1·2·3단계(하늘·바닥·프롭) 전부 적용.
- **맵 4단계: 8테마 전부 Blender 고퀄 지형+프롭으로 교체·인게임 검증·양자화 완료** (파이프라인 `tools/mapgen/`). CC0 프롭 → `bl_*` Blender 프롭 교체.
- **맵 5단계(극한): 나무 crown 다블롭 풍성화+색변화, 침엽수 레이어↑, 큰 풀숲(`bl_grass_big`)·꽃밭(`bl_flowerpatch`) 조합프롭 추가, 밀도↑(big 172/deco 300), 지형 미세색노이즈로 툰 밴딩 완화.**
- **맵 6단계(초밀도 지면 커버): `ensureGroundCover()`가 테마별 지면 커버를 InstancedMesh로(각 draw call 1개). 초원/늪/고목=잔디(`bl_grassblade`), 사막/설원/황야=마른풀+자갈(`bl_pebble`), 용암=빛나는 잉걸(`bl_ember`), 수정=빛나는 결정(`bl_shard`). 발광 커버는 MeshBasic(블룸). `loadInstanceTemplate()`(modelLoader)로 원좌표 지오메트리. 밀도/크기/색은 `groundCoverCfg()`로 조절.**
- **맵 7단계(리얼 셰이더): 환경(지형/프롭/벽)을 `envStandardize()`로 툰→MeshStandard(PBR)+외곽선 제거(실사 느낌, 툰 밴딩 소멸). 캐릭터/적은 toonify 유지(카툰). 발광은 밝은 버텍스컬러+블룸으로 유지. 되돌리려면 env 경로 `envStandardize`→`toonify`.**
- **맵 9단계(PBR 텍스처 현실감): 나무/바위/고사목에 CC0 실사 텍스처(Poly Haven bark/leaf/rock)+**노멀맵** 적용. gen_props: 파트별 재질(`bark`/`leaf`/`rock`/`flat`) + UV smart_project + 512 텍스처 임베드. `--tex <dir>`로 켬. leaf는 색텍스처 없이 노멀만(초록 버텍스색 유지). 런타임 COLOR_0×텍스처 곱(테마 틴트 유지). webp 압축(`prop_optimize.mjs`): 25.7→4.6MB. 바위·껍질 표면 요철로 '플라스틱'→실사. 텍스처 원본 `tools/mapgen/tex/`.**
- **맵 10단계(스테이지 2~8 월드 재구성): `lib/game/stageWorld.ts`(지형·색·물 판정) + `lib/game/stageLandmarks.ts`(랜드마크). 스테이지 선택 카드 아트(`public/stages/*.png`)를 레퍼런스로 테마마다 완전히 다른 거시 지형 — 사막 초승달 사구 / 설원 빙판 호수·빙하 능선 / 용암 강·호수 트렌치+화산 / 늪 독 웅덩이 / 수정 동굴 벽 / 고목 뿌리 능선 / 황야 2단 메사·협곡. `StageField`가 1m 격자로 구워 `terrainHeight()`가 쌍선형 샘플(시각=물리). 맵 끝 성벽 제거 → 테마별 자연 경계로 솟음. 경사 등반 제한을 전 스테이지로 확대(가파른 곳은 '솟은' 지형만 → 갇히는 구덩이 없음). 랜드마크: 계단 피라미드·거수 해골·거대 선인장·모래폭풍 벽 / 얼어붙은 성채·얼음 기둥·빙판 / 화산(분화구·용암류·연기·불티)·용암 폭포·불탄 성채·흑요석 / 독버섯 군락·이끼 고목·촉수·룬 선돌 / 거대 수정 군락·쇠창살 관문·석순·빛기둥 / 세계수·묘지·쓰러진 거목 / 첨탑 성·바위 거인·후두. 용암 균열·수정 광맥은 `applyGroundGlow`(픽셀 셰이더 보로노이). 지면 안개는 지형을 따라 뜬 곡면층(`mist`). 기존 상자 시그니처(`buildThemeSignature`) 삭제, 1스테이지 GLB(분수대·마차·캠핑장·유적) 재사용 중단, 잡프롭 밀도↓(big 80/deco 200). 부지 좌표는 `SITES`(스캐터 회피·평탄화 공유). QA: `/mapdev?t=<n>`.**
- **맵 10-1(버그·최적화): 커스텀 ShaderMaterial(VERT)이 `instanceMatrix`를 무시해 인스턴스 결정(빙정·흑요석·떠다니는 수정)이 원점(시작 지점)에 겹쳐 떠 있던 버그 수정 — 커스텀 셰이더를 InstancedMesh에 쓸 땐 `#ifdef USE_INSTANCING` 필수. 최적화: 점광원 4개 제거(발광+블룸으로 대체), 지면 안개 1겹·노이즈 옥타브↓(fb 4/fb3), 수면 평면 renderOrder=1(지형 뒤에 그려 조기 깊이 테스트), 지형 균열 보로노이는 발광 구역만 계산, 2~8스테이지 고해상도 GLB(≈4만 삼각형/개) 산포 대폭 축소·바닥 커버 ≈40~65% 축소. 프레임 삼각형(그림자 포함) 예: 용암 173만→66만, 수정 160만→70만, 설원 117만→77만.**
- **충돌 10-2(관통 방지·점프 올라서기): 바위·그루터기·바위류 프롭 충돌체를 높이 어림(×0.58 등) 대신 템플릿 실측 footprint(`propFootprint`, 초원 스캐터는 geo.boundingBox, 히어로 GLB는 배치 후 Box3)로 — 반경=원점 기준 최대 수평 범위×0.86, top=실제 윗면. 대형 맵 폭포 바위(6.6배)도 실측. 2~8스테이지 랜드마크 소품(빙정·흑요석·수정·석순·버섯·묘비·석판·잔해·제단) 전부 충돌체 추가. `resolveCollision`: climb 여부와 무관하게 발이 윗면-0.35 이상이면 올라섬(점프 ≈1.9m, 2단 ≈3.6m). 높이 연속성(`prevGroundH`): 공중에서 지형물 위로 넘어가면 그 높이에 착지, 0.8m 이상 턱에서 걸어 나가면 낙하. 검증: update(1/60) 직접 구동 — 걸어서 밀면 반경에서 정지, 4m는 점프해도 차단, 1.2m는 점프로 올라서고 가장자리에서 낙하.**
- **맵 11단계(스테이지 1 재구성 — 고대 수호자의 숲): 카드 아트(`public/stages/plain.png`) 기준. 스테이지 1도 `StageField`(테마 0) + `stageLandmarks.meadow()` 파이프라인으로 이동(오래 생존하기 대형 맵만 기존 Height Map 초원 유지 — `legacyGrass = theme0 && realm`). 지형: 완만한 초지 + 숲 언덕 + 이끼 노두 + 참배로(`meadowPathD`) + 얕은 연못(`POND_Y`). 랜드마크(`SITES[0]`): 참배로 양옆 거대 기사 석상 2기(그레이트 헬름·판금 견갑·석재 망토·대검 폼멜에 두 손) · 북쪽 성소(판석 광장·무너진 열주·성벽 잔해·룬 비석+꽂힌 성검·회전 룬 고리) · 룬 환상열석(삼석탑·쓰러진 선돌·제단·녹색 빛기둥) · 가시덩굴 룬 관문(쐐기돌 아치·쇠 가시·룬 기둥) · 쓰러진 거상 · 숲속 연못(수면 셰이더·수련잎·갈대). 숲: 절차 거목(판근·가지 + 잎 카드 수관 InstancedMesh, `canopyCut`=카메라↔플레이어 시선의 잎을 디더로 뚫음, 그림자는 유지). 들꽃(라벤더 교차 카드)·고사리·이끼 바위·쓰러진 석판·통나무·빛줄기·지면 안개. 이끼는 `mossify`(월드 법선+3D 노이즈 셰이더). 맵 끝 성벽 제거(숲 언덕이 경계). 회색 로우폴리 돌·둥근 장난감 나무·원뿔 침엽수·빨간 버섯 GLB 제외.**
- **충돌 11-1(자동 충돌체 — 관통 버그 근본 해결): 감사 스크립트로 전 스테이지를 검사해 보니 손으로 둔 원형 충돌체가 석상·사막 갈비뼈·고사목 낮은 가지·쓰러진 거상 등 퍼진 모양을 못 덮어 몸이 통과하는 곳이 수백 칸. → `autoCollidePass()`: 환경의 단단한 메시(그림자 O · 불투명 · 셰이더/알파컷/풀·꽃 이름 제외) 표면을 샘플링해 몸 높이(지면+0.75~3.6m)에 걸리는 1m 칸마다 r=0.78 충돌체, 윗면=그 칸 최고 표면(점프 올라서기 유지, 아치 아래는 통과). 늦게 붙는 GLB는 1초마다 새 메시만 스캔, 프레임당 4~8ms로 나눠 처리(끊김 X). 충돌체는 6m 공간 해시(`colGrid`)로 주변만 검사, 이동은 0.35m 단위 서브스텝 + 밀어내기 3회 반복. 검증: 전 스테이지·대형 맵 방사 이동 24,000프레임 × 9맵 '충돌체 안' 0, 석상 받침대에서 정지·룬 관문 아래 통과·1.3m 바위 점프 올라서기.**
- **최적화 11-2: ① `tileEnvironment` — 맵 전체 병합 메시(지형·숲·유적)를 56m 칸 인덱스로 분할(정점 버퍼 공유)·대량 인스턴스(잎·들꽃·판석)도 칸별 분할 → 시야/그림자 절두체 컬링. ② 병합 지오메트리 인덱스 유지(`prep`, 정점 작업 ≈1/4~1/6). ③ 지면 커버 24m 칸 + 플레이어 주변 외엔 같은 잎을 35%만 그림(가짜 대역 없음). ④ 고폴리 히어로 GLB(바위·이끼 ≈4만 삼각형): 바위는 저폴리 그림자 대역(colorWrite off), 이끼는 그림자 생략, 풀·꽃 GLB 장식 그림자 생략. ⑤ 절차 나무 해상도↓(그루당 ≈2.3천 삼각형). ⑥ `warmEnvironment` — 맵 생성 직후·늦게 붙은 프롭마다 환경 셰이더 비동기 컴파일+오프스크린 1회 렌더(랜드마크 첫 등장 멈춤 제거: 첫 시야 렌더 새 프로그램 0개). ⑦ `adaptQuality` 단계 추가 — 해상도 최저에서도 느리면 MSAA 끄기 → 그림자 맵 1024. 결과(프레임당 삼각형, 그림자 포함): 스테이지1 1.1~1.7M → 0.39~0.65M · 고목 0.83~1.05M → 0.2~0.52M · 사막 0.57~0.88M → 0.32~0.41M.**
- **맵 8단계(디테일·입체감·확장·충돌): ① 나무/바위 고폴리·매끈 셰이딩(블록감↓) + Cycles **AO 베이크**(gen_props `--ao`)로 버텍스컬러에 틈새 음영 → 입체감. ② `ARENA 118→145`(맵 확장, gen_maps ARENA·res256 동기화·재생성). ③ 테마별 **안개**(near/far, 늪·용암 짙게). ④ **지형물 충돌**: `colliders[]`+`registerCollider()`(spawnProps에서 큰 프롭 등록)+`resolveCollision()`(이동 루프). 바위=올라서기(climb)+수평차단, 나무/선인장/수정=수평차단. 플레이어 전용(적 제외).**
