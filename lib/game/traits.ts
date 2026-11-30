// ---------------------------------------------------------------------------
// 캐릭터 전용 강화 특성 (데이터)
// - 각 캐릭터(ability)마다 서로 다른 특성 풀을 가진다. 효과 구현은 skills.ts(SkillRuntime).
// - 아이콘 일러스트는 app/_components/TraitIcons.tsx 가 id로 매핑한다.
// - 등급 규칙: common 은 공용 스탯(점프·공격력·공격속도)만 사용 → 캐릭터 스킬은 rare / epic,
//   legendary 는 골드 상자에서만 나오는 캐릭터 전용 '사기' 스킬(id 에 `_l_` 포함, 최대 Lv3).
// ---------------------------------------------------------------------------

export type TraitRarity = "common" | "rare" | "epic" | "legendary";
/**
 * max  = 최대 레벨(모든 특성 Lv8 — Lv8 도달 시 '각성')
 * base = 원래 설계된 최대 레벨. 특성 고유 공식은 base 까지만 오르고(밸런스 유지),
 *        그 이후 레벨(base+1 ~ 7)은 '숙련'(해당 특성 피해 +15% · 재사용 -6%/Lv), Lv8 은 각성.
 */
export interface TraitDef { id: string; char: string; title: string; desc: string; rarity: TraitRarity; max: number; base: number; }
export const EVO_LV = 8;
/** 전설 특성 전용 — Lv9 초월 수련, Lv10 '초월'(각성을 넘어선 최종 형태) */
export const TRANS_LV = 10;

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

const T = (id: string, char: string, title: string, desc: string, rarity: TraitRarity, base = 5): TraitDef => ({ id, char, title, desc, rarity, max: EVO_LV, base });
/** 전설 스킬 — 골드 상자 전용, 고유 Lv3 (레벨마다 피해 +50% · 재사용 시간 감소) → Lv8 각성 → Lv10 초월 */
const LG = (id: string, char: string, title: string, desc: string): TraitDef => ({ ...T(id, char, title, desc, "legendary", 3), max: TRANS_LV });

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
  T("op_barrage", "onepunch", "건틀릿 난타", "전방에 주먹 난타를 퍼붓는다", "rare"),
  T("op_leap", "onepunch", "낙하 강타", "점프 후 착지하면 지면이 터져나간다", "rare"),
  T("op_after", "onepunch", "잔상 난무", "눈에 보이지 않는 속도로 주변 적들 사이를 오가며 후려친다", "rare"),
  T("op_upper", "onepunch", "회오리 어퍼컷", "어퍼컷의 풍압이 회오리가 되어 적을 빨아들인 뒤 하늘로 날린다", "epic"),
  T("op_serious", "onepunch", "패왕권", "기를 모아 일직선의 모든 것을 날려버린다", "epic"),
  LG("op_l_one", "onepunch", "절대 일격", "보스조차 한 방 — 최대 체력의 25%를 날려버리는 필살의 일격 (Lv2 35% · Lv3 50%)"),
  LG("op_l_flurry", "onepunch", "패왕 연권", "전방 일대를 초고속 주먹 세례로 갈아버린다"),
  LG("op_l_flip", "onepunch", "지각 붕괴", "주먹으로 내리친 대지가 통째로 솟구쳐 주변의 모든 적을 하늘로 날려버린다"),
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

  // ═══════════ 추가 전설(캐릭터당 3종) ═══════════
  LG("kn_l_valkyrie", "knight", "발키리 강하", "빛의 날개로 하늘 높이 솟구친 뒤 적진 한가운데로 내리꽂혀 십자 성광과 검기 8줄기를 터뜨린다"),
  LG("kn_l_pillars", "knight", "성역의 열두 기둥", "주위에 빛의 기둥 12개가 시계방향으로 차례차례 솟고, 마지막에 중앙으로 모여 대폭발한다"),
  LG("kn_l_blades", "knight", "성검 호위진", "빛의 성검 6자루가 몸 주위를 끊임없이 돌며 닿는 적을 베어낸다"),
  LG("so_l_artillery", "skiskel", "포병 일제 사격", "후방 포병대에 좌표를 불러 155mm 포탄 세 줄을 적진 깊숙이까지 걸어가며 쏟아붓는다"),
  LG("so_l_railgun", "skiskel", "전술 레일건", "전자기 충전 후 극초음속 탄을 발사 — 일직선상의 모든 것을 관통하고 궤적을 따라 폭발한다"),
  LG("so_l_drones", "skiskel", "자폭 드론 편대", "자폭 드론 8기를 띄워 적을 하나씩 추적해 들이받고 폭발시킨다"),
  LG("ar_l_sky", "archer", "천공 낙화살", "하늘로 쏜 화살 한 발이 수십 발로 갈라져 넓은 지역에 화살 폭우가 내린다"),
  LG("ar_l_tempest", "archer", "폭풍의 화살진", "회오리 화살 3발이 나선으로 퍼지며 적을 휘감아 갈가리 찢는다"),
  LG("ar_l_hunt", "archer", "사냥꾼의 표식", "가장 강한 적 5마리에 표식을 새긴 뒤 하늘에서 황금 화살로 꿰뚫는다 — 빈사의 적은 즉시 처치"),
  LG("fr_l_glacier", "frost", "빙하 붕괴", "전방으로 거대한 빙벽이 솟아 적을 얼린 뒤, 빙벽이 무너지며 한 번 더 산산이 부순다"),
  LG("fr_l_aurora", "frost", "오로라 장막", "하늘에서 오로라 장막이 내려와 주변 모든 적을 얼리고 계속 피해를 준다"),
  LG("fr_l_wyrm", "frost", "빙룡 강림", "얼음 비늘의 빙룡이 전장을 휘감아 날며 닿는 모든 적을 얼려 부순다"),
  LG("py_l_dragon", "pyro", "화염룡 소환", "화염룡이 몸 주위를 세 바퀴 휘감아 돌며 모든 것을 불태운다"),
  LG("py_l_nova", "pyro", "초신성", "작은 별을 압축했다가 폭발시켜 거대한 화염 파동으로 주변을 소멸시킨다"),
  LG("py_l_volcano", "pyro", "화산 분화", "적진 한가운데 화산을 솟게 해 용암탄을 사방으로 쏟아내고 용암 바다를 남긴다"),
  LG("me_l_mech", "mechanic", "강습 포탑 투하", "궤도에서 강습 포탑을 투하 — 착지 충격 후 6초간 주변 적에게 쌍열 레이저를 난사한다"),
  LG("me_l_emp", "mechanic", "EMP 폭풍", "전자기 펄스를 방출해 주변 모든 적을 기절시키고 연쇄 방전으로 지진다"),
  LG("me_l_swarm", "mechanic", "나노 스웜", "나노봇 구름이 곁을 따라다니며 닿는 적을 갉아먹는다"),
  LG("ch_l_echoes", "chrono", "과거의 잔영", "과거의 자신 4명을 불러내 적진을 사방에서 동시에 베어 가른다"),
  LG("ch_l_clock", "chrono", "천체 시계", "발밑에 거대한 시계판을 펼쳐 시침·분침이 한 바퀴 돌며 베고, 정각에 시간 폭발을 일으킨다"),
  LG("ch_l_haste", "chrono", "가속된 시간", "자신의 시간만 빨라진다 — 공격 속도 대폭 증가 · 4초마다 시간 파동으로 주변 적을 느리게 하고 피해"),
  LG("op_l_meteor", "onepunch", "유성 낙하 정권", "하늘 높이 뛰어올라 유성처럼 적진에 떨어지며 대지를 함몰시킨다"),
  LG("op_l_vacuum", "onepunch", "진공 정권", "허공을 내질러 거대한 진공 주먹 5발이 부채꼴로 모든 것을 꿰뚫는다"),
  LG("op_l_clap", "onepunch", "쌍장 파천", "두 손바닥을 맞부딪쳐 좌우로 대지를 가르는 충격파를 일으키고 주변을 날려버린다"),
  LG("bl_l_eclipse", "bloodmage", "핏빛 일식", "핏빛 달이 해를 가리며 주변 모든 적이 피를 흘리고, 흘린 피는 체력으로 흡수된다"),
  LG("bl_l_thorns", "bloodmage", "혈가시 숲", "발밑에서 피의 가시가 세 겹 고리로 퍼져 솟구친다"),
  LG("bl_l_wraith", "bloodmage", "혈귀 소환", "혈귀가 적 8마리 사이를 번개처럼 오가며 베고, 벨 때마다 체력을 흡수한다"),
  LG("ri_l_mirror", "rift", "차원 거울", "주위에 차원 거울 6개를 열어 중심을 가로지르는 공허 광선을 일제히 쏜다"),
  LG("ri_l_star", "rift", "공허의 별", "공허의 별이 떨어져 검은 폭발을 일으키고 주변에 균열을 흩뿌린다"),
  LG("ri_l_storm", "rift", "차원검 난무", "주변 적 사이를 차원검이 12번 연달아 가로지르며 벨 때마다 균열을 남긴다"),
];

export const TRAIT_BY_ID: Record<string, TraitDef> = Object.fromEntries(TRAITS.map((t) => [t.id, t]));

// ---------------------------------------------------------------------------
// 각성(Lv8) — 특성의 개요(무엇을 하는 스킬인지)는 그대로, 그 개요를 한 단계 끌어올린 상위 형태.
// 발동형(액티브): 피해 ×1.6 · 재사용 -25% · 시전마다 한 번 더 연속 발동 + 캐릭터 고유 각성색 이펙트.
// 상시형(패시브): 캐릭터 기본 공격 피해 +35%(각성색 이펙트) + 특성별 추가 수치(아래 extra).
// ---------------------------------------------------------------------------
/** 주기적으로 '발동'하는 특성(재사용 대기시간이 있는 스킬) — skills.ts tick id 기준 */
export const ACTIVE_TRAITS = new Set<string>([
  "kn_whirl", "kn_wave", "kn_quake", "kn_judgment", "kn_l_aegis", "kn_l_excalibur", "kn_l_crusade",
  "so_rocket", "so_airstrike", "so_l_nuke", "so_l_gunship",
  "ar_gale", "ar_rain", "ar_l_storm", "ar_l_dragon",
  "fr_lance", "fr_spikes", "fr_blizzard", "fr_comet", "fr_l_iceage", "fr_l_domain", "fr_l_lances",
  "py_pillar", "py_ring", "py_breath", "py_phoenix", "py_l_sun", "py_l_hell", "py_l_apoc",
  "me_tesla", "me_mine", "me_orbital", "me_l_sat", "me_l_storm",
  "ch_field", "ch_l_world", "ch_l_erase",
  "op_barrage", "op_serious", "op_after", "op_upper", "op_l_one", "op_l_flurry", "op_l_flip",
  "bl_lance", "bl_pool", "bl_bats", "bl_moon", "bl_l_rain", "bl_l_spear",
  "ri_blade", "ri_storm", "ri_void", "ri_l_end", "ri_l_hole",
  // 추가 전설(ch_l_haste 만 상시형)
  "kn_l_valkyrie", "kn_l_pillars", "kn_l_blades", "so_l_artillery", "so_l_railgun", "so_l_drones",
  "ar_l_sky", "ar_l_tempest", "ar_l_hunt", "fr_l_glacier", "fr_l_aurora", "fr_l_wyrm",
  "py_l_dragon", "py_l_nova", "py_l_volcano", "me_l_mech", "me_l_emp", "me_l_swarm",
  "ch_l_echoes", "ch_l_clock", "op_l_meteor", "op_l_vacuum", "op_l_clap",
  "bl_l_eclipse", "bl_l_thorns", "bl_l_wraith", "ri_l_mirror", "ri_l_star", "ri_l_storm",
]);
/** 캐릭터별 각성 이펙트 색 — 기본 팔레트와 확연히 다른 '상위 속성' 색 */
export const EVO_COLOR: Record<string, number> = {
  knight: 0xffd66b,   // 성광(금)
  skiskel: 0x7fe8ff,  // 플라즈마(청백)
  archer: 0xfff07a,   // 태양 화살(황금)
  frost: 0xc4a2ff,    // 극광(보라)
  pyro: 0x5fb4ff,     // 청염
  mechanic: 0xff5ad8, // 오버로드(마젠타)
  chrono: 0xffd98a,   // 황금 시간
  onepunch: 0xff3a3a, // 진홍
  bloodmage: 0x9b5cff,// 흑혈(보라)
  rift: 0x5affd2,     // 공허(청록)
};
export interface TraitEvo { title: string; flavor: string; extra?: string; }
const E = (title: string, flavor: string, extra?: string): TraitEvo => ({ title, flavor, extra });
export const TRAIT_EVO: Record<string, TraitEvo> = {
  // 수습 기사
  kn_guard: E("성역 강타", "수호 강타가 성광의 결계 파동이 되어 퍼진다"),
  kn_whirl: E("폭풍 검무", "대검 회전이 성광을 두르고 폭풍처럼 연달아 휘몰아친다"),
  kn_wave: E("천월 검기", "초승달 검기가 금빛으로 벼려져 연속으로 쏟아진다"),
  kn_bulwark: E("불괴의 성벽", "철벽이 무너지지 않는 성벽이 된다", "받는 피해 추가 -10%"),
  kn_quake: E("대지 붕괴", "갈라진 대지에서 성광 암석이 두 번 솟구친다"),
  kn_judgment: E("최후의 심판", "빛의 대검이 연이어 두 자루 내리꽂힌다"),
  kn_l_aegis: E("신성 불멸 성채", "무적 성채가 더 자주 전개되고 성광 대폭발이 두 번 일어난다"),
  kn_l_excalibur: E("진·성검 해방", "엑스칼리버의 검기가 연속 두 번 전장을 가른다"),
  kn_l_crusade: E("천상 성전", "하늘의 성검이 금빛 폭우가 되어 쏟아진다"),
  // 군인
  so_ap: E("열화우라늄탄", "철갑탄이 장갑째로 꿰뚫는 탄으로 바뀐다", "탄환 관통 추가 +2"),
  so_napalm: E("백린 네이팜", "수류탄 화염이 꺼지지 않는 백린탄으로 타오른다"),
  so_burst: E("정예 사수", "점사가 정예 사수의 정밀 연사로 숙련된다"),
  so_cluster: E("연쇄 집속탄", "자탄이 플라즈마로 달아올라 연쇄 폭발한다"),
  so_rocket: E("플라즈마 로켓", "추적 로켓이 플라즈마 탄두로 연속 발사된다"),
  so_airstrike: E("이중 융단 폭격", "공습이 두 차례 연속으로 전장을 쓸어버린다"),
  so_l_nuke: E("열핵 타격", "전술 핵이 열핵탄두가 되어 연이어 투하된다"),
  so_l_gunship: E("중무장 건쉽", "건쉽의 기관포와 포격이 플라즈마탄으로 강화된다"),
  so_l_minigun: E("플라즈마 개틀링", "미니건이 과열을 모르는 플라즈마 개틀링이 된다", "공격 속도 ×1.25 · 관통 추가 +2"),
  // 견습 궁수
  ar_ricochet: E("무한 도탄", "화살이 멈추지 않고 적과 적 사이를 튕겨 다닌다", "도탄 추가 +2"),
  ar_eagle: E("천리안", "매의 눈이 약점을 꿰뚫어 보는 천리안이 된다", "치명타 확률 추가 +10%"),
  ar_split: E("만개 화살", "갈라지는 화살이 꽃처럼 만개한다"),
  ar_explosive: E("작렬 화살", "폭발 화살이 태양빛으로 작렬한다"),
  ar_gale: E("태풍 화살", "바람 화살이 태풍이 되어 연달아 관통한다"),
  ar_rain: E("하늘을 덮는 화살비", "화살비가 두 번 연속 하늘을 뒤덮는다"),
  ar_l_storm: E("천궁 폭풍우", "유도 화살 폭풍이 황금빛 폭풍우로 쏟아진다"),
  ar_l_dragon: E("진룡의 화살", "용의 화살이 두 마리 진룡이 되어 전장을 꿰뚫는다"),
  ar_l_deadeye: E("신궁 각성", "신궁의 경지를 넘어선다", "치명타 확률 추가 +10%"),
  // 빙설의 소환사
  fr_nova: E("절대 영도·극", "빙결 파동이 극광을 머금어 모든 것을 얼린다"),
  fr_shatter: E("빙결 파쇄", "얼어붙은 적이 극광 결정으로 산산이 부서진다"),
  fr_lance: E("극광 얼음창", "얼음 창이 극광 창이 되어 연속으로 날아간다"),
  fr_spikes: E("빙관 가시", "서리 가시가 거대한 빙관이 되어 두 번 솟는다"),
  fr_blizzard: E("극지 폭풍설", "눈보라가 극지의 폭풍설로 거세진다"),
  fr_comet: E("쌍둥이 빙하 혜성", "빙하 혜성이 연달아 두 개 떨어진다"),
  fr_l_iceage: E("영겁의 빙하기", "빙하기가 두 번 연속 전장을 덮는다"),
  fr_l_domain: E("영구 동토 군림", "절대 영역이 극광의 동토가 되어 더 혹독해진다"),
  fr_l_lances: E("만 개의 얼음창", "얼음창 난사가 극광 창의 연속 난사가 된다"),
  // 화염술사
  py_meteor: E("청염 유성우", "메테오가 청염으로 타올라 더 뜨겁게 떨어진다"),
  py_ignite: E("업화 점화", "점화의 불길이 꺼지지 않는 업화가 된다"),
  py_pillar: E("청염 화주", "화염 기둥이 청염 기둥이 되어 연달아 분출한다"),
  py_ring: E("겁화의 고리", "불의 고리가 두 겹의 청염 고리로 퍼진다"),
  py_breath: E("진룡의 숨결", "화룡의 숨결이 청염 숨결로 두 번 몰아친다"),
  py_phoenix: E("청염 불사조", "불사조가 청염 불사조가 되어 연이어 날아오른다"),
  py_l_sun: E("쌍태양 강림", "태양이 연이어 두 번 떨어져 일대를 증발시킨다"),
  py_l_hell: E("업화 화신", "지옥불 화신의 오라가 청염 업화로 타오른다"),
  py_l_apoc: E("멸세의 유성우", "종말의 유성이 청염을 두르고 더 거세게 쏟아진다"),
  // 기계공학자
  me_overclock: E("오버로드", "오버클럭의 한계를 풀어 과부하로 구동한다", "공격 속도 ×1.25"),
  me_missile: E("다탄두 미사일 포드", "유도탄이 과부하 탄두로 개조된다"),
  me_tesla: E("뇌전 증폭 코일", "연쇄 번개가 증폭되어 두 번 연속 방전된다"),
  me_drone: E("강습 드론 편대", "전투 드론이 과부하 레이저로 무장한다"),
  me_mine: E("지뢰 지대", "지뢰 살포가 두 배로 촘촘한 지뢰 지대가 된다"),
  me_orbital: E("쌍궤도 레이저", "궤도 레이저가 연달아 두 줄기 내려온다"),
  me_l_sat: E("궤도 섬멸 포대", "섬멸 위성포가 연속 두 번 지면을 녹인다"),
  me_l_legion: E("드론 대군단", "드론 군단 전체가 과부하 레이저로 무장한다"),
  me_l_storm: E("초전도 대폭풍", "초전도 폭풍이 과부하 낙뢰로 거세진다"),
  // 시공의 방랑자
  ch_stop: E("영겁의 순간", "시간 정지가 황금빛 영겁의 순간이 된다"),
  ch_echo: E("무한 메아리", "시간의 메아리가 황금빛으로 더 강하게 울린다"),
  ch_hands: E("황금 시계 바늘", "시계 바늘이 황금 바늘이 되어 더 깊게 벤다"),
  ch_field: E("시간 소용돌이", "왜곡 영역이 연달아 두 번 펼쳐진다"),
  ch_collapse: E("시간 대붕괴", "멈춘 적들의 내파가 황금빛 대붕괴로 커진다"),
  ch_rewind: E("운명 역행", "되감기가 운명 자체를 거스른다"),
  ch_l_world: E("완전 정지 세계", "세계의 시간이 연이어 두 번 멈춘다"),
  ch_l_paradox: E("무한 역설", "과거와 미래의 타격이 황금빛 역설로 강해진다"),
  ch_l_erase: E("완전 말소", "존재 말소가 두 번 연속 시간선을 지운다"),
  // 원펀맨
  op_wave: E("진동 파쇄", "충격 진동이 대지를 부수는 파쇄파가 된다", "펀치 범위 추가 +1"),
  op_barrage: E("초고속 난타", "건틀릿 난타가 진홍빛 초고속 난타로 두 번 몰아친다"),
  op_leap: E("운석 낙하 강타", "착지 충격이 운석 낙하처럼 커진다"),
  op_after: E("신속 잔상 난무", "잔상 난무가 두 번 연속 휘몰아친다"),
  op_upper: E("대회오리 어퍼컷", "회오리 어퍼컷이 연달아 두 번 하늘을 가른다"),
  op_serious: E("패왕권·극", "패왕권이 두 번 연속 일직선을 날려버린다"),
  op_l_one: E("절대 일격·극", "필살의 일격이 두 번 연속 작렬한다"),
  op_l_flurry: E("패왕 연권·극", "주먹 세례가 진홍빛으로 연달아 몰아친다"),
  op_l_flip: E("대지 전복", "지각 붕괴가 두 번 연속 일어난다"),
  // 혈마법사
  bl_bolt: E("흑혈 탄환", "선혈 탄환이 흑혈로 응축된다"),
  bl_nova: E("혈해 폭발", "피의 폭발이 흑혈의 혈해로 번진다"),
  bl_lance: E("혈창 난무", "혈창 부채가 두 번 연속 쏟아진다"),
  bl_pool: E("피의 늪", "피의 웅덩이가 흑혈의 늪으로 연달아 번진다"),
  bl_bats: E("흡혈 박쥐 대군", "박쥐 떼가 흑혈 대군이 되어 두 번 몰려든다"),
  bl_moon: E("쌍홍월", "붉은 달이 연이어 두 번 떠오른다"),
  bl_l_lord: E("진조 각성", "불사의 진조가 흑혈의 힘에 완전히 눈뜬다"),
  bl_l_rain: E("혈해 폭우", "핏빛 호우가 흑혈 폭우로 거세진다"),
  bl_l_spear: E("멸혈 처형창", "처형의 혈창이 연달아 두 번 내리꽂힌다"),
  // 차원파쇄자
  ri_shatter: E("차원 파쇄 극대화", "균열 파쇄가 공허를 머금어 폭발한다", "파쇄 피해 ×1.5 · 폭발 범위 +1"),
  ri_fast: E("균열 폭주", "균열이 폭주하며 더 빨리 파쇄된다", "필요 균열 추가 -1"),
  ri_collapse: E("붕괴 폭주", "차원 붕괴가 더 빨리 차오른다", "붕괴 필요 처치 수 추가 -4"),
  ri_blade: E("공간 절단", "차원 참격이 공간째 두 번 연속 잘라낸다"),
  ri_storm: E("균열 대폭풍", "참격 난무가 공허의 대폭풍으로 거세진다"),
  ri_void: E("이중 특이점", "특이점이 연이어 두 개 열린다"),
  ri_l_end: E("종말의 쌍섬", "종말의 일섬이 두 번 연속 화면을 가른다"),
  ri_l_hole: E("사건의 지평선", "초거대 특이점이 연이어 두 번 열린다"),
  ri_l_lord: E("균열의 절대자", "균열의 지배자를 넘어선 절대자가 된다", "파쇄 피해 추가 ×1.3"),
  // 추가 전설
  kn_l_valkyrie: E("천상 발키리", "성광 날개의 강하가 연이어 두 번 내리꽂힌다"),
  kn_l_pillars: E("성역의 스물네 기둥", "빛의 기둥이 성광을 두르고 두 바퀴 연달아 솟는다"),
  kn_l_blades: E("성광 검륜", "호위 성검이 성광으로 벼려져 더 빠르게 돈다"),
  so_l_artillery: E("플라즈마 포격", "포병대의 포탄이 플라즈마 탄두로 바뀌어 두 번 쏟아진다"),
  so_l_railgun: E("이중 레일건", "레일건이 플라즈마 탄으로 연속 두 번 발사된다"),
  so_l_drones: E("플라즈마 자폭 편대", "자폭 드론이 플라즈마 탄두를 싣고 두 번 출격한다"),
  ar_l_sky: E("태양의 낙화살", "하늘의 화살비가 황금빛으로 두 번 쏟아진다"),
  ar_l_tempest: E("황금 폭풍진", "회오리 화살이 황금빛 폭풍이 되어 두 번 몰아친다"),
  ar_l_hunt: E("신의 사냥", "황금 화살의 처형이 두 번 연달아 내리꽂힌다"),
  fr_l_glacier: E("극광 빙하 붕괴", "극광 빙벽이 연이어 두 번 솟아 무너진다"),
  fr_l_aurora: E("극야의 장막", "오로라 장막이 극광으로 짙어져 두 번 내려온다"),
  fr_l_wyrm: E("극광 빙룡", "극광 비늘의 빙룡 두 마리가 연이어 날아오른다"),
  py_l_dragon: E("청염룡", "화염룡이 청염룡이 되어 두 번 휘감는다"),
  py_l_nova: E("청색 초신성", "초신성이 청염으로 타올라 두 번 폭발한다"),
  py_l_volcano: E("청염 화산", "화산이 청염을 뿜으며 두 번 분화한다"),
  me_l_mech: E("과부하 강습 포탑", "강습 포탑이 과부하 레이저로 무장해 두 기 투하된다"),
  me_l_emp: E("과부하 EMP", "EMP가 과부하로 두 번 연속 방출된다"),
  me_l_swarm: E("과부하 나노 스웜", "나노 구름이 과부하로 더 거세게 갉아먹는다"),
  ch_l_echoes: E("황금 잔영", "과거의 잔영이 황금빛으로 두 번 소환된다"),
  ch_l_clock: E("황금 천체 시계", "천체 시계가 황금빛으로 두 번 돈다"),
  ch_l_haste: E("시간 질주", "자신의 시간이 한계까지 가속된다", "공격 속도 추가 ×1.25"),
  op_l_meteor: E("진홍 유성 정권", "유성 낙하가 진홍빛으로 두 번 내리꽂힌다"),
  op_l_vacuum: E("진공 정권·극", "진공 주먹이 진홍빛으로 두 번 몰아친다"),
  op_l_clap: E("쌍장 파천·극", "쌍장 파천이 두 번 연속 대지를 가른다"),
  bl_l_eclipse: E("흑혈 일식", "핏빛 일식이 흑혈로 짙어져 두 번 드리운다"),
  bl_l_thorns: E("흑혈 가시 숲", "혈가시 숲이 흑혈로 두 번 솟는다"),
  bl_l_wraith: E("흑혈귀", "혈귀가 흑혈귀가 되어 두 번 휘몰아친다"),
  ri_l_mirror: E("공허의 만화경", "차원 거울이 공허를 머금고 두 번 열린다"),
  ri_l_star: E("공허의 쌍성", "공허의 별이 연이어 두 개 떨어진다"),
  ri_l_storm: E("차원검 대난무", "차원검 난무가 공허를 두르고 두 번 휘몰아친다"),
};
// ---------------------------------------------------------------------------
// 초월(전설 Lv10) — 각성을 넘어선 최종 형태. 개요는 그대로, 규모·연출이 전장 단위로 커진다.
// 발동형: 피해 추가 ×1.5 · 재사용 추가 -20% · 시전마다 두 번 연속 재발동(총 3회) · 시전 시 초월 강림(주변 초월 폭발)
// 상시형: 기본 공격 피해 추가 ×1.5 · 5초마다 초월 공명 폭발 + 특성별 추가 수치
// 초월 중에는 발밑에 초월 문장이 돌고, 이펙트가 초월색으로 더 크고 밝아진다.
// ---------------------------------------------------------------------------
/** 캐릭터별 초월 이펙트 색 — 각성색보다 한층 눈부신 백열 계열 */
export const TRANS_COLOR: Record<string, number> = {
  knight: 0xfff1b8,   // 백금 성광
  skiskel: 0x9ffcff,  // 이온 섬광
  archer: 0xfffbd0,   // 일륜(日輪)
  frost: 0xe8d8ff,    // 성운 극광
  pyro: 0xd8f0ff,     // 백염
  mechanic: 0xffb8f4, // 특이점 과부하
  chrono: 0xfff0c0,   // 영겁의 금
  onepunch: 0xffb04a, // 황금 진홍
  bloodmage: 0xff7ab0,// 진조의 혈광
  rift: 0xb8fff0,     // 차원 백광
};
export interface TraitTrans { title: string; flavor: string; extra?: string; }
const X = (title: string, flavor: string, extra?: string): TraitTrans => ({ title, flavor, extra });
export const TRAIT_TRANS: Record<string, TraitTrans> = {
  kn_l_aegis: X("천공 성역 아이기스", "무적 성채가 하늘까지 솟는 성역이 되어 세 번 폭발한다"),
  kn_l_excalibur: X("성검 엑스칼리버·천멸", "하늘을 가르는 성검의 빛이 세 번 연속 전장을 소멸시킨다"),
  kn_l_crusade: X("신의 성전", "천상의 성검이 백금빛 성전이 되어 하늘을 뒤덮는다"),
  so_l_nuke: X("종말 열핵 연쇄", "열핵탄두 세 발이 연달아 떨어져 지평선까지 증발시킨다"),
  so_l_gunship: X("천공 요새 건쉽", "건쉽이 이온 포격을 퍼붓는 하늘의 요새가 된다"),
  so_l_minigun: X("이온 섬멸 개틀링", "개틀링이 이온 섬광을 쏟아내는 섬멸 병기가 된다", "공격 속도 추가 ×1.2 · 관통 추가 +3"),
  ar_l_storm: X("일륜 천궁폭풍", "태양을 두른 유도 화살 폭풍이 세 번 몰아친다"),
  ar_l_dragon: X("천룡 강림의 화살", "세 마리 천룡의 화살이 전장을 꿰뚫고 폭발한다"),
  ar_l_deadeye: X("신궁 초월", "모든 화살이 일륜의 빛을 두른 신의 화살이 된다", "치명타 확률 추가 +15%"),
  fr_l_iceage: X("절대 영겁 빙하기", "성운 극광의 빙하기가 세 번 연속 세계를 얼린다"),
  fr_l_domain: X("극광 성역", "절대 영역이 성운 극광의 성역이 되어 모든 것을 부순다"),
  fr_l_lances: X("성운 얼음창 폭풍", "극광 얼음창이 성운처럼 세 번 쏟아진다"),
  py_l_sun: X("삼태양 대강림", "백염의 태양 셋이 연이어 떨어져 대지를 증발시킨다"),
  py_l_hell: X("백염 화신", "지옥불 화신이 모든 것을 태우는 백염의 화신이 된다"),
  py_l_apoc: X("천지개벽 유성우", "백염 유성이 하늘을 가득 메워 쏟아진다"),
  me_l_sat: X("특이점 위성 포대", "위성포가 특이점 광선을 세 번 연속 내리꽂는다"),
  me_l_legion: X("무한 드론 성단", "드론 군단이 특이점 과부하 레이저로 무장한다"),
  me_l_storm: X("초전도 뇌신", "초전도 폭풍이 뇌신의 낙뢰가 되어 몰아친다"),
  ch_l_world: X("영겁 정지", "세계의 시간이 세 번 연속 영겁 속에 멈춘다"),
  ch_l_paradox: X("영겁 역설", "과거와 미래의 모든 타격이 영겁의 금빛으로 겹친다"),
  ch_l_erase: X("시간선 소거", "존재 말소가 세 번 연속 시간선을 통째로 지운다"),
  op_l_one: X("진·절대 일격", "필살의 일격이 세 번 연속 작렬해 하늘까지 갈라놓는다"),
  op_l_flurry: X("무한 패왕 연권", "황금 진홍의 주먹 세례가 끝없이 몰아친다"),
  op_l_flip: X("천지 전복", "대지가 세 번 연속 뒤집혀 하늘로 치솟는다"),
  bl_l_lord: X("진조 초월", "불사의 진조가 혈광을 두른 초월자가 된다"),
  bl_l_rain: X("혈광 대폭우", "핏빛 호우가 혈광의 대폭우가 되어 쏟아진다"),
  bl_l_spear: X("진조의 처형창", "처형의 혈창이 세 번 연속 내리꽂힌다"),
  ri_l_end: X("종말의 삼섬", "종말의 일섬이 세 번 연속 세계를 가른다"),
  ri_l_hole: X("차원 붕괴 특이점", "초거대 특이점이 세 번 연속 열려 전장을 삼킨다"),
  ri_l_lord: X("균열의 창조주", "균열의 절대자를 넘어 차원을 창조하는 자가 된다", "파쇄 피해 추가 ×1.5"),
  // 추가 전설
  kn_l_valkyrie: X("신들의 황혼 · 발키리", "백금 날개의 발키리가 세 번 연속 하늘에서 내리꽂힌다"),
  kn_l_pillars: X("천상 성역", "백금빛 기둥이 성역을 이루어 세 바퀴 솟는다"),
  kn_l_blades: X("천검 성륜", "백금 성검 성륜이 전장을 베어 가른다"),
  so_l_artillery: X("이온 포병 군단", "이온 포탄 세 차례 일제 사격이 지평선을 갈아엎는다"),
  so_l_railgun: X("궤도 레일 캐논", "이온 레일 캐논이 세 번 연속 전장을 관통한다"),
  so_l_drones: X("이온 자폭 군단", "이온 자폭 드론 군단이 세 번 출격한다"),
  ar_l_sky: X("일륜의 낙화살", "일륜의 화살비가 하늘을 메워 세 번 쏟아진다"),
  ar_l_tempest: X("일륜 폭풍진", "일륜의 회오리 화살이 세 번 전장을 휩쓴다"),
  ar_l_hunt: X("신궁의 심판", "일륜의 화살이 세 번 연속 강적을 꿰뚫는다"),
  fr_l_glacier: X("성운 빙하 붕괴", "성운 극광의 빙벽이 세 번 솟아 세계를 가른다"),
  fr_l_aurora: X("성운 오로라", "성운의 오로라가 세 번 내려와 모든 것을 얼린다"),
  fr_l_wyrm: X("성운 빙룡왕", "성운의 빙룡왕이 세 번 전장을 휘감는다"),
  py_l_dragon: X("백염 용왕", "백염 용왕이 세 번 휘감아 모든 것을 태운다"),
  py_l_nova: X("백색 초신성", "백염의 초신성이 세 번 연속 폭발한다"),
  py_l_volcano: X("백염 대분화", "백염 화산이 세 번 대분화해 대지를 녹인다"),
  me_l_mech: X("특이점 강습 포대", "특이점 레이저 포탑 세 기가 투하된다"),
  me_l_emp: X("특이점 펄스", "특이점 펄스가 세 번 연속 전장을 마비시킨다"),
  me_l_swarm: X("특이점 스웜", "나노 구름이 특이점 과부하로 모든 것을 갉아먹는다"),
  ch_l_echoes: X("영겁의 잔영", "영겁의 잔영이 세 번 소환되어 적진을 가른다"),
  ch_l_clock: X("영겁의 천체 시계", "영겁의 시계가 세 번 돌아 시간을 폭발시킨다"),
  ch_l_haste: X("영겁 가속", "시간 그 자체를 앞질러 달린다", "공격 속도 추가 ×1.2"),
  op_l_meteor: X("천붕 유성 정권", "황금 진홍의 유성 정권이 세 번 대지를 함몰시킨다"),
  op_l_vacuum: X("진공 정권·천", "황금 진홍의 진공 주먹이 세 번 하늘까지 꿰뚫는다"),
  op_l_clap: X("쌍장 개벽", "손바닥이 세 번 맞부딪쳐 하늘과 땅이 갈라진다"),
  bl_l_eclipse: X("진조의 일식", "진조의 혈광 일식이 세 번 드리운다"),
  bl_l_thorns: X("진조의 가시 왕관", "혈광 가시 숲이 세 번 솟아 전장을 꿰뚫는다"),
  bl_l_wraith: X("진조의 혈귀", "진조의 혈귀가 세 번 휘몰아친다"),
  ri_l_mirror: X("무한 차원 거울", "무한의 거울이 세 번 열려 공허 광선을 쏟는다"),
  ri_l_star: X("공허 성단 낙하", "공허의 별이 세 번 연속 떨어진다"),
  ri_l_storm: X("차원검 천붕난무", "차원검이 세 번 연속 전장을 갈가리 벤다"),
};
/** 초월 효과의 수치 설명 */
export function transEffectText(id: string): string {
  const t = TRAIT_TRANS[id];
  const base = ACTIVE_TRAITS.has(id) ? "피해 추가 ×1.5 · 재사용 추가 -20% · 시전마다 두 번 연속 재발동 · 시전 시 초월 폭발" : "기본 공격 피해 추가 ×1.5 · 5초마다 초월 공명 폭발";
  return t?.extra ? `${base} · ${t.extra}` : base;
}
/** 각성 효과의 수치 설명(발동형/상시형 공통 규칙 + 특성별 추가) */
export function evoEffectText(id: string): string {
  const e = TRAIT_EVO[id];
  const base = ACTIVE_TRAITS.has(id) ? "피해 ×1.6 · 재사용 -25% · 시전마다 한 번 더 연속 발동" : "기본 공격 피해 +35%";
  return e?.extra ? `${base} · ${e.extra}` : base;
}
/** 숙련(원래 최대 레벨 초과 ~ Lv7) 단계 설명 */
export function masteryText(id: string): string {
  return ACTIVE_TRAITS.has(id) ? "레벨당 이 스킬 피해 +15% · 재사용 -6%" : "레벨당 기본 공격 피해 +8%";
}
/** 캐릭터의 모든 특성(전설 포함) */
export function traitsFor(char: string): TraitDef[] { return TRAITS.filter((t) => t.char === char); }
/** 레벨업 선택지에 나오는 일반 스킬 특성(rare/epic) */
export function skillTraitsFor(char: string): TraitDef[] { return TRAITS.filter((t) => t.char === char && t.rarity !== "legendary"); }
/** 골드 상자 전용 전설 스킬 */
export function legendTraitsFor(char: string): TraitDef[] { return TRAITS.filter((t) => t.char === char && t.rarity === "legendary"); }
export function isTraitId(id: string): boolean { return id in TRAIT_BY_ID; }
