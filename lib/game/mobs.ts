// ─────────────────────────────────────────────────────────────────────────────
// 특수 몬스터 · 정예 접두어 · 오래 생존하기 전장 이벤트 — 이름·수치·설명의 단일 출처.
// 엔진(engine3d.ts)이 동작을, 가이드(GuideScene.tsx)가 설명을 이 표에서 읽는다(서로 어긋나지 않게).
// ─────────────────────────────────────────────────────────────────────────────

/** 특수 몬스터 — 기존 모델(base)에 소품·색을 입히고 고유 행동을 준다 */
export type SpecialKind = "archer" | "bomber" | "shield" | "shaman";
export interface SpecialDef {
  id: SpecialKind; name: string; base: string; role: string;
  minTime: number;   // 등장 시작(초)
  weight: number;    // 스폰 가중치(일반 몬스터 = 1)
  cap: number;       // 동시에 존재할 수 있는 최대 수
  hp: number; speed: number; damage: number; scale: number; yOffset: number; xp: number; gold: number;
  desc: string;      // 무엇을 하는가
  tip: string;       // 어떻게 상대하는가
}
export const SPECIALS: SpecialDef[] = [
  { id: "archer", name: "해골 궁수", base: "skeleton", role: "원거리", minTime: 45, weight: 0.4, cap: 7, hp: 18, speed: 3.2, damage: 10, scale: 1.0, yOffset: 0, xp: 2, gold: 2,
    desc: "거리를 벌린 채 활을 겨눈다. 바닥에 붉은 예고선이 그어지고 잠시 뒤 화살이 그 선을 따라 날아온다.",
    tip: "예고선이 보이면 옆으로 한 걸음. 가까이 붙으면 도망치니 몰아서 잡는다." },
  { id: "bomber", name: "불씨 박쥐", base: "bat", role: "자폭", minTime: 60, weight: 0.4, cap: 8, hp: 9, speed: 7.6, damage: 24, scale: 0.95, yOffset: 1.6, xp: 2, gold: 1,
    desc: "빠르게 날아와 곁에서 멈춘 뒤 붉게 달아오르다 폭발한다. 바닥의 원이 폭발 범위.",
    tip: "원 밖으로 피한다. 먼저 쓰러뜨리면 그 자리에서 터지며 주변 몬스터만 다친다." },
  { id: "shield", name: "방패 기사", base: "knight", role: "돌격", minTime: 75, weight: 0.3, cap: 6, hp: 150, speed: 2.6, damage: 18, scale: 1.25, yOffset: 0, xp: 5, gold: 5,
    desc: "거대한 방패로 정면 피해를 75% 막으며 다가오다, 바닥에 주황 예고선을 긋고 돌진한다.",
    tip: "돌진을 옆으로 흘리면 2초간 휘청이며 방패가 내려간다 — 이때 피해 +60%." },
  { id: "shaman", name: "역병 주술사", base: "imp", role: "지원", minTime: 90, weight: 0.25, cap: 3, hp: 46, speed: 3.0, damage: 8, scale: 1.1, yOffset: 0, xp: 5, gold: 4,
    desc: "무리 뒤에서 초록 원을 펼쳐 주변 몬스터의 체력을 30% 회복시키고 4초간 이동 속도를 높인다.",
    tip: "체력이 낮다. 무리를 뚫고 가장 먼저 처치한다." },
];
export const SPECIAL_BY_ID: Record<string, SpecialDef> = Object.fromEntries(SPECIALS.map((s) => [s.id, s]));

/** 정예 접두어 — 정예 몬스터에 붙는 특성(색으로 구분) */
export type AffixId = "blaze" | "split" | "haste" | "ward" | "frost";
export interface AffixDef { id: AffixId; name: string; label: string; color: number; css: string; desc: string }
export const AFFIXES: AffixDef[] = [
  { id: "blaze", name: "화염의", label: "화염", color: 0xff5a1a, css: "#ff7a3a", desc: "지나간 자리에 불길이 남는다. 밟으면 화상 피해." },
  { id: "split", name: "분열하는", label: "분열", color: 0xc070ff, css: "#c48bff", desc: "쓰러지면 작은 분신 셋으로 갈라진다." },
  { id: "haste", name: "질풍의", label: "가속", color: 0x6effb0, css: "#7cffb4", desc: "이동 속도 +55%, 주기적으로 짧게 돌진한다." },
  { id: "ward", name: "수호받는", label: "수호", color: 0x4ab0ff, css: "#6ab8ff", desc: "체력 절반만큼의 보호막. 4초간 맞지 않으면 다시 차오른다." },
  { id: "frost", name: "서리 낀", label: "냉기", color: 0x9fe8ff, css: "#aeeaff", desc: "부딪히면 1.8초간 이동 속도가 크게 느려진다." },
];
export const AFFIX_BY_ID: Record<AffixId, AffixDef> = Object.fromEntries(AFFIXES.map((a) => [a.id, a])) as Record<AffixId, AffixDef>;

/** 오래 생존하기 전장 이벤트(주간 도전은 모두 같은 조건이어야 하므로 제외) */
export type SurvEventKind = "altar" | "goblin" | "siege" | "bloodmoon";
export interface SurvEventDef { id: SurvEventKind; name: string; brief: string; how: string; reward: string; css: string }
export const SURV_EVENTS: SurvEventDef[] = [
  { id: "altar", name: "저주의 제단", css: "#ff5a4a", brief: "붉은 빛기둥이 선 제단이 나타난다.",
    how: "제단 위에 3초간 머물면 저주를 받아들인다 — 45초 동안 적 체력 +50% · 출현 +60%. 40초 안에 오르지 않으면 무너진다.", reward: "버티면 강화 카드 선택 + 금화 더미" },
  { id: "goblin", name: "보물 고블린", css: "#ffd45a", brief: "금화 자루를 멘 고블린이 나타나 도망친다.",
    how: "금화를 흘리며 달아나다 24초 뒤 사라진다. 질주로 따라잡아 쓰러뜨린다.", reward: "금화 더미 + 열쇠 1개" },
  { id: "siege", name: "결계 수호", css: "#7cc4ff", brief: "근처에 푸른 결계가 펼쳐진다.",
    how: "결계 안에 머문 시간이 25초가 되면 완성된다(밖에 나가면 멈춤). 그동안 몬스터가 결계를 둘러싸고 몰려든다. 60초 제한.", reward: "체력 35% 회복 + 금화 더미 + 열쇠 1개" },
  { id: "bloodmoon", name: "혈월", css: "#ff3a3a", brief: "하늘이 핏빛으로 물든다.",
    how: "45초 동안 몬스터가 훨씬 자주, 조금 더 빠르게 몰려온다.", reward: "그동안 얻는 경험치 · 금화 2배" },
];
export const SURV_EVENT_BY_ID: Record<SurvEventKind, SurvEventDef> = Object.fromEntries(SURV_EVENTS.map((e) => [e.id, e])) as Record<SurvEventKind, SurvEventDef>;

/** HUD 이벤트 추적 창 */
export interface EventHud { kind: SurvEventKind; title: string; line: string; remain: number; prog: number | null; active: boolean }
