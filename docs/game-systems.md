# Game Systems — 능력 / 무기 / 특성 / 적 / 인증

## 능력 (`engine3d.ts` `updateAbilities()`)
`ability` 문자열로 switch. 주요:
- **skiskel(군인)**: 3.5초마다 근처 적에게 **수류탄**(playerBlast + 화염 patch). (구 얼음자취 교체)
- **void(종말의 현신)**: voidGauge 25 → 블랙홀.
- **rift(차원파쇄자)**: 패시브 **시공간 균열**(공격 궤적에 균열, 8개 쌓이면 `shatterRifts` 연쇄폭발+경직) / 액티브 **차원 붕괴**(30킬 게이지→`dimensionCollapse`: 흑백 화면균열 연출 + 전장 소멸). HUD 보라 게이지(`ult`).
- **onepunch(원펀맨)**: 아래 전용 시스템 참조.
- 기타: knight/herb/spirit/pyro/plague/frost/mechanic/chrono/paladin/bloodmage/assassin/brawler 각자 효과.
- 능력 보조: `damageEnemy()`(암살자 치명타, 격투가 저체력보정, 원펀맨 삭제, bloodmage 흡혈), `killEnemy()`(게이지 충전).

## 원펀맨 전용 (onepunch) — 특성 레벨/진화/궁극기
- **특성 레벨 추적** `opTraitLevels`: 공통 특성 최대 **10**, 희귀/에픽 최대 **6**(`traitCap`).
- 특성이 cap 도달 시 **전설 스킬**로 전환(`grantTraitLegend`, 지속효과 `updateOnepunchLegends`): 초속공/질풍신속/불멸의심장/자력코어/충격파군주/탄막지옥.
- **힘(=공격력)** + **점프** 각 10 도달 → **"그가 진화했습니다"**(`evolveOnepunch`), 두 특성 더 안 나옴, 궁극기 해금.
- 궁극기(진화 후 30킬): `startOnepunchUlt` — 화면 빨간 이글이글(`redScreenFx`) + **운석 강림**(`spawnMeteor/updateMeteors/meteorImpact`) + 전장 소멸 + **3초 거대화**. HUD 보라 게이지.
- 펀치: `ability==="onepunch"` 비보스 적 **공중으로 날려 삭제**(damageEnemy).
- 알림: 전설전환/진화 시 `cb.onNotice` → Game3D 상단 배너.

## 특성(레벨업 카드) (`rollChoices`/`applyUpgrade`)
`STAT_TRAITS`(damage/attack_speed/move_speed/max_hp/jump=common, pickup/knockback=rare, multishot=epic) + 무기 획득/강화 + double_jump. 원펀맨만 레벨캡·전설전환 적용(`onepunchTrait`).

## 무기 (`updateWeapons`/`weaponStats`/`fire`/`updateMelee`/`updateOrbit`)
bolt/spread/orbit/laser/flame/melee. 근접(melee)은 **항상 스윙**(계속 때리기), 가까운 적 있으면 그쪽 회전. 이동 중엔 적 쪽으로 홱 안 돎(`fire` `!movingNow` 가드).

## 적 (`spawnEnemy`/`cloneModel`/`updateEnemies`)
- 일반: `templates[kind].clone()` 도형 메시 + 절차 애니(parts 회전).
- **엘리트 고블린**(실제 3D): `goblinTpl`(`loadEnemyTemplate("goblin")`), `spawnGoblinElite`가 `SkeletonUtils.clone`+`AnimationMixer`로 스폰(최대 3, ~20~32초). `updateEnemies`에서 `e.model` 있으면 믹서 구동, 접촉 시 공격 애니.
- 보스/미니보스: `spawnBoss`/`spawnMiniBoss`. 보스는 `bossTpls[kind]` 있으면 실모델 — **클립 있으면 `makeAnimatedClone`(믹서, updateBossAI와 공존), 없으면 `cloneBossTemplate`(정적)**, 둘 다 없으면 절차적 `buildBoss`. Meshy 리깅 보스(cleopatra 지팡이/mummy 창/spirit/yeti/joker 지팡이) 전부 애니 구동. 상세 [[asset-pipeline.md]].
- **보스 스킬(10초 쿨다운)** `BOSS_SKILLS`/`bossSkillEffect`: `updateBossAI`의 새 `state="skill"`. 쿨 차면 시전 모션(사용자가 넣은 Meshy 애니 클립 — `EnemyTemplate.anims`에서 정규식 선택: spirit=Skill_02, cleopatra=Weapon_Combo, mummy=Thrust_Slash, yeti=_360_Power_Spin)을 `model.skill`로 1회 재생 + hit 타이밍에 `spawnShock`(점프로 회피) 효과. pattern=nova/radial/line(mummy는 플레이어 방향 3연), joker=Weapon_Combo(nova). 각성(phase2) 시 쿨 7초.

## 인증 / 관리자 (`auth3d.ts` + `save3d.ts` + `page.tsx`)
- **클라 인증**(localStorage): 회원가입/로그인/세션. `currentUser/login/register/logout`.
- **관리자 `1234/1234`**: `isAdminCreds`. 로그인 시 `setActiveUser(username, isAdmin)`.
- `save3d.ts`: 사용자별 저장키. 관리자면 `applyAdmin`(전 캐릭터 해금+레벨MAX+골드999M+전스테이지+뽑기권). page.tsx가 인증 게이트.
- (서버 DB 인증 `lib/auth.ts`는 UI 미연결 레거시.)

## 진행 로그
- rift 신규, duality 삭제. 원펀맨 진화/궁극/전설특성(6/10랩). 클라 인증+관리자. 군인 능력 수류탄.
