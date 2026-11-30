"use client";

import React, { useId } from "react";
import type { Upgrade3D } from "@/lib/game/engine3d";
import { t, tj } from "@/lib/i18n";
import { BuffIcon } from "./BuffIcons";
import { TraitArt, hasTraitArt } from "./TraitIcons";

// ---------------------------------------------------------------------------
// 강화 선택 카드 + 새로고침 버튼 — 전부 코드(SVG/CSS)로 그린 MMORPG풍 UI.
// - 카드 프레임은 등급별 금속 테두리·코너 장식·문장 보석·팔각 메달리온·명판으로 구성(이미지 에셋 없음).
// - 등급이 오를수록 장식이 늘어난다: 일반(강철) → 레어(사파이어) → 에픽(자수정·룬 고리) → 전설(황금·광휘·불씨).
// - 애니메이션 키프레임/호버 스타일은 app/globals.css 의 `.ugc-*` 규칙.
// ---------------------------------------------------------------------------

type Tier = "common" | "rare" | "epic" | "legendary";
interface TierStyle {
  /** 등급 이름 · 하단 탭 문구(스킬/스탯) — 한국어 원문(표시할 때 t()) */
  ko: string; skill: string; stat: string;
  hi: string; mid: string; lo: string; dark: string; glow: string;
  gemA: string; gemB: string; bgTop: string; bgBot: string; stars: number;
}
const TIERS: Record<Tier, TierStyle> = {
  common:    { ko: "일반", skill: "일반 스킬", stat: "일반 스탯", hi: "#f4f7fb", mid: "#aab4c3", lo: "#566173", dark: "#141a24", glow: "148,163,184", gemA: "#eef3f9", gemB: "#8492a8", bgTop: "#2b3443", bgBot: "#0c1017", stars: 1 },
  rare:      { ko: "레어", skill: "레어 스킬", stat: "레어 스탯", hi: "#dcf3ff", mid: "#4fb4f5", lo: "#17578f", dark: "#061a31", glow: "56,170,255",  gemA: "#b9e9ff", gemB: "#1c7fe0", bgTop: "#113a68", bgBot: "#040c1a", stars: 2 },
  epic:      { ko: "에픽", skill: "에픽 스킬", stat: "에픽 스탯", hi: "#f7deff", mid: "#c36cf6", lo: "#6a1f9c", dark: "#1d0631", glow: "190,110,255", gemA: "#f2c0ff", gemB: "#9a2be0", bgTop: "#3e1466", bgBot: "#0b0316", stars: 3 },
  legendary: { ko: "전설", skill: "전설 스킬", stat: "전설 스탯", hi: "#fff7d2", mid: "#ffc53d", lo: "#a8610a", dark: "#2a1402", glow: "255,190,60",  gemA: "#fff2b0", gemB: "#ff9a1a", bgTop: "#5c3708", bgBot: "#130902", stars: 4 },
};

// 카드 도형(viewBox 0 0 300 450) — 모서리를 깎은 판 + 상단 문장 돌출부
const OUTER = "M26 16 H112 L124 4 H176 L188 16 H274 L294 36 V424 L274 444 H26 L6 424 V36 Z";
const GROOVE = "M28 21 H114 L126 9 H174 L186 21 H272 L289 38 V422 L272 439 H28 L11 422 V38 Z";
const PANEL = "M30 25 H116 L128 13 H172 L184 25 H270 L285 40 V420 L270 435 H30 L15 420 V40 Z";
const INLINE = "M36 33 H264 L277 46 V414 L264 427 H36 L23 414 V46 Z";
const MX = 150, MY = 134; // 메달리온 중심
const oct = (a: number) => { const s = a * 0.4142; return `M${MX - s} ${MY - a} H${MX + s} L${MX + a} ${MY - s} V${MY + s} L${MX + s} ${MY + a} H${MX - s} L${MX - a} ${MY + s} V${MY - s} Z`; };
const starPts = (cx: number, cy: number, r: number) =>
  [...Array(10)].map((_, i) => { const a = (i * Math.PI) / 5, q = i % 2 ? r * 0.44 : r; return `${(cx + Math.sin(a) * q).toFixed(1)},${(cy - Math.cos(a) * q).toFixed(1)}`; }).join(" ");

/** 카드 프레임(SVG). 아이콘·글자는 UpgradeCard 가 HTML 로 위에 올린다. */
function CardFrame({ tier, skill, uid }: { tier: Tier; skill: boolean; uid: string }) {
  const ts = TIERS[tier];
  const tab = t(skill ? ts.skill : ts.stat);
  const longTab = tab.length > 10; // 번역 문구가 길면(영어 등) 탭 폭에 맞춰 눌러 담는다
  const k = (n: string) => `${uid}${n}`;
  const u = (n: string) => `url(#${k(n)})`;
  const rank = ts.stars; // 1~4 — 장식 단계
  const starX0 = 150 - (ts.stars - 1) * 9;
  const corner = (
    <g>
      <path d="M6 36 L26 16 H84 L76 24 H44 Q34 24 27 31 Q20 38 20 48 V84 L12 92 L6 86 Z" fill={u("metal")} stroke={ts.dark} strokeWidth=".8" />
      <path d="M12 40 L28 24" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity=".55" />
      {rank >= 3 && <path d="M28 74 Q25 42 58 34 Q41 42 41 55 Q41 63 50 62 Q44 72 35 66 Q31 70 28 74 Z" fill={u("metal")} stroke={ts.dark} strokeWidth=".7" opacity=".95" />}
      {rank >= 4 && <path d="M84 16 L98 24 L84 24 Z M6 86 L14 100 L14 86 Z" fill={u("metal")} stroke={ts.dark} strokeWidth=".6" />}
      {rank >= 2 && <>
        <path d="M30 31 L39 40 L30 49 L21 40 Z" fill={u("gem")} stroke={ts.dark} strokeWidth="1" />
        <path d="M30 31 L30 40 L21 40 Z" fill="#fff" opacity=".45" />
      </>}
    </g>
  );
  return (
    <svg viewBox="0 0 300 450" className="ugc-frame" aria-hidden>
      <defs>
        <linearGradient id={k("metal")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={ts.hi} /><stop offset=".22" stopColor={ts.mid} /><stop offset=".5" stopColor={ts.lo} /><stop offset=".76" stopColor={ts.mid} /><stop offset="1" stopColor={ts.hi} />
        </linearGradient>
        <linearGradient id={k("bg")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={ts.bgTop} /><stop offset=".55" stopColor={ts.bgBot} /><stop offset="1" stopColor="#020204" /></linearGradient>
        <radialGradient id={k("halo")} cx=".5" cy=".5" r=".5"><stop offset="0" stopColor={ts.mid} stopOpacity=".62" /><stop offset=".55" stopColor={ts.mid} stopOpacity=".16" /><stop offset="1" stopColor={ts.mid} stopOpacity="0" /></radialGradient>
        <radialGradient id={k("gem")} cx=".36" cy=".3" r=".8"><stop offset="0" stopColor="#ffffff" /><stop offset=".3" stopColor={ts.gemA} /><stop offset="1" stopColor={ts.gemB} /></radialGradient>
        <linearGradient id={k("rib")} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#05060a" stopOpacity=".92" /><stop offset=".5" stopColor={ts.lo} stopOpacity=".78" /><stop offset="1" stopColor="#05060a" stopOpacity=".92" /></linearGradient>
        <linearGradient id={k("shade")} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".55" /></linearGradient>
        <pattern id={k("pat")} width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0 H20 M0 0 V20" stroke={ts.hi} strokeOpacity=".07" strokeWidth="1" /></pattern>
        <clipPath id={k("clip")}><path d={PANEL} /></clipPath>
      </defs>

      {/* 테두리: 금속 띠 → 어두운 홈 → 패널 */}
      <path d={OUTER} fill={u("metal")} stroke={ts.dark} strokeWidth="1.2" strokeLinejoin="round" />
      <path d={GROOVE} fill={ts.dark} />
      <path d={PANEL} fill={u("bg")} />
      <g clipPath={u("clip")}>
        <rect x="0" y="0" width="300" height="450" fill={u("pat")} />
        {/* 광휘: 에픽은 고정 광선, 전설은 천천히 회전하는 광선 */}
        {rank >= 3 && (
          <g opacity={rank >= 4 ? 0.16 : 0.08}>
            {[...Array(12)].map((_, i) => <path key={i} d={`M${MX} ${MY} L${MX - 13} -70 L${MX + 13} -70 Z`} fill={ts.hi} transform={`rotate(${i * 30} ${MX} ${MY})`} />)}
            {rank >= 4 && <animateTransform attributeName="transform" type="rotate" from={`0 ${MX} ${MY}`} to={`360 ${MX} ${MY}`} dur="26s" repeatCount="indefinite" />}
          </g>
        )}
        <circle cx={MX} cy={MY} r="128" fill={u("halo")} className={rank >= 3 ? "ugc-pulse" : undefined} />
        <rect x="0" y="270" width="300" height="180" fill={u("shade")} />
      </g>
      <path d={INLINE} fill="none" stroke={u("metal")} strokeWidth="1.3" opacity=".75" />
      <path d={INLINE} fill="none" stroke="#000" strokeWidth="3" opacity=".25" transform="translate(0 1.5)" />

      {/* 네 귀퉁이 장식 */}
      {corner}
      <g transform="translate(300 0) scale(-1 1)">{corner}</g>
      <g transform="translate(0 460) scale(1 -1)">{corner}</g>
      <g transform="translate(300 460) scale(-1 -1)">{corner}</g>

      {/* 상단 문장: 날개(에픽+) + 육각 보석 */}
      {rank >= 3 && [1, -1].map((s) => (
        <g key={s} transform={s < 0 ? "translate(300 0) scale(-1 1)" : undefined}>
          <path d="M135 22 Q118 9 92 15 Q108 19 113 26 Q102 24 95 29 Q112 36 135 29 Z" fill={u("metal")} stroke={ts.dark} strokeWidth=".8" />
          {rank >= 4 && <path d="M112 30 Q98 30 88 38 Q102 40 116 35 Z" fill={u("metal")} stroke={ts.dark} strokeWidth=".7" />}
        </g>
      ))}
      <path d="M150 7 L163 14.5 V29.5 L150 37 L137 29.5 V14.5 Z" fill={u("gem")} stroke={ts.dark} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M150 7 L137 14.5 L150 22 Z" fill="#fff" opacity=".5" /><path d="M150 22 L163 29.5 L150 37 Z" fill="#000" opacity=".22" />
      <path d="M150 7 V37 M137 14.5 L163 29.5 M163 14.5 L137 29.5" stroke="#fff" strokeWidth=".6" opacity=".45" />

      {/* 팔각 메달리온(아이콘 자리) */}
      {rank >= 3 && (
        <g fill="none" stroke={ts.hi} opacity=".7">
          <circle cx={MX} cy={MY} r="91" strokeWidth="1.3" strokeDasharray="2 7 16 7">
            <animateTransform attributeName="transform" type="rotate" from={`0 ${MX} ${MY}`} to={`360 ${MX} ${MY}`} dur="18s" repeatCount="indefinite" />
          </circle>
          {rank >= 4 && (
            <circle cx={MX} cy={MY} r="97" strokeWidth="1" strokeDasharray="1 5" opacity=".8">
              <animateTransform attributeName="transform" type="rotate" from={`360 ${MX} ${MY}`} to={`0 ${MX} ${MY}`} dur="24s" repeatCount="indefinite" />
            </circle>
          )}
        </g>
      )}
      {rank >= 2 && <path d={oct(81)} fill="none" stroke={u("metal")} strokeWidth="1.2" opacity=".6" />}
      <path d={oct(75)} fill={u("metal")} stroke={ts.dark} strokeWidth="1.2" strokeLinejoin="round" />
      <path d={oct(69.5)} fill={ts.dark} />
      <path d={oct(72.4)} fill="none" stroke="#fff" strokeWidth=".8" opacity=".35" />
      {([[0, -75], [75, 0], [0, 75], [-75, 0]] as const).map(([dx, dy], i) => (
        <g key={i} transform={`translate(${MX + dx} ${MY + dy})`}>
          <path d="M0 -8 L7 0 L0 8 L-7 0 Z" fill={u("gem")} stroke={ts.dark} strokeWidth="1.1" /><path d="M0 -8 L0 0 L-7 0 Z" fill="#fff" opacity=".5" />
        </g>
      ))}

      {/* 이름 명판 */}
      <path d="M32 226 H268 L283 247 L268 268 H32 L17 247 Z" fill={u("rib")} stroke={u("metal")} strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M40 231.5 H260" stroke={ts.hi} strokeWidth="1" opacity=".3" /><path d="M40 262.5 H260" stroke="#000" strokeWidth="1" opacity=".4" />

      {/* 등급 별 + 구분선 */}
      <path d={`M58 290 H${starX0 - 16} M${300 - starX0 + 16} 290 H242`} stroke={u("metal")} strokeWidth="1.2" strokeLinecap="round" opacity=".8" />
      {[...Array(ts.stars)].map((_, i) => <polygon key={i} points={starPts(starX0 + i * 18, 290, 7)} fill={u("gem")} stroke={ts.dark} strokeWidth=".9" strokeLinejoin="round" />)}

      {/* 하단 등급 탭 */}
      <path d="M100 403 H200 L210 417 L200 431 H100 L90 417 Z" fill={ts.dark} stroke={u("metal")} strokeWidth="1.5" strokeLinejoin="round" />
      <text x="150" y="421.5" textAnchor="middle" fontSize="12.5" fontWeight="900" letterSpacing={longTab ? 0.6 : 2.5} fill={ts.hi}
        textLength={longTab ? 104 : undefined} lengthAdjust={longTab ? "spacingAndGlyphs" : undefined}>{tab}</text>
    </svg>
  );
}

/** 강화 선택 카드 1장 */
export function UpgradeCard({ o, index, onPick }: { o: Upgrade3D; index: number; onPick: (id: string) => void }) {
  const uid = `uc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const tier: Tier = o.rarity in TIERS ? (o.rarity as Tier) : "common";
  const ts = TIERS[tier];
  const skill = hasTraitArt(o.id);
  // 제목 끝의 "Lv.N" 은 배지로 분리한다(엔진이 만든 제목은 이미 번역돼 있다 — t() 는 남은 한국어만 번역하는 안전망)
  const lv = /Lv\.(\d+)\s*$/.exec(o.title)?.[1];
  const name = t(o.title.replace(/\s*Lv\.\d+\s*$/, ""));
  const desc = t(o.description);
  const badge = lv ? `Lv.${lv}` : skill ? "NEW" : null;
  return (
    <button type="button" onClick={() => onPick(o.id)} aria-label={`${t(ts.ko)} · ${name}${lv ? ` Lv.${lv}` : ""} — ${desc}`}
      className={`ugc-card ugc-${tier}`} style={{ "--g": ts.glow, "--hi": ts.hi, "--mid": ts.mid, animationDelay: `${index * 0.09}s` } as React.CSSProperties}>
      {tier === "legendary" && <span className="ugc-aura" aria-hidden />}
      <CardFrame tier={tier} skill={skill} uid={uid} />
      {/* 빛 훑기 */}
      <span className="ugc-sheen" aria-hidden />
      {/* 아이콘 — 스킬은 전용 일러스트, 스탯은 보석판 위 아이콘 */}
      <span className="ugc-icon">
        {skill ? <TraitArt id={o.id} className="h-full w-full" /> : (
          <span className="flex h-full w-full items-center justify-center"
            style={{ background: `radial-gradient(circle at 34% 24%, rgba(255,255,255,.5), rgba(255,255,255,0) 50%), linear-gradient(150deg, ${ts.mid}, ${ts.lo} 55%, ${ts.dark})`, boxShadow: "inset 0 3px 6px rgba(255,255,255,.35), inset 0 -12px 22px rgba(0,0,0,.55)" }}>
            <BuffIcon o={o} className="h-[62%] w-[62%] drop-shadow-[0_3px_4px_rgba(0,0,0,0.55)]" />
          </span>
        )}
      </span>
      {badge && <span className={`ugc-badge ${badge === "NEW" ? "ugc-badge-new" : ""}`}>{badge}</span>}
      <span className="ugc-title" dir="auto">{name}</span>
      <span className="ugc-desc"><span dir="auto">{desc}</span></span>
      <span className="ugc-key" aria-hidden>{index + 1}</span>
      {tier === "legendary" && (
        <span className="ugc-embers" aria-hidden>
          {[...Array(10)].map((_, i) => <i key={i} style={{ left: `${8 + ((i * 37) % 84)}%`, animationDelay: `${(i * 0.43) % 2.6}s`, animationDuration: `${2.2 + ((i * 0.37) % 1.6)}s` }} />)}
        </span>
      )}
    </button>
  );
}

/** 새로고침(리롤) — 한 게임당 max 회. 남은 횟수를 보석으로 표시 */
export function RerollButton({ left, max = 3, onClick }: { left: number; max?: number; onClick: () => void }) {
  const uid = `rr${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const out = left <= 0;
  return (
    <button type="button" onClick={onClick} disabled={out} className="ugc-reroll" aria-label={t("강화 선택 새로고침 · 이번 게임 {n}회 남음", { n: left })}>
      <svg width="0" height="0" className="absolute" aria-hidden>
        <defs>
          <linearGradient id={`${uid}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff6d0" /><stop offset=".45" stopColor="#f0c060" /><stop offset="1" stopColor="#8a5a12" /></linearGradient>
          <radialGradient id={`${uid}on`} cx=".36" cy=".28" r=".85"><stop offset="0" stopColor="#ffffff" /><stop offset=".3" stopColor="#ffe9a0" /><stop offset="1" stopColor="#f08a12" /></radialGradient>
          <radialGradient id={`${uid}disc`} cx=".5" cy=".35" r=".7"><stop offset="0" stopColor="#2a3550" /><stop offset="1" stopColor="#070a12" /></radialGradient>
        </defs>
      </svg>
      {/* 엠블럼: 금테 원판 + 순환 화살표 */}
      <span className="ugc-rr-emblem" aria-hidden>
        <svg viewBox="0 0 48 48" className="h-full w-full">
          <circle cx="24" cy="24" r="22.5" fill={`url(#${uid}g)`} /><circle cx="24" cy="24" r="19.5" fill={`url(#${uid}disc)`} stroke="#3a2606" strokeWidth="1" />
          <circle cx="24" cy="24" r="16.6" fill="none" stroke={`url(#${uid}g)`} strokeWidth=".8" strokeDasharray="1.5 3" opacity=".8" />
          <g className="ugc-rr-arrows">
            <path d="M33.6 18.4 A11.2 11.2 0 0 0 13.6 20" fill="none" stroke={`url(#${uid}g)`} strokeWidth="3.2" strokeLinecap="round" />
            <path d="M9.6 14.2 L12.6 23.2 L19.8 17.4 Z" fill="#f6d27a" stroke="#3a2606" strokeWidth=".6" strokeLinejoin="round" />
            <path d="M14.4 29.6 A11.2 11.2 0 0 0 34.4 28" fill="none" stroke={`url(#${uid}g)`} strokeWidth="3.2" strokeLinecap="round" />
            <path d="M38.4 33.8 L35.4 24.8 L28.2 30.6 Z" fill="#f6d27a" stroke="#3a2606" strokeWidth=".6" strokeLinejoin="round" />
          </g>
        </svg>
      </span>
      <span className="ugc-rr-text">
        <span className="ugc-rr-title">{out ? t("새로고침 소진") : t("새로고침")}</span>
        <span className="ugc-rr-sub" dir="auto">{out ? t("이번 게임의 새로고침을 모두 사용했습니다") : tj("선택지 다시 뽑기 · 이번 게임 남은 횟수 {left} / {max}", { left: <b>{left}</b>, max })}</span>
      </span>
      {/* 남은 횟수 보석 */}
      <span className="ugc-rr-pips" aria-hidden>
        {[...Array(max)].map((_, i) => {
          const on = i < left;
          return (
            <svg key={i} viewBox="0 0 22 28" className={on ? "ugc-pip-on" : "ugc-pip-off"}>
              <path d="M11 1.5 L20.5 14 L11 26.5 L1.5 14 Z" fill={on ? `url(#${uid}on)` : "#10141f"} stroke={on ? "#7a4a08" : "#4a5266"} strokeWidth="1.3" strokeLinejoin="round" />
              {on ? <><path d="M11 1.5 L1.5 14 L11 14 Z" fill="#fff" opacity=".55" /><path d="M11 14 L20.5 14 L11 26.5 Z" fill="#000" opacity=".2" /></> : <path d="M11 6 L16.8 14 L11 22 L5.2 14 Z" fill="none" stroke="#4a5266" strokeWidth=".8" opacity=".7" />}
            </svg>
          );
        })}
      </span>
      <kbd className="ugc-rr-key" aria-hidden>R</kbd>
    </button>
  );
}
