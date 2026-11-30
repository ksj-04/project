"use client";

// 뽑기 화면 — 천장 게이지 · 누적 소환 보상 트랙 · 소환 기록 창.
// (구 이미지 보상 바 rb-*.png 대체) 결은 룬 각인소/출석부와 동일: 흑철 패널 · 청동 금선 · 각인 홈 · 밀랍 인장.
import { useMemo, useState } from "react";
import { UI, TITLE_FONT, Btn, Tabs, Slot, EmblemArt } from "./mmoUi";
import { NOISE, chamfer, RewardIcon, Glyph, WaxSeal } from "./questUi";
import { GRADE_META, PITY_LEG, PITY_SOFT, PITY_MYTH, PULL_LOG_MAX, charEmblem, getCharacter, type Grade } from "@/lib/game/content3d";
import type { PityState, PullLogEntry } from "@/lib/game/save3d";
import { t, tj } from "@/lib/i18n";

export const GRADE_COL: Record<Grade, string> = { common: "#c3ccd8", epic: "#b98cff", legendary: "#f0b445", mythic: "#ff5468" };
const GRADE_RANK: Record<Grade, number> = { common: 1, epic: 2, legendary: 3, mythic: 4 };

/** 등급 표식 — 글자 + 마름모 개수 */
export function GradeMark({ g, small = false }: { g: Grade; small?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex gap-[2px]">{Array.from({ length: GRADE_RANK[g] }, (_, i) => <span key={i} className={`${small ? "h-[5px] w-[5px]" : "h-[6px] w-[6px]"} rotate-45`} style={{ background: GRADE_COL[g], boxShadow: `0 0 4px ${GRADE_COL[g]}` }} />)}</span>
      <span className={`${small ? "text-[11px]" : "text-[12px]"} font-bold`} style={{ color: GRADE_COL[g] }}>{GRADE_META[g].label}</span>
    </span>
  );
}

/** 각인 홈 게이지(천장) — 소프트 천장 구간은 빗금 */
function PityGauge({ label, value, max, soft, color, sub }: { label: string; value: number; max: number; soft?: number; color: string; sub: string }) {
  const pct = Math.min(100, (value / max) * 100), softPct = soft ? ((soft - 1) / max) * 100 : 100, inSoft = soft != null && value + 1 >= soft;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-[13px]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#dcc59a", textShadow: "0 1px 1px #000" }}>{label}</span>
        <span className="text-[12px] font-bold" style={{ color: UI.dim }}><b className="text-[15px] tabular-nums" style={{ color }}>{value}</b> / {max}</span>
      </div>
      <div className="relative h-[12px]" style={{ clipPath: chamfer(3), background: "linear-gradient(180deg,#050403,#17140f)", boxShadow: "inset 0 1px 2px #000" }}>
        {soft != null && <span className="absolute inset-y-0 right-0" style={{ left: `${softPct}%`, backgroundImage: "repeating-linear-gradient(135deg, rgba(240,180,69,0.22) 0 3px, transparent 3px 7px)", boxShadow: "inset 1px 0 0 rgba(240,180,69,0.6)" }} />}
        <span className="absolute inset-y-0 left-0 transition-[width] duration-700" style={{ width: `${pct}%`, background: `linear-gradient(180deg, ${color}, ${color} 45%, rgba(0,0,0,0.4))`, boxShadow: `0 0 8px ${color}` }} />
        <span className="absolute inset-x-0 top-0 h-px bg-white/15" />
      </div>
      <div className="mt-1 flex justify-between text-[11px] font-semibold" style={{ color: UI.faint }}>
        <span>{sub}</span>
        <span style={{ color: inSoft ? "#f0b445" : UI.dim }}>{inSoft ? t("확률 상승 중") : t("확정까지 {n}회", { n: Math.max(0, max - value) })}</span>
      </div>
    </div>
  );
}

/** 누적 소환 보상 트랙 — 받침 홈 5개(지정 선택권). 받은 칸은 인장 */
function MilestoneTrack({ pullTotal, milestones }: { pullTotal: number; milestones: number[] }) {
  // 받침 홈은 균등 배치, 채움은 구간 보간
  const n = milestones.length, at = (i: number) => (i + 1) / (n + 0.4);
  let fill = 0;
  for (let i = 0; i < n; i++) {
    const a = i === 0 ? 0 : milestones[i - 1], b = milestones[i], pa = i === 0 ? 0 : at(i - 1), pb = at(i);
    if (pullTotal >= b) fill = pb; else { fill = pa + ((pullTotal - a) / (b - a)) * (pb - pa); break; }
  }
  if (pullTotal >= milestones[n - 1]) fill = 1;
  return (
    <div className="relative px-1 pb-9 pt-5">
      <div className="relative h-[8px]" style={{ clipPath: chamfer(3), background: "linear-gradient(180deg,#050403,#17140f)", boxShadow: "inset 0 1px 2px #000" }}>
        <span className="absolute inset-y-0 left-0 transition-[width] duration-700" style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%`, background: "linear-gradient(180deg,#d8b8ff,#9b6ad8 50%,#3a1f66)", boxShadow: "0 0 8px rgba(185,140,255,0.8)" }} />
      </div>
      {milestones.map((m, i) => {
        const got = pullTotal >= m;
        return (
          <span key={m} className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${at(i) * 100}%` }}>
            <span className="relative grid h-[42px] w-[42px] place-items-center">
              <span className="absolute inset-0" style={{ clipPath: chamfer(9), background: got ? "linear-gradient(160deg,#f0dcff,#9b6ad8 40%,#3a1f66 70%,#d8b8ff)" : "linear-gradient(160deg,#6a5434,#2a2116 55%,#5a4628)" }} />
              <span className="absolute inset-[2px] grid place-items-center" style={{ clipPath: chamfer(8), background: "radial-gradient(circle at 50% 35%, #2c261e, #0c0a08 75%)" }}>
                <RewardIcon kind="selector" size={30} dim={got} />
              </span>
              {got && <span className="absolute -bottom-1 -right-2"><WaxSeal size={26} seed={m} style={{ transform: "rotate(-12deg)" }} /></span>}
            </span>
            <span className="mt-1 whitespace-nowrap text-[11px] font-bold tabular-nums" style={{ color: got ? "#c9a8f2" : UI.dim }}>{t("{n}회", { n: m.toLocaleString() })}</span>
          </span>
        );
      })}
    </div>
  );
}

/** 뽑기 화면 중앙 — 천장 + 누적 보상 + 기록 버튼 */
export function PityBoard({ pity, pullTotal, milestones, onHistory }: { pity: PityState; pullTotal: number; milestones: number[]; onHistory: () => void }) {
  const next = milestones.find((m) => pullTotal < m);
  return (
    <div className="relative w-full" style={{ filter: "drop-shadow(0 10px 18px rgba(0,0,0,0.6))" }}>
      <span className="absolute inset-0" style={{ clipPath: chamfer(10), background: "linear-gradient(160deg,#8a6c3a,#3a2c18 40%,#1c150c 60%,#7a5e30)" }} />
      <div className="relative m-[1.5px] px-4 pb-3 pt-3 sm:px-5" style={{ clipPath: chamfer(9), backgroundColor: "rgba(14,12,10,0.94)", backgroundImage: NOISE }}>
        <span aria-hidden className="pointer-events-none absolute inset-[5px]" style={{ clipPath: chamfer(6), boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.18)" }} />
        <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <PityGauge label={t("레전드 이상 확정")} value={pity.leg} max={PITY_LEG} soft={PITY_SOFT} color="#f0b445" sub={t("{n}회부터 확률 상승", { n: PITY_SOFT })} />
          <PityGauge label={t("신화 확정")} value={pity.myth} max={PITY_MYTH} color="#ff5468" sub={t("신화 획득 시 초기화")} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="h-px flex-1" style={{ background: UI.line }} />
          <span className="text-[12px] tracking-[0.1em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#c9b086" }}>{t("누적 소환 보상 · 지정 선택권")}</span>
          <span className="h-px flex-1" style={{ background: UI.line }} />
        </div>
        <MilestoneTrack pullTotal={pullTotal} milestones={milestones} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-bold" style={{ color: UI.dim }}>
            {tj("누적 소환 {n}회", { n: <b className="tabular-nums" style={{ color: UI.text }}>{pullTotal.toLocaleString()}</b> })}
            {next != null ? <> · {tj("다음 보상까지 {n}회", { n: <b className="tabular-nums" style={{ color: "#c9a8f2" }}>{(next - pullTotal).toLocaleString()}</b> })}</> : <> · <b style={{ color: UI.good }}>{t("모두 달성")}</b></>}
          </span>
          <Btn variant="secondary" className="h-9 px-4 text-[13px]" onClick={onHistory}><Glyph kind="book" className="h-4 w-4" />{t("소환 기록")}</Btn>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════ 소환 기록 창 ═══════════════════════════
type Filter = "all" | Grade;
const PAGE = 14;
const fmtTime = (t: number) => { const d = new Date(t), p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

export function SummonHistory({ log, pity, pullTotal, onClose }: { log: PullLogEntry[]; pity: PityState; pullTotal: number; onClose: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const counts = useMemo(() => { const c: Record<Grade, number> = { common: 0, epic: 0, legendary: 0, mythic: 0 }; for (const e of log) c[e.g]++; return c; }, [log]);
  const rows = useMemo(() => (filter === "all" ? log : log.filter((e) => e.g === filter)), [log, filter]);
  // 같은 회차(10회 소환) 묶음 크기 — 전체 보기에서만 묶음 표시
  const batchSize = useMemo(() => { const m = new Map<string, number>(); for (const e of log) { const k = `${e.b}:${e.t}`; m.set(k, (m.get(k) ?? 0) + 1); } return m; }, [log]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)), pg = Math.min(page, pages - 1), view = rows.slice(pg * PAGE, pg * PAGE + PAGE);
  const set = (f: Filter) => { setFilter(f); setPage(0); };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-3 backdrop-blur-[3px]" onClick={onClose}>
      <div className="uiIn relative w-full max-w-[980px]" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t("소환 기록")} style={{ filter: "drop-shadow(0 24px 40px rgba(0,0,0,0.8))" }}>
        <span className="absolute inset-0" style={{ clipPath: chamfer(14), background: "linear-gradient(160deg,#c9a45c,#5a4022 35%,#1c150c 55%,#a88444)" }} />
        <div className="relative m-[2px] flex max-h-[88dvh] flex-col" style={{ clipPath: chamfer(13), backgroundColor: "#0f0d0b", backgroundImage: `${NOISE}, linear-gradient(180deg,#1d1914,#0b0a08)` }}>
          {/* 헤더 */}
          <div className="flex h-12 shrink-0 items-center gap-2 border-b px-5" style={{ borderColor: "#3f3322", background: "linear-gradient(180deg,rgba(52,43,31,0.9),rgba(24,20,15,0.9))" }}>
            <Glyph kind="book" className="h-5 w-5" />
            <span className="text-[18px] tracking-[0.1em]" style={{ fontFamily: TITLE_FONT, fontWeight: 800, color: "#e7cf9c", textShadow: "0 1px 0 #000" }}>{t("소환 기록")}</span>
            <span className="ml-2 text-[11px] font-bold" style={{ color: UI.faint }}>{t("최근 {n}회까지 보관", { n: PULL_LOG_MAX })}</span>
            <button type="button" onClick={onClose} aria-label={t("닫기")} className="ml-auto grid h-8 w-8 place-items-center transition hover:brightness-125" style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,#45423d,#201f1c)", boxShadow: "inset 0 0 0 1px #77705f" }}>
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden><path d="M3 3l10 10M13 3L3 13" stroke="#e2dccd" strokeWidth="2" strokeLinecap="square" /></svg>
            </button>
          </div>

          {/* 통계 */}
          <div className="grid shrink-0 grid-cols-2 gap-2 px-5 pt-4 sm:grid-cols-4">
            <Stat label={t("누적 소환")} value={t("{n}회", { n: pullTotal.toLocaleString() })} />
            <Stat label={t("레전드 획득")} value={t("{n}회", { n: pity.legTotal.toLocaleString() })} color={GRADE_COL.legendary} />
            <Stat label={t("신화 획득")} value={t("{n}회", { n: pity.mythTotal.toLocaleString() })} color={GRADE_COL.mythic} />
            <Stat label={t("현재 천장")} value={`${pity.leg}/${PITY_LEG} · ${pity.myth}/${PITY_MYTH}`} small />
          </div>

          {/* 필터 */}
          <div className="mt-3 shrink-0 px-5">
            <Tabs<Filter> value={filter} onChange={set} tabs={[
              { id: "all", label: t("전체 {n}", { n: log.length }) },
              { id: "mythic", label: `${GRADE_META.mythic.label} ${counts.mythic}` },
              { id: "legendary", label: `${GRADE_META.legendary.label} ${counts.legendary}` },
              { id: "epic", label: `${GRADE_META.epic.label} ${counts.epic}` },
              { id: "common", label: `${GRADE_META.common.label} ${counts.common}` },
            ]} />
          </div>

          {/* 표 */}
          <div className="mx-5 min-h-0 flex-1 overflow-y-auto border" style={{ borderColor: "#3a3022", background: "rgba(8,7,6,0.7)" }}>
            <div className="sticky top-0 z-[1] grid grid-cols-[128px_minmax(0,1fr)_96px_100px_92px] items-center gap-2 border-b px-3 py-2 text-[11px] font-bold tracking-[0.14em] max-sm:grid-cols-[minmax(0,1fr)_84px_70px] max-sm:[&>*:first-child]:hidden max-sm:[&>*:nth-child(4)]:hidden" style={{ borderColor: "#3a3022", background: "#16130f", color: "#9a8460" }}>
              <span>{t("일시")}</span><span>{t("획득 영웅")}</span><span>{t("등급")}</span><span>{t("소환")}</span><span className="text-right">{t("비고")}</span>
            </div>
            {view.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-16">
                <Glyph kind="book" className="h-10 w-10" color={UI.faint} />
                <span className="text-[13px] font-bold" style={{ color: UI.faint }}>{log.length ? t("이 등급의 기록이 없습니다.") : t("아직 소환 기록이 없습니다.")}</span>
              </div>
            ) : view.map((e, k) => {
              const c = getCharacter(e.i), hi = e.g === "legendary" || e.g === "mythic", key = `${e.b}:${e.t}`, size = batchSize.get(key) ?? 1;
              const prev = view[k - 1], firstOfBatch = !prev || `${prev.b}:${prev.t}` !== key, grouped = filter === "all" && size > 1;
              return (
                <div key={`${e.t}-${e.b}-${pg * PAGE + k}`} className="relative grid grid-cols-[128px_minmax(0,1fr)_96px_100px_92px] items-center gap-2 border-b px-3 py-[6px] max-sm:grid-cols-[minmax(0,1fr)_84px_70px] max-sm:[&>*:nth-child(2)]:hidden max-sm:[&>*:nth-child(5)]:hidden"
                  style={{ borderColor: "rgba(170,140,90,0.12)", background: hi ? `linear-gradient(90deg, ${GRADE_COL[e.g]}1f, transparent 55%)` : undefined, borderTop: grouped && firstOfBatch && k > 0 ? "1px solid rgba(214,183,122,0.35)" : undefined }}>
                  {hi && <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: GRADE_COL[e.g], boxShadow: `0 0 6px ${GRADE_COL[e.g]}` }} />}
                  {grouped && <span aria-hidden className="absolute inset-y-0 left-[3px] w-px" style={{ background: "rgba(214,183,122,0.35)" }} />}
                  <span className="text-[12px] font-semibold tabular-nums" style={{ color: UI.dim }}>{firstOfBatch || !grouped ? fmtTime(e.t) : ""}</span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Slot size={34} color={GRADE_COL[e.g]}><EmblemArt src={charEmblem(e.i)} className="h-full w-full" /></Slot>
                    <span className="truncate text-[14px] font-bold" style={{ color: hi ? GRADE_COL[e.g] : UI.text, fontFamily: hi ? TITLE_FONT : undefined, textShadow: hi ? `0 0 10px ${GRADE_COL[e.g]}66, 0 1px 1px #000` : "0 1px 1px #000" }}>{c.name}</span>
                  </span>
                  <GradeMark g={e.g} small />
                  <span className="flex items-center gap-1.5 text-[12px] font-bold" style={{ color: UI.dim }}>
                    <RewardIcon kind={e.c === "g" ? "gold" : "tickets"} size={18} />
                    {grouped ? (firstOfBatch ? t("{n}회 소환", { n: size }) : "") : t("{n}회 소환", { n: 1 })}
                  </span>
                  <span className="flex justify-end gap-1">
                    {e.n && <Tag color="#8fd18a">{t("신규")}</Tag>}
                    {e.p && <Tag color="#f0b445">{t("천장")}</Tag>}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 페이지 */}
          <div className="flex shrink-0 items-center justify-between gap-2 px-5 py-3">
            <span className="text-[11px] font-semibold" style={{ color: UI.faint }}>{t("천장 확정으로 얻은 영웅은 「천장」 표시 · 레전드 이상은 강조됩니다.")}</span>
            <div className="flex items-center gap-2">
              <PageBtn dir={-1} disabled={pg <= 0} onClick={() => setPage(pg - 1)} />
              <span className="min-w-[64px] text-center text-[13px] font-bold tabular-nums" style={{ color: UI.text }}>{pg + 1} / {pages}</span>
              <PageBtn dir={1} disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
function Stat({ label, value, color, small = false }: { label: string; value: string; color?: string; small?: boolean }) {
  return (
    <div className="relative px-3 py-2" style={{ clipPath: chamfer(6), background: "linear-gradient(180deg,#1f1b15,#100e0b)", boxShadow: "inset 0 0 0 1px #3f3322" }}>
      <span className="block text-[10px] font-bold tracking-[0.2em]" style={{ color: "#8f7a55" }}>{label}</span>
      <span className={`block ${small ? "text-[14px]" : "text-[18px]"} font-bold tabular-nums`} style={{ color: color ?? UI.text, fontFamily: TITLE_FONT, textShadow: "0 1px 1px #000" }}>{value}</span>
    </div>
  );
}
function Tag({ color, children }: { color: string; children: React.ReactNode }) {
  return <span className="px-1.5 py-[1px] text-[10px] font-black tracking-wider" style={{ clipPath: chamfer(3), color, background: `${color}22`, boxShadow: `inset 0 0 0 1px ${color}88` }}>{children}</span>;
}
function PageBtn({ dir, disabled, onClick }: { dir: 1 | -1; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} aria-label={dir < 0 ? t("이전 쪽") : t("다음 쪽")} className="grid h-8 w-9 place-items-center transition hover:brightness-125 disabled:opacity-35"
      style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,#45423d,#201f1c)", boxShadow: "inset 0 0 0 1px #77705f" }}>
      <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden><path d={dir < 0 ? "M8 1L3 6l5 5" : "M4 1l5 5-5 5"} fill="none" stroke="#e2dccd" strokeWidth="2" /></svg>
    </button>
  );
}
