# Game Systems — 능력 / 무기 / 특성 / 적 / 인증

## 능력 (`engine3d.ts` `updateAbilities()`)
`ability` 문자열로 switch. 주요:
- **skiskel(군인)**: 3.5초마다 근처 적에게 **수류탄**(playerBlast + 화염 patch). (구 얼음자취 교체)
- **void(종말의 현신)**: voidGauge 25 → 블랙홀.
- **rift(차원파쇄자)**: 패시브 **시공간 균열**(공격 궤적에 균열, 8개 쌓이면 `shatterRifts` 연쇄폭발+경직) / 액티브 **차원 붕괴**(30킬 게이지→`dimensionCollapse`: 흑백 화면균열 연출 + 전장 소멸). HUD 보라 게이지(`ult`).
- **onepunch(일격의 지배자, 구 원펀맨)**: 아래 전용 시스템 참조.
- 기타: knight/herb/spirit/pyro/plague/frost/mechanic/chrono/paladin/bloodmage/assassin/brawler 각자 효과.
- 능력 보조: `damageEnemy()`(암살자 치명타, 격투가 저체력보정, 원펀맨 삭제, bloodmage 흡혈), `killEnemy()`(게이지 충전).

## 일격의 지배자 전용 (onepunch) — 특성 레벨/진화/궁극기
- **특성 레벨 추적** `opTraitLevels`: 공용 스탯 3종(damage/attack_speed/jump) 최대 **10**(`traitCap`).
- 공격 속도가 10 도달 시 **초속공**으로 전환(`grantTraitLegend`, 지속효과 `updateOnepunchLegends`). (이동속도/체력/획득/넉백/발사체 스탯과 그 전설 전환은 삭제됨)
- **모델**: `public/models/onepunch/model.glb` = Tripo 리깅 GLB(클립 `strong one punch`/`run`/`걷기`/`wait` + 서술형 액션 1개). 펀치 클립은 0.9~2.3초만 실제 동작이라 `modelLoader.ts CLIP_TUNE`으로 구간을 잘라 1.7배속 반복. 서술형 액션은 스킬 시전 모션(`triggerSkill`)으로 사용. 점프 클립은 없음.
- **힘(=공격력)** + **점프** 각 10 도달 → **"그가 진화했습니다"**(`evolveOnepunch`), 두 특성 더 안 나옴, 궁극기 해금.
- 궁극기(진화 후 30킬): `startOnepunchUlt` — 화면 빨간 이글이글(`redScreenFx`) + **운석 강림**(`spawnMeteor/updateMeteors/meteorImpact`) + 전장 소멸 + **3초 거대화**. HUD 보라 게이지.
- 펀치: `ability==="onepunch"` 비보스 적 **공중으로 날려 삭제**(damageEnemy).
- 알림: 전설전환/진화 시 `cb.onNotice` → Game3D 상단 배너.

## 특성(레벨업 카드) (`rollChoices`/`applyUpgrade`)
- **일반 선택지**(`rollChoices`): 공용 스탯 `STAT_TRAITS` 3종(damage/attack_speed/jump = common) + `double_jump`(epic) + 캐릭터 전용 스킬 특성(rare/epic, `skillTraitsFor`). 매번 스킬 특성 최소 1장(50% 2장, 15% 3장). 무기 획득/강화·이동속도·체력·획득범위·넉백·추가발사체 카드는 삭제됨. 원펀맨만 스탯 레벨캡 적용(`onepunchTrait`).
- **골드 상자**(`rollLegendary`): 캐릭터 전용 **전설 스킬**(`legendTraitsFor`, id `<캐릭터>_l_*`, 캐릭터당 3종·최대 Lv3, 레벨당 피해 +50%·쿨다운 감소). 전부 최대 레벨이면 `leg_transcend`(초월) 1장.
- **새로고침**: 한 게임당 총 3회(`REROLLS_PER_GAME`, 레벨업마다 충전되지 않음). `getRerollsLeft()`.
- **UI**: `app/_components/UpgradeCards.tsx` — 코드(SVG/CSS)로 그린 등급 카드 4종(`UpgradeCard`)과 새로고침 버튼(`RerollButton`), 스타일은 `globals.css`의 `.ugc-*`. 단축키 1·2·3 = 선택, R = 새로고침. 미리보기 `/fxdev/cards`. (기존 `/ui/frame-*.png`·`btn-reroll.png` 이미지는 더 이상 사용하지 않음)

## 무기 (`updateWeapons`/`weaponStats`/`fire`/`updateMelee`/`updateOrbit`)
bolt/spread/orbit/laser/flame/melee. 근접(melee)은 **항상 스윙**(계속 때리기), 가까운 적 있으면 그쪽 회전. 이동 중엔 적 쪽으로 홱 안 돎(`fire` `!movingNow` 가드).

## 적 (`spawnEnemy`/`cloneModel`/`updateEnemies`)
- 일반: `templates[kind].clone()` 도형 메시 + 절차 애니(parts 회전).
- **엘리트 고블린**(실제 3D): `goblinTpl`(`loadEnemyTemplate("goblin")`), `spawnGoblinElite`가 `SkeletonUtils.clone`+`AnimationMixer`로 스폰(최대 3, ~20~32초). `updateEnemies`에서 `e.model` 있으면 믹서 구동, 접촉 시 공격 애니.
- 보스/미니보스: `spawnBoss`/`spawnMiniBoss`. 보스는 `bossTpls[kind]` 있으면 실모델 — **클립 있으면 `makeAnimatedClone`(믹서, updateBossAI와 공존), 없으면 `cloneBossTemplate`(정적)**, 둘 다 없으면 절차적 `buildBoss`. Meshy 리깅 보스(cleopatra 지팡이/mummy 창/spirit/yeti/joker 지팡이) 전부 애니 구동. 상세 [[asset-pipeline.md]].
- **보스 스킬(10초 쿨다운)** `BOSS_SKILLS`/`bossSkillEffect`: `updateBossAI`의 새 `state="skill"`. 쿨 차면 시전 모션(사용자가 넣은 Meshy 애니 클립 — `EnemyTemplate.anims`에서 정규식 선택: spirit=Skill_02, cleopatra=Weapon_Combo, mummy=Thrust_Slash, yeti=_360_Power_Spin)을 `model.skill`로 1회 재생 + hit 타이밍에 `spawnShock`(점프로 회피) 효과. pattern=nova/radial/line(mummy는 플레이어 방향 3연), joker=Weapon_Combo(nova). 각성(phase2) 시 쿨 7초.

## 인증 / 관리자 / 서버 권한 (`lib/server/*` + `auth3d.ts` + `actions.ts` + `page.tsx`)
- **서버 인증**: 세션 쿠키(`pd_session`, 30일) + DB 계정. 복구 코드로 아이디 찾기·비밀번호 재설정. 요청 횟수 제한은 [[overview.md]] "서버 권한 구조".
- **관리자**: 환경변수 `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH`로 서버가 계정 보장(`is_admin=1`은 이 계정만). 관리자면 서버·클라 모두 `prepareSave`가 `applyAdmin`(전 캐릭터 해금+레벨MAX+골드999M+전스테이지+뽑기권), 판 결과 상한은 시간만 검사(보스 즉시 소환 테스트 때문). 관리자 판은 `runs`에 저장하지 않고(보상 화면 순위 없음), 랭킹·주간 순위·`rankOf` 조회도 관리자 계정 기록을 제외(`db.ts NOT_ADMIN`, `/api/ranking`은 `a.is_admin = 0`).
- **재화 변경 경로는 서버뿐**: 뽑기·강화·룬·출석·임무·티어 = `/api/action`, 판 보상·랭킹 = `/api/run`(start 시 보유 영웅·스테이지 해금 확인, 새 판 시작 시 이전 판은 `superseded`로 닫혀 그 시각까지만 인정 → 동시 진행으로 보상 불리기 불가). 판 결과 상한 `runs.ts`: 시간 ≤ 경과+5초, 처치 ≤ 25/초+30, 챕터 ≤ 보스 주기, 골드 ≤ 처치×15+챕터 상승×800+200, 레벨 ≤ 가능 경험치. 보정되면 서버 로그 `[run] 결과 보정`.
- ⚠ 엔진이 브라우저에서 돌기 때문에 **상한 안에서의 조작**(예: 실제로 기다리며 처치 수 부풀리기)은 막을 수 없음 — 랭킹 이상치는 서버 로그로 확인.

## 진행 로그
- rift 신규, duality 삭제. 원펀맨 진화/궁극/전설특성(6/10랩). 클라 인증+관리자. 군인 능력 수류탄.
- 로그인 화면(`AuthScreen.tsx`) 리워크: 베이크 아트(`/login-ice.webp`) 위 입력창의 불투명 남색 블록 제거 → 평소 완전 투명(아트 필드가 그대로 보임), 포커스/입력 시에만 필드에 녹아드는 반투명 글래스가 떠올라 베이크된 placeholder 가림(중복 방지). 생동감 레이어 추가: 포인터 패럴랙스(scale 1.09 + 미세 translate/rotate + 숨쉬기 드리프트, 아트+컨트롤 한 몸으로 이동해 정렬 유지), 오로라 셰이머(스크린 블렌드), 룬 오벨리스크 좌/우 글로우 펄스, 중앙 보석 반짝임, 버튼 불꽃 글로우, 눈 2중 레이어 + 상승 아이스 모트. 탭/입력/회원가입 전환·타이핑 동작 헤드리스 CDP로 검증.
- 로그인 아트 교체: 기존 `login-ice.webp`(1920×1073)는 로그인 버튼 아래에 **빈 짙은 박스 + 가로 seam**이 베이크돼 있었음. 올바른 구도(버튼 바로 아래 장식 프레임 + 눈 지면)의 레퍼런스 1024×572(비율 1.7902 = 코드의 `aspect-[1024/572]`와 일치, 즉 오버레이 원좌표 그대로 유효)로 `login-ice.webp` 덮어씀(sharp webp q92, 136KB). 원본은 git 히스토리에 있음(`git checkout public/login-ice.webp`로 복원). 해상도 1920→1024로 내려감(레퍼런스가 1024라 불가피; 더 선명히 원하면 고해상 원본 필요).
- 로그인 화면 **블록/패럴랙스 전면 제거**(사용자 요청): ① 마우스 패럴랙스(scale/translate/rotate/숨쉬기) 완전 삭제 → 스테이지 정지. ② 포커스·클릭 시 생기던 블록(입력 글래스·링, 탭/버튼 덧칠) 전부 제거 → 모든 컨트롤 완전 투명. ③ 입력칸 placeholder("3~16자"/"4자 이상")는 아트에 베이크돼 있어 투명 입력과 겹쳤음 → **sharp로 아트에서 지움**(필드 오른쪽 빈 내부를 왼쪽 문구 위로 shift-copy, 그라데이션·톤 완벽 일치) 후 입력의 자체 placeholder 사용. ④ **모드 전환 폐지**: 아이디/비번은 로그인·가입 공통이라, 큰 "로그인" 버튼 & 상단 "로그인" 탭=로그인, 상단 "회원가입" 탭=그 자리에서 즉시 `register()`. → 화면이 항상 아트 그대로, 어떤 덧칠도 없음. 대기 효과는 은은하게 유지(눈 2중+모트, 오로라, 룬 글로우, 보석/버튼 글로우). 번개/안개 제거. 로그인·가입·타이핑 헤드리스 CDP 검증(가입 클릭 시 폼 사라지고 게임 진입 확인).
- ※ 그려진 늑대/박쥐 자체를 움직이는 건 신규 멀티프레임/영상 아트가 필요해 미구현 — 대기 효과로만 생동감.
- **로그인 UI 최종안(아트 유지 + 실제 동작)**: 사용자가 원한 건 "아트 그대로(이미지31)의 아름다운 석조 패널 + 실제 인터랙션"이었음(블러+밋밋한 CSS 패널은 거부됨). → 결론:
  · **선명한 아트를 그대로 패널로 사용**(`login-ice.webp` 1024×572, 필드문구 지운 버전). 비율 고정 스테이지에 1:1.
  · **레터박스 가로 선 제거**: 스테이지 뒤에 같은 이미지를 `object-cover blur-2xl brightness-[0.45]`로 전체화면 깔아 레터박스 영역을 채움(하드 블랙바/선 없음).
  · **탭 파란 활성 전환(CSS로 구현, 구워진 파랑 제거)**: 아트의 로그인 탭에 **구워진 파란색을 그대로 쓰면 CSS 파랑과 톤이 달라 비일관** → 아트의 장식 테두리는 두고 **탭 안쪽 캐비티만 CSS div로 꽉 덮음**(grid 측정값: 로그인 캐비티 원본 x375–503/y250–284, 회원가입 x516–646/y249–284 → TAB_L_INNER left36.5%/top43.6%/w12.7%/h6.2%, TAB_R_INNER left50.3%/top43.5%/w12.9%/h6.2%). fill이 캐비티보다 작으면 "칸 안 맞음"(gap)·구워진 파랑 노출 → **캐비티에 정확히 맞춰야** 구워진 색을 완전히 덮고 de-bake됨. active=파란 글로스, inactive=갈색 스톤. 클릭은 뒤 투명 버튼 통과.
  · **로그인 모드**: 아트의 2칸(아이디/비번) 위 투명 input + 자체 placeholder.
  · **회원가입 모드**: 아트의 빈 필드 틀을 크롭 후 **알약 모양 알파 마스크로 바깥 여백을 투명 처리**(`public/ui-field.png`, sharp dest-in 라운드렉트) → 사각 경계/갈색 테두리 "겹침" 제거(투명 webp가 아니라 PNG). **패널 갈색 스톤 커버(#28231c)**(프레임 안쪽에 맞게, inset 그림자로 살짝 리세스) 위에 **아이디/유저이름/비밀번호 3칸**(width 23%/height 5.5%, 종횡비 유지해 더 작게) + 라벨. `register(id, pw, nick)`로 유저이름 저장. ※ 커버색은 반드시 갈색 스톤(#28231c), 파란-회색 금지. ※ 필드 PNG는 종횡비 유지(눌리면 부자연).
  · **버튼**: login=아트 그대로(투명 submit), signup=파란 글로스 오버레이로 "회원가입". 샤이머 광택.
  · 신규 에셋: login-ice.webp는 선명 패널 겸 블러 배경 양쪽에 사용.
- **★ 최종 방향 전환(중요)**: 위의 CSS 탭 fill·필드 오버레이·커버는 전부 "이미지 위에 덧댄 티"가 나서 사용자가 거부. **결론 = 상태별 아트를 따로 쓰고 그 위에 완전 투명 컨트롤만.**
  · **로그인 화면** = `/login-ice.webp`(원본) 그대로 + **투명 input/탭/버튼**(보이는 박스 0개). 탭 파랑·필드·버튼 모두 아트가 표현. (CSS 탭 fill, ui-field.png 오버레이, 갈색 커버 **전부 제거**.)
  · **회원가입 화면** = `/login-ice-signup.webp`(**사용자가 "회원가입 상태"로 제공할 아트**: 회원가입 탭 활성/로그인 비활성, 아이디·유저이름·비밀번호 3칸, 회원가입 버튼)로 **img 교체** + 투명 컨트롤. 
  · ※ 탭 파랑을 **편집으로 회원가입 쪽에 옮기는 건 품질 불가**(광택 블루는 sharp로 깨끗이 못 자르고/못 합성함 — 시도 결과 패치 얼룩). 그래서 회원가입 상태는 **아트 자체로** 받는다. `register(id,pw,nick)`에 유저이름 전달.
  · 투명 컨트롤 좌표: 로그인은 LG_*(아트 기준 고정). 회원가입 SU_*는 **제공 아트에 맞춰 보정 필요**(현재 임시 기본값). signup 아트 없으면 img onError로 login 아트 폴백.
  · 검증(CDP): 로그인 화면=원본 그대로/박스 없음, 로그인 제출 input 2→0 OK.
- **회원가입 = 별도 페이지(이미지39)**: 사용자가 "회원가입도 로그인처럼, 아트의 장식 틀로" 요청. → 로그인 아트에서 **장식 필드 틀(`ui-field.png`, 알약 알파마스크)**과 **장식 블루 버튼(`ui-button.png`, "로그인" 글자 지우고 마스크)**을 추출해 재사용. 회원가입 화면 = 블러 배경(선명 스테이지는 로그인 전용) + 라디얼 스크림 + 중앙 폼: "회원가입" 그라데이션 타이틀 + 장식 입력칸 **4개(아이디/유저이름/비밀번호/비밀번호 확인)** + 장식 버튼("회원가입" 텍스트 오버레이). **비밀번호 확인** 불일치 시 에러, 일치 시 `register(id,pw,nick)`. 필드/버튼은 bg-image(aspectRatio로 종횡비 유지). CDP 검증: 불일치 에러 OK, 가입 성공(4→0). ※ 선명 스테이지를 회원가입에서도 켜면 베이크 로그인 패널이 유령처럼 비침 → 회원가입은 블러 배경만.
  · 신규 에셋: `public/ui-field.png`(장식 필드 틀), `public/ui-button.png`(장식 버튼).
- **★ 회원가입 최종 = 이미지41을 아트로 사용**: 사용자가 "로그인 씬+장식 패널 안에 회원가입 폼"을 담은 목업(이미지41, 1024×572)을 제공 → 그대로 `public/login-ice-signup.webp`로 변환. 회원가입 모드 = 이 아트(선명 스테이지) + **완전 투명 컨트롤**(투명 input 4개/투명 submit/투명 돌아가기 버튼). 로그인과 완전히 동일한 방식. 아트의 베이크된 placeholder는 `ui-field.png`(빈 틀)를 4칸 위에 재합성해 지움(타이핑 겹침 방지) → 투명 input 자체 placeholder 사용. 좌표: SU_ID top38.5%/ NICK49.5%/ PW57.5%/ PWC67.5%(각 left37%/w25%/h5.5%), SU_BTN top77%, SU_BACK top84.5%. 로그인 아트엔 탭, 회원가입 아트엔 타이틀+돌아가기(탭 없음).
- **회원가입 아트 마무리**: ① 입력 글자가 틀 안에서 위로 떠서 `suInputCls`에 `pt-[1cqw]`+leading-none로 수직 중앙 보정. ② "임시 폼…" 서브타이틀 sharp로 지움(패널 스톤 세로띠로 덮음). ③ 이미지41 목업이 유저이름↔비밀번호 칸을 너무 붙여(비밀번호 라벨 공간 없음) → 4칸을 고른 간격(틀 30px/피치 58px)으로 **재배치**: 필드영역을 우측여백 갈색 세로띠로 클리어 후, 라벨은 **글자만 투명마스크**(휘도 linear 3.5/-230)로 추출해 재배치. "비밀번호"는 "비밀번호 확인"에서 width 69로 떼어냄(확인 제외). 빈 틀은 ui-field.png(268×30). 좌표 갱신: SU_ID top37.4%/NICK47.6%/PW57.7%/PWC67.8%(각 left36.7%/w26.2%/h5.3%). CDP 검증: 4칸 라벨·중앙정렬·타이핑 겹침없음·가입(불일치 에러/일치 성공) OK.


## 전투 VFX 엔진 / 캐릭터 전용 강화 특성 (2026-11-16)
- **`lib/game/vfx.ts` (`Vfx`)**: 전투 이펙트 전용. 파티클은 단일 InstancedBufferGeometry(1 draw call, 최대 7000, 빌보드/속도 스트레치, 가산·알파 겸용 프리멀티 블렌딩). 메시 이펙트 = `slash`(초승달 검기) / `shockwave` / `circle`(마법진) / `pillar` / `fireball` / `ribbon`·`lightning` / `decal` / `spike` + 합성 `hit`·`burst`·`explosion`·`muzzle`·`streak`·`flame`. HDR 출력 → 기존 UnrealBloom이 발광 합성.
  - **주의**: 모든 지오메트리에 `normal` + `outlineParameters.visible=false` 필수(OutlineEffect가 normal 없는 오브젝트를 외곽선 패스에서 한 번 더 그려 가산이 2배가 됨). 셰이더 `pow()` 밑은 반드시 clamp(보간 오차로 음수 → NaN → Bloom이 화면 전체를 검게 만듦).
  - 엔진의 `spawnBurst`/`spawnRing`/`playerBlast`는 전부 Vfx로 위임(기존 호출부 그대로 고퀄 연출).
- **`lib/game/traits.ts`**: 캐릭터별 전용 특성 90종(`TRAITS`) = 일반 스킬 60종(캐릭터당 rare 4 + epic 2, 최대 Lv5/일부 Lv3) + 전설 스킬 30종(캐릭터당 3, 최대 Lv3) + 캐릭터 이펙트 팔레트 `FX_PAL`. common 등급은 공용 스탯 전용이라 캐릭터 특성에는 쓰지 않는다.
- **`lib/game/skills.ts` (`SkillRuntime`)**: 10캐릭터의 기본 능력(수호강타/수류탄/빙결/메테오/포탑/시간정지/피의 사격) + 전용 특성 효과·연출. 엔진과는 `SkillHost` 인터페이스로만 연결. 엔진 훅: `update / onFire / onMelee / onProjectileHit / modifyDamage / onHit / onKill / onHurt / tryRewind / onLand`, 수치 보정은 `skills.mods`.
  - rift·onepunch의 기존 고유 시스템(균열/붕괴, 특성 레벨/진화)은 engine3d에 유지, 특성으로 수치만 보정.
- **레벨업 선택지(`rollChoices`)**: 전용 특성 최소 1장(55% 확률 2장) 보장 + 기존 무기/능력치.
- **아이콘**: `app/_components/TraitIcons.tsx` — 특성 id별 SVG 일러스트(`TraitArt`). 강화 카드(`UpgradeCards.tsx UpgradeCard`)의 팔각 메달리온에 채움. 전설(`_l_`) 일러스트는 배경 광선이 금빛.
- **QA 라우트(dev 전용)**: `/fxdev?c=<캐릭터id>&lv=<특성레벨>&t=<테마>`(전 특성 부여 후 자동 전투), `/fxdev/icons`(일러스트 전체). 엔진 `devGrantTraits(lv)`.

## 주간 시즌 — 주간 도전 · 주간 랭킹 (2026-11-25)
- **주**: 한국 시각 월요일 0시 기준(`quest.ts weekKey/weekStartMs/shiftWeek/weekLabel`). 시즌 회차 1 = 2026-11-23 주.
- **주간 도전**(`lib/game/weekly.ts challengeFor(week)` — 주간 키만으로 결정, 서버 저장 없음): 오래 생존하기 전용. 지정 영웅(10주 순환, 미보유여도 대여) · 강화 `CHALLENGE_LEVEL`=5 고정 · **개인 룬 미적용** + 저주 2(`CURSES` 8종) + 축복 1(`BLESSINGS` 6종, 상쇄 조합 제외). 대표 저주가 시련 이름·배너 그림(기존 배경 아트 크롭)을 정한다. `applyChallenge`가 엔진 옵션에 적용.
- **엔진 보정 옵션**(`EngineOptions`): `enemyHpMult/enemyDmgMult/enemySpeedMult`(모든 스폰 경로 push 직후 `modEnemy`), `spawnMult`, `eliteMult`, `healMult`(0이면 회복 아이템 미드롭, 재생·웨이브 회복에도 적용), `survivalBossEvery`.
- **서버**: `/api/run` start `mode:"challenge"` = 이번 주 지정 영웅만, `run_sessions.stage_id`에 주간 키 → end 시 `runs.mode='challenge'`, `runs.week` 기록. 개인 생존 최고 기록·티어엔 미반영(`opRunProgress countBest=false`), 순위·신기록은 그 주 도전 보드 기준. 결과 상한은 생존 규칙(챕터는 100초 기준).
- **보드**(`progress3d leaderboard(b, all, {since|week})`): 일반 보드(점수·생존·처치)에서 도전 기록 제외. 명예의 전당 = 기간 "전체/이번 주" + "주간 도전" 탭. `/api/ranking`이 전체 기간·이번 주·이번 주 도전·지난주 도전 상위를 함께 내려준다.
- **순위 보상**(`BRACKETS`): 주간 도전(생존 시간) + 주간 점수(일반·생존 최고 점수) 두 보드, 1/2/3/4~10/11~30위/참가. 정산 = `/api/weekly` POST(지난주, 주당 1회 — `save.weeklyClaimed`), 순위는 `lib/server/weekly.ts standing`(계정별 최고, 같은 기록은 먼저 달성 순). 접속 직후 받을 보상이 있으면 정산 창 자동 표시.
- **UI**(`app/_components/WeeklyScenes.tsx`): 오래 생존하기 우측 상단 `WeeklyChallengeCard`, 상세 `WeeklyChallengeModal`(시련 효과·규칙 / 이번 주·지난주 순위 / 보상표·정산), `WeeklySettlement`, 인게임 유닛 프레임 아래 `TrialHud`. 메달리온(`ModMedallion`)은 SVG 쇠 베젤 + 법랑 + 금 상감 3겹. 미리보기 `/uidev?s=survival|weekly-detail|weekly-settle|ranking-week|ranking-trial|game-trial`.

## 출석 · 임무 · 소환 천장/기록
- **규칙** `lib/game/quest.ts`: 출석 28일 주기(`ATTEND`, 7·14·21·28일째 특별 / 28일째 지정 선택권, 빠진 날은 다음 칸부터), 일일 임무 6종(`DAILY`, 임무당 활동 20점 → 40/80/120점 궤짝 `DAILY_CHESTS`), 주간 임무 7종(`WEEKLY`, 전부 완료 시 `WEEKLY_CHEST`). 초기화: 일일 = 현지 자정, 주간 = 월요일 자정(`dayKey`/`weekKey`/`rolled`).
- **저장** `SaveData`(save3d): `attend{count,last}` · `quest{dKey,wKey,d,w,dc,wc,dChest,wChest}` · `pity{leg,myth,legTotal,mythTotal}` · `pullLog`(최근 `PULL_LOG_MAX`=200, 짧은 키). 구 세이브는 `normalizeSave`가 기본값으로 채움, 관리자 `applyAdmin`은 나머지 필드 유지.
- **진행 기록** `recordActivity(delta)`: page.tsx — 게임 오버 `onResult`(전투·처치·시간·생존), 보스 처치 `onStageClear`(clears), 중간보스 `onMiniKill`(elites), 일시정지에서 나가기/다시하기 `Game3D.onAbandon`(그때까지 처치·시간, 60초 이상이면 전투 1회). 소환 수는 `gachaPull` 내부에서.
- **보상 수령** `lib/game/questActions.ts`(save3d·progress3d 순환 참조 회피용 별도 모듈): `claimAttendance` / `claimMission` / `claimDailyChest` / `claimWeeklyChest` / `claimAllMissions`. 룬 조각은 `progress3d.addShards`.
- **천장** (content3d): 레전드 이상 `PITY_LEG`=80회째 확정, `PITY_SOFT`=66회째부터 회당 +6%p / 신화 `PITY_MYTH`=300회째 확정. `save3d.rollPityGrade`. 20,000회 시뮬레이션: 레전드 이상 최대 간격 74, 신화 300.
- **화면**: `QuestScenes.tsx`(출석부 `AttendanceScene` · 임무 게시판 `MissionScene` · 메인 메뉴 왼쪽 `QuickMenu` + 받을 보상 알림 보석), `SummonRecords.tsx`(뽑기 화면 중앙 `PityBoard` = 천장 게이지 + 누적 소환 보상 트랙, 기록 창 `SummonHistory`), 공용 부품 `questUi.tsx`(재화 아이콘 = HUD 아트 크롭, 밀랍 인장, 쇠띠 궤짝, 각인 아이콘, 진행 홈). 구 이미지 보상 바(`rb-*.png`) 미사용.
- **QA**: `/uidev?s=attend|missions|menuquick|gacha` — 가짜 계정으로 실제 수령/뽑기 로직 동작(gacha는 65회 미리 소환, dev에선 `window.__pull`·`__simReset`).

## 룬 스킬 — 공용 룬 = 스택 + 스킬 (2026-11-30)
- **구조**: 공용 룬 6종은 레벨마다 스탯이 쌓이고(`RuneDef.per`), 각인 Lv 4·7·10(`RUNE_SKILL_LV`)에서 조건부 스킬이 I·II·III단계로 깨어난다. 저장 데이터·각인 규칙·비용은 그대로(레벨에서 단계 계산 `runeSkillTier`). 영웅 전용 룬은 변경 없음.
- **스킬**(수치 `progress3d RUNES[].skill.tiers` · 발동 조건 `lib/game/runeSkills.ts RS`): 힘 「처형자」 체력 30% 이하 적 피해 +20/35/50% · 생명 「불굴의 의지」 쓰러질 때 판당 1회 체력 30/45/60% + 2초 무적(영웅 부활 `tryRewind`가 먼저) · 신속 「궁지의 질주」 내 체력 35% 이하 이동 속도 +20/30/40% · 광폭 「전투 광란」 처치마다 공속 +4% 중첩(최대 5/8/10, 마지막 처치 후 3초) · 수호 「수호 결계」 15/11/8초마다 피해 1회 무효(암살자 회피가 먼저) · 재생 「응급 치유」 체력 40% 이하가 되는 순간 최대 체력 20/30/40% 회복(45초, `healMult` 적용).
- **경로**: `applyRunes` → `EngineOptions.runeSkills` → 엔진 `rs`. 훅: `damageEnemy`(처형자) · `killEnemy`(광란) · `hurtPlayer`(`runeAegisBlock`/`runeAfterHurt`) · `updatePlayer` 이동 속도(`rushMul`) · 무기 간격(`aspd()`) · `updateRuneSkills`(타이머). 주간 도전은 `applyRunes`를 거치지 않아 미적용.
- **표시**: HUD 유닛 프레임 아래 `RuneSkillHud`(`Hud3D.runes` — 불굴·질주·광란·결계·응급 상태/충전), 일시정지 능력치에 스킬 상태, 룬 각인소 상세 `RuneSkillInfo`(단계표) · 목록 4·7·10 눈금 · 각인 성공 배너에 해금/강화 문구, `/runes` 안내 페이지. 미리보기 `/uidev?s=runes`, 엔진 확인 `/uidev?s=game-runes`(전 스킬 III단계, `window.__eng`).
- **영웅 사본 경제** (content3d `GRADE_META.copiesToUnlock` · `upgradeCopyCost`): 해금 일반 10 · 에픽 15 · 레전드 5 · 신화 2 / 최대 강화(1→10) 합계 일반·에픽 90 · 레전드 25 · 신화 15. 기준 = 주당 소환 약 80회(출석·임무). 실측(새 계정 5회): 일반 31~59회, 에픽 70~152회, 레전드 92~486회, 신화 120~405회에 해금. 기준을 넘는 사본을 가진 기존 계정은 `normalizeSave`가 자동 해금. 주간 완주 보상은 지정 선택권 대신 뽑기권 60 + 룬 조각 30.
