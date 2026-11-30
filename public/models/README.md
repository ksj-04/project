# 캐릭터 3D 모델 넣는 곳 (Mixamo)

여기에 FBX 파일을 넣으면 해당 캐릭터가 **자동으로 진짜 3D 모델**로 바뀝니다.
파일이 없으면 기존 도형 모델로 그대로 동작합니다 (안전 폴백).

## 폴더 구조

캐릭터 id별 폴더를 만들고 그 안에 FBX를 넣으세요:

```
public/models/<캐릭터id>/model.fbx    ← 필수 (With Skin, Idle 포함)
public/models/<캐릭터id>/run.fbx      ← 선택 (Without Skin, In Place)
public/models/<캐릭터id>/attack.fbx   ← 선택 (Without Skin, In Place)
public/models/<캐릭터id>/jump.fbx     ← 선택 (Without Skin, In Place)
public/models/<캐릭터id>/idle.fbx     ← 선택 (model.fbx에 idle이 없을 때만)
public/models/<캐릭터id>/death.fbx    ← 선택 (추후 게임오버 연출용)
```

## 캐릭터 id 목록

| id | 이름 |
|---|---|
| knight | 수습 기사 |
| skiskel | 스키 해골 |
| archer | 견습 궁수 |
| herb | 약초꾼 |
| spirit | 정령술사 |
| miner | 광부 |
| assassin | 그림자 암살자 |
| frost | 빙설의 소환사 |
| paladin | 성기사 |
| plague | 역병 의사 |
| pyro | 화염술사 |
| brawler | 격투가 |
| mechanic | 기계공학자 |
| chrono | 시공의 방랑자 |
| onepunch | 일격의 지배자 |
| bloodmage | 혈마법사 |
| void | 종말의 현신 |
| rift | 차원파쇄자 |

## Mixamo에서 받는 법

1. https://www.mixamo.com 로그인 (무료 Adobe 계정)
2. **Characters**에서 캐릭터 선택
3. **Idle** 애니메이션 선택 → Download
   - Format: **FBX Binary (.fbx)**, Skin: **With Skin**, FPS 30 → `model.fbx`
4. 각 모션을 Download (Skin: **Without Skin**):
   - **Running** — ☑ **In Place** → `run.fbx`
   - **공격**(Punching / Great Sword Slash 등) — In Place → `attack.fbx`
   - **Jump** — In Place → `jump.fbx`

> ⚠️ Running/공격/점프는 반드시 **In Place** 체크 (이동은 게임 코드가 처리). 안 하면 캐릭터가 미끄러집니다.

## 한 파일에 여러 모션이 들어있는 경우 (Tripo/Meshy 등)

`model.glb` 하나에 여러 애니메이션 클립이 내장돼 있으면 **클립 이름으로 자동 매핑**됩니다 (분리 파일이 있으면 분리 파일 우선):

| 역할 | 매칭되는 클립 이름(대소문자 무관) |
|---|---|
| 대기(idle) | `idle`, `wait`, `대기` |
| 이동(run)  | `run` → 없으면 `walk` / `걷기` |
| 공격(attack) | `beam`, `fire`, `deploy`, `attack`, `cast`, `shoot`, `spell`, `slash`, `punch`, `공격`, `발사` 등 |
| 점프(jump) | `jump`, `점프` |

> 예) `frost`·`pyro`·`mechanic` 은 Tripo 리깅 GLB를 `model.glb`(mechanic 은 idle 만 별도 `idle.glb`)로 넣어 위 규칙으로 연동됨.
> 크기·접지는 로더가 자동 정규화(키 2.3, 발바닥 y=0, 수평 중심)하므로 별도 조정 불필요.

예시: 기사를 넣는다면 `public/models/knight/model.fbx`, `.../knight/run.fbx` ...

넣고 저장한 뒤 게임을 새로고침하면 그 캐릭터가 실제 모델 + 애니메이션으로 나옵니다.
