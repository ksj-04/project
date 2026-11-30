// 룬 스킬 — 공용 룬(progress3d RUNES)은 레벨마다 스탯이 쌓이고(스택), 각인 Lv 4·7·10 에서 조건부 스킬이 깨어나 강해진다.
// 엔진(engine3d)과 화면·안내(progress3d · MetaScenes · /runes)가 같은 수치를 쓰도록 발동 조건은 여기 한 곳에 둔다.
// 의존성 없는 작은 모듈 — 서버 번들(rules → progress3d)에도 들어가므로 엔진·three 를 import 하지 않는다.
import { t } from "@/lib/i18n";

/** 엔진에 넘기는 룬 스킬 수치(없으면 그 스킬 없음) — 값의 뜻은 각 스킬 설명(progress3d RUNES[].skill) 참고 */
export interface RuneSkillOpts {
  execute?: number;   // 힘 · 처형자: 체력이 낮은 적에게 주는 피해 +비율
  undying?: number;   // 생명 · 불굴의 의지: 쓰러질 때 판당 1회 버티고 남는 체력 비율
  desperate?: number; // 신속 · 궁지의 질주: 체력이 낮을 때 이동 속도 +비율
  frenzy?: number;    // 광폭 · 전투 광란: 처치 중첩 최대 수
  aegis?: number;     // 수호 · 수호 결계: 결계 재생 주기(초)
  firstAid?: number;  // 재생 · 응급 치유: 즉시 회복량(최대 체력 비율)
}
export type RuneSkillKey = keyof RuneSkillOpts;
/** 스킬 이름 — 룬 각인소·안내 페이지·전투 알림이 같이 쓴다(표시 전용 · 번역됨. 서버에서는 한국어 → 안내 페이지가 표시할 때 t()) */
export const RUNE_SKILL_NAME = {
  execute: t("처형자"), undying: t("불굴의 의지"), desperate: t("궁지의 질주"), frenzy: t("전투 광란"), aegis: t("수호 결계"), firstAid: t("응급 치유"),
} as const satisfies Record<RuneSkillKey, string>;

/** 스킬이 깨어나고(I) 강해지는(II·III) 각인 레벨 */
export const RUNE_SKILL_LV = [4, 7, 10] as const;

/** 발동 조건 — 엔진 판정과 설명 문구가 함께 쓴다 */
export const RS = {
  executeHp: 0.3,      // 처형자: 적 체력 30% 이하
  undyingInvuln: 2,    // 불굴의 의지: 버틴 뒤 무적(초)
  desperateHp: 0.35,   // 궁지의 질주: 내 체력 35% 이하
  frenzyPer: 0.04,     // 전투 광란: 중첩당 공격 속도
  frenzyDur: 3,        // 전투 광란: 마지막 처치 후 유지(초)
  firstAidHp: 0.4,     // 응급 치유: 내 체력 40% 이하가 되는 순간
  firstAidCd: 45,      // 응급 치유: 재사용 대기(초)
} as const;

/** 각인 레벨 → 스킬 단계(0 = 아직 잠김, 1~3 = I~III) */
export function runeSkillTier(lv: number): 0 | 1 | 2 | 3 {
  return lv >= RUNE_SKILL_LV[2] ? 3 : lv >= RUNE_SKILL_LV[1] ? 2 : lv >= RUNE_SKILL_LV[0] ? 1 : 0;
}
