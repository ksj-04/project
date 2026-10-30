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
- **루트모션 제거**: 모든 클립에서 `Hips.position` 트랙 삭제 → 공격/이동 시 캐릭터 안 튐.
- **군인 소총**: `charId==="skiskel"`이면 `attachRifle()`로 오른손 본(`mixamorig:RightHand`, 이름 정규화 매칭)에 절차적 소총 부착. 위치 상수 `RIFLE_SCALE/RIFLE_POS/RIFLE_ROT` **보정 완료**(양손으로 가슴 앞에 든 자세). dev에서 `window.__rifle`(suggest/aimForward/set)로 재조정 가능(프로덕션 제외).

### 애니메이션 상태머신 (modelLoader 내부)
우선순위 매 프레임 `desired()`: **점프 > 공격(반복) > 걷기 > 대기**. 공격 우선이라 이동 중에도 공격 보임. `attackHold`(1초) 갱신으로 연속공격 끊김 없음. 크로스페이드 0.3s.
엔진 연결: `animateCharacter()`에서 `charAnim` 있으면 `update/setLocomotion/setAirborne`, 공격은 `fire()`/`updateMelee()`에서 `triggerAttack()`.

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
- 소총 부착 + 위치 보정 완료(RIFLE_SCALE=1.15, POS=[0,0.07,-0.084], ROT=[-1.20,0.078,0.053]). 헤드리스 Chrome 스크린샷으로 검증, dev 튜너 `__rifle`/프리뷰 `__preview`(cam/yaw) 추가.
