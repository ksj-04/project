import React from "react";

// 강화(레벨업) 카드용 고퀄 버프 아이콘 — 전부 인라인 SVG(해상도 무관 선명, 양쪽 테마 대응).
// 업그레이드 id로 매핑하며, 매핑이 없으면 기존 이모지로 폴백한다.

function raysLine(n: number, r1: number, r2: number, stroke: string, sw: number, key = "r") {
  return [...Array(n)].map((_, i) => {
    const a = (i * 2 * Math.PI) / n;
    return <line key={key + i} x1={32 + Math.cos(a) * r1} y1={32 + Math.sin(a) * r1} x2={32 + Math.cos(a) * r2} y2={32 + Math.sin(a) * r2} stroke={stroke} strokeWidth={sw} strokeLinecap="round" />;
  });
}
function raysDot(n: number, r: number, fill: string) {
  return [...Array(n)].map((_, i) => {
    const a = (i * 2 * Math.PI) / n;
    return <circle key={"d" + i} cx={32 + Math.cos(a) * r} cy={32 + Math.sin(a) * r} r="3" fill={fill} />;
  });
}

const sword = (
  <g>
    <path d="M32 6 L36 13 V40 H28 V13 Z" fill="url(#dmgBlade)" stroke="#5b6475" strokeWidth="1.2" strokeLinejoin="round" />
    <rect x="22" y="40" width="20" height="5" rx="2.5" fill="url(#dmgGold)" stroke="#6e4410" strokeWidth="1" />
    <rect x="30" y="45" width="4" height="10" rx="2" fill="url(#dmgGold)" />
    <circle cx="32" cy="56" r="3" fill="url(#dmgGold)" stroke="#6e4410" strokeWidth="1" />
  </g>
);

const ICONS: Record<string, () => React.ReactNode> = {
  damage: () => (
    <>
      <defs>
        <linearGradient id="dmgBlade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fbfdff" /><stop offset=".5" stopColor="#c3ccda" /><stop offset="1" stopColor="#7f8a9c" /></linearGradient>
        <linearGradient id="dmgGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe08a" /><stop offset="1" stopColor="#b7791a" /></linearGradient>
      </defs>
      <g transform="rotate(-45 32 32)">{sword}</g>
      <g transform="rotate(45 32 32)">{sword}</g>
    </>
  ),
  attack_speed: () => (
    <>
      <defs><linearGradient id="asBolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6b0" /><stop offset=".5" stopColor="#ffd23b" /><stop offset="1" stopColor="#f59e0b" /></linearGradient></defs>
      <path d="M36 5 L16 35 H29 L26 59 L48 26 H34 Z" fill="url(#asBolt)" stroke="#a65c06" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M36 5 L16 35 H24 Z" fill="#fff" opacity=".45" />
    </>
  ),
  move_speed: () => (
    <>
      <defs><linearGradient id="msB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8fe3ff" /><stop offset="1" stopColor="#2b7fd4" /></linearGradient></defs>
      <g stroke="#bfe9ff" strokeWidth="3" strokeLinecap="round" opacity=".85"><line x1="3" y1="19" x2="15" y2="19" /><line x1="1" y1="28" x2="13" y2="28" /><line x1="4" y1="37" x2="14" y2="37" /></g>
      <path d="M20 17 q-13 -2 -19 6 q9 -1 12 1 q-9 2 -13 8 q10 -3 14 -1 Z" fill="#eaf6ff" stroke="#9cc7e6" strokeWidth="1" strokeLinejoin="round" />
      <path d="M24 12 h9 v16 h11 q9 0 9 8 v4 q0 2 -2 2 H22 q-2 0 -2 -2 V14 q0 -2 2 -2 Z" fill="url(#msB)" stroke="#1c5693" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="20" y="44" width="34" height="5" rx="2.5" fill="#123a66" stroke="#1c5693" strokeWidth="1" />
      <path d="M24 12 h9 v6 H22 v-4 q0 -2 2 -2 Z" fill="#fff" opacity=".3" />
    </>
  ),
  max_hp: () => (
    <>
      <defs><linearGradient id="hpH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff8aa0" /><stop offset=".5" stopColor="#ff415f" /><stop offset="1" stopColor="#c01030" /></linearGradient></defs>
      <path d="M32 54 C10 38 12 16 26 16 C31 16 32 22 32 22 C32 22 33 16 38 16 C52 16 54 38 32 54 Z" fill="url(#hpH)" stroke="#7d0a22" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M22 22 c-5 4 -5 12 -2 17" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".5" fill="none" />
      <path d="M32 27 v13 M25 33.5 h14" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".92" />
    </>
  ),
  jump: () => (
    <>
      <defs><linearGradient id="jpA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c6ffd8" /><stop offset="1" stopColor="#23c55e" /></linearGradient></defs>
      <ellipse cx="32" cy="53" rx="16" ry="4" fill="#0a2a16" opacity=".5" />
      <path d="M32 8 L48 28 H39 V48 H25 V28 H16 Z" fill="url(#jpA)" stroke="#0f6b35" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M32 8 L40 18 H34 V48 H32 Z" fill="#fff" opacity=".35" />
    </>
  ),
  pickup: () => (
    <>
      <defs><linearGradient id="mgR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff6a6a" /><stop offset="1" stopColor="#c21818" /></linearGradient></defs>
      <path d="M20 41 V24 a12 12 0 0 1 24 0 V41" fill="none" stroke="url(#mgR)" strokeWidth="11" />
      <rect x="14.5" y="40" width="11" height="11" fill="#f2f5fa" stroke="#9aa6b8" strokeWidth="1" />
      <rect x="38.5" y="40" width="11" height="11" fill="#f2f5fa" stroke="#9aa6b8" strokeWidth="1" />
      <path d="M20 41 V24 a12 12 0 0 1 10 -11" fill="none" stroke="#ffd0d0" strokeWidth="2.5" strokeLinecap="round" opacity=".5" />
      <g fill="#ffe08a"><circle cx="9" cy="20" r="2" /><circle cx="55" cy="20" r="2" /><circle cx="32" cy="7" r="2.3" /></g>
    </>
  ),
  knockback: () => (
    <>
      <defs><radialGradient id="kbC" cx=".5" cy=".4" r=".6"><stop offset="0" stopColor="#fff3c4" /><stop offset=".5" stopColor="#ffb02e" /><stop offset="1" stopColor="#e8590c" /></radialGradient></defs>
      <path d="M32 4 l6 14 14 -6 -6 14 14 6 -14 6 6 14 -14 -6 -6 14 -6 -14 -14 6 6 -14 -14 -6 14 -6 -6 -14 14 6 Z" fill="url(#kbC)" stroke="#9a3412" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="32" cy="32" r="7" fill="#fff" opacity=".85" />
    </>
  ),
  multishot: () => (
    <>
      <defs><linearGradient id="msA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d8b4fe" /><stop offset="1" stopColor="#7c3aed" /></linearGradient></defs>
      <g transform="rotate(-20 32 42)"><path d="M32 8 L38 20 H34 V46 H30 V20 H26 Z" fill="url(#msA)" stroke="#4c1d95" strokeWidth="1.2" strokeLinejoin="round" /></g>
      <path d="M32 6 L38 18 H34 V46 H30 V18 H26 Z" fill="url(#msA)" stroke="#4c1d95" strokeWidth="1.2" strokeLinejoin="round" />
      <g transform="rotate(20 32 42)"><path d="M32 8 L38 20 H34 V46 H30 V20 H26 Z" fill="url(#msA)" stroke="#4c1d95" strokeWidth="1.2" strokeLinejoin="round" /></g>
    </>
  ),
  double_jump: () => (
    <>
      <defs><linearGradient id="djG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c9b6ff" /><stop offset="1" stopColor="#7c3aed" /></linearGradient></defs>
      <path d="M32 6 L50 26 H40 L32 18 L24 26 H14 Z" fill="url(#djG)" stroke="#4c1d95" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M32 28 L50 48 H40 L32 40 L24 48 H14 Z" fill="url(#djG)" stroke="#4c1d95" strokeWidth="1.4" strokeLinejoin="round" />
    </>
  ),
  w_bolt: () => (
    <>
      <defs><linearGradient id="wbG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e8f0ff" /><stop offset="1" stopColor="#5b8fd6" /></linearGradient></defs>
      <circle cx="32" cy="32" r="22" fill="none" stroke="#9cc0ff" strokeWidth="2.4" opacity=".6" />
      <g stroke="#9cc0ff" strokeWidth="2.4" strokeLinecap="round" opacity=".6"><line x1="32" y1="4" x2="32" y2="12" /><line x1="32" y1="52" x2="32" y2="60" /><line x1="4" y1="32" x2="12" y2="32" /><line x1="52" y1="32" x2="60" y2="32" /></g>
      <path d="M32 16 L40 34 H35 V44 H29 V34 H24 Z" fill="url(#wbG)" stroke="#2f5d9c" strokeWidth="1.3" strokeLinejoin="round" />
    </>
  ),
  w_spread: () => (
    <>
      <defs><radialGradient id="wsG" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#fff2cc" /><stop offset="1" stopColor="#f59e0b" /></radialGradient></defs>
      <circle cx="32" cy="52" r="4" fill="#c2730a" />
      <g transform="rotate(-30 32 52)"><circle cx="32" cy="20" r="4" fill="url(#wsG)" stroke="#b45309" strokeWidth="1" /></g>
      <g transform="rotate(-15 32 52)"><circle cx="32" cy="17" r="4" fill="url(#wsG)" stroke="#b45309" strokeWidth="1" /></g>
      <circle cx="32" cy="20" r="4" fill="url(#wsG)" stroke="#b45309" strokeWidth="1" />
      <g transform="rotate(15 32 52)"><circle cx="32" cy="17" r="4" fill="url(#wsG)" stroke="#b45309" strokeWidth="1" /></g>
      <g transform="rotate(30 32 52)"><circle cx="32" cy="20" r="4" fill="url(#wsG)" stroke="#b45309" strokeWidth="1" /></g>
    </>
  ),
  w_orbit: () => (
    <>
      <defs><radialGradient id="woC" cx=".4" cy=".35" r=".7"><stop offset="0" stopColor="#d8fbff" /><stop offset="1" stopColor="#0e7490" /></radialGradient></defs>
      <ellipse cx="32" cy="32" rx="25" ry="11" fill="none" stroke="#7fe9ff" strokeWidth="2.6" opacity=".7" transform="rotate(-20 32 32)" />
      <circle cx="32" cy="32" r="9" fill="url(#woC)" stroke="#0e7490" strokeWidth="1.4" />
      <circle cx="29" cy="29" r="2.6" fill="#fff" opacity=".7" />
      <circle cx="53" cy="25" r="4.5" fill="#bdf4ff" stroke="#0e7490" strokeWidth="1" />
    </>
  ),
  w_laser: () => (
    <>
      <defs><linearGradient id="wlG" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#fff" /><stop offset=".5" stopColor="#ff6ad5" /><stop offset="1" stopColor="#a21caf" /></linearGradient></defs>
      <line x1="10" y1="54" x2="54" y2="10" stroke="url(#wlG)" strokeWidth="9" strokeLinecap="round" opacity=".5" />
      <line x1="10" y1="54" x2="54" y2="10" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <circle cx="11" cy="53" r="6" fill="#a21caf" stroke="#fff" strokeWidth="1.5" />
      <circle cx="54" cy="10" r="3.5" fill="#fff" />
    </>
  ),
  w_flame: () => (
    <>
      <defs>
        <linearGradient id="wfO" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd93b" /><stop offset=".5" stopColor="#ff7a18" /><stop offset="1" stopColor="#e01e1e" /></linearGradient>
        <linearGradient id="wfI" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset="1" stopColor="#ffb02e" /></linearGradient>
      </defs>
      <path d="M32 4 C22 18 16 24 16 36 a16 16 0 0 0 32 0 C48 26 42 22 38 14 C37 20 34 22 32 22 C31 18 33 10 32 4 Z" fill="url(#wfO)" stroke="#9a1010" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M32 26 C27 32 25 36 25 41 a7 7 0 0 0 14 0 C39 36 36 32 32 26 Z" fill="url(#wfI)" />
    </>
  ),
  w_melee: () => (
    <>
      <defs><linearGradient id="wmG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe0bd" /><stop offset="1" stopColor="#d08b4e" /></linearGradient></defs>
      <rect x="16" y="24" width="32" height="26" rx="8" fill="url(#wmG)" stroke="#8a5a2b" strokeWidth="1.6" />
      <g fill="url(#wmG)" stroke="#8a5a2b" strokeWidth="1.2"><circle cx="22" cy="26" r="5" /><circle cx="31" cy="25" r="5" /><circle cx="40" cy="26" r="5" /></g>
      <g stroke="#8a5a2b" strokeWidth="1.4" strokeLinecap="round" opacity=".7"><line x1="22" y1="34" x2="22" y2="46" /><line x1="31" y1="34" x2="31" y2="46" /><line x1="40" y1="34" x2="40" y2="46" /></g>
      <path d="M16 34 q-6 2 -6 8 q0 4 6 4 Z" fill="url(#wmG)" stroke="#8a5a2b" strokeWidth="1.4" />
    </>
  ),
  leg_damage: () => (
    <>
      <defs><radialGradient id="ldG" cx=".5" cy=".4" r=".6"><stop offset="0" stopColor="#ffd0d0" /><stop offset=".55" stopColor="#ff3b3b" /><stop offset="1" stopColor="#9a0f0f" /></radialGradient></defs>
      <path d="M32 4 l7 13 14 -4 -5 14 12 9 -14 3 2 15 -12 -8 -12 8 2 -15 -14 -3 12 -9 -5 -14 14 4 Z" fill="url(#ldG)" stroke="#6b0808" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M32 24 l4 6 -4 6 -4 -6 Z" fill="#fff" opacity=".9" />
    </>
  ),
  leg_haste: () => (
    <>
      <defs><linearGradient id="lhG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#d6fbff" /><stop offset="1" stopColor="#0891b2" /></linearGradient></defs>
      <path d="M32 8 a24 24 0 1 1 -17 7" fill="none" stroke="url(#lhG)" strokeWidth="6" strokeLinecap="round" />
      <path d="M32 20 a12 12 0 1 0 9 4" fill="none" stroke="url(#lhG)" strokeWidth="6" strokeLinecap="round" opacity=".85" />
      <path d="M14 14 l2 11 10 -4 Z" fill="#0891b2" />
    </>
  ),
  leg_multi: () => (
    <>
      <defs><radialGradient id="lmG" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#fff6c4" /><stop offset="1" stopColor="#f59e0b" /></radialGradient></defs>
      <g>{raysLine(8, 6, 22, "url(#lmG)", 3)}</g>
      <g>{raysDot(8, 24, "#ffd23b")}</g>
      <circle cx="32" cy="32" r="6" fill="url(#lmG)" />
    </>
  ),
  leg_hp: () => (
    <>
      <defs><radialGradient id="lhpG" cx=".5" cy=".4" r=".7"><stop offset="0" stopColor="#ffd6ef" /><stop offset=".5" stopColor="#ff5ea8" /><stop offset="1" stopColor="#b01267" /></radialGradient></defs>
      <g opacity=".6">{raysLine(6, 20, 28, "#ff9ed0", 2.4)}</g>
      <path d="M32 50 C14 36 16 18 28 18 C32 18 32 23 32 23 C32 23 32 18 36 18 C48 18 50 36 32 50 Z" fill="url(#lhpG)" stroke="#7d0a46" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M24 24 c-4 3 -4 9 -2 13" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" opacity=".55" fill="none" />
    </>
  ),
  leg_speed: () => (
    <>
      <defs><linearGradient id="lsG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ccfbf1" /><stop offset="1" stopColor="#0d9488" /></linearGradient></defs>
      <g stroke="url(#lsG)" strokeWidth="4.2" strokeLinecap="round" fill="none"><path d="M10 14 H52" /><path d="M15 23 H48" /><path d="M21 32 H44" /><path d="M26 41 H40" /><path d="M30 50 H36" /></g>
      <path d="M52 14 q9 2 2 10" stroke="url(#lsG)" strokeWidth="4.2" strokeLinecap="round" fill="none" />
    </>
  ),
  leg_jump: () => (
    <>
      <defs><linearGradient id="ljG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#cbd5e1" /></linearGradient></defs>
      <path d="M31 20 q-16 -6 -26 4 q10 -1 14 2 q-12 1 -16 8 q11 -3 16 0 q-8 3 -10 9 q12 -5 22 -2 Z" fill="url(#ljG)" stroke="#94a3b8" strokeWidth="1" strokeLinejoin="round" />
      <g transform="translate(64,0) scale(-1,1)"><path d="M31 20 q-16 -6 -26 4 q10 -1 14 2 q-12 1 -16 8 q11 -3 16 0 q-8 3 -10 9 q12 -5 22 -2 Z" fill="url(#ljG)" stroke="#94a3b8" strokeWidth="1" strokeLinejoin="round" /></g>
      <path d="M32 10 L40 24 H35 V42 H29 V24 H24 Z" fill="#ffd23b" stroke="#b7791a" strokeWidth="1.2" strokeLinejoin="round" />
    </>
  ),
  leg_power: () => (
    <>
      <defs>
        <linearGradient id="lpT" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#fff3b0" stopOpacity="0" /><stop offset="1" stopColor="#ff7a18" /></linearGradient>
        <radialGradient id="lpH" cx=".45" cy=".4" r=".6"><stop offset="0" stopColor="#fff6c4" /><stop offset="1" stopColor="#e8590c" /></radialGradient>
      </defs>
      <path d="M6 58 L42 22 L50 30 Z" fill="url(#lpT)" />
      <path d="M14 57 L42 29" stroke="#ffd23b" strokeWidth="2" fill="none" opacity=".7" />
      <circle cx="44" cy="22" r="11" fill="url(#lpH)" stroke="#9a3412" strokeWidth="1.4" />
      <circle cx="40" cy="18" r="3.5" fill="#fff" opacity=".8" />
    </>
  ),
};

function keyFor(id: string): string | null {
  if (id.startsWith("weapon_new_")) { const k = "w_" + id.slice(11); return ICONS[k] ? k : null; }
  if (id.startsWith("weapon_up_")) { const k = "w_" + id.slice(10); return ICONS[k] ? k : null; }
  return ICONS[id] ? id : null;
}

export function hasBuffIcon(id: string): boolean { return keyFor(id) != null; }

export function BuffIcon({ o, className = "" }: { o: { id: string; icon: string }; className?: string }) {
  const k = keyFor(o.id);
  if (!k) {
    // 매핑 없는 경우 기존 이모지 유지
    return <span className={className} style={{ fontSize: "clamp(24px,5vw,46px)", lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>{o.icon}</span>;
  }
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-hidden style={{ filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.5))" }}>
      {ICONS[k]()}
    </svg>
  );
}
