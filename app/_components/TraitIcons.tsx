import React, { useId } from "react";

// ---------------------------------------------------------------------------
// 캐릭터 전용 강화 특성 일러스트 — 전부 인라인 SVG(해상도 무관 선명).
// 구성: 캐릭터 테마 배경(방사 그라데이션 + 광선 + 비네트) → 발광 언더레이(블러) → 금속/에너지
// 그라데이션 본체 + 어두운 외곽선 → 하이라이트/스파클. 특성 id로 매핑한다(lib/game/traits.ts).
// ---------------------------------------------------------------------------

interface Pal { a: string; b: string; c: string; o: string; bg0: string; bg1: string; }
const PALS: Record<string, Pal> = {
  kn: { a: "#f2fbff", b: "#7fc4ff", c: "#2a6bd6", o: "#0b1c3d", bg0: "#2b5fae", bg1: "#070f24" },
  so: { a: "#fff3c2", b: "#ffb23a", c: "#d4480a", o: "#3a1404", bg0: "#7a5a22", bg1: "#150d05" },
  ar: { a: "#f2ffd6", b: "#8ff06a", c: "#2f9a3a", o: "#0b2a10", bg0: "#2f7a3c", bg1: "#06160a" },
  fr: { a: "#f4fdff", b: "#8fdcff", c: "#2a7fe0", o: "#0a2348", bg0: "#2f7fc4", bg1: "#050f26" },
  py: { a: "#fff0b0", b: "#ff8a22", c: "#d4220a", o: "#3d0a02", bg0: "#a8360e", bg1: "#1a0503" },
  me: { a: "#ffffff", b: "#55dcff", c: "#1a6aff", o: "#07183d", bg0: "#1d5f8a", bg1: "#040c18" },
  ch: { a: "#f3eeff", b: "#a892ff", c: "#4a2ad0", o: "#140a40", bg0: "#4a35a8", bg1: "#090520" },
  op: { a: "#fffbe0", b: "#ffc83a", c: "#ff4a1a", o: "#3d1602", bg0: "#b06a12", bg1: "#1a0a03" },
  bl: { a: "#ffd0d6", b: "#ff2a4a", c: "#8a0a22", o: "#2a0209", bg0: "#8a1228", bg1: "#120206" },
  ri: { a: "#f6e8ff", b: "#b46bff", c: "#4a0a9a", o: "#17032e", bg0: "#5a1ea8", bg1: "#0a0318" },
};
const GOLD = "#ffd98a";

interface U { m: string; h: string; d: string; s: string; gl: string; gs: string; p: Pal; }
type Draw = (u: U) => React.ReactNode;

// ----- 공용 도형 -----
const star = (cx: number, cy: number, n: number, r1: number, r2: number, rot = 0) =>
  [...Array(n * 2)].map((_, i) => { const a = rot + (i * Math.PI) / n, r = i % 2 ? r2 : r1; return `${(cx + Math.sin(a) * r).toFixed(1)},${(cy - Math.cos(a) * r).toFixed(1)}`; }).join(" ");
const Spark = ({ x, y, r = 3, c = "#fff", o = 1 }: { x: number; y: number; r?: number; c?: string; o?: number }) => (
  <path d={`M${x} ${y - r * 2} Q${x} ${y} ${x + r * 2} ${y} Q${x} ${y} ${x} ${y + r * 2} Q${x} ${y} ${x - r * 2} ${y} Q${x} ${y} ${x} ${y - r * 2}Z`} fill={c} opacity={o} />
);
/** 발광 언더레이: 같은 도형을 블러로 한 번 더 깐다 */
const Glow = ({ u, children, soft = false, o = 0.95 }: { u: U; children: React.ReactNode; soft?: boolean; o?: number }) => (
  <><g filter={soft ? u.gs : u.gl} opacity={o}>{children}</g>{children}</>
);
const Sword = ({ u, t = "", gold = true }: { u: U; t?: string; gold?: boolean }) => (
  <g transform={t}>
    <path d="M48 6 L55 19 V60 H41 V19 Z" fill={u.s} stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M48 6 L55 19 V60 H48 Z" fill="#000" opacity=".16" />
    <path d="M48 14 V57" stroke="#fff" strokeWidth="1.3" opacity=".7" />
    <rect x="30" y="59" width="36" height="7" rx="3.5" fill={gold ? GOLD : u.m} stroke={u.p.o} strokeWidth="1.3" />
    <rect x="44.5" y="66" width="7" height="14" rx="2" fill="#4a3320" stroke={u.p.o} strokeWidth="1.2" />
    <circle cx="48" cy="84" r="4.6" fill={gold ? GOLD : u.m} stroke={u.p.o} strokeWidth="1.3" />
  </g>
);
const Crescent = ({ u, t = "", fill }: { u: U; t?: string; fill?: string }) => (
  <g transform={t}>
    <path d="M10 66 Q48 -14 86 66 Q48 20 10 66 Z" fill={fill ?? u.h} stroke={u.p.b} strokeWidth="1" strokeLinejoin="round" />
    <path d="M18 56 Q48 2 78 56" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity=".85" />
  </g>
);
const Flame = ({ u, t = "", inner = true }: { u: U; t?: string; inner?: boolean }) => (
  <g transform={t}>
    <path d="M48 8 C58 26 74 36 69 57 C66 74 56 84 48 84 C40 84 30 74 27 57 C25 44 33 38 37 27 C40 36 44 38 46 33 C48 26 46 17 48 8 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" />
    {inner && <path d="M48 40 C54 50 61 56 59 67 C58 76 53 81 48 81 C43 81 38 76 37 67 C36 60 41 56 43 50 C45 54 47 52 48 40 Z" fill={u.h} />}
  </g>
);
const Shard = ({ u, t = "" }: { u: U; t?: string }) => (
  <g transform={t}>
    <path d="M48 6 L61 40 L48 90 L35 40 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M48 6 L61 40 L48 46 Z" fill="#fff" opacity=".55" /><path d="M48 46 L61 40 L48 90 Z" fill="#000" opacity=".2" />
    <path d="M48 6 L35 40 L48 46 Z" fill="#fff" opacity=".85" />
  </g>
);
const Arrow = ({ u, t = "", c }: { u: U; t?: string; c?: string }) => (
  <g transform={t}>
    <rect x="46.4" y="22" width="3.2" height="56" fill="#e9d6a8" stroke={u.p.o} strokeWidth=".9" />
    <path d="M48 6 L58 27 L48 22 L38 27 Z" fill={c ?? u.s} stroke={u.p.o} strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M48 70 L57 88 L48 82 L39 88 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.1" strokeLinejoin="round" />
  </g>
);
const Burst = ({ u, cx = 48, cy = 48, r = 30, n = 9, rot = 0.2, fill }: { u: U; cx?: number; cy?: number; r?: number; n?: number; rot?: number; fill?: string }) => (
  <>
    <polygon points={star(cx, cy, n, r, r * 0.52, rot)} fill={fill ?? u.m} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" />
    <polygon points={star(cx, cy, n, r * 0.62, r * 0.3, rot + 0.3)} fill={u.h} />
    <circle cx={cx} cy={cy} r={r * 0.2} fill="#fff" />
  </>
);
const Rings = ({ u, cx = 48, cy = 48, rs, w = 2.2, o = 0.9 }: { u: U; cx?: number; cy?: number; rs: number[]; w?: number; o?: number }) => (
  <>{rs.map((r, i) => <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={i % 2 ? u.p.a : u.p.b} strokeWidth={w} opacity={o - i * 0.18} />)}</>
);
const Groundline = ({ u, y = 80 }: { u: U; y?: number }) => <ellipse cx="48" cy={y} rx="34" ry="6" fill={u.p.b} opacity=".35" filter={u.gs} />;
const Fist = ({ u, t = "" }: { u: U; t?: string }) => (
  <g transform={t}>
    <path d="M24 42 Q24 30 33 31 Q37 24 46 28 Q52 22 59 28 Q67 24 71 33 Q78 35 78 46 V62 Q78 77 60 79 H42 Q24 77 24 60 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M39 30 V48 M52 27 V48 M65 30 V48" stroke={u.p.o} strokeWidth="1.5" strokeLinecap="round" opacity=".75" />
    <path d="M24 54 Q36 46 47 55 Q41 63 29 62" fill={u.h} stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M30 36 Q34 30 40 32" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity=".7" />
  </g>
);
const Drop = ({ u, t = "" }: { u: U; t?: string }) => (
  <g transform={t}>
    <path d="M48 8 C61 30 72 44 72 59 A24 24 0 0 1 24 59 C24 44 35 30 48 8 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M38 50 C34 58 36 68 43 72" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".65" />
  </g>
);
const Bat = ({ u, t = "", fill }: { u: U; t?: string; fill?: string }) => (
  <g transform={t}>
    <path d="M48 42 L52 33 L56 41 Q68 28 88 33 Q79 41 80 52 Q71 46 65 55 Q59 50 55 61 L48 72 L41 61 Q37 50 31 55 Q25 46 16 52 Q17 41 8 33 Q28 28 40 41 L44 33 Z" fill={fill ?? u.d} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" />
    <circle cx="45" cy="45" r="1.6" fill="#fff" /><circle cx="51" cy="45" r="1.6" fill="#fff" />
  </g>
);
const Clock = ({ u, r = 30, h = 0, m = 2 }: { u: U; r?: number; h?: number; m?: number }) => (
  <>
    <circle cx="48" cy="48" r={r} fill={u.d} stroke={GOLD} strokeWidth="3" />
    <circle cx="48" cy="48" r={r - 5} fill="none" stroke={u.p.b} strokeWidth="1" opacity=".7" />
    {[...Array(12)].map((_, i) => { const a = (i * Math.PI) / 6; return <line key={i} x1={48 + Math.sin(a) * (r - 8)} y1={48 - Math.cos(a) * (r - 8)} x2={48 + Math.sin(a) * (r - 4)} y2={48 - Math.cos(a) * (r - 4)} stroke={u.p.a} strokeWidth={i % 3 ? 1.2 : 2.4} strokeLinecap="round" />; })}
    <line x1="48" y1="48" x2={48 + Math.sin(h) * r * 0.5} y2={48 - Math.cos(h) * r * 0.5} stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
    <line x1="48" y1="48" x2={48 + Math.sin(m) * r * 0.78} y2={48 - Math.cos(m) * r * 0.78} stroke={GOLD} strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="48" cy="48" r="3" fill="#fff" />
  </>
);
const Rocket = ({ u, t = "" }: { u: U; t?: string }) => (
  <g transform={t}>
    <path d="M40 64 Q48 98 56 64 Z" fill={u.h} /><path d="M43 64 Q48 84 53 64 Z" fill="#fff" />
    <path d="M36 50 L23 72 H37 Z M60 50 L73 72 H59 Z" fill={u.p.c} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M48 6 C59 19 61 34 61 50 V66 H35 V50 C35 34 37 19 48 6 Z" fill="#dfe6ee" stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M48 6 C54 13 57 21 59 30 H37 C39 21 42 13 48 6 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.2" />
    <circle cx="48" cy="42" r="5.5" fill="#7fd6ff" stroke={u.p.o} strokeWidth="1.3" /><path d="M40 20 V60" stroke="#fff" strokeWidth="2" opacity=".5" />
  </g>
);
const Crack = ({ d, w = 4, c = "#fff", u }: { d: string; w?: number; c?: string; u: U }) => (
  <><path d={d} fill="none" stroke={u.p.b} strokeWidth={w + 4} strokeLinejoin="round" strokeLinecap="round" filter={u.gs} /><path d={d} fill="none" stroke={u.p.b} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" /><path d={d} fill="none" stroke={c} strokeWidth={w * 0.4} strokeLinejoin="round" strokeLinecap="round" /></>
);
const Spiral = ({ u, n = 3, r = 34, w = 4 }: { u: U; n?: number; r?: number; w?: number }) => (
  <>{[...Array(n)].map((_, i) => <path key={i} transform={`rotate(${(i * 360) / n} 48 48)`} d={`M48 48 Q${48 + r * 0.5} ${48 - r * 0.2} ${48 + r * 0.55} ${48 - r * 0.75} Q${48 + r * 0.5} ${48 - r * 1.05} ${48 - r * 0.1} ${48 - r}`} fill="none" stroke={i % 2 ? u.p.a : u.p.b} strokeWidth={w} strokeLinecap="round" />)}</>
);

// ----- 특성별 일러스트 -----
const ART: Record<string, Draw> = {
  // 수습 기사
  kn_guard: (u) => (<>
    <Rings u={u} rs={[38, 30]} w={2.6} /><Glow u={u}><path d="M48 12 L76 22 V46 C76 64 64 76 48 84 C32 76 20 64 20 46 V22 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.6" strokeLinejoin="round" /></Glow>
    <path d="M48 12 L76 22 V46 C76 64 64 76 48 84 Z" fill="#000" opacity=".2" /><path d="M48 24 V70 M32 42 H64" stroke={GOLD} strokeWidth="5" strokeLinecap="round" />
    <path d="M27 26 L46 19" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity=".7" /><Spark x={76} y={18} r={3} /><Spark x={18} y={72} r={2.2} c={u.p.a} /></>),
  kn_whirl: (u) => (<>
    <Glow u={u}><path d="M48 10 A38 38 0 1 1 12 60 A30 30 0 1 0 48 18 Z" fill={u.h} /><path d="M48 86 A38 38 0 0 1 84 36 A30 30 0 0 0 48 78 Z" fill={u.m} opacity=".85" /></Glow>
    <Sword u={u} t="rotate(40 48 48) translate(9.6 9.6) scale(.8)" /><Spark x={14} y={22} /><Spark x={82} y={76} r={2.4} c={u.p.a} /></>),
  kn_wave: (u) => (<>
    <Glow u={u}><Crescent u={u} t="rotate(55 48 48) translate(8 4)" /></Glow><Crescent u={u} t="rotate(55 48 48) translate(-4 22) scale(.74)" fill={u.m} />
    <path d="M8 86 L34 60 M16 92 L40 68" stroke={u.p.a} strokeWidth="2" strokeLinecap="round" opacity=".7" /><Spark x={76} y={22} r={3.4} /><Spark x={60} y={12} r={2} c={u.p.a} /></>),
  kn_bulwark: (u) => (<>
    <path d="M10 88 V44 H22 V34 H34 V44 H46 V30 H58 V44 H70 V34 H82 V44 H86 V88 Z" fill={u.d} stroke={u.p.o} strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M10 60 H86 M10 74 H86 M28 44 V60 M52 44 V60 M72 44 V60 M40 60 V74 M62 60 V74 M24 74 V88 M50 74 V88 M74 74 V88" stroke={u.p.o} strokeWidth="1.2" opacity=".7" />
    <Glow u={u} soft><path d="M48 16 L70 24 V44 C70 58 60 68 48 74 C36 68 26 58 26 44 V24 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.5" strokeLinejoin="round" /></Glow>
    <polygon points={star(48, 44, 4, 14, 5)} fill={GOLD} stroke={u.p.o} strokeWidth="1" /><path d="M31 27 L46 21" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" opacity=".7" /></>),
  kn_quake: (u) => (<>
    <Groundline u={u} y={82} /><Crack u={u} d="M48 92 L44 78 L52 66 L42 54 L50 44" w={3.4} c={GOLD} />
    <Glow u={u} soft><path d="M28 84 L40 20 L54 84 Z" fill={u.s} stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" /><path d="M50 86 L68 36 L78 86 Z" fill={u.s} stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" /><path d="M10 86 L22 50 L34 86 Z" fill={u.s} stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" /></Glow>
    <path d="M40 20 L44 84 H54 Z M68 36 L70 86 H78 Z M22 50 L26 86 H34 Z" fill="#3a2a16" opacity=".45" /><path d="M40 20 L34 62 M68 36 L60 68" stroke="#fff" strokeWidth="1.6" opacity=".8" />
    <Spark x={78} y={24} r={2.6} c={GOLD} /><circle cx="18" cy="34" r="2.6" fill={u.p.b} /><circle cx="84" cy="56" r="2" fill={u.p.a} /></>),
  kn_judgment: (u) => (<>
    <path d="M36 0 L60 0 L70 96 L26 96 Z" fill={GOLD} opacity=".22" filter={u.gs} /><path d="M43 0 H53 L58 96 H38 Z" fill="#fff" opacity=".18" />
    <ellipse cx="48" cy="84" rx="36" ry="8" fill="none" stroke={GOLD} strokeWidth="2" /><ellipse cx="48" cy="84" rx="24" ry="5" fill="none" stroke={u.p.a} strokeWidth="1.2" />
    <Glow u={u}><Sword u={u} t="rotate(180 48 48) translate(0 8) scale(.92)" /></Glow><Spark x={20} y={30} r={3} c={GOLD} /><Spark x={78} y={48} r={2.4} /></>),
  // 군인
  so_ap: (u) => (<>
    <path d="M6 48 H40" stroke={u.p.a} strokeWidth="3" strokeLinecap="round" opacity=".8" /><path d="M2 38 H26 M4 58 H30" stroke={u.p.b} strokeWidth="2" strokeLinecap="round" opacity=".6" />
    <rect x="60" y="14" width="10" height="68" rx="2" fill={u.d} stroke={u.p.o} strokeWidth="1.4" /><polygon points={star(65, 48, 7, 16, 7)} fill={u.h} />
    <Glow u={u}><g transform="rotate(90 48 48)"><path d="M48 6 C57 16 60 28 60 40 V66 H36 V40 C36 28 39 16 48 6 Z" fill="#d8dee6" stroke={u.p.o} strokeWidth="1.5" strokeLinejoin="round" /><path d="M48 6 C53 12 56 20 58 28 H38 C40 20 43 12 48 6 Z" fill={u.m} /><rect x="35" y="66" width="26" height="12" rx="2" fill={GOLD} stroke={u.p.o} strokeWidth="1.4" /><path d="M41 18 V64" stroke="#fff" strokeWidth="2.4" opacity=".6" /></g></Glow></>),
  so_napalm: (u) => (<>
    <ellipse cx="48" cy="80" rx="38" ry="9" fill={u.m} opacity=".8" filter={u.gs} /><ellipse cx="48" cy="80" rx="30" ry="6" fill={u.p.a} opacity=".7" />
    <Glow u={u}><Flame u={u} t="translate(-20 10) scale(.6)" /><Flame u={u} t="translate(26 14) scale(.55)" /><Flame u={u} t="translate(7 -6) scale(.86)" /></Glow>
    <circle cx="20" cy="22" r="2.4" fill={u.p.a} /><circle cx="78" cy="30" r="1.8" fill={u.p.b} /><Spark x={72} y={14} r={2.4} c={u.p.a} /></>),
  so_burst: (u) => (<>
    {[0, 1, 2].map((i) => <g key={i} transform={`translate(${-22 + i * 22} ${14 - i * 12}) rotate(40 48 48) scale(.62)`} opacity={0.55 + i * 0.22}><path d="M48 6 C57 16 60 28 60 40 V66 H36 V40 C36 28 39 16 48 6 Z" fill={u.s} stroke={u.p.o} strokeWidth="2" /><rect x="35" y="66" width="26" height="14" rx="2" fill={GOLD} stroke={u.p.o} strokeWidth="2" /><path d="M48 92 V120" stroke={u.p.a} strokeWidth="5" strokeLinecap="round" opacity=".7" /></g>)}
    <Glow u={u} soft><polygon points={star(20, 76, 6, 14, 5)} fill={u.h} /></Glow><Spark x={82} y={14} r={3} /></>),
  so_cluster: (u) => (<>
    <Glow u={u} soft><Burst u={u} cx={48} cy={46} r={22} n={8} /></Glow>
    {[[18, 20], [80, 24], [14, 72], [82, 74], [48, 88]].map(([x, y], i) => <g key={i}><line x1="48" y1="46" x2={x} y2={y} stroke={u.p.a} strokeWidth="1.6" strokeDasharray="2 3" opacity=".8" /><circle cx={x} cy={y} r="8" fill="#3d4a2c" stroke={u.p.o} strokeWidth="1.4" /><path d={`M${x - 5} ${y - 2} H${x + 5} M${x} ${y - 7} V${y + 7}`} stroke="#1c2414" strokeWidth="1.2" /><circle cx={x - 2.5} cy={y - 3} r="2" fill="#fff" opacity=".45" /></g>)}</>),
  so_rocket: (u) => (<>
    <path d="M4 92 Q30 78 44 60" stroke="#cfd6dd" strokeWidth="9" strokeLinecap="round" opacity=".35" filter={u.gs} /><Glow u={u}><Rocket u={u} t="rotate(40 48 48) translate(6 -2) scale(.9)" /></Glow>
    <Spark x={18} y={18} r={2.6} c={u.p.a} /><circle cx="80" cy="80" r="2.2" fill={u.p.b} /></>),
  so_airstrike: (u) => (<>
    <path d="M6 22 L40 12 L62 8 L70 12 L48 20 L60 30 L54 32 L38 24 L14 28 Z" fill="#2c3440" stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" />
    {[[30, 44], [50, 52], [70, 60]].map(([x, y], i) => <g key={i} transform={`translate(${x} ${y}) rotate(160)`}><path d="M0 -10 C4 -6 5 0 5 6 H-5 C-5 0 -4 -6 0 -10 Z" fill="#d8dee6" stroke={u.p.o} strokeWidth="1.1" /><path d="M-5 6 L-8 11 H8 L5 6 Z" fill={u.p.c} stroke={u.p.o} strokeWidth="1" /></g>)}
    <Glow u={u}><Burst u={u} cx={24} cy={78} r={15} n={8} /><Burst u={u} cx={52} cy={82} r={12} n={7} rot={0.5} /><Burst u={u} cx={78} cy={80} r={14} n={8} rot={0.1} /></Glow></>),
  // 견습 궁수
  ar_ricochet: (u) => (<>
    <Crack u={u} d="M10 82 L40 30 L62 70 L86 16" w={2.6} /><circle cx="40" cy="30" r="7" fill={u.h} /><circle cx="62" cy="70" r="7" fill={u.h} />
    <Glow u={u}><Arrow u={u} t="translate(40 -30) rotate(30 48 48) scale(.5)" /></Glow><Spark x={40} y={30} r={3.4} /><Spark x={62} y={70} r={3.4} /></>),
  ar_eagle: (u) => (<>
    <Glow u={u} soft><path d="M6 48 Q48 8 90 48 Q48 88 6 48 Z" fill={u.d} stroke={u.p.a} strokeWidth="2" strokeLinejoin="round" /></Glow>
    <circle cx="48" cy="48" r="20" fill={u.m} stroke={u.p.o} strokeWidth="1.5" /><circle cx="48" cy="48" r="13" fill={GOLD} /><path d="M48 36 Q53 48 48 60 Q43 48 48 36 Z" fill="#0a1206" />
    <circle cx="42" cy="41" r="3.4" fill="#fff" opacity=".9" /><path d="M48 4 V22 M48 74 V92 M4 48 H18 M78 48 H92" stroke={u.p.a} strokeWidth="2" strokeLinecap="round" /></>),
  ar_split: (u) => (<>
    <Glow u={u}><Arrow u={u} t="translate(0 30) scale(.62) translate(29 20)" /><Arrow u={u} t="rotate(-34 48 62) translate(18 -2) scale(.62)" /><Arrow u={u} t="rotate(34 48 62) translate(18 -2) scale(.62)" /></Glow>
    <polygon points={star(48, 62, 6, 11, 4)} fill="#fff" /><Spark x={16} y={76} r={2.4} c={u.p.a} /><Spark x={82} y={72} r={2} c={u.p.a} /></>),
  ar_explosive: (u) => (<>
    <Glow u={u}><Burst u={u} cx={62} cy={34} r={27} n={9} fill="#ff9a2a" /></Glow><Arrow u={u} t="rotate(40 48 48) translate(-2 22) scale(.72)" c="#ffd98a" />
    <circle cx="20" cy="26" r="2.4" fill="#ffd98a" /><circle cx="86" cy="70" r="2" fill="#ffb23a" /></>),
  ar_gale: (u) => (<>
    <path d="M4 70 Q30 40 62 46 M2 52 Q30 26 70 30 M10 86 Q36 60 60 62" fill="none" stroke={u.p.a} strokeWidth="2.6" strokeLinecap="round" opacity=".7" />
    <Glow u={u}><path d="M10 84 Q30 34 88 10 Q60 40 44 66 Q30 74 10 84 Z" fill={u.h} /></Glow><Arrow u={u} t="rotate(52 48 48) translate(0 -2) scale(.9)" />
    <ellipse cx="34" cy="62" rx="5" ry="15" fill="none" stroke="#fff" strokeWidth="1.6" transform="rotate(52 34 62)" opacity=".8" /></>),
  ar_rain: (u) => (<>
    <ellipse cx="48" cy="84" rx="38" ry="8" fill="none" stroke={u.p.b} strokeWidth="2" /><ellipse cx="48" cy="84" rx="26" ry="5" fill={u.p.b} opacity=".3" />
    <Glow u={u} soft>{[[0, -8], [22, -16], [46, -6], [10, 22], [34, 26], [54, 18]].map(([x, y], i) => <Arrow key={i} u={u} t={`translate(${x} ${y}) scale(.5) rotate(192 48 48)`} />)}</Glow>
    {[[22, 84], [48, 88], [72, 82]].map(([x, y], i) => <Spark key={i} x={x} y={y} r={2.6} />)}</>),
  // 빙설의 소환사
  fr_nova: (u) => (<>
    <Rings u={u} rs={[40, 31]} w={2.4} /><Glow u={u}><g stroke={u.p.a} strokeWidth="4.4" strokeLinecap="round">{[0, 60, 120].map((r) => <g key={r} transform={`rotate(${r} 48 48)`}><line x1="48" y1="14" x2="48" y2="82" /><path d="M48 24 L40 16 M48 24 L56 16 M48 72 L40 80 M48 72 L56 80 M48 36 L41 30 M48 36 L55 30 M48 60 L41 66 M48 60 L55 66" fill="none" strokeWidth="2.8" /></g>)}</g></Glow>
    <polygon points={star(48, 48, 6, 10, 6)} fill="#fff" /><Spark x={14} y={16} r={2.6} /><Spark x={82} y={80} r={2.2} /></>),
  fr_shatter: (u) => (<>
    <Glow u={u} soft><path d="M48 8 L74 34 L64 82 H32 L22 34 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.4" strokeLinejoin="round" /></Glow>
    <path d="M48 8 L48 40 L22 34 Z M48 40 L74 34 L64 82 Z" fill="#fff" opacity=".4" /><Crack u={u} d="M48 10 L42 30 L54 44 L40 58 L50 80" w={2.2} />
    <path d="M42 30 L26 38 M54 44 L70 40 M40 58 L28 70" stroke="#fff" strokeWidth="1.6" /><path d="M78 20 L88 10 L86 26 Z M10 60 L4 74 L18 70 Z M80 70 L92 76 L82 84 Z" fill={u.p.a} stroke={u.p.o} strokeWidth="1" /></>),
  fr_lance: (u) => (<>
    <path d="M4 92 L40 56 M14 96 L44 66 M0 78 L30 50" stroke={u.p.a} strokeWidth="2.2" strokeLinecap="round" opacity=".65" />
    <Glow u={u}><Shard u={u} t="rotate(45 48 48) translate(0 -6) scale(1.02)" /></Glow><Spark x={80} y={16} r={3.6} /><circle cx="24" cy="24" r="2" fill="#fff" /><circle cx="76" cy="72" r="2.4" fill={u.p.a} /></>),
  fr_spikes: (u) => (<>
    <Groundline u={u} y={84} /><Glow u={u} soft><Shard u={u} t="translate(-22 22) rotate(-16 48 80) scale(.62)" /><Shard u={u} t="translate(24 24) rotate(18 48 80) scale(.58)" /><Shard u={u} t="translate(0 -2) scale(.92)" /></Glow>
    <path d="M12 88 Q48 76 84 88" stroke={u.p.a} strokeWidth="2.4" fill="none" strokeLinecap="round" /><Spark x={76} y={18} r={2.6} /><Spark x={18} y={30} r={2} /></>),
  fr_blizzard: (u) => (<>
    <Glow u={u}><Spiral u={u} n={4} r={36} w={5} /></Glow>
    {[[20, 22, 3], [74, 18, 2.4], [80, 64, 3], [16, 70, 2.4], [48, 10, 2], [60, 84, 2.2], [34, 50, 1.8]].map(([x, y, r], i) => <Spark key={i} x={x} y={y} r={r} />)}
    <polygon points={star(48, 48, 6, 9, 4.5)} fill="#fff" /></>),
  fr_comet: (u) => (<>
    <path d="M0 0 L74 50 L52 72 Z" fill={u.h} opacity=".85" filter={u.gs} /><path d="M10 4 L70 54 L60 64 Z" fill="#fff" opacity=".8" />
    <Glow u={u}><path d="M66 40 L84 56 L80 78 L60 86 L44 72 L48 52 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.5" strokeLinejoin="round" /></Glow>
    <path d="M66 40 L64 62 L48 52 Z M64 62 L84 56 L80 78 Z" fill="#fff" opacity=".5" /><path d="M64 62 L60 86 L44 72 Z" fill="#000" opacity=".2" /><Spark x={22} y={70} r={2.4} /><Spark x={86} y={22} r={2} /></>),
  // 화염술사
  py_meteor: (u) => (<>
    {[[0, 0, 1], [-30, 26, 0.55], [26, -24, 0.5]].map(([x, y, s], i) => <g key={i} transform={`translate(${x} ${y}) translate(48 48) scale(${s}) translate(-48 -48)`}><path d="M6 2 L78 52 L52 78 Z" fill={u.m} opacity=".9" filter={i ? undefined : u.gs} /><path d="M18 12 L72 56 L60 68 Z" fill={u.p.a} opacity=".9" /><circle cx="64" cy="64" r="18" fill="#5a2a14" stroke={u.p.o} strokeWidth="1.6" /><path d="M52 58 Q60 50 70 54 M56 72 Q66 76 74 68" stroke={u.p.b} strokeWidth="2.6" fill="none" strokeLinecap="round" /><circle cx="58" cy="60" r="3" fill={u.p.a} /></g>)}</>),
  py_ignite: (u) => (<>
    <Glow u={u}><Flame u={u} t="translate(0 -2)" /></Glow><circle cx="48" cy="66" r="7" fill="#fff" />
    <path d="M18 60 Q10 44 20 30 M78 60 Q86 44 76 30" stroke={u.p.b} strokeWidth="3" fill="none" strokeLinecap="round" opacity=".8" /><Spark x={16} y={18} r={2.4} c={u.p.a} /><Spark x={82} y={20} r={2} c={u.p.a} /></>),
  py_pillar: (u) => (<>
    <ellipse cx="48" cy="84" rx="36" ry="8" fill="none" stroke={u.p.b} strokeWidth="2.2" /><ellipse cx="48" cy="84" rx="22" ry="5" fill={u.p.a} opacity=".6" />
    <Glow u={u}><path d="M30 84 C24 60 36 44 32 22 C40 30 42 16 48 2 C54 16 58 28 64 20 C60 44 72 60 66 84 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" /></Glow>
    <path d="M40 84 C36 62 46 46 48 24 C52 44 60 62 56 84 Z" fill={u.h} /><path d="M45 84 C44 68 48 56 48 42 C50 56 53 68 51 84 Z" fill="#fff" /><circle cx="18" cy="40" r="2.4" fill={u.p.a} /><circle cx="80" cy="30" r="2" fill={u.p.b} /></>),
  py_ring: (u) => (<>
    <Glow u={u}><circle cx="48" cy="48" r="31" fill="none" stroke={u.p.b} strokeWidth="9" /><circle cx="48" cy="48" r="31" fill="none" stroke={u.p.a} strokeWidth="3.4" /></Glow>
    {[...Array(10)].map((_, i) => <g key={i} transform={`rotate(${i * 36} 48 48) translate(48 12) scale(.2) translate(-48 -84)`}><path d="M48 8 C58 26 74 36 69 57 C66 74 56 84 48 84 C40 84 30 74 27 57 C25 44 33 38 37 27 C40 36 44 38 46 33 C48 26 46 17 48 8 Z" fill={u.m} stroke={u.p.o} strokeWidth="4" /></g>)}
    <polygon points={star(48, 48, 4, 10, 3.5)} fill="#fff" opacity=".9" /></>),
  py_breath: (u) => (<>
    <Glow u={u}><path d="M10 48 C30 30 56 10 92 6 C82 26 86 40 92 48 C86 56 82 70 92 90 C56 86 30 66 10 48 Z" fill={u.m} /></Glow>
    <path d="M12 48 C32 38 56 26 82 24 C76 38 78 46 82 48 C78 50 76 58 82 72 C56 70 32 58 12 48 Z" fill={u.h} /><path d="M12 48 C30 44 50 40 68 40 C66 46 66 50 68 56 C50 56 30 52 12 48 Z" fill="#fff" />
    <path d="M2 30 L20 42 L4 48 L20 54 L2 66 L10 48 Z" fill={u.p.o} stroke={u.p.b} strokeWidth="1.2" strokeLinejoin="round" /></>),
  py_phoenix: (u) => (<>
    <Glow u={u}><path d="M48 34 Q30 6 4 12 Q18 20 18 34 Q8 32 2 42 Q20 42 28 54 Q38 62 48 56 Q58 62 68 54 Q76 42 94 42 Q88 32 78 34 Q78 20 92 12 Q66 6 48 34 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" /></Glow>
    <path d="M48 36 Q34 18 16 18 Q28 26 28 40 Q38 52 48 50 Q58 52 68 40 Q68 26 80 18 Q62 18 48 36 Z" fill={u.h} />
    <path d="M48 26 L55 50 L60 92 L48 74 L36 92 L41 50 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.2" strokeLinejoin="round" /><path d="M48 34 L52 52 L48 70 L44 52 Z" fill="#fff" />
    <path d="M48 14 L54 26 L48 32 L42 26 Z" fill={u.p.a} stroke={u.p.o} strokeWidth="1.1" /><path d="M48 14 L50 6 L52 16" stroke={u.p.b} strokeWidth="1.6" fill="none" /></>),
  // 기계공학자
  me_overclock: (u) => (<>
    <Glow u={u} soft><polygon points={star(48, 48, 10, 38, 30)} fill={u.d} stroke={u.p.b} strokeWidth="2" strokeLinejoin="round" /></Glow>
    <circle cx="48" cy="48" r="23" fill="#0c1826" stroke={u.p.a} strokeWidth="2" /><path d="M30 56 A20 20 0 0 1 66 40" fill="none" stroke={u.p.b} strokeWidth="4" strokeLinecap="round" /><path d="M66 40 A20 20 0 0 1 66 56" fill="none" stroke="#ff4a3a" strokeWidth="4" strokeLinecap="round" />
    <path d="M48 50 L64 34" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" /><circle cx="48" cy="50" r="4" fill={GOLD} /><Spark x={80} y={16} r={3} /></>),
  me_missile: (u) => (<>
    <rect x="10" y="50" width="76" height="36" rx="6" fill={u.d} stroke={u.p.o} strokeWidth="1.5" />{[24, 48, 72].map((x) => <g key={x}><circle cx={x} cy="68" r="9" fill="#0c1826" stroke={u.p.b} strokeWidth="1.6" /><circle cx={x} cy="68" r="4" fill={u.p.c} /></g>)}
    <Glow u={u}><Rocket u={u} t="translate(0 -8) scale(.5) translate(0 0)" /><Rocket u={u} t="translate(40 -2) rotate(14 48 48) scale(.44)" /><Rocket u={u} t="translate(-18 4) rotate(-14 48 48) scale(.44) translate(-20 0)" /></Glow></>),
  me_tesla: (u) => (<>
    <path d="M38 88 H58 L54 52 H42 Z" fill={u.d} stroke={u.p.o} strokeWidth="1.4" /><path d="M36 60 H60 M38 70 H58 M39 80 H57" stroke={GOLD} strokeWidth="3" strokeLinecap="round" />
    <Glow u={u}><circle cx="48" cy="40" r="13" fill={u.m} stroke={u.p.o} strokeWidth="1.5" /><path d="M48 28 L30 14 L34 24 L14 16 M48 28 L62 10 L62 22 L84 12 M60 40 L74 44 L70 52 L90 58 M36 40 L20 46 L26 52 L6 62" fill="none" stroke={u.p.a} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" /></Glow>
    <circle cx="43" cy="35" r="4" fill="#fff" opacity=".85" /><Spark x={14} y={16} r={2.4} /><Spark x={84} y={12} r={2.4} /><Spark x={90} y={58} r={2} /></>),
  me_drone: (u) => (<>
    <path d="M40 60 L28 92 M56 60 L68 92" stroke={u.p.b} strokeWidth="2" opacity=".5" /><path d="M44 62 L40 96 H56 L52 62 Z" fill={u.h} opacity=".7" filter={u.gs} />
    <ellipse cx="20" cy="26" rx="18" ry="4" fill={u.p.a} opacity=".55" /><ellipse cx="76" cy="26" rx="18" ry="4" fill={u.p.a} opacity=".55" /><path d="M20 26 V36 L36 42 M76 26 V36 L60 42" stroke={u.p.o} strokeWidth="4" fill="none" strokeLinecap="round" /><path d="M20 26 V36 L36 42 M76 26 V36 L60 42" stroke="#8fa3b8" strokeWidth="2" fill="none" strokeLinecap="round" />
    <Glow u={u} soft><path d="M28 44 Q48 28 68 44 Q64 62 48 64 Q32 62 28 44 Z" fill={u.d} stroke={u.p.o} strokeWidth="1.5" /></Glow><circle cx="48" cy="48" r="8" fill={u.m} stroke={u.p.o} strokeWidth="1.4" /><circle cx="46" cy="46" r="3" fill="#fff" /></>),
  me_mine: (u) => (<>
    <Rings u={u} cx={48} cy={56} rs={[40, 30]} w={1.6} o={0.6} /><ellipse cx="48" cy="72" rx="34" ry="8" fill="#000" opacity=".4" />
    {[...Array(8)].map((_, i) => <rect key={i} x="45" y="22" width="6" height="12" rx="2" fill="#8fa3b8" stroke={u.p.o} strokeWidth="1.2" transform={`rotate(${i * 45} 48 56)`} />)}
    <circle cx="48" cy="56" r="24" fill={u.d} stroke={u.p.o} strokeWidth="1.6" /><circle cx="48" cy="56" r="17" fill="none" stroke={u.p.b} strokeWidth="1.4" opacity=".8" />
    <Glow u={u}><circle cx="48" cy="56" r="8" fill="#ff3a2a" /></Glow><circle cx="45" cy="53" r="3" fill="#fff" /><path d="M32 44 Q40 36 50 36" stroke="#fff" strokeWidth="2" fill="none" opacity=".5" strokeLinecap="round" /></>),
  me_orbital: (u) => (<>
    <path d="M34 20 L62 20 L74 92 L22 92 Z" fill={u.p.b} opacity=".3" filter={u.gs} /><Glow u={u}><path d="M42 22 H54 L60 90 H36 Z" fill={u.m} /></Glow><path d="M46 22 H50 L52 90 H44 Z" fill="#fff" />
    <ellipse cx="48" cy="88" rx="34" ry="7" fill={u.h} opacity=".85" /><ellipse cx="48" cy="88" rx="16" ry="3.4" fill="#fff" />
    <rect x="6" y="6" width="26" height="12" rx="1.5" fill="#1a3a6a" stroke={u.p.b} strokeWidth="1.2" /><rect x="64" y="6" width="26" height="12" rx="1.5" fill="#1a3a6a" stroke={u.p.b} strokeWidth="1.2" /><path d="M15 6 V18 M23 6 V18 M73 6 V18 M81 6 V18" stroke={u.p.b} strokeWidth=".8" />
    <rect x="36" y="2" width="24" height="20" rx="4" fill="#cfd8e2" stroke={u.p.o} strokeWidth="1.4" /><circle cx="48" cy="14" r="5" fill={u.p.b} /></>),
  // 시공의 방랑자
  ch_stop: (u) => (<>
    <Glow u={u} soft><Clock u={u} r={34} h={-0.9} m={1.6} /></Glow><rect x="38" y="34" width="7" height="28" rx="2" fill="#fff" stroke={u.p.o} strokeWidth="1.2" /><rect x="51" y="34" width="7" height="28" rx="2" fill="#fff" stroke={u.p.o} strokeWidth="1.2" />
    <Spark x={14} y={16} r={2.6} c={GOLD} /><Spark x={84} y={80} r={2.2} /></>),
  ch_echo: (u) => (<>
    {[0, 1, 2].map((i) => <g key={i} transform={`translate(${-24 + i * 20} ${10 - i * 6})`} opacity={0.3 + i * 0.35}><Crescent u={u} t="rotate(70 48 48) scale(.8) translate(12 14)" fill={i === 2 ? u.h : u.m} /></g>)}
    <Glow u={u}><circle cx="24" cy="76" r="11" fill={u.d} stroke={GOLD} strokeWidth="2" /></Glow><path d="M24 76 V69 M24 76 L29 79" stroke="#fff" strokeWidth="2" strokeLinecap="round" /><Spark x={80} y={18} r={3} /></>),
  ch_hands: (u) => (<>
    <Rings u={u} rs={[40]} w={1.6} o={0.6} />{[...Array(12)].map((_, i) => { const a = (i * Math.PI) / 6; return <circle key={i} cx={48 + Math.sin(a) * 40} cy={48 - Math.cos(a) * 40} r={i % 3 ? 1.6 : 3} fill={i % 3 ? u.p.b : GOLD} />; })}
    <Glow u={u}><path d="M48 48 L42 30 L48 4 L54 30 Z" fill={u.s} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" transform="rotate(35 48 48)" /><path d="M48 48 L43 36 L48 18 L53 36 Z" fill={GOLD} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" transform="rotate(-80 48 48)" /></Glow>
    <path d="M70 12 A44 44 0 0 1 90 44" fill="none" stroke={u.p.a} strokeWidth="3" strokeLinecap="round" opacity=".8" /><circle cx="48" cy="48" r="5" fill="#fff" stroke={u.p.o} strokeWidth="1.2" /></>),
  ch_field: (u) => (<>
    <Glow u={u} soft><ellipse cx="48" cy="52" rx="42" ry="30" fill={u.d} stroke={u.p.b} strokeWidth="2" /></Glow>
    {[36, 26, 16].map((r, i) => <ellipse key={r} cx="48" cy="52" rx={r} ry={r * 0.7} fill="none" stroke={i % 2 ? GOLD : u.p.a} strokeWidth="1.6" strokeDasharray={`${6 + i * 3} 5`} transform={`rotate(${i * 25} 48 52)`} />)}
    <path d="M38 28 H58 C58 44 50 46 50 52 C50 58 58 60 58 76 H38 C38 60 46 58 46 52 C46 46 38 44 38 28 Z" fill="#0c0626" stroke={GOLD} strokeWidth="2" strokeLinejoin="round" /><path d="M42 32 H54 C53 40 48 42 48 46 C48 42 43 40 42 32 Z M43 72 Q48 60 53 72 Z" fill={u.p.a} /></>),
  ch_collapse: (u) => (<>
    <Glow u={u}><polygon points={star(48, 48, 12, 44, 14, 0.1)} fill={u.m} /></Glow><circle cx="48" cy="48" r="17" fill="#07031a" stroke={u.p.a} strokeWidth="2" />
    <g transform="translate(48 48) scale(.42) translate(-48 -48)"><Clock u={u} r={30} h={0.4} m={3.6} /></g><Crack u={u} d="M48 24 L44 40 L54 50 L46 62 L52 74" w={1.8} />
    {[[14, 20], [82, 26], [16, 78], [80, 76]].map(([x, y], i) => <path key={i} d={`M${x} ${y} L${48 + (x - 48) * 0.6} ${48 + (y - 48) * 0.6}`} stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".8" />)}</>),
  ch_rewind: (u) => (<>
    <Glow u={u}><path d="M48 10 A38 38 0 1 1 13 33" fill="none" stroke={u.p.b} strokeWidth="7" strokeLinecap="round" /><path d="M2 22 L15 40 L30 24 Z" fill={u.p.a} stroke={u.p.o} strokeWidth="1.2" strokeLinejoin="round" /></Glow>
    <path d="M48 10 A38 38 0 1 1 13 33" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".8" />
    <path d="M48 76 C30 62 30 44 40 42 C45 41 48 46 48 46 C48 46 51 41 56 42 C66 44 66 62 48 76 Z" fill="#ff5a7a" stroke={u.p.o} strokeWidth="1.5" strokeLinejoin="round" /><path d="M48 52 V66 M41 59 H55" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" /></>),
  // 원펀맨
  op_wave: (u) => (<>
    {[40, 30, 20].map((r, i) => <path key={r} d={`M${56 + i * 4} ${48 - r} A${r} ${r} 0 0 1 ${56 + i * 4} ${48 + r}`} fill="none" stroke={i ? u.p.b : u.p.a} strokeWidth={5 - i} strokeLinecap="round" opacity={0.5 + i * 0.2} transform="translate(8 0)" />)}
    <Glow u={u}><Fist u={u} t="translate(-14 2) rotate(-90 48 48) scale(.78)" /></Glow><Spark x={84} y={16} r={2.6} /><Spark x={86} y={82} r={2.2} c={u.p.a} /></>),
  op_barrage: (u) => (<>
    {[[-24, -20, 0.42, 0.45], [22, -24, 0.46, 0.6], [-26, 22, 0.5, 0.7], [24, 22, 0.44, 0.55]].map(([x, y, s, o], i) => <g key={i} opacity={o} transform={`translate(${x} ${y}) translate(48 48) scale(${s}) translate(-48 -48)`}><Fist u={u} /></g>)}
    <Glow u={u}><Fist u={u} t="translate(48 50) scale(.7) translate(-48 -48)" /></Glow>
    {[...Array(10)].map((_, i) => { const a = (i * Math.PI) / 5 + 0.3; return <line key={i} x1={48 + Math.cos(a) * 36} y1={50 + Math.sin(a) * 36} x2={48 + Math.cos(a) * 46} y2={50 + Math.sin(a) * 46} stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity=".8" />; })}</>),
  op_leap: (u) => (<>
    <Groundline u={u} y={82} /><Crack u={u} d="M48 80 L30 86 L14 80 M48 80 L62 90 L84 82 M48 80 L44 94" w={2.4} c={GOLD} />
    <path d="M30 4 L34 40 M66 2 L62 38 M48 0 V30" stroke={u.p.a} strokeWidth="3" strokeLinecap="round" opacity=".7" />
    <Glow u={u}><Fist u={u} t="translate(0 4) rotate(180 48 44) scale(.72) translate(18 6)" /></Glow><Burst u={u} cx={48} cy={80} r={12} n={8} /></>),
  op_serious: (u) => (<>
    <Glow u={u}><path d="M2 48 L60 20 L52 40 L94 30 L60 48 L94 66 L52 56 L60 76 Z" fill={u.m} /></Glow><path d="M10 48 L56 32 L52 44 L80 40 L56 48 L80 56 L52 52 L56 64 Z" fill="#fff" />
    <Fist u={u} t="translate(-22 2) rotate(-90 48 48) scale(.66)" /><path d="M4 14 L22 20 M2 82 L22 76 M10 30 L24 34 M10 66 L24 62" stroke={u.p.o} strokeWidth="2.4" strokeLinecap="round" /></>),
  // 혈마법사
  bl_bolt: (u) => (<>
    <path d="M4 92 Q30 76 46 58" stroke={u.p.b} strokeWidth="10" strokeLinecap="round" opacity=".4" filter={u.gs} /><path d="M10 86 Q30 72 44 60" stroke={u.p.a} strokeWidth="3" strokeLinecap="round" opacity=".8" fill="none" />
    <Glow u={u}><Drop u={u} t="rotate(45 48 48) translate(8 -10) scale(.8)" /></Glow><circle cx="22" cy="30" r="4" fill={u.m} stroke={u.p.o} strokeWidth="1" /><circle cx="78" cy="74" r="3" fill={u.m} stroke={u.p.o} strokeWidth="1" /><Spark x={82} y={18} r={2.6} c={u.p.a} /></>),
  bl_nova: (u) => (<>
    <Glow u={u}><polygon points={star(48, 48, 11, 44, 18, 0.2)} fill={u.m} stroke={u.p.o} strokeWidth="1.3" strokeLinejoin="round" /></Glow><polygon points={star(48, 48, 9, 26, 12, 0.5)} fill={u.h} />
    <circle cx="48" cy="48" r="9" fill="#fff" />{[[12, 14, 4], [84, 20, 3.4], [86, 78, 4], [10, 76, 3], [48, 4, 2.6]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={u.m} stroke={u.p.o} strokeWidth="1" />)}</>),
  bl_lance: (u) => (<>
    <Glow u={u}>{[-36, 0, 36].map((r) => <g key={r} transform={`rotate(${r} 48 92) translate(48 48) scale(${r ? 0.66 : 0.82}) translate(-48 -48) translate(0 ${r ? 4 : -8})`}><path d="M48 2 L57 34 L51 34 L52 92 H44 L45 34 L39 34 Z" fill={u.m} stroke={u.p.o} strokeWidth="1.6" strokeLinejoin="round" /><path d="M48 2 L48 34 L39 34 Z" fill="#fff" opacity=".5" /></g>)}</Glow>
    <circle cx="48" cy="88" r="9" fill={u.h} /><Spark x={14} y={22} r={2.4} c={u.p.a} /><Spark x={82} y={22} r={2.4} c={u.p.a} /></>),
  bl_pool: (u) => (<>
    <Glow u={u} soft><ellipse cx="48" cy="68" rx="42" ry="18" fill={u.m} stroke={u.p.o} strokeWidth="1.4" /></Glow><ellipse cx="48" cy="66" rx="30" ry="11" fill="none" stroke={u.p.a} strokeWidth="1.6" opacity=".7" /><ellipse cx="44" cy="64" rx="14" ry="4" fill="#fff" opacity=".35" />
    <Drop u={u} t="translate(48 32) scale(.42) translate(-48 -48)" /><circle cx="24" cy="66" r="4" fill={u.p.a} opacity=".8" /><circle cx="70" cy="72" r="3" fill={u.p.a} opacity=".8" />
    <path d="M22 44 V30 M16 36 H28 M74 40 V28 M68 34 H80" stroke="#7dffa0" strokeWidth="3.4" strokeLinecap="round" /></>),
  bl_bats: (u) => (<>
    <circle cx="64" cy="30" r="24" fill={u.m} opacity=".8" filter={u.gs} /><circle cx="64" cy="30" r="20" fill={u.h} />
    <Bat u={u} t="translate(-22 -22) scale(.42)" fill="#1a0408" /><Bat u={u} t="translate(40 -6) scale(.36) rotate(12 48 48)" fill="#1a0408" />
    <Glow u={u} soft><Bat u={u} t="translate(0 16) scale(.92)" fill={u.d} /></Glow><circle cx="45" cy="57.5" r="1.6" fill="#ff3a52" /><circle cx="51" cy="57.5" r="1.6" fill="#ff3a52" /></>),
  bl_moon: (u) => (<>
    <Glow u={u}><circle cx="48" cy="40" r="30" fill={u.m} stroke={u.p.o} strokeWidth="1.4" /></Glow><circle cx="40" cy="32" r="22" fill={u.p.a} opacity=".3" />
    <circle cx="58" cy="30" r="6" fill={u.p.c} opacity=".6" /><circle cx="38" cy="48" r="8" fill={u.p.c} opacity=".5" /><circle cx="56" cy="54" r="4" fill={u.p.c} opacity=".5" />
    <path d="M0 96 V84 L10 74 L16 84 L26 66 L34 82 L44 76 L52 86 L62 70 L70 84 L80 72 L88 82 L96 76 V96 Z" fill="#0c0206" />
    <path d="M30 66 Q28 76 30 82 M48 70 Q46 80 48 88 M66 66 Q64 74 66 80" stroke={u.p.b} strokeWidth="3" strokeLinecap="round" /></>),
  // 차원파쇄자
  ri_shatter: (u) => (<>
    <Glow u={u}><polygon points={star(48, 48, 8, 42, 20, 0.3)} fill={u.m} /></Glow>
    <path d="M48 48 L20 10 L34 44 Z M48 48 L84 16 L58 34 Z M48 48 L90 62 L62 58 Z M48 48 L58 92 L44 64 Z M48 48 L6 70 L34 56 Z" fill={u.p.a} stroke={u.p.o} strokeWidth="1.1" strokeLinejoin="round" opacity=".92" />
    <path d="M48 48 L20 10 M48 48 L84 16 M48 48 L90 62 M48 48 L58 92 M48 48 L6 70" stroke="#fff" strokeWidth="1.4" /><circle cx="48" cy="48" r="7" fill="#fff" /></>),
  ri_fast: (u) => (<>
    <path d="M2 30 H30 M6 48 H26 M2 66 H30" stroke={u.p.a} strokeWidth="3" strokeLinecap="round" opacity=".7" />
    <Glow u={u}><path d="M56 6 L44 30 L58 42 L42 62 L54 90 L74 62 L60 50 L76 28 Z" fill="#0a0318" stroke={u.p.b} strokeWidth="2.6" strokeLinejoin="round" /></Glow>
    <path d="M58 16 L52 30 L64 42 L50 62 L56 80" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /><Spark x={82} y={14} r={3} /><Spark x={32} y={84} r={2.2} c={u.p.a} /></>),
  ri_collapse: (u) => (<>
    <Glow u={u} soft><Spiral u={u} n={5} r={38} w={3.4} /></Glow><circle cx="48" cy="48" r="16" fill="#05010c" stroke={u.p.a} strokeWidth="2.4" />
    <path d="M14 14 L30 30 M82 14 L66 30 M14 82 L30 66 M82 82 L66 66" stroke="#fff" strokeWidth="3" strokeLinecap="round" /><path d="M30 30 L24 30 M30 30 L30 24 M66 30 L72 30 M66 30 L66 24 M30 66 L24 66 M30 66 L30 72 M66 66 L72 66 M66 66 L66 72" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /></>),
  ri_blade: (u) => (<>
    <path d="M0 96 L96 0" stroke="#05010c" strokeWidth="20" /><Glow u={u}><path d="M2 94 L40 62 L46 52 L94 2 L58 44 L52 54 Z" fill={u.h} /></Glow><path d="M6 90 L94 2" stroke="#fff" strokeWidth="2" />
    <path d="M20 96 L96 20 M0 76 L76 0" stroke={u.p.b} strokeWidth="1.6" opacity=".8" />
    {[[30, 40], [64, 60], [70, 14], [18, 70]].map(([x, y], i) => <Spark key={i} x={x} y={y} r={i % 2 ? 2 : 3} c={i % 2 ? u.p.a : "#fff"} />)}</>),
  ri_storm: (u) => (<>
    <Glow u={u}>{[[20, 0.9, 0, -8], [-50, 0.7, -14, 12], [80, 0.62, 18, 14], [140, 0.55, 2, 26]].map(([r, s, x, y], i) => <g key={i} transform={`translate(${x} ${y}) rotate(${r} 48 48) translate(48 48) scale(${s}) translate(-48 -48)`}><path d="M10 66 Q48 -14 86 66 Q48 20 10 66 Z" fill={i % 2 ? u.m : u.h} /><path d="M18 56 Q48 2 78 56" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></g>)}</Glow>
    <Spark x={14} y={16} r={2.6} /><Spark x={84} y={84} r={3} c={u.p.a} /><Spark x={82} y={20} r={2} /></>),
  ri_void: (u) => (<>
    <Glow u={u}><ellipse cx="48" cy="48" rx="44" ry="14" fill="none" stroke={u.p.b} strokeWidth="6" transform="rotate(-20 48 48)" /></Glow><ellipse cx="48" cy="48" rx="44" ry="14" fill="none" stroke="#fff" strokeWidth="1.6" transform="rotate(-20 48 48)" />
    <circle cx="48" cy="48" r="23" fill={u.m} filter={u.gs} /><circle cx="48" cy="48" r="19" fill="#030008" stroke={u.p.a} strokeWidth="2" />
    <path d="M10 62 A44 14 -20 0 0 86 34" fill="none" stroke={u.p.a} strokeWidth="5" strokeLinecap="round" opacity=".9" />
    {[[14, 18], [80, 14], [84, 78], [20, 82]].map(([x, y], i) => <path key={i} d={`M${x} ${y} Q${(x + 48) / 2 + 6} ${(y + 48) / 2 - 6} ${48 + (x - 48) * 0.45} ${48 + (y - 48) * 0.45}`} stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" opacity=".8" />)}</>),
};

export function hasTraitArt(id: string): boolean { return id in ART; }

/** 특성 일러스트(정사각). className으로 크기 지정 */
export function TraitArt({ id, className = "" }: { id: string; className?: string }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const draw = ART[id]; const p = PALS[id.slice(0, 2)] ?? PALS.kn;
  if (!draw) return null;
  const k = (n: string) => `ti${raw}${n}`;
  const u: U = { m: `url(#${k("m")})`, h: `url(#${k("h")})`, d: `url(#${k("d")})`, s: `url(#${k("s")})`, gl: `url(#${k("gl")})`, gs: `url(#${k("gs")})`, p };
  return (
    <svg viewBox="0 0 96 96" className={className} role="img" aria-hidden preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id={k("bg")} cx=".5" cy=".42" r=".75"><stop offset="0" stopColor={p.bg0} /><stop offset=".55" stopColor={p.bg1} /><stop offset="1" stopColor="#000" /></radialGradient>
        <linearGradient id={k("m")} x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stopColor={p.a} /><stop offset=".45" stopColor={p.b} /><stop offset="1" stopColor={p.c} /></linearGradient>
        <linearGradient id={k("h")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor={p.b} /></linearGradient>
        <linearGradient id={k("d")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={p.c} /><stop offset="1" stopColor={p.o} /></linearGradient>
        <linearGradient id={k("s")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset=".5" stopColor="#c9d6e6" /><stop offset="1" stopColor="#7c8ba3" /></linearGradient>
        <radialGradient id={k("vg")} cx=".5" cy=".5" r=".72"><stop offset=".55" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".7" /></radialGradient>
        <linearGradient id={k("gloss")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset=".4" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <filter id={k("gl")} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.2" /><feColorMatrix values="1.5 0 0 0 0  0 1.5 0 0 0  0 0 1.5 0 0  0 0 0 1.25 0" /></filter>
        <filter id={k("gs")} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5" /></filter>
      </defs>
      <rect width="96" height="96" fill={`url(#${k("bg")})`} />
      <g opacity=".16">{[...Array(14)].map((_, i) => <path key={i} d="M48 44 L44 -30 L52 -30 Z" fill={p.a} transform={`rotate(${i * 25.7 + 6} 48 44)`} />)}</g>
      <circle cx="48" cy="44" r="30" fill={p.b} opacity=".2" filter={u.gs} />
      {draw(u)}
      <rect width="96" height="96" fill={`url(#${k("vg")})`} />
      <rect width="96" height="96" fill={`url(#${k("gloss")})`} />
    </svg>
  );
}
