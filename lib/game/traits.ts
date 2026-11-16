// ---------------------------------------------------------------------------
// 캐릭터 전용 강화 특성 (데이터)
// - 각 캐릭터(ability)마다 서로 다른 특성 풀을 가진다. 효과 구현은 skills.ts(SkillRuntime).
// - 아이콘 일러스트는 app/_components/TraitIcons.tsx 가 id로 매핑한다.
// - 등급 규칙: common 은 공용 스탯(점프·공격력·공격속도)만 사용 → 캐릭터 스킬은 rare / epic,
//   legendary 는 골드 상자에서만 나오는 캐릭터 전용 '사기' 스킬(id 에 `_l_` 포함, 최대 Lv3).
// ---------------------------------------------------------------------------

export type TraitRarity = "common" | "rare" | "epic" | "legendary";
export interface TraitDef { id: string; char: string; title: string; desc: string; rarity: TraitRarity; max: number; }

// 캐릭터별 이펙트 팔레트 (c=주색, hot=고열/하이라이트, deep=어두운 심도색)
export interface FxPalette { c: number; hot: number; deep: number; }
export const FX_PAL: Record<string, FxPalette> = {
  knight:    { c: 0x7fc4ff, hot: 0xf2fbff, deep: 0x2a6bd6 },
  skiskel:   { c: 0xffb23a, hot: 0xfff3c2, deep: 0xe0480a },
  archer:    { c: 0x8ff06a, hot: 0xf2ffd6, deep: 0x2f9a3a },
  frost:     { c: 0x7fd6ff, hot: 0xf0fcff, deep: 0x2a7fe0 },
  pyro:      { c: 0xff7a22, hot: 0xffeaa0, deep: 0xd4220a },
  mechanic:  { c: 0x55dcff, hot: 0xffffff, deep: 0x1a6aff },
  chrono:    { c: 0xa08cff, hot: 0xf0eaff, deep: 0x4a2ad0 },
  onepunch:  { c: 0xffc83a, hot: 0xffffff, deep: 0xff4a1a },
  bloodmage: { c: 0xff2a4a, hot: 0xffc4cc, deep: 0x8a0a22 },
  rift:      { c: 0xb46bff, hot: 0xf3e2ff, deep: 0x4a0a9a },
};
export const DEFAULT_PAL: FxPalette = { c: 0xffe14a, hot: 0xffffff, deep: 0xff8a1a };
export function palOf(ability: string): FxPalette { return FX_PAL[ability] ?? DEFAULT_PAL; }

const T = (id: string, char: string, title: string, desc: string, rarity: TraitRarity, max = 5): TraitDef => ({ id, char, title, desc, rarity, max });
/** 전설 스킬 — 골드 상자 전용, 최대 Lv3 (레벨마다 피해 +50% · 재사용 시간 감소) */
const LG = (id: string, char: string, title: string, desc: string): TraitDef => T(id, char, title, desc, "legendary", 3);

export const TRAITS: TraitDef[] = [
  // ───────── 수습 기사 ─────────
  T("kn_guard", "knight", "수호 강타 숙련", "수호 강타의 피해·범위 증가, 재사용 시간 감소", "rare"),
  T("kn_whirl", "knight", "회전 베기", "대검을 휘돌려 주변 전체를 두 번 벤다", "rare"),
  T("kn_wave", "knight", "검기 방출", "적을 관통하는 초승달 검기를 날린다 (Lv3·5 추가 발사)", "rare"),
  T("kn_bulwark", "knight", "철벽", "받는 피해 -8% · 피격 시 반격 충격파", "rare"),
  T("kn_quake", "knight", "대지 분쇄", "전방으로 땅을 갈라 암석 가시를 솟구치게 한다", "epic"),
  T("kn_judgment", "knight", "심판의 검", "하늘에서 빛의 대검이 떨어져 광역을 초토화한다", "epic"),
  LG("kn_l_aegis", "knight", "불멸의 성채", "받는 피해 -30% · 주기적으로 무적 성채를 전개하고, 끝날 때 성광 대폭발"),
  LG("kn_l_excalibur", "knight", "성검 엑스칼리버", "전방의 모든 것을 소멸시키는 초거대 빛의 검기를 방출한다"),
  LG("kn_l_crusade", "knight", "천상의 심판단", "하늘에서 성검이 쉴 새 없이 쏟아져 적을 꿰뚫고 폭발한다"),
  // ───────── 군인 ─────────
  T("so_ap", "skiskel", "철갑탄", "탄환 관통 +1 · 탄환 피해 +6%", "rare"),
  T("so_napalm", "skiskel", "네이팜", "수류탄 화염 장판의 범위·지속·피해 증가", "rare"),
  T("so_burst", "skiskel", "점사 훈련", "사격 시 확률로 2발을 추가 점사한다", "rare"),
  T("so_cluster", "skiskel", "집속 수류탄", "수류탄이 터진 뒤 자탄으로 분열해 연쇄 폭발", "rare"),
  T("so_rocket", "skiskel", "로켓 런처", "적을 추적하는 로켓을 발사한다 (Lv4 2연장)", "epic"),
  T("so_airstrike", "skiskel", "공습 요청", "적 밀집 지대를 가로지르는 융단 폭격을 요청한다", "epic"),
  LG("so_l_nuke", "skiskel", "전술 핵 타격", "적 밀집 지대에 전술 핵을 투하 — 버섯구름과 함께 일대가 증발한다"),
  LG("so_l_gunship", "skiskel", "건쉽 화력 지원", "상공을 선회하는 건쉽이 기관포와 105mm 포탄을 끊임없이 퍼붓는다"),
  LG("so_l_minigun", "skiskel", "미니건 폭주", "공격 속도 +60% · 탄환 관통 +3 · 사격마다 2발을 추가로 난사한다"),
  // ───────── 견습 궁수 ─────────
  T("ar_ricochet", "archer", "도탄 숙련", "화살 도탄 횟수 +1 · 화살 피해 +5%", "rare"),
  T("ar_eagle", "archer", "매의 눈", "치명타 확률 +7% (치명타 피해 2배)", "rare"),
  T("ar_split", "archer", "분열 화살", "화살이 적중하면 확률로 두 갈래로 갈라진다", "rare"),
  T("ar_explosive", "archer", "폭발 화살", "화살이 적중하면 확률로 폭발한다", "rare"),
  T("ar_gale", "archer", "질풍 화살", "모든 적을 꿰뚫는 거대한 바람 화살을 쏜다", "epic"),
  T("ar_rain", "archer", "화살비", "지정 지역에 화살 폭우를 쏟아붓는다", "epic"),
  LG("ar_l_storm", "archer", "천궁의 폭풍", "사방으로 유도 화살 16발을 끊임없이 쏟아낸다"),
  LG("ar_l_dragon", "archer", "용살의 화살", "전장을 관통하는 거대한 용의 화살 — 스친 적은 모두 폭발한다"),
  LG("ar_l_deadeye", "archer", "신궁의 경지", "치명타 +40% · 도탄 +3 · 화살 피해 증가 · 모든 화살이 명중 시 폭발"),
  // ───────── 빙설의 소환사 ─────────
  T("fr_nova", "frost", "절대 영도", "빙결 파동이 피해를 주고, 더 자주·더 오래 얼린다", "rare"),
  T("fr_shatter", "frost", "파쇄", "얼어붙은 적에게 피해 +10% · 처치 시 서리 폭발 강화", "rare"),
  T("fr_lance", "frost", "얼음 창", "적을 꿰뚫는 얼음 창을 발사한다 (Lv2·4 추가 발사)", "rare"),
  T("fr_spikes", "frost", "서리 가시", "적의 발밑에서 얼음 가시가 솟아 얼린다", "rare"),
  T("fr_blizzard", "frost", "눈보라", "주변을 휘감는 눈보라가 지속 피해와 둔화를 준다", "epic"),
  T("fr_comet", "frost", "빙하 혜성", "거대한 얼음 혜성이 떨어져 일대를 얼려버린다", "epic"),
  LG("fr_l_iceage", "frost", "빙하기", "전장의 모든 적을 통째로 얼리고 막대한 피해를 준다 (보스도 빙결)"),
  LG("fr_l_domain", "frost", "절대 영역", "주변이 영구 동토가 된다 — 들어온 적은 계속 얼어붙으며 부서진다"),
  LG("fr_l_lances", "frost", "천 개의 얼음창", "사방으로 모든 것을 관통하는 얼음창 12발을 난사한다"),
  // ───────── 화염술사 ─────────
  T("py_meteor", "pyro", "유성우", "메테오 피해 +20% (Lv2·4 메테오 개수 +1)", "rare"),
  T("py_ignite", "pyro", "점화", "모든 공격이 적을 불태워 지속 피해를 준다", "rare"),
  T("py_pillar", "pyro", "화염 기둥", "적의 발밑에서 화염 기둥이 분출한다", "rare"),
  T("py_ring", "pyro", "불의 고리", "몸에서 퍼져나가는 화염의 고리를 방출한다", "rare"),
  T("py_breath", "pyro", "화룡의 숨결", "전방 부채꼴로 화염 숨결을 내뿜는다", "epic"),
  T("py_phoenix", "pyro", "불사조", "모든 것을 관통해 날아가는 불사조를 소환한다", "epic"),
  LG("py_l_sun", "pyro", "태양 강림", "작은 태양을 떨어뜨려 일대를 증발시키고 불바다로 만든다"),
  LG("py_l_hell", "pyro", "지옥불 화신", "몸이 지옥불로 타올라 주변을 태우고, 처치한 적은 연쇄 폭발한다"),
  LG("py_l_apoc", "pyro", "종말의 유성우", "하늘이 무너진다 — 유성이 끊임없이 전장에 쏟아진다"),
  // ───────── 기계공학자 ─────────
  T("me_overclock", "mechanic", "오버클럭", "공격 속도 +8% · 포탑 연사 속도 증가", "rare"),
  T("me_missile", "mechanic", "미사일 포드", "유도탄 피해 +15% (Lv2·4 개수 +1, Lv3 폭발)", "rare"),
  T("me_tesla", "mechanic", "테슬라 코일", "적에서 적으로 튀는 연쇄 번개를 방전한다", "rare"),
  T("me_drone", "mechanic", "전투 드론", "주위를 선회하며 레이저를 쏘는 드론 (Lv3·5 추가)", "rare"),
  T("me_mine", "mechanic", "지뢰 살포", "지나간 자리에 근접 신관 지뢰를 설치한다", "epic"),
  T("me_orbital", "mechanic", "궤도 레이저", "위성 궤도에서 적을 쫓아가며 지지는 광선", "epic"),
  LG("me_l_sat", "mechanic", "섬멸 위성포", "초대형 위성포가 적을 추적하며 지면째로 녹여버린다"),
  LG("me_l_legion", "mechanic", "드론 군단", "전투 드론 8기가 추가로 전개되어 고속 레이저를 난사한다"),
  LG("me_l_storm", "mechanic", "초전도 폭풍", "끊임없는 연쇄 번개와 낙뢰가 주변의 모든 적을 감전시킨다"),
  // ───────── 시공의 방랑자 ─────────
  T("ch_stop", "chrono", "영원의 순간", "시간 정지 지속 +0.3초 · 재사용 시간 감소", "rare"),
  T("ch_echo", "chrono", "시간의 메아리", "공격이 확률로 0.5초 뒤 한 번 더 적중한다", "rare"),
  T("ch_hands", "chrono", "시계 바늘", "거대한 시침·분침이 주위를 돌며 적을 벤다", "rare"),
  T("ch_field", "chrono", "왜곡 영역", "시간이 느려지는 영역을 펼쳐 둔화·지속 피해", "rare"),
  T("ch_collapse", "chrono", "시간 붕괴", "시간 정지에 걸린 적들이 내파하며 큰 피해", "epic"),
  T("ch_rewind", "chrono", "되감기", "치명상을 입으면 시간을 되감아 체력을 회복한다", "epic", 3),
  LG("ch_l_world", "chrono", "정지된 세계", "보스를 포함한 모든 적의 시간을 5초간 멈춘다 · 멈춘 적에게 피해 2배"),
  LG("ch_l_paradox", "chrono", "시간 역설", "모든 공격이 과거와 미래에서 두 번 더 적중한다"),
  LG("ch_l_erase", "chrono", "존재 말소", "주변의 적을 시간선에서 지워버리고, 보스는 최대 체력을 깎아낸다"),
  // ───────── 원펀맨 ─────────
  T("op_wave", "onepunch", "충격 진동", "펀치 범위 +0.5 · 주먹이 전방 충격파를 날린다", "rare"),
  T("op_barrage", "onepunch", "연속 보통 펀치", "전방에 주먹 난타를 퍼붓는다", "rare"),
  T("op_leap", "onepunch", "낙하 강타", "점프 후 착지하면 지면이 터져나간다", "rare"),
  T("op_after", "onepunch", "잔상 난무", "눈에 보이지 않는 속도로 주변 적들 사이를 오가며 후려친다", "rare"),
  T("op_upper", "onepunch", "회오리 어퍼컷", "어퍼컷의 풍압이 회오리가 되어 적을 빨아들인 뒤 하늘로 날린다", "epic"),
  T("op_serious", "onepunch", "진심 펀치", "기를 모아 일직선의 모든 것을 날려버린다", "epic"),
  LG("op_l_one", "onepunch", "원 펀치", "보스조차 한 방 — 최대 체력의 25%를 날려버리는 필살의 일격 (Lv2 35% · Lv3 50%)"),
  LG("op_l_flurry", "onepunch", "진심 연속 펀치", "전방 일대를 초고속 주먹 세례로 갈아버린다"),
  LG("op_l_flip", "onepunch", "대지 뒤집기", "땅을 통째로 뒤집어 주변의 모든 적을 하늘로 날려버린다"),
  // ───────── 혈마법사 ─────────
  T("bl_bolt", "bloodmage", "선혈 탄환", "피의 사격 피해 +15% (Lv2·4 개수 +1)", "rare"),
  T("bl_nova", "bloodmage", "선혈 폭발", "처치한 적이 확률로 피의 폭발을 일으킨다", "rare"),
  T("bl_lance", "bloodmage", "혈창", "부채꼴로 피의 창을 쏘아 적을 꿰뚫는다", "rare"),
  T("bl_pool", "bloodmage", "피의 웅덩이", "발밑에 웅덩이를 만들어 적을 녹이고 체력을 흡수", "rare"),
  T("bl_bats", "bloodmage", "박쥐 떼", "적을 추적해 물어뜯는 흡혈 박쥐 떼를 소환한다", "epic"),
  T("bl_moon", "bloodmage", "붉은 달", "붉은 달이 떠올라 주변 모든 적의 피를 빨아들인다", "epic"),
  LG("bl_l_lord", "bloodmage", "불사의 진조", "모든 타격이 체력을 흡수 · 죽음에 이르면 완전 부활하며 피의 대폭발"),
  LG("bl_l_rain", "bloodmage", "핏빛 호우", "피의 비가 끝없이 내려 주변의 적을 녹이고 체력을 빨아들인다"),
  LG("bl_l_spear", "bloodmage", "처형의 혈창", "가장 강한 적에게 거대한 혈창을 내리꽂고 사방으로 혈창을 흩뿌린다"),
  // ───────── 차원파쇄자 ─────────
  T("ri_shatter", "rift", "파쇄 증폭", "균열 파쇄 피해 +20% · 폭발 범위 증가", "rare"),
  T("ri_fast", "rift", "균열 가속", "파쇄에 필요한 균열 수 -1", "rare", 3),
  T("ri_collapse", "rift", "붕괴 가속", "차원 붕괴에 필요한 처치 수 -4", "rare", 3),
  T("ri_blade", "rift", "차원 참격", "공간째 베어내는 거대한 참격선을 긋는다", "rare"),
  T("ri_storm", "rift", "균열 폭풍", "주변에 차원 참격이 무작위로 난무한다", "epic"),
  T("ri_void", "rift", "특이점", "적을 빨아들인 뒤 내파하는 특이점을 연다", "epic"),
  LG("ri_l_end", "rift", "종말의 일섬", "화면 전체를 가르는 참격 — 체력이 절반 이하인 적은 즉시 소멸한다"),
  LG("ri_l_hole", "rift", "초거대 특이점", "전장을 집어삼키는 블랙홀을 열어 모든 적을 빨아들인 뒤 내파시킨다"),
  LG("ri_l_lord", "rift", "균열의 지배자", "균열 파쇄 피해 3배 · 범위 대폭 증가 · 필요 균열 -2 · 차원 붕괴 처치 수 -8"),
];

export const TRAIT_BY_ID: Record<string, TraitDef> = Object.fromEntries(TRAITS.map((t) => [t.id, t]));
/** 캐릭터의 모든 특성(전설 포함) */
export function traitsFor(char: string): TraitDef[] { return TRAITS.filter((t) => t.char === char); }
/** 레벨업 선택지에 나오는 일반 스킬 특성(rare/epic) */
export function skillTraitsFor(char: string): TraitDef[] { return TRAITS.filter((t) => t.char === char && t.rarity !== "legendary"); }
/** 골드 상자 전용 전설 스킬 */
export function legendTraitsFor(char: string): TraitDef[] { return TRAITS.filter((t) => t.char === char && t.rarity === "legendary"); }
export function isTraitId(id: string): boolean { return id in TRAIT_BY_ID; }
