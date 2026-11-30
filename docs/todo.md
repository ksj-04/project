# TODO — 남은 할 일 / 미해결 / 결정대기

## 🔧 즉시/미해결
- (없음)

## 🧭 진행 예정 (대형)
- [ ] **나머지 캐릭터 3D 모델** — spirit/miner/assassin/frost/paladin/plague/pyro/brawler/mechanic/chrono/onepunch/bloodmage/void/rift. 사용자가 Mixamo로 받으면 변환·배치. (onepunch=일격의 지배자 — 흑갈색 가죽 격투복 + 청동 건틀릿, `charModel.ts` 대체 모형과 같은 톤)
- [ ] **맵 성능 최적화(필요 시)** — 프롭 390 clone이 저사양에서 무거우면 InstancedMesh 전환 or 밀도↓.
- [ ] **적 3D화 확대(선택)** — 엘리트/보스 위주. 떼 잡몹은 성능상 도형 유지.

## 💤 보류/선택
- [ ] 캐릭터별 Idle 무기 매칭 더 다듬기 (현재 herb 공격=펀치인데 원거리 등 약간 불일치).
- [ ] 맵: 멀티 텍스처(경사 블렌딩), SSAO, 스카이 디테일(구름 에셋 cloud_*.glb 활용 가능).

## 📌 결정 대기 (사용자에게 물어볼 것)
- "rtk" 기술이 뭔지 — 토큰 초경량화용으로 언급. RTK(Redux Toolkit)는 무관해 보임. GitHub의 어떤 도구/기법인지 확인 필요.
- Blender로 뭘 먼저 할지(변환 / 커스텀). ※ 군인 총은 절차적 부착으로 해결됨.

## ✅ 최근 완료 (요약)
- **뽑기 게이지 이미지 교체** — 캔버스 불꽃/그라데이션 삭제 → `ui/gauge-frame.webp`(657x89, 검정배경 투명화) + `gauge-fill.webp`(clip-path로 진행도) + `gauge-flame.webp`(휘도→알파, 채움 끝). 트랙 상수 `G_L/G_WID/G_T/G_HGT`(GachaScene), 마일스톤 상자도 트랙 기준 위치로 정렬.
- **스테이지 아이콘 이미지화** — `public/stages/<stage.id>.webp` 있으면 이미지, 없으면 이모지 폴백(`page.tsx`의 `StageIcon`). 잠금/해금은 기존 로직(이전 스테이지 클리어 시 해금). 관리자 계정은 전부 클리어 처리라 잠금이 안 보임.
- **군인 소총 위치 보정 완료** — 헤드리스 Chrome(CDP)로 프리뷰 스크린샷 반복 확인. 왼손(포어그립) 기준 자동계산(dev 튜너 `__rifle.suggest`)으로 `RIFLE_SCALE=1.15, RIFLE_POS=[0,0.07,-0.084], RIFLE_ROT=[-1.20,0.078,0.053]` 확정 → 양손으로 가슴 앞에 소총 든 자세.
- 맵 그래픽 3단계(하늘·바닥·CC0프롭) 완료.
- 캐릭터 루트모션 제거·정지 Idle·공격 우선순위(이동 중 공격 보임, 안 튐).
- 군인(해골 교체) 스탯+수류탄 능력+소총 부착(위치 TODO).
- 포인터락 오류 수정.
- 문서 세분화(docs/) 구축.
