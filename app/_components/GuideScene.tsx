"use client";

import { useEffect, useState } from "react";

// ---------------------------------------------------------------------------
// 가이드 — 게임 하는 방법. 낡은 전술 교본(장 I~VI) 콘셉트:
// 세리프 제목 · 금박 헤어라인 · 직접 그린 SVG 문양 · 키캡. 이모지/장식용 그라데이션 블롭 없음.
// ---------------------------------------------------------------------------

const GOLD = "#e9c97a";
const INK = "#d8dee9";
const DIM = "#8b96a8";

type ChapterId = "controls" | "combat" | "stage" | "survival" | "traits" | "growth";
const CHAPTERS: { id: ChapterId; no: string; title: string; sub: string }[] = [
  { id: "controls", no: "I", title: "조작", sub: "움직이고, 뛰고, 둘러보기" },
  { id: "combat", no: "II", title: "전투의 기본", sub: "공격은 자동, 생존은 직접" },
  { id: "stage", no: "III", title: "스테이지", sub: "중간보스 · 상자 · 최종보스" },
  { id: "survival", no: "IV", title: "오래 생존하기", sub: "끝없는 웨이브와 기록" },
  { id: "traits", no: "V", title: "특성과 각성", sub: "Lv8에서 깨어나는 힘" },
  { id: "growth", no: "VI", title: "성장", sub: "골드 · 뽑기 · 룬 · 랭킹" },
];

export default function GuideScene({ onBack }: { onBack: () => void }) {
  const [cur, setCur] = useState<ChapterId>("controls");
  const idx = CHAPTERS.findIndex((c) => c.id === cur);
  const ch = CHAPTERS[idx];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onBack();
      else if (e.key === "ArrowRight") setCur(CHAPTERS[Math.min(CHAPTERS.length - 1, idx + 1)].id);
      else if (e.key === "ArrowLeft") setCur(CHAPTERS[Math.max(0, idx - 1)].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [idx, onBack]);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto text-left" style={{ background: "radial-gradient(120% 90% at 50% 0%, #142038 0%, #0a1020 45%, #04060c 100%)", color: INK }}>
      {/* 바탕 — 가는 도면 격자 + 가장자리 어둡게 */}
      <div aria-hidden className="pointer-events-none fixed inset-0 opacity-[0.07]"
        style={{ backgroundImage: "linear-gradient(rgba(233,201,122,1) 1px, transparent 1px), linear-gradient(90deg, rgba(233,201,122,1) 1px, transparent 1px)", backgroundSize: "56px 56px" }} />
      <div aria-hidden className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(100% 80% at 50% 40%, transparent 55%, rgba(0,0,0,0.65) 100%)" }} />

      <div className="relative mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 pb-10 pt-6 sm:px-8">
        {/* 상단: 닫기 */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold tracking-[0.5em]" style={{ color: DIM }}>FIELD MANUAL</span>
          <button onClick={onBack} className="group flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-bold transition hover:bg-white/5"
            style={{ borderColor: "rgba(233,201,122,0.35)", color: GOLD }}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 3l10 10M13 3L3 13" /></svg>
            닫기 <kbd className="ml-1 rounded border px-1 text-[9px] font-bold" style={{ borderColor: "rgba(233,201,122,0.3)", color: DIM }}>ESC</kbd>
          </button>
        </div>

        {/* 제목 */}
        <header className="mt-1 flex flex-col items-center text-center">
          <Crest />
          <h1 className="mt-3 font-[family-name:var(--font-title)] text-5xl font-extrabold tracking-[0.3em] sm:text-6xl"
            style={{ backgroundImage: "linear-gradient(180deg,#fff6dc 0%,#e9c97a 48%,#9b7024 100%)", WebkitBackgroundClip: "text", color: "transparent", filter: "drop-shadow(0 2px 0 #1a1206) drop-shadow(0 8px 18px rgba(0,0,0,0.6))" }}>
            가이드
          </h1>
          <p className="mt-2 text-sm" style={{ color: DIM }}>처음 전장에 선 영웅을 위한 여섯 장의 교본</p>
          <Rule className="mt-4 w-full max-w-md" />
        </header>

        <div className="mt-6 grid flex-1 gap-6 lg:grid-cols-[230px_1fr]">
          {/* 목차 */}
          <nav aria-label="가이드 목차" className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-1 lg:overflow-visible">
            <div className="hidden px-3 pb-2 text-[10px] font-bold tracking-[0.4em] lg:block" style={{ color: DIM }}>목차</div>
            {CHAPTERS.map((c) => {
              const on = c.id === cur;
              return (
                <button key={c.id} onClick={() => setCur(c.id)} aria-current={on ? "page" : undefined}
                  className="group relative flex shrink-0 items-center gap-3 rounded-md px-3 py-2.5 text-left transition"
                  style={{ background: on ? "linear-gradient(90deg, rgba(233,201,122,0.16), rgba(233,201,122,0.02))" : "transparent" }}>
                  <span aria-hidden className="absolute inset-y-1.5 left-0 w-[2px] rounded-full transition" style={{ background: on ? GOLD : "transparent" }} />
                  <span className="w-7 shrink-0 text-center font-[family-name:var(--font-title)] text-lg font-extrabold" style={{ color: on ? GOLD : "#5d6878" }}>{c.no}</span>
                  <span className="flex flex-col">
                    <span className="whitespace-nowrap text-sm font-bold" style={{ color: on ? "#fff" : INK }}>{c.title}</span>
                    <span className="hidden whitespace-nowrap text-[11px] lg:block" style={{ color: DIM }}>{c.sub}</span>
                  </span>
                </button>
              );
            })}
          </nav>

          {/* 본문 */}
          <article key={cur} className="relative rounded-xl border p-5 sm:p-8" style={{ borderColor: "rgba(233,201,122,0.22)", background: "linear-gradient(180deg, rgba(20,30,52,0.72), rgba(8,12,22,0.85))", boxShadow: "inset 0 1px 0 rgba(255,236,182,0.08), 0 24px 60px rgba(0,0,0,0.45)", animation: "guideIn .25s ease-out both" }}>
            <style>{`@keyframes guideIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}`}</style>
            <Corners />
            <div className="flex items-baseline gap-4">
              <span className="font-[family-name:var(--font-title)] text-4xl font-extrabold" style={{ color: "rgba(233,201,122,0.35)" }}>{ch.no}</span>
              <div>
                <h2 className="font-[family-name:var(--font-title)] text-2xl font-extrabold sm:text-3xl" style={{ color: "#fff" }}>{ch.title}</h2>
                <p className="mt-0.5 text-xs" style={{ color: DIM }}>{ch.sub}</p>
              </div>
            </div>
            <Rule className="my-6" />
            {cur === "controls" && <Controls />}
            {cur === "combat" && <Combat />}
            {cur === "stage" && <Stage />}
            {cur === "survival" && <Survival />}
            {cur === "traits" && <Traits />}
            {cur === "growth" && <Growth />}

            {/* 장 넘기기 */}
            <div className="mt-10 flex items-center justify-between border-t pt-5" style={{ borderColor: "rgba(233,201,122,0.15)" }}>
              <PageBtn disabled={idx === 0} onClick={() => setCur(CHAPTERS[idx - 1].id)} dir="prev" label={idx > 0 ? CHAPTERS[idx - 1].title : ""} />
              <span className="text-[11px] tabular-nums" style={{ color: DIM }}>{idx + 1} / {CHAPTERS.length}</span>
              <PageBtn disabled={idx === CHAPTERS.length - 1} onClick={() => setCur(CHAPTERS[idx + 1].id)} dir="next" label={idx < CHAPTERS.length - 1 ? CHAPTERS[idx + 1].title : ""} />
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}

// ===== 장별 본문 =====

function Controls() {
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <Block title="이동">
        <div className="flex items-end gap-6">
          <div className="grid grid-cols-3 gap-1.5">
            <span /><Key>W</Key><span />
            <Key>A</Key><Key>S</Key><Key>D</Key>
          </div>
          <div className="flex flex-col gap-1.5"><Key wide>Shift</Key><Key wide>Space</Key></div>
        </div>
        <Lines items={[
          ["W A S D", "카메라가 보는 방향 기준으로 이동"],
          ["Shift", "질주 — 스태미나 게이지를 소모, 멈추면 회복"],
          ["Space", "점프 — 공중에 있을 땐 몸통 박치기를 맞지 않는다"],
        ]} />
      </Block>
      <Block title="시점">
        <div className="flex items-center gap-5">
          <MouseGlyph />
          <Lines items={[
            ["화면 클릭", "마우스가 시점에 고정된다"],
            ["마우스 이동", "시점 회전"],
            ["휠", "카메라 확대 · 축소"],
          ]} />
        </div>
      </Block>
      <Block title="메뉴">
        <div className="flex gap-1.5"><Key wide>ESC</Key></div>
        <Lines items={[
          ["ESC", "일시정지 — 계속하기 · 상점 · 다시하기 · 나가기"],
          ["", "오른쪽 「내 빌드」에서 지금까지 얻은 버프와 능력치를 확인. 아이콘에 마우스를 올리면 상세 설명"],
          ["", "시점 고정 / 마우스 민감도도 여기서 바꾼다"],
        ]} />
      </Block>
      <Block title="강화 선택">
        <div className="flex gap-1.5"><Key>1</Key><Key>2</Key><Key>3</Key><span className="w-2" /><Key>R</Key></div>
        <Lines items={[
          ["1 · 2 · 3", "카드 선택(클릭도 가능)"],
          ["R", "선택지 새로고침 — 한 판에 3번"],
        ]} />
      </Block>
      <div className="md:col-span-2"><Note>모바일에서는 왼쪽 아래 조이스틱으로 이동하고, 오른쪽 아래 버튼으로 점프한다. 화면을 드래그하면 시점이 돈다.</Note></div>
    </div>
  );
}

function Combat() {
  return (
    <div className="flex flex-col gap-8">
      <Block title="한 판의 흐름">
        <Flow steps={[
          { glyph: <Glyph kind="sword" />, title: "자동 공격", text: "영웅은 고유 무기와 능력으로 가까운 적을 스스로 공격한다. 나는 위치를 잡는 데만 집중한다." },
          { glyph: <Glyph kind="gem" />, title: "처치와 수확", text: "쓰러진 적은 경험치 보석과 금화를 떨어뜨린다. 가까이 가면 빨려 들어온다." },
          { glyph: <Glyph kind="card" />, title: "레벨업", text: "경험치가 차면 시간이 멈추고 강화 카드 3장 중 1장을 고른다." },
        ]} />
      </Block>
      <Block title="떨어지는 것들">
        <div className="grid gap-3 sm:grid-cols-2">
          <Item glyph={<Glyph kind="gem" />} name="경험치 보석" text="레벨업 게이지를 채운다" />
          <Item glyph={<Glyph kind="coin" />} name="금화" text="상점과 뽑기에 쓰는 골드" />
          <Item glyph={<Glyph kind="heart" />} name="생명의 심장" text="최대 체력의 30% 회복" />
          <Item glyph={<Glyph kind="magnet" />} name="자석" text="필드의 보석·금화를 전부 끌어온다" />
        </div>
      </Block>
      <Block title="살아남는 요령">
        <Lines items={[
          ["거리", "적은 몸으로 부딪혀 피해를 준다. 둘러싸이기 전에 빈 쪽으로 빠져나간다."],
          ["지형", "바위 위에는 올라설 수 있고, 나무와 선인장은 통과할 수 없다. 막다른 곳에 몰리지 않게 주의."],
          ["질주", "스태미나는 위기에 쓰도록 아껴 둔다."],
          ["체력", "왼쪽 위 붉은 게이지. 0이 되면 그 판은 끝난다."],
        ]} />
      </Block>
    </div>
  );
}

function Stage() {
  return (
    <div className="flex flex-col gap-8">
      <Block title="스테이지 진행">
        <Timeline marks={[
          { at: "0:00", title: "진입", text: "몬스터가 사방에서 몰려온다" },
          { at: "0:40", title: "중간보스 · 사신", text: "40초마다 등장. 처치하면 열쇠" },
          { at: "수시로", title: "보물상자", text: "열쇠를 들고 다가가면 열린다" },
          { at: "5:00", title: "최종보스", text: "오른쪽 위 BOSS 타이머가 0이 되면" },
          { at: "처치", title: "포탈", text: "들어가면 다음 챕터 · 새 지형" },
        ]} />
      </Block>
      <Block title="보물상자">
        <div className="grid gap-3 sm:grid-cols-2">
          <Item glyph={<Glyph kind="chest" tone="#c9d2dc" />} name="은색 상자" text="강화 카드 3장 중 1장 선택" />
          <Item glyph={<Glyph kind="chest" tone={GOLD} />} name="골드 상자" text="캐릭터 전용 전설 스킬 선택 — 대신 필드의 적이 두 배로 강해진다" />
        </div>
        <Note>열쇠는 중간보스를 쓰러뜨려야 얻는다. 열쇠가 없으면 상자 앞에서 안내만 뜬다.</Note>
      </Block>
      <Block title="챕터를 넘어갈 때">
        <Lines items={[
          ["지형", "다음 테마의 맵으로 바뀌고 몬스터가 더 강해진다"],
          ["회복", "최대 체력의 40%를 회복한다"],
          ["유지", "레벨 · 특성 · 골드는 그대로 이어진다"],
        ]} />
        <Note>스테이지 선택 화면에서는 이전 스테이지를 클리어해야 다음 스테이지가 열린다.</Note>
      </Block>
    </div>
  );
}

function Survival() {
  return (
    <div className="flex flex-col gap-8">
      <Block title="규칙">
        <Lines items={[
          ["목표", "포탈은 없다. 쓰러질 때까지 버틴 시간이 기록이 된다."],
          ["무대", "오래 생존하기 전용 대형 맵 「태초의 왕국」 — 중앙 광장에서 시작해 고성 유적·호수·수정 성소가 펼쳐진다."],
          ["보스", "2분 30초마다 보스가 나타나며, 매번 직전과 다른 보스가 나온다."],
          ["동시 출현", "11~19웨이브는 보스 2마리, 21웨이브부터는 3마리가 한꺼번에 나온다. 모두 쓰러뜨려야 다음 웨이브로 넘어간다."],
          ["웨이브", "보스를 잡을 때마다 웨이브가 오르고, 적이 강해지며, 체력 25%를 회복한다."],
          ["몰아치기", "시간이 지날수록 몬스터가 더 자주 쏟아진다."],
        ]} />
      </Block>
      <Block title="10의 배수 웨이브">
        <div className="flex items-center gap-4 rounded-lg border p-4" style={{ borderColor: "rgba(255,90,70,0.3)", background: "rgba(80,10,14,0.25)" }}>
          <Glyph kind="skull" size={44} />
          <p className="text-sm leading-relaxed" style={{ color: INK }}>
            10 · 20 · 30 웨이브에는 다른 보스 없이 <b style={{ color: "#ff9a8a" }}>최종보스</b>만 강림한다. 1페이지 「심연의 군주」를 쓰러뜨리면 2페이지 「공허의 포식자」로 각성하니, 그 순간을 대비해 회복 수단을 남겨 둔다.
          </p>
        </div>
      </Block>
      <Block title="기록과 보상">
        <Lines items={[
          ["랭킹", "생존 시간으로 순위가 매겨진다"],
          ["룬 조각", "판이 끝나면 버틴 만큼 룬 조각을 받는다"],
        ]} />
      </Block>
    </div>
  );
}

function Traits() {
  return (
    <div className="flex flex-col gap-8">
      <Block title="강화 카드의 등급">
        <div className="grid gap-2 sm:grid-cols-2">
          <Tier color="#c9d2dc" name="일반" text="공격력 · 공격 속도 · 점프력 같은 공용 능력치" />
          <Tier color="#7cc4ff" name="레어" text="캐릭터 고유 스킬" />
          <Tier color="#c79bff" name="에픽" text="더 강력한 캐릭터 고유 스킬" />
          <Tier color={GOLD} name="전설" text="골드 상자에서만 나오는 결전 스킬" />
        </div>
      </Block>
      <Block title="Lv8까지의 길">
        <LevelTrack />
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          <Stagebox step="1" title="고유 레벨" text="레어·에픽은 Lv5, 전설은 Lv3까지. 스킬 설명에 적힌 대로 개수·범위·피해가 늘어난다." />
          <Stagebox step="2" title="숙련" text="그 위로 Lv7까지. 발동형 스킬은 레벨당 피해 +15% · 재사용 -6%, 상시형은 기본 공격 피해 +8%." />
          <Stagebox step="3" title="각성 · Lv8" accent text="이름이 바뀌고 스킬이 상위 형태로 깨어난다. 같은 스킬이지만 한 단계 위의 모습." />
        </div>
      </Block>
      <Block title="각성하면">
        <Lines items={[
          ["발동형", "피해 ×1.6 · 재사용 -25% · 시전할 때마다 한 번 더 연속으로 발동"],
          ["상시형", "기본 공격 피해 +35%, 일부는 관통·도탄·치명타 같은 고유 보너스가 붙는다"],
          ["이펙트", "캐릭터마다 정해진 각성색으로 물들고 더 크고 밝아진다 — 화염술사는 청염, 기사는 성광"],
        ]} />
        <Note>각성 카드에는 바뀔 이름과 효과가 미리 적혀 있다. 일시정지 화면 「내 빌드」에서 아이콘에 마우스를 올리면 각성까지 남은 단계를 볼 수 있다.</Note>
      </Block>
      <Block title="전설의 끝 · Lv10 초월">
        <Lines items={[
          ["Lv9", "초월 수련 — 발동형은 피해 +20% · 재사용 -5%, 상시형은 기본 공격 피해 +10%"],
          ["Lv10", "초월 — 이름이 한 번 더 바뀌고 하늘에서 천광이 내리꽂힌다. 발동형은 피해 추가 ×1.5 · 재사용 추가 -20% · 시전마다 두 번 더 연속 발동하고, 시전할 때 주변에 초월 폭발이 일어난다"],
          ["상시형", "기본 공격 피해 추가 ×1.5, 5초마다 초월 공명 폭발"],
          ["표식", "초월한 동안 발밑에 초월 문장이 돌고, 이펙트가 초월색으로 더 크고 밝아진다"],
        ]} />
        <Note>초월은 골드 상자에서 나오는 전설 특성만 가능하다. 레어·에픽은 Lv8 각성이 끝이다.</Note>
      </Block>
    </div>
  );
}

function Growth() {
  return (
    <div className="flex flex-col gap-8">
      <Block title="골드">
        <Lines items={[
          ["상점", "게임 중 ESC → 상점. 체력 · 공격 · 속사 · 민첩 · 자석 · 응급 치료"],
          ["뽑기", "메인 화면 「뽑기」에서 골드로 캐릭터를 소환한다"],
        ]} />
      </Block>
      <Block title="캐릭터">
        <Lines items={[
          ["뽑기권", "스테이지 클리어나 중간보스 처치 때 50% 확률로 3장"],
          ["확률", "일반 70% · 에픽 22% · 레전드 7.5% · 신화 0.5%"],
          ["해금", "같은 캐릭터의 사본을 정해진 수만큼 모으면 해금"],
          ["강화", "남는 사본과 골드로 캐릭터 레벨을 올린다"],
          ["선택권", "누적 뽑기 보상으로 원하는 캐릭터를 바로 해금"],
        ]} />
      </Block>
      <Block title="룬과 랭킹">
        <Lines items={[
          ["룬", "판마다 받는 룬 조각으로 모든 영웅에게 적용되는 영구 능력치를 올린다"],
          ["영웅 룬", "캐릭터마다 하나씩 있는 전용 룬"],
          ["랭킹", "점수와 생존 시간으로 다른 영웅들과 겨룬다"],
        ]} />
      </Block>
    </div>
  );
}

// ===== 공용 조각 =====

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-3 text-[11px] font-bold tracking-[0.35em]" style={{ color: GOLD }}>
        <span className="h-[5px] w-[5px] rotate-45" style={{ background: GOLD }} />{title}
        <span className="h-px flex-1" style={{ background: "linear-gradient(90deg, rgba(233,201,122,0.35), transparent)" }} />
      </h3>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Lines({ items }: { items: [string, string][] }) {
  return (
    <dl className="flex flex-col gap-2">
      {items.map(([k, v], i) => (
        <div key={i} className="flex gap-3 text-sm leading-relaxed">
          <dt className="w-20 shrink-0 font-bold" style={{ color: k ? "#fff" : "transparent" }}>{k || "·"}</dt>
          <dd style={{ color: INK }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-l-2 py-1 pl-3 text-[13px] leading-relaxed" style={{ borderColor: "rgba(233,201,122,0.5)", color: DIM }}>{children}</p>
  );
}

function Key({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <kbd className={`inline-flex h-10 items-center justify-center rounded-md text-sm font-bold ${wide ? "min-w-[72px] px-3" : "w-10"}`}
      style={{ color: "#f4f6fa", background: "linear-gradient(180deg,#2a3448,#161d2b)", border: "1px solid #3d4a63", boxShadow: "0 3px 0 #0a0e16, inset 0 1px 0 rgba(255,255,255,0.12)" }}>
      {children}
    </kbd>
  );
}

function MouseGlyph() {
  return (
    <svg viewBox="0 0 48 72" className="h-20 w-14 shrink-0" fill="none">
      <rect x="4" y="4" width="40" height="64" rx="20" stroke="#56647c" strokeWidth="2.5" fill="#161d2b" />
      <path d="M24 4v24M4 28h40" stroke="#56647c" strokeWidth="2" />
      <path d="M24 4a20 20 0 0 0-20 20v4h20z" fill="rgba(233,201,122,0.35)" />
      <rect x="21" y="12" width="6" height="11" rx="3" fill={GOLD} />
    </svg>
  );
}

function Flow({ steps }: { steps: { glyph: React.ReactNode; title: string; text: string }[] }) {
  return (
    <ol className="grid gap-4 md:grid-cols-3">
      {steps.map((s, i) => (
        <li key={i} className="relative rounded-lg border p-4" style={{ borderColor: "rgba(233,201,122,0.18)", background: "rgba(255,255,255,0.02)" }}>
          <div className="flex items-center gap-3">
            {s.glyph}
            <span className="font-[family-name:var(--font-title)] text-base font-extrabold text-white">{s.title}</span>
          </div>
          <p className="mt-2 text-[13px] leading-relaxed" style={{ color: INK }}>{s.text}</p>
          {i < steps.length - 1 && (
            <svg aria-hidden viewBox="0 0 16 16" className="absolute -right-3 top-1/2 hidden h-4 w-4 -translate-y-1/2 md:block" fill="none" stroke={GOLD} strokeWidth="1.6"><path d="M5 3l5 5-5 5" /></svg>
          )}
        </li>
      ))}
    </ol>
  );
}

function Item({ glyph, name, text }: { glyph: React.ReactNode; name: string; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5" style={{ borderColor: "rgba(255,255,255,0.07)", background: "rgba(255,255,255,0.02)" }}>
      {glyph}
      <div>
        <div className="text-sm font-bold text-white">{name}</div>
        <div className="text-[12px]" style={{ color: DIM }}>{text}</div>
      </div>
    </div>
  );
}

function Timeline({ marks }: { marks: { at: string; title: string; text: string }[] }) {
  return (
    <ol className="relative grid gap-4 sm:grid-cols-5 sm:gap-2">
      <span aria-hidden className="absolute left-[11px] top-2 bottom-2 w-px sm:left-2 sm:right-2 sm:top-[11px] sm:bottom-auto sm:h-px sm:w-auto" style={{ background: "linear-gradient(90deg, rgba(233,201,122,0.6), rgba(233,201,122,0.15))" }} />
      {marks.map((m, i) => (
        <li key={i} className="relative flex gap-3 sm:flex-col sm:gap-2">
          <span className="relative z-10 mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border" style={{ borderColor: GOLD, background: "#0d1424" }}>
            <span className="h-2 w-2 rotate-45" style={{ background: i === marks.length - 1 ? "#b98cff" : i === 3 ? "#ff7a6a" : GOLD }} />
          </span>
          <div>
            <div className="text-[11px] font-bold tabular-nums" style={{ color: GOLD }}>{m.at}</div>
            <div className="text-sm font-bold text-white">{m.title}</div>
            <div className="text-[12px] leading-snug" style={{ color: DIM }}>{m.text}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Tier({ color, name, text }: { color: string; name: string; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5" style={{ borderColor: `${color}40`, background: `linear-gradient(90deg, ${color}14, transparent 70%)` }}>
      <span className="w-10 shrink-0 text-center text-xs font-bold" style={{ color }}>{name}</span>
      <span className="h-6 w-px" style={{ background: `${color}55` }} />
      <span className="text-[13px]" style={{ color: INK }}>{text}</span>
    </div>
  );
}

function LevelTrack() {
  // Lv1~5 고유(레어·에픽 기준) · Lv6~7 숙련 · Lv8 각성
  return (
    <div className="flex items-end gap-1.5 sm:gap-2">
      {[1, 2, 3, 4, 5, 6, 7, 8].map((lv) => {
        const evo = lv === 8, mastery = lv > 5 && !evo;
        const c = evo ? GOLD : mastery ? "#a9d6ff" : "#7cc4ff";
        return (
          <div key={lv} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="w-full rounded-sm" style={{ height: 10 + lv * 6, background: evo ? `linear-gradient(180deg,#fff2c0,${GOLD} 40%,#8a6420)` : `linear-gradient(180deg,${c},${c}55)`, boxShadow: evo ? "0 0 14px rgba(233,201,122,0.6)" : "none", opacity: evo ? 1 : 0.85 }} />
            <span className="text-[10px] font-bold tabular-nums" style={{ color: evo ? GOLD : DIM }}>Lv{lv}</span>
          </div>
        );
      })}
    </div>
  );
}

function Stagebox({ step, title, text, accent = false }: { step: string; title: string; text: string; accent?: boolean }) {
  return (
    <div className="rounded-lg border p-4" style={{ borderColor: accent ? "rgba(233,201,122,0.55)" : "rgba(255,255,255,0.08)", background: accent ? "linear-gradient(180deg, rgba(233,201,122,0.12), rgba(233,201,122,0.02))" : "rgba(255,255,255,0.02)" }}>
      <div className="flex items-center gap-2">
        <span className="font-[family-name:var(--font-title)] text-lg font-extrabold" style={{ color: accent ? GOLD : "#7c8799" }}>{step}</span>
        <span className="text-sm font-bold text-white">{title}</span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: INK }}>{text}</p>
    </div>
  );
}

function PageBtn({ dir, label, disabled, onClick }: { dir: "prev" | "next"; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled} className={`flex items-center gap-2 text-sm font-bold transition disabled:invisible ${dir === "next" ? "flex-row-reverse" : ""}`} style={{ color: GOLD }}>
      <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={dir === "prev" ? "M10 3L5 8l5 5" : "M6 3l5 5-5 5"} /></svg>
      {label}
    </button>
  );
}

function Rule({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center ${className}`}>
      <span className="h-px flex-1" style={{ background: "linear-gradient(90deg, transparent, rgba(233,201,122,0.55))" }} />
      <span className="mx-3 h-1.5 w-1.5 rotate-45" style={{ background: GOLD }} />
      <span className="h-px flex-1" style={{ background: "linear-gradient(90deg, rgba(233,201,122,0.55), transparent)" }} />
    </div>
  );
}

function Corners() {
  const c = "absolute h-4 w-4 border-[rgba(233,201,122,0.6)]";
  return (
    <>
      <span aria-hidden className={`${c} left-2 top-2 border-l border-t`} />
      <span aria-hidden className={`${c} right-2 top-2 border-r border-t`} />
      <span aria-hidden className={`${c} bottom-2 left-2 border-b border-l`} />
      <span aria-hidden className={`${c} bottom-2 right-2 border-b border-r`} />
    </>
  );
}

// 문장(교차한 검 + 방패) — 제목 위 엠블럼
function Crest() {
  return (
    <svg viewBox="0 0 96 64" className="h-11 w-16" fill="none" aria-hidden>
      <g stroke={GOLD} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 56L62 8M58 8h4v4M18 46l6 6M12 52l4 4" />
        <path d="M82 56L34 8M38 8h-4v4M78 46l-6 6M84 52l-4 4" />
        <path d="M48 18c8 4 14 4 16 4 0 16-6 26-16 32-10-6-16-16-16-32 2 0 8 0 16-4z" fill="#0d1424" />
        <path d="M48 26v20M41 34h14" />
      </g>
    </svg>
  );
}

// 손으로 그린 단색 선화 문양
function Glyph({ kind, size = 36, tone = GOLD }: { kind: "sword" | "gem" | "card" | "coin" | "heart" | "magnet" | "chest" | "skull"; size?: number; tone?: string }) {
  const p: Record<typeof kind, React.ReactNode> = {
    sword: <><path d="M8 28L26 10l2-4-4 2L6 26" /><path d="M10 22l4 4M6 30l3-3" /></>,
    gem: <><path d="M18 4l10 10-10 14L8 14z" /><path d="M8 14h20M18 4l-4 10 4 14 4-14z" /></>,
    card: <><rect x="9" y="5" width="16" height="24" rx="2" /><path d="M13 5v-1h12a2 2 0 0 1 2 2v20" /><path d="M17 13l2 3-2 3-2-3z" /></>,
    coin: <><circle cx="18" cy="18" r="11" /><circle cx="18" cy="18" r="7.5" /><path d="M18 13l1.5 3.2 3.4.4-2.5 2.3.7 3.4-3.1-1.7-3.1 1.7.7-3.4-2.5-2.3 3.4-.4z" /></>,
    heart: <path d="M18 29C8 22 6 16 8 12c2-4 7-4 10 0 3-4 8-4 10 0 2 4 0 10-10 17z" />,
    magnet: <><path d="M10 8v10a8 8 0 0 0 16 0V8" /><path d="M10 8h5v10a3 3 0 0 0 6 0V8h5" /><path d="M10 12h5M21 12h5" /></>,
    chest: <><path d="M6 15h24v13H6z" /><path d="M6 15c0-6 4-9 12-9s12 3 12 9" /><path d="M6 19h24M16 18h4v5h-4z" /></>,
    skull: <><path d="M18 5c-7 0-11 5-11 11 0 4 2 7 4 8v4h14v-4c2-1 4-4 4-8 0-6-4-11-11-11z" /><circle cx="13.5" cy="16" r="2.5" /><circle cx="22.5" cy="16" r="2.5" /><path d="M15 28v-3M18 28v-3M21 28v-3" /></>,
  };
  return (
    <span className="flex shrink-0 items-center justify-center rounded-md border" style={{ width: size, height: size, borderColor: `${tone}55`, background: `${tone}12` }}>
      <svg viewBox="0 0 36 34" style={{ width: size * 0.72, height: size * 0.72 }} fill="none" stroke={tone} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{p[kind]}</svg>
    </span>
  );
}
