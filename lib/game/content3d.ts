import type { EngineOptions, WeaponType } from "./engine3d";

// ---------------------------------------------------------------------------
// 데이터 기반 콘텐츠 (Godot의 Resource 등가물)
// - CharacterData: 캐릭터별 기본 스탯 / 시작 무기 / 해금 비용
// - MetaUpgrade: 실버로 영구 강화하는 메타 성장 항목
// - 캐릭터 + 메타레벨 → 최종 EngineOptions 계산
// ---------------------------------------------------------------------------

export type Grade = "common" | "rare" | "legendary";

export interface CharStats { maxHp: number; moveSpeed: number; damageMult: number; fireRateMult: number; }

export interface CharacterData {
  id: string; name: string; icon: string; desc: string;
  grade: Grade; color: number; unlockCost: number;
  startWeapon: WeaponType; stats: CharStats;
  abilityName: string; ability: string; jumps?: number;
}

export const CHARACTERS: CharacterData[] = [
  { id: "muscle", name: "몸짱", icon: "💪", desc: "근육질 상남자 근접 탱커", grade: "common", color: 0x7a3b2a, unlockCost: 0, startWeapon: "melee", stats: { maxHp: 160, moveSpeed: 7.2, damageMult: 1.1, fireRateMult: 1 },
    abilityName: "대지 강타", ability: "맨주먹으로 주변을 후려치고, 점프 후 착지하면 쿵! 광역 넉백 + 적 기절. 체력이 가장 높은 든든한 탱커." },
  { id: "ski", name: "스키 해골", icon: "🎿", desc: "스피드/미끄러지기 특화", grade: "common", color: 0xdfe7ef, unlockCost: 120, startWeapon: "bolt", stats: { maxHp: 80, moveSpeed: 11, damageMult: 0.95, fireRateMult: 1.2 },
    abilityName: "얼음 자취", ability: "스키로 전장을 가로지르며 이동 거리에 비례해 뒤쪽에 눈보라와 얼음 가시를 뿌리는 기동형." },
  { id: "gun", name: "총잡이", icon: "🤠", desc: "투사체 연사 특화", grade: "common", color: 0x8a5a33, unlockCost: 150, startWeapon: "spread", stats: { maxHp: 90, moveSpeed: 8, damageMult: 1, fireRateMult: 1.3 },
    abilityName: "쌍권총 탄막", ability: "양손 쌍권총을 난사하고, 레벨이 오를수록 도탄·관통이 늘어나는 원거리 지속 딜러." },
  { id: "space", name: "우주인", icon: "🚀", desc: "광역 레이저 특화", grade: "rare", color: 0xdfe3ea, unlockCost: 220, startWeapon: "laser", stats: { maxHp: 95, moveSpeed: 8.2, damageMult: 1.15, fireRateMult: 1.05 },
    abilityName: "궤도 폭격", ability: "레이저 총과 중력장으로 적을 끌어모으고 무작위 궤도 폭격을 요청해 난장판을 만든다." },
  { id: "calcium", name: "칼슘", icon: "💀", desc: "스케이트보드 아크로바틱", grade: "rare", color: 0xe8e2cf, unlockCost: 240, startWeapon: "spread", stats: { maxHp: 85, moveSpeed: 9.5, damageMult: 1.05, fireRateMult: 1.15 },
    abilityName: "트릭 폭발", ability: "스케이트보드 트릭을 성공하면 주변에 불꽃·뼈다귀 파편을 흩뿌려 폭발을 일으키는 힙한 해골." },
  { id: "chad", name: "메가채드", icon: "🏋️", desc: "보디빌딩/오라 특화", grade: "rare", color: 0xe0a86a, unlockCost: 260, startWeapon: "orbit", stats: { maxHp: 130, moveSpeed: 7.6, damageMult: 1.1, fireRateMult: 0.95 },
    abilityName: "플렉스 오라", ability: "근육을 과시하는 상남자. 플렉스할 때마다 주변에 충격파 오라와 넉백 버프를 발산한다." },
  { id: "bush", name: "수풀", icon: "🌳", desc: "은신/관통 사격 특화", grade: "rare", color: 0x3f7a39, unlockCost: 280, startWeapon: "laser", stats: { maxHp: 90, moveSpeed: 7.8, damageMult: 1.25, fireRateMult: 1 },
    abilityName: "위장 저격", ability: "제자리에 가만히 있으면 은신. 장총으로 적들을 한 번에 꿰뚫는 치명적인 위장 사격." },
  { id: "ogre", name: "오거", icon: "👹", desc: "투척 무기 특화", grade: "rare", color: 0x5a8a3a, unlockCost: 300, startWeapon: "orbit", stats: { maxHp: 150, moveSpeed: 6.8, damageMult: 1.2, fireRateMult: 0.9 },
    abilityName: "부메랑 도끼", ability: "거대한 손도끼를 부메랑처럼 던져 돌아오는 경로의 적들을 모조리 휩쓸어버리는 거인." },
  { id: "ninja", name: "닌자", icon: "🥷", desc: "치명타/회피 특화", grade: "legendary", color: 0x2b2d3a, unlockCost: 340, startWeapon: "bolt", stats: { maxHp: 78, moveSpeed: 10.5, damageMult: 1.3, fireRateMult: 1.25 },
    abilityName: "그림자 분신", ability: "분신을 소환하고 연막탄으로 어그로를 분산시킨 뒤, 눈 깜짝할 새 적들 사이를 대시하며 벤다." },
  { id: "birdo", name: "버도", icon: "🦜", desc: "다단 점프/공중 폭격", grade: "legendary", color: 0xff5a3c, unlockCost: 360, startWeapon: "flame", stats: { maxHp: 85, moveSpeed: 8.8, damageMult: 1.1, fireRateMult: 1.1 }, jumps: 2,
    abilityName: "공중 폭격", ability: "다단 점프로 높이 떠서 아래 적들에게 화염 보석을 떨구거나 돌풍으로 적들을 뒤섞는 깃털 닭." },
  { id: "tony", name: "토니 맥줌", icon: "🏂", desc: "돌진/화염 자국", grade: "legendary", color: 0x2f6df6, unlockCost: 380, startWeapon: "flame", stats: { maxHp: 100, moveSpeed: 10, damageMult: 1.05, fireRateMult: 1.1 },
    abilityName: "화염 타이어", ability: "호버보드로 적진을 들이받으며 지나간 자리에 불타는 타이어 자국을 남겨 지속 피해를 입힌다." },
  { id: "fox", name: "여우", icon: "🦊", desc: "행운/아이템 강화", grade: "legendary", color: 0xd6703a, unlockCost: 400, startWeapon: "bolt", stats: { maxHp: 88, moveSpeed: 9, damageMult: 1.15, fireRateMult: 1.15 },
    abilityName: "행운의 사냥꾼", ability: "활을 쏘는 페럴 영웅. 처치 시 상자나 더 값진 보석이 떨어질 확률이 높아 부유한 빌드에 강하다." },
  { id: "noelle", name: "노엘", icon: "❄️", desc: "빙결 마법 특화", grade: "legendary", color: 0x8fd4ff, unlockCost: 420, startWeapon: "orbit", stats: { maxHp: 86, moveSpeed: 8, damageMult: 1.25, fireRateMult: 1.05 },
    abilityName: "빙결 연쇄", ability: "얼음 지팡이로 적을 얼려 고정하고, 얼어붙은 적을 깨뜨릴 때 광역 연쇄 폭발을 일으키는 법사." },
  { id: "clank", name: "클랭크", icon: "🤖", desc: "강화/자폭 파편 특화", grade: "legendary", color: 0x8a94a0, unlockCost: 450, startWeapon: "spread", stats: { maxHp: 140, moveSpeed: 7, damageMult: 1.15, fireRateMult: 1 },
    abilityName: "고철 흡수", ability: "고철을 흡수하면 몸집이 거대해지고, 피격 시 주변에 위력적인 고철 파편 탄막을 뿜어내는 로봇." },
  { id: "vlad", name: "블라드", icon: "🧛", desc: "흡혈/박쥐 무리 특화", grade: "legendary", color: 0x6b2b3a, unlockCost: 500, startWeapon: "orbit", stats: { maxHp: 105, moveSpeed: 8.4, damageMult: 1.2, fireRateMult: 1.1 },
    abilityName: "밤의 권속", ability: "준 피해의 일부를 체력으로 흡수하고, 주기적으로 박쥐 떼를 날려 적들을 교란하는 밤의 귀족." },
];

export function getCharacter(id: string): CharacterData {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export interface MetaUpgrade { id: string; name: string; icon: string; desc: string; max: number; baseCost: number; growth: number; }

// 각 항목 1레벨당 효과(아래 computeMetaBonus 참고)
export const META_UPGRADES: MetaUpgrade[] = [
  { id: "m_hp", name: "체력 단련", icon: "❤️", desc: "시작 최대 체력 +15", max: 8, baseCost: 40, growth: 1.5 },
  { id: "m_speed", name: "신속", icon: "👟", desc: "시작 이동 속도 +0.4", max: 6, baseCost: 50, growth: 1.6 },
  { id: "m_dmg", name: "힘", icon: "⚔️", desc: "시작 데미지 +6%", max: 8, baseCost: 45, growth: 1.55 },
  { id: "m_haste", name: "속공", icon: "⚡", desc: "시작 공격속도 +5%", max: 6, baseCost: 55, growth: 1.6 },
  { id: "m_magnet", name: "수집가", icon: "🧲", desc: "시작 획득 범위 +1", max: 5, baseCost: 35, growth: 1.5 },
];

export function metaCost(u: MetaUpgrade, level: number): number {
  return Math.floor(u.baseCost * Math.pow(u.growth, level));
}

// 스테이지(맵) 선택 — theme는 engine의 THEMES 인덱스, startChapter로 난이도 상승
export interface StageData { id: string; name: string; icon: string; desc: string; theme: number; startChapter: number; difficulty: 1 | 2 | 3 | 4; }
export const STAGES: StageData[] = [
  { id: "plain", name: "초원 평원", icon: "🌿", desc: "완만한 언덕의 입문 스테이지", theme: 0, startChapter: 1, difficulty: 1 },
  { id: "desert", name: "황금 사막", icon: "🏜️", desc: "선인장이 솟은 모래 벌판", theme: 1, startChapter: 2, difficulty: 1 },
  { id: "snow", name: "설원 빙하", icon: "❄️", desc: "얼음 기둥이 늘어선 혹한지", theme: 2, startChapter: 3, difficulty: 2 },
  { id: "swamp", name: "독기 늪지", icon: "🍄", desc: "독버섯이 자라는 음습한 늪", theme: 4, startChapter: 4, difficulty: 2 },
  { id: "crystal", name: "수정 동굴", icon: "💎", desc: "빛나는 수정이 솟은 지하 동굴", theme: 5, startChapter: 5, difficulty: 3 },
  { id: "deadwood", name: "고목의 숲", icon: "🌲", desc: "말라죽은 나무가 늘어선 숲", theme: 6, startChapter: 6, difficulty: 3 },
  { id: "badland", name: "메마른 황야", icon: "⛰️", desc: "바위투성이 황무지", theme: 7, startChapter: 7, difficulty: 4 },
  { id: "lava", name: "용암 지옥", icon: "🌋", desc: "작열하는 마그마의 최종 전장", theme: 3, startChapter: 8, difficulty: 4 },
];

export interface MetaBonus { addHp: number; addSpeed: number; dmgMult: number; fireMult: number; addPickup: number; }

export function computeMetaBonus(levels: Record<string, number>): MetaBonus {
  const lv = (id: string) => levels[id] ?? 0;
  return {
    addHp: lv("m_hp") * 15,
    addSpeed: lv("m_speed") * 0.4,
    dmgMult: 1 + lv("m_dmg") * 0.06,
    fireMult: 1 + lv("m_haste") * 0.05,
    addPickup: lv("m_magnet") * 1,
  };
}

// 캐릭터 + 메타레벨 → 엔진 옵션(최종 플레이어 스탯)
export function buildEngineOptions(char: CharacterData, metaLevels: Record<string, number>): EngineOptions {
  const b = computeMetaBonus(metaLevels);
  return {
    maxHp: char.stats.maxHp + b.addHp,
    moveSpeed: char.stats.moveSpeed + b.addSpeed,
    damageMult: char.stats.damageMult * b.dmgMult,
    fireRateMult: char.stats.fireRateMult * b.fireMult,
    pickupRange: 4.5 + b.addPickup,
    startWeapon: char.startWeapon,
    color: char.color,
    maxJumps: char.jumps ?? 1,
    ability: char.id,
  };
}
