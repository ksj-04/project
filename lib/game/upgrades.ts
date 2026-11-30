import { t } from "@/lib/i18n";
import { WEAPON_META } from "./content";
import type { UpgradeOption, WeaponId, WeaponInstance } from "./types";

const ALL_WEAPONS = Object.keys(WEAPON_META) as WeaponId[];

interface StatUpgradeDef {
  id: string;
  title: string;
  description: string;
  icon: string;
  rarity: "common" | "rare" | "epic";
  apply: (t: import("./types").UpgradeTarget) => void;
}

const STAT_UPGRADES: StatUpgradeDef[] = [
  { id: "hp", title: t("최대 체력 +25"), description: t("최대 체력을 늘리고 즉시 회복합니다."), icon: "❤️", rarity: "common",
    apply: (t) => { t.stats.maxHp += 25; t.stats.hp = Math.min(t.stats.maxHp, t.stats.hp + 25); } },
  { id: "dmg", title: t("공격력 +18%"), description: t("모든 무기의 피해량이 증가합니다."), icon: "🗡️", rarity: "rare",
    apply: (t) => { t.stats.damageMult += 0.18; } },
  { id: "firerate", title: t("공격 속도 +15%"), description: t("모든 무기의 발사 속도가 빨라집니다."), icon: "⚙️", rarity: "rare",
    apply: (t) => { t.stats.fireRateMult += 0.15; } },
  { id: "speed", title: t("이동 속도 +12%"), description: t("더 빠르게 움직입니다."), icon: "👟", rarity: "common",
    apply: (t) => { t.stats.speed *= 1.12; } },
  { id: "pickup", title: t("획득 범위 +40%"), description: t("경험치를 더 멀리서 끌어옵니다."), icon: "🧲", rarity: "common",
    apply: (t) => { t.stats.pickupRange *= 1.4; } },
  { id: "regen", title: t("체력 재생 +1.2/초"), description: t("매초 체력이 서서히 회복됩니다."), icon: "✨", rarity: "rare",
    apply: (t) => { t.stats.regen += 1.2; } },
  { id: "projspeed", title: t("탄속 +20%"), description: t("발사체가 더 빠르게 날아갑니다."), icon: "🎯", rarity: "common",
    apply: (t) => { t.stats.projectileSpeedMult += 0.2; } },
  { id: "area", title: t("범위 +18%"), description: t("폭발과 칼날의 범위가 넓어집니다."), icon: "⭕", rarity: "rare",
    apply: (t) => { t.stats.areaMult += 0.18; } },
  { id: "crit", title: t("치명타 확률 +8%"), description: t("치명타 시 2배의 피해를 줍니다."), icon: "💢", rarity: "epic",
    apply: (t) => { t.stats.critChance += 0.08; } },
];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function generateUpgrades(weapons: WeaponInstance[], count = 3): UpgradeOption[] {
  const owned = new Set(weapons.map((w) => w.id));
  const options: UpgradeOption[] = [];

  // New weapon offers (only if the player has room / variety).
  const newWeapons = ALL_WEAPONS.filter((id) => !owned.has(id));
  for (const id of shuffle(newWeapons)) {
    const meta = WEAPON_META[id];
    options.push({
      id: `new-${id}`,
      kind: "weapon-new",
      title: t("{icon} {name} 획득", { icon: meta.icon, name: t(meta.name) }),
      description: t(meta.description),
      icon: meta.icon,
      rarity: "epic",
      apply: (t) => t.addWeapon(id),
    });
  }

  // Level-up offers for owned weapons below max level.
  for (const w of shuffle(weapons)) {
    const meta = WEAPON_META[w.id];
    if (w.level >= meta.maxLevel) continue;
    options.push({
      id: `lvl-${w.id}`,
      kind: "weapon-level",
      title: `${meta.icon} ${t(meta.name)} Lv.${w.level + 1}`,
      description: t("이 무기를 강화해 더 강력하게 만듭니다."),
      icon: meta.icon,
      rarity: "rare",
      apply: (t) => t.levelWeapon(w.id),
    });
  }

  // Stat offers.
  for (const s of shuffle(STAT_UPGRADES)) {
    options.push({
      id: `stat-${s.id}`,
      kind: "stat",
      title: s.title,
      description: s.description,
      icon: s.icon,
      rarity: s.rarity,
      apply: s.apply,
    });
  }

  // Weighted pick: prefer weapon offers early, keep some variety.
  const weaponOffers = options.filter((o) => o.kind !== "stat");
  const statOffers = options.filter((o) => o.kind === "stat");

  const picked: UpgradeOption[] = [];
  const wq = shuffle(weaponOffers);
  const sq = shuffle(statOffers);

  // Guarantee at least one weapon-related option when available.
  if (wq.length) picked.push(wq.shift()!);

  const rest = shuffle([...wq, ...sq]);
  while (picked.length < count && rest.length) picked.push(rest.shift()!);

  return picked.slice(0, count);
}
