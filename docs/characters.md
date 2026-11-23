# Characters — 캐릭터 시스템 / 3D 모델 / 애니메이션

## 데이터 (`content3d.ts`)
`CHARACTERS: CharacterData[]` — 각 항목: `id, name, icon, desc, grade, color, startWeapon, stats{maxHp,moveSpeed,damageMult,fireRateMult}, abilityName, ability`.
등급: common/epic/legendary/mythic. `buildEngineOptions(char, level)` → 엔진 옵션(+`charId: char.id`).

## 능력(ability) — `engine3d.ts` `updateAbilities()` switch
각 캐릭터 `ability` 문자열로 분기. 예: knight(수호강타), archer(연속사격/도탄), **skiskel→군인(수류탄 투척)**, void(블랙홀), rift(시공균열+차원붕괴), onepunch(진화+멸망의주먹).
→ 능력 상세는 [game-systems.md](game-systems.md).

## 실제 3D 모델 파이프라인 (`modelLoader.ts`)
- `loadCharacterModel(charId)`: `/models/<id>/model.glb`(없으면 .fbx) 로드 → 유닛키 정규화(키 2.3) → **애니메이션 상태머신** 반환. 파일 없으면 `null`(도형 폴백).
- 슬롯: `model`(필수) + `idle/run/attack/jump/death`(선택, .glb 우선 .fbx 폴백).
- `attack.glb` 없으면 **model.glb 내장 애니**를 공격으로 사용(무기 일치).
- **idle 없으면** attack/run 클립을 복제해 **0프레임 정지**(무기 자세 유지 대기포즈).
- **루트모션**: `Hips.position` 수평만 바인드 값으로 고정(높이 유지, 클립별 자동 접지) → 아래 상태머신 항목 참고.
- **군인 소총**: `charId==="skiskel"`이면 `attachRifle()`로 오른손 본(`mixamorig:RightHand`, 이름 정규화 매칭)에 절차적 소총 부착. 위치 상수 `RIFLE_SCALE/RIFLE_POS/RIFLE_ROT` **보정 완료**(양손으로 가슴 앞에 든 자세). dev에서 `window.__rifle`(suggest/aimForward/set)로 재조정 가능(프로덕션 제외).

### 애니메이션 상태머신 (modelLoader 내부) — 2026-11-23 개편
- **상체/하체 2레이어**: 상체 = Spine 본과 자손, 하체 = 엉덩이·다리. 하체 `스킬 > 점프 > 이동 > 공격 > 대기`, 상체 `스킬 > 공격 > (하체와 동일)`. 달리며 공격하면 다리는 달리기, 상체만 공격. 같은 클립으로 돌아올 땐 다른 레이어와 위상 동기화.
- **가중치 직접 관리**(three `fadeIn/fadeOut` 미사용): 현재 가중치에서 목표치로 일정 속도 이동 + 레이어별 합=1 정규화. (fadeOut 은 현재 가중치를 무시하고 1에서 시작 → 전환이 겹치면 튐 / 합<1 이면 바인드 T포즈가 섞여 튐)
- 전환 시간: 점프 0.12 · 스킬 0.18 · 공격 진입 0.2 · 착지 0.24 · 공격/스킬 끝 0.3 · 그 외 0.25s.
- **공격 모드**(`CLIP_TUNE.attackMode`): `loop`(이음매 맞는 구간 반복) / `hold`(뻗고 자세 유지 — 빔·시전) / `retrigger`(기본: 동작 70% 이후 다음 공격 때 복제 액션으로 크로스페이드 재시작 → 루프 이음매 튐 없음).
- **클립 구간**(`CLIP_TUNE`): Tripo 5초 클립의 앞뒤 대기 구간 제거. `resampleClip()`이 모든 트랙을 보간해 30fps로 다시 구움(subclip 은 구간 안에 키 없는 트랙을 버려 튐). Tripo run 0.40~1.033s(정확히 1사이클), jump 0.88~1.62s(도약~착지).
- **루트모션**: 엉덩이 수평(x/z)은 바인드 값 고정, 높이(y)는 유지(점프만 고정). `groundClips()`가 클립별로 최저 발바닥을 y=0에 맞춤.
- **달리기 배속** = 실제 이동속도 / `runRef`(0.6~1.9배). 엔진이 `setLocomotion(moving, moveSpeedNow)`로 전달. Tripo runRef 6, Mixamo 5.
엔진 연결: `animateCharacter()`에서 `update/setLocomotion/setAirborne`, 공격은 `fire()`/`updateMelee()`에서 `triggerAttack()`. 보이는 회전(`charRoot.rotation.y`)은 판정용 `playerAngle`을 매 프레임 lerp로 추종(정지 사격 스냅 제거).

### 애니 검증 — `/animdev` (dev 전용)
`/animdev?c=<id>&seq=idle:1,run:1.5,runatk:2,atk:1.5,jump:0.8,idle:1,skill:1.6&n=16` — 실제 `loadCharacterModel`로 60fps 시뮬레이션, 프레임당 본 회전 최대치(튐)·메시 발바닥 높이·디딤발 속도를 콘솔(`[animdev]`)에 보고 + 필름스트립. `raw=<클립명 정규식>&t0&t1` 은 원본 클립(잘라내기 전) 스트립(구간 선정용). `trace=a-b` 는 구간 프레임별 레이어 상태 출력. 엔진 내 확인은 `/mondev?c=<id>`.
기준(2026-11-23): 10종 모두 표준·빠른 상태전환 스트레스 시나리오에서 프레임당 최대 회전 ≈0.4~0.48rad(=정상 달리기 팔 스윙 수준), 접지 오차 ±0.02(망토·활 제외).

## 도형 폴백 (`charModel.ts`)
`buildCharacterModel(ability, color)` — primitive 조합. `charLook` 테이블(머리/의상/무기/망토/장갑/부츠). GLB 로드되면 숨겨짐(`proceduralGroup.visible=false`).

## 현재 캐릭터별 3D 모델 상태
| id | 이름 | 3D모델 | 비고 |
|---|---|---|---|
| knight | 수습 기사 | ✅ 대검 기사 | idle/run/attack(대검) |
| skiskel | **군인**(해골→군인 교체) | ✅ 소총병 | Rifle Idle/Crouched Walk/Firing. 총 위치 보정 완료 |
| herb | 약초꾼 | ✅ | Idle/Walking/Punching |
| archer | 견습 궁수 | ✅ | Unarmed Idle/Catwalk/Draw Arrow |
| 나머지(frost/pyro/mechanic/chrono/onepunch/bloodmage/rift) | — | ❌ 도형 | 모델 미추가 → 추후 |

## 캐릭터 추가 방법 (요약 — 상세 [asset-pipeline.md](asset-pipeline.md))
1. Mixamo에서 캐릭터 + idle/run/attack(+jump) 받기(걷기류 In Place).
2. FBX→GLB 변환 + (With Skin이면) 애니는 메시 제거 스트립, 무거운 모델은 텍스처 1024 webp.
3. `public/models/<id>/`에 `model/idle/run/attack/jump.glb`로 배치.
4. 끝 — 코드 수정 없이 자동 적용(폴백 포함).

## 진행 로그
- 캐릭터 선택 10종으로 축소: 유지=knight/skiskel/archer/frost/pyro/mechanic/chrono/onepunch/bloodmage/rift. 삭제=herb/spirit/miner/assassin/paladin/plague/brawler/void (content3d.ts `CHARACTERS`에서만 제거). engine3d.ts의 해당 ability switch 코드는 참조 안 돼 무해하게 남김, 보스 spirit("정령의 신")은 적이라 유지.
- charModel.ts 도형 전면 개선(캡슐/디테일) 완료.
- 실제 모델: knight·skiskel(군인)·herb·archer 적용.
- 루트모션 제거·정지 Idle·공격 우선순위 적용(이동 중 공격 보임, 안 튐).
- **2026-11-23 애니메이션 부드럽게 개편(10종)**: 수정 전 측정 — Tripo 달리기 루프 이음매 0.87rad/프레임 튐, 궁수 공격 루프 2.82rad(팔 순간이동), Tripo 공격 5초 중 대부분 정지, 기존 방식은 달리기 중 발이 0.12~0.22 떠 있음, 이동속도 8 대비 발놀림 5.2(미끄러짐). → 위 "상태머신" 항목대로 개편 후 전부 해소.
- 소총 부착 + 위치 보정 완료(RIFLE_SCALE=1.15, POS=[0,0.07,-0.084], ROT=[-1.20,0.078,0.053]). 헤드리스 Chrome 스크린샷으로 검증, dev 튜너 `__rifle`/프리뷰 `__preview`(cam/yaw) 추가.
