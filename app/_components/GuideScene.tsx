"use client";

import { useEffect, useState } from "react";
import { UI, TITLE_FONT, SceneBackdrop, SceneTitle, Panel, Btn, BackBtn, UiStyles } from "./mmoUi";
import { RewardList, RewardIcon, WaxSeal, IronChest } from "./questUi";
import { GRADE_META, GACHA_RATES, PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN, PULL_MILESTONES, PITY_LEG, PITY_SOFT, PITY_SOFT_STEP, PITY_MYTH, PULL_LOG_MAX, CHAR_MAX_LEVEL, upgradeCopyCost, type Grade } from "@/lib/game/content3d";
import { ATTEND, ATTEND_DAYS, DAILY, WEEKLY, DAILY_CHESTS, WEEKLY_CHEST } from "@/lib/game/quest";
import { SPECIALS, AFFIXES, SURV_EVENTS, type SpecialKind, type SurvEventKind } from "@/lib/game/mobs";
import { CURSES, BLESSINGS, CHALLENGE_LEVEL } from "@/lib/game/weekly";
import { t, tj } from "@/lib/i18n";

// ---------------------------------------------------------------------------
// 가이드 — 게임 하는 방법. 다른 메타 화면(룬·랭킹·생존)과 같은 "배경 일러스트 + 흑철 창" 톤.
// 왼쪽 목차 창 · 오른쪽 본문 창(장 I~IX). 이모지/네온 없음, 청동 선화 문양과 무쇠 키캡.
// 다국어: 문구는 한국어 원문을 키로 t()/tj() (사전 lib/i18n/dict/guide.ts). 게임 데이터(몬스터·이벤트·임무 이름 등)는 표시할 때 t().
// ---------------------------------------------------------------------------

const GOLD = UI.gold;
const INK = UI.text;
const DIM = UI.dim;

type ChapterId = "controls" | "combat" | "monsters" | "stage" | "survival" | "traits" | "growth" | "summon" | "daily";
const CHAPTERS: { id: ChapterId; no: string; title: string; sub: string }[] = [
  { id: "controls", no: "I", title: "조작", sub: "움직이고, 뛰고, 둘러보기" },
  { id: "combat", no: "II", title: "전투의 기본", sub: "공격은 자동, 생존은 직접" },
  { id: "monsters", no: "III", title: "몬스터와 정예", sub: "특수 몬스터 · 정예 접두어" },
  { id: "stage", no: "IV", title: "스테이지", sub: "중간보스 · 상자 · 최종보스" },
  { id: "survival", no: "V", title: "오래 생존하기", sub: "웨이브 · 전장 이벤트 · 주간 도전" },
  { id: "traits", no: "VI", title: "특성과 각성", sub: "Lv8에서 깨어나는 힘" },
  { id: "growth", no: "VII", title: "성장", sub: "영웅 해금 · 강화 · 룬 · 랭킹" },
  { id: "summon", no: "VIII", title: "소환", sub: "비용 · 천장 · 기록 · 연출" },
  { id: "daily", no: "IX", title: "출석과 임무", sub: "매일 · 매주 받는 보상" },
];

export default function GuideScene({ onBack, onReplay }: { onBack: () => void; onReplay?: () => void }) {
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
    <div className="fixed inset-0 z-50 overflow-y-auto text-left" style={{ color: INK }}>
      <UiStyles />
      <SceneBackdrop img="/ui/gacha-bg.jpg" pos="50% 70%" />

      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 px-4 pb-6 pt-6 sm:px-8">
        <SceneTitle title={t("가이드")} desc={t("처음 전장에 선 영웅을 위한 아홉 장의 교본 · ← → 키로 장을 넘기고 ESC로 닫습니다.")} />

        <div className="grid flex-1 items-start gap-3 lg:grid-cols-[240px_1fr]">
          {/* 목차 + 훈련장 다시 가기 */}
          <div className="flex flex-col gap-3">
          <Panel title={t("목차")} bodyClass="!p-2">
            <nav aria-label={t("가이드 목차")} className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
              {CHAPTERS.map((c) => {
                const on = c.id === cur;
                return (
                  <button key={c.id} onClick={() => setCur(c.id)} aria-current={on ? "page" : undefined}
                    className="relative flex shrink-0 items-center gap-3 rounded-[2px] px-3 py-2 text-left transition hover:bg-white/[0.04]"
                    style={on ? { background: "linear-gradient(90deg,rgba(214,183,122,0.16),rgba(214,183,122,0.03))", boxShadow: "inset 0 0 0 1px rgba(214,183,122,0.25)" } : undefined}>
                    {on && <span aria-hidden className="absolute inset-y-1 left-0 w-[2px]" style={{ background: GOLD }} />}
                    <span className="w-6 shrink-0 text-center text-base" style={{ color: on ? GOLD : UI.faint, fontFamily: TITLE_FONT, fontWeight: 800 }}>{c.no}</span>
                    <span className="flex flex-col">
                      <span className="whitespace-nowrap text-[13px] font-bold" style={{ color: on ? "#f1ddb0" : INK }}>{t(c.title)}</span>
                      <span className="hidden text-[11px] leading-snug lg:block" style={{ color: DIM }}>{t(c.sub)}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </Panel>
          {onReplay && (
            <Panel title={t("훈련장")} bodyClass="!p-3">
              <p className="text-[12.5px] leading-[19px]" style={{ color: DIM }}>{t("훈련 교관과 함께 조작 · 전투 · 성장을 직접 해 보며 다시 익힙니다.")}</p>
              <Btn onClick={onReplay} className="mt-2.5 w-full py-2 text-[13.5px]">{t("튜토리얼 다시 하기")}</Btn>
            </Panel>
          )}
          </div>

          {/* 본문 */}
          <Panel key={cur} className="uiIn" title={<>{ch.no}. {t(ch.title)}</>} right={<span className="text-[12px]" style={{ color: DIM }}>{t(ch.sub)}</span>} bodyClass="!p-5 sm:!p-7">
            {cur === "controls" && <Controls />}
            {cur === "combat" && <Combat />}
            {cur === "monsters" && <Monsters />}
            {cur === "stage" && <Stage />}
            {cur === "survival" && <Survival />}
            {cur === "traits" && <Traits />}
            {cur === "growth" && <Growth />}
            {cur === "summon" && <Summon />}
            {cur === "daily" && <Daily />}

            {/* 장 넘기기 */}
            <div className="mt-8 flex items-center justify-between border-t pt-4" style={{ borderColor: UI.line }}>
              <PageBtn disabled={idx === 0} onClick={() => setCur(CHAPTERS[idx - 1].id)} dir="prev" label={idx > 0 ? t(CHAPTERS[idx - 1].title) : ""} />
              <span className="text-[12px] tabular-nums" style={{ color: DIM }}>{idx + 1} / {CHAPTERS.length}</span>
              <PageBtn disabled={idx === CHAPTERS.length - 1} onClick={() => setCur(CHAPTERS[idx + 1].id)} dir="next" label={idx < CHAPTERS.length - 1 ? t(CHAPTERS[idx + 1].title) : ""} />
            </div>
          </Panel>
        </div>

        <div className="flex justify-center"><BackBtn onClick={onBack} /></div>
      </div>
    </div>
  );
}

// ===== 장별 본문 =====

function Controls() {
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <Block title={t("이동")}>
        <div className="flex items-end gap-6">
          <div className="grid grid-cols-3 gap-1.5">
            <span /><Key>W</Key><span />
            <Key>A</Key><Key>S</Key><Key>D</Key>
          </div>
          <div className="flex flex-col gap-1.5"><Key wide>Shift</Key><Key wide>Space</Key></div>
        </div>
        <Lines items={[
          ["W A S D", t("카메라가 보는 방향 기준으로 이동")],
          ["Shift", t("질주 — 스태미나 게이지를 소모, 멈추면 회복")],
          ["Space", t("점프 — 공중에 있을 땐 몸통 박치기를 맞지 않는다")],
        ]} />
      </Block>
      <Block title={t("시점")}>
        <div className="flex items-center gap-5">
          <MouseGlyph />
          <Lines items={[
            [t("화면 클릭"), t("마우스가 시점에 고정된다")],
            [t("마우스 이동"), t("시점 회전")],
            [t("휠"), t("카메라 확대 · 축소")],
          ]} />
        </div>
      </Block>
      <Block title={t("메뉴")}>
        <div className="flex gap-1.5"><Key wide>ESC</Key></div>
        <Lines items={[
          ["ESC", t("일시정지 — 계속하기 · 상점 · 다시하기 · 나가기")],
          ["", t("오른쪽 「내 빌드」에서 지금까지 얻은 버프와 능력치를 확인. 아이콘에 마우스를 올리면 상세 설명")],
          ["", t("시점 고정 / 마우스 민감도도 여기서 바꾼다")],
        ]} />
      </Block>
      <Block title={t("강화 선택")}>
        <div className="flex gap-1.5"><Key>1</Key><Key>2</Key><Key>3</Key><span className="w-2" /><Key>R</Key></div>
        <Lines items={[
          ["1 · 2 · 3", t("카드 선택(클릭도 가능)")],
          ["R", t("선택지 새로고침 — 한 판에 3번")],
        ]} />
      </Block>
      <div className="md:col-span-2"><Note>{t("모바일에서는 왼쪽 아래 조이스틱으로 이동하고, 오른쪽 아래 버튼으로 점프한다. 화면을 드래그하면 시점이 돈다.")}</Note></div>
    </div>
  );
}

function Combat() {
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("한 판의 흐름")}>
        <Flow steps={[
          { glyph: <Glyph kind="sword" />, title: t("자동 공격"), text: t("영웅은 고유 무기와 능력으로 가까운 적을 스스로 공격한다. 나는 위치를 잡는 데만 집중한다.") },
          { glyph: <Glyph kind="gem" />, title: t("처치와 수확"), text: t("쓰러진 적은 경험치 보석과 금화를 떨어뜨린다. 가까이 가면 빨려 들어온다.") },
          { glyph: <Glyph kind="card" />, title: t("레벨업"), text: t("경험치가 차면 시간이 멈추고 강화 카드 3장 중 1장을 고른다.") },
        ]} />
      </Block>
      <Block title={t("떨어지는 것들")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Item glyph={<Glyph kind="gem" />} name={t("경험치 보석")} text={t("레벨업 게이지를 채운다")} />
          <Item glyph={<Glyph kind="coin" />} name={t("금화")} text={t("상점과 뽑기에 쓰는 골드")} />
          <Item glyph={<Glyph kind="heart" />} name={t("생명의 심장")} text={t("최대 체력의 30% 회복")} />
          <Item glyph={<Glyph kind="magnet" />} name={t("자석")} text={t("필드의 보석·금화를 전부 끌어온다")} />
        </div>
      </Block>
      <Block title={t("살아남는 요령")}>
        <Lines items={[
          [t("거리"), t("대부분의 적은 몸으로 부딪혀 피해를 준다. 둘러싸이기 전에 빈 쪽으로 빠져나간다.")],
          [t("예고"), t("바닥에 붉은 선이나 원이 깔리면 곧 화살·돌진·폭발이 온다. 선 옆으로, 원 밖으로 비켜선다(III장).")],
          [t("지형"), t("바위·나무·기둥 같은 지형물은 통과할 수 없다. 막다른 곳에 몰리지 않게 주의.")],
          [t("올라서기"), t("점프로 지형물 윗면보다 높이 뛰면 그 위에 올라선다(점프 한 번 ≈1.9m, 2단 점프로 더 높이). 위에서 걸어 나가면 떨어진다.")],
          [t("비탈"), t("너무 가파른 절벽·화산 사면·맵 끝 산자락은 걸어서 오를 수 없다.")],
          [t("질주"), t("스태미나는 위기에 쓰도록 아껴 둔다.")],
          [t("체력"), t("왼쪽 위 붉은 게이지. 0이 되면 그 판은 끝난다.")],
        ]} />
      </Block>
    </div>
  );
}

const SPECIAL_GLYPH: Record<SpecialKind, GlyphKind> = { archer: "bow", bomber: "bomb", shield: "shield", shaman: "staff" };
const EVENT_GLYPH: Record<SurvEventKind, GlyphKind> = { altar: "altar", goblin: "sack", siege: "ward", bloodmoon: "moon" };
const fmtAt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function Monsters() {
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("특수 몬스터")}>
        <p className="text-[13px] leading-relaxed" style={{ color: DIM }}>{t("일반 몬스터 사이에 드물게 섞여 나온다. 저마다 버릇이 있어, 무엇부터 쓰러뜨릴지 고르는 것이 오래 버티는 열쇠다. 모든 모드(스테이지 · 오래 생존하기 · 주간 도전)에 나온다.")}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {SPECIALS.map((s) => (
            <div key={s.id} className="rounded-[3px] p-4" style={CELL}>
              <div className="flex items-center gap-3">
                <Glyph kind={SPECIAL_GLYPH[s.id]} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[15px] text-[#f1ddb0]" style={{ fontFamily: TITLE_FONT, fontWeight: 800 }}>{t(s.name)}</span>
                    <span className="text-[11px] font-bold" style={{ color: GOLD }}>{t(s.role)}</span>
                  </div>
                  <div className="text-[11.5px]" style={{ color: DIM }}>{t("{at}부터 등장 · 한 번에 최대 {n}마리", { at: fmtAt(s.minTime), n: s.cap })}</div>
                </div>
              </div>
              <p className="mt-2.5 text-[13px] leading-relaxed" style={{ color: INK }}>{t(s.desc)}</p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: "#d8c08a" }}>{t("공략 — {tip}", { tip: t(s.tip) })}</p>
            </div>
          ))}
        </div>
      </Block>
      <Block title={t("정예 몬스터와 접두어")}>
        <Lines items={[
          [t("모습"), t("몸이 1.5배 크고 이름 앞에 접두어가 붙는다. 접두어의 색으로 은은하게 빛나고 그 색의 기운을 두른다.")],
          [t("강함"), t("체력 4배 · 피해 1.5배 — 대신 경험치 5배 · 금화 6배")],
          [t("둘"), t("5분을 넘기면 접두어가 두 개 붙은 정예도 나온다.")],
        ]} />
        <div className="grid gap-2 sm:grid-cols-2">
          {AFFIXES.map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-[3px] px-3 py-2.5" style={CELL}>
              <span className="h-3 w-3 shrink-0 rotate-45" style={{ background: a.css, boxShadow: `0 0 8px ${a.css}` }} />
              <span className="w-[74px] shrink-0 text-[13px] font-bold" style={{ color: a.css }}>{t(a.name)}</span>
              <span className="text-[12.5px] leading-snug" style={{ color: INK }}>{t(a.desc)}</span>
            </div>
          ))}
        </div>
        <Note>{t("정예는 미니맵에 하늘색 점으로 표시된다. 분열하는 정예는 쓰러뜨린 자리에서 분신이 나오니 주변을 비워 두고 잡는다.")}</Note>
      </Block>
    </div>
  );
}

function Stage() {
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("스테이지 진행")}>
        <Timeline marks={[
          { at: "0:00", title: t("진입"), text: t("몬스터가 사방에서 몰려온다") },
          { at: "0:40", title: t("중간보스 · 사신"), text: t("40초마다 등장. 처치하면 열쇠") },
          { at: t("수시로"), title: t("보물상자"), text: t("열쇠를 들고 다가가면 열린다") },
          { at: "5:00", title: t("최종보스"), text: t("오른쪽 위 BOSS 타이머가 0이 되면") },
          { at: t("처치 후"), title: t("포탈"), text: t("들어가면 다음 챕터 · 새 지형") },
        ]} />
      </Block>
      <Block title={t("보물상자")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Item glyph={<Glyph kind="chest" tone="#c9d2dc" />} name={t("은색 상자")} text={t("강화 카드 3장 중 1장 선택")} />
          <Item glyph={<Glyph kind="chest" tone={GOLD} />} name={t("골드 상자")} text={t("캐릭터 전용 전설 스킬 선택 — 대신 필드의 적이 두 배로 강해진다")} />
        </div>
        <Note>{t("열쇠는 중간보스를 쓰러뜨려야 얻는다. 열쇠가 없으면 상자 앞에서 안내만 뜬다.")}</Note>
      </Block>
      <Block title={t("챕터를 넘어갈 때")}>
        <Lines items={[
          [t("지형"), t("다음 테마의 맵으로 바뀌고 몬스터가 더 강해진다. 테마마다 안개 낀 고대 숲(거대 기사 석상·룬 환상열석)·사구·빙하 호수·용암 강과 화산·독 늪·수정 동굴·고목 숲·메사 협곡처럼 지형과 랜드마크가 완전히 다르다")],
          [t("회복"), t("최대 체력의 40%를 회복한다")],
          [t("유지"), t("레벨 · 특성 · 골드는 그대로 이어진다")],
        ]} />
        <Note>{t("스테이지 선택 화면에서는 이전 스테이지를 클리어해야 다음 스테이지가 열린다.")}</Note>
      </Block>
    </div>
  );
}

function Survival() {
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("규칙")}>
        <Lines items={[
          [t("목표"), t("포탈은 없다. 쓰러질 때까지 버틴 시간이 기록이 된다.")],
          [t("무대"), t("오래 생존하기 전용 대형 맵 「태초의 왕국」 — 중앙 광장에서 시작해 고성 유적·호수·수정 성소가 펼쳐진다.")],
          [t("보스"), t("2분 30초마다 보스가 나타나며, 매번 직전과 다른 보스가 나온다.")],
          [t("동시 출현"), t("11~19웨이브는 보스 2마리, 21웨이브부터는 3마리가 한꺼번에 나온다. 모두 쓰러뜨려야 다음 웨이브로 넘어간다.")],
          [t("웨이브"), t("보스를 잡을 때마다 웨이브가 오르고, 적이 강해지며, 체력 25%를 회복한다.")],
          [t("몰아치기"), t("시간이 지날수록 몬스터가 더 자주 쏟아진다.")],
        ]} />
      </Block>
      <Block title={t("10의 배수 웨이브")}>
        <div className="flex items-center gap-4 rounded-[3px] border p-4" style={{ borderColor: "rgba(200,110,90,0.35)", background: "rgba(40,14,10,0.45)" }}>
          <Glyph kind="skull" size={44} tone="#d09080" />
          <p className="text-sm leading-relaxed" style={{ color: INK }}>
            {tj("10 · 20 · 30 웨이브에는 다른 보스 없이 {boss}만 강림한다. 1페이지 「심연의 군주」를 쓰러뜨리면 2페이지 「공허의 포식자」로 각성하니, 그 순간을 대비해 회복 수단을 남겨 둔다.", { boss: <b style={{ color: "#e0a090" }}>{t("최종보스")}</b> })}
          </p>
        </div>
      </Block>
      <Block title={t("전장 이벤트")}>
        <p className="text-[13px] leading-relaxed" style={{ color: DIM }}>{tj("1분 20초 무렵부터, 보스가 없을 때 1분~1분 30초마다 하나씩 일어난다. 시작하면 화면 가운데 이름이 뜨고, 왼쪽 위 체력창 아래 {tracker}에 남은 시간 · 지금 할 일 · 진행도가, 미니맵에는 위치가 마름모로 표시된다.", { tracker: <b style={{ color: "#f1ddb0" }}>{t("추적 창")}</b> })}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {SURV_EVENTS.map((ev) => (
            <div key={ev.id} className="rounded-[3px] p-4" style={CELL}>
              <div className="flex items-center gap-3">
                <Glyph kind={EVENT_GLYPH[ev.id]} size={40} tone={ev.css} />
                <div className="min-w-0">
                  <div className="text-[15px]" style={{ color: ev.css, fontFamily: TITLE_FONT, fontWeight: 800 }}>{t(ev.name)}</div>
                  <div className="text-[12px]" style={{ color: DIM }}>{t(ev.brief)}</div>
                </div>
              </div>
              <p className="mt-2.5 text-[13px] leading-relaxed" style={{ color: INK }}>{t(ev.how)}</p>
              <p className="mt-1.5 text-[12.5px] font-bold" style={{ color: "#e8cf8f" }}>{t("보상 — {reward}", { reward: t(ev.reward) })}</p>
            </div>
          ))}
        </div>
        <Note>{t("전장 이벤트는 오래 생존하기에서만 일어난다. 주간 도전은 모두가 같은 조건에서 겨뤄야 하므로 이벤트가 없다.")}</Note>
      </Block>
      <Block title={t("기록과 보상")}>
        <Lines items={[
          [t("랭킹"), t("생존 시간으로 순위가 매겨진다")],
          [t("룬 조각"), t("판이 끝나면 버틴 만큼 룬 조각을 받는다")],
        ]} />
      </Block>
      <Block title={t("주간 도전")}>
        <div className="flex items-center gap-4 rounded-[3px] border p-4" style={{ borderColor: "rgba(200,110,90,0.35)", background: "rgba(40,14,10,0.45)" }}>
          <Glyph kind="moon" size={44} tone="#e0a090" />
          <p className="text-sm leading-relaxed" style={{ color: INK }}>
            {tj("오래 생존하기 화면 오른쪽 위의 {trial}. 규칙은 오래 생존하기와 같지만, 붉은 일식 아래의 전용 맵 {arena}에서 싸운다 — 석판 광장과 청동 화로, 모래 경기장의 거상 석상 · 무기의 무덤, 둘레의 관중석과 네 관문.", {
              trial: <b style={{ color: "#e0a090" }}>{t("주간 시련")}</b>,
              arena: <b style={{ color: "#f1ddb0" }}>{t("「시련의 원형투기장」")}</b>,
            })}
          </p>
        </div>
        <Lines items={[
          [t("조건"), t("매주 바뀌는 지정 영웅(보유하지 않아도 대여) · 강화 Lv.{lv} 고정 · 개인 룬 미적용 + 저주 2개 · 축복 1개 — 모두 같은 조건", { lv: CHALLENGE_LEVEL })],
          [t("저주"), CURSES.map((c) => t(c.name)).join(" · ")],
          [t("축복"), BLESSINGS.map((b) => t(b.name)).join(" · ")],
          [t("순위"), t("이번 주 최고 생존 시간으로 겨룬다. 주가 바뀌면(월요일 0시) 지난주 순위에 따라 뽑기권 · 룬 조각 · 골드를 받는다.")],
        ]} />
      </Block>
    </div>
  );
}

function Traits() {
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("강화 카드의 등급")}>
        <div className="grid gap-2 sm:grid-cols-2">
          <Tier color="#c9d2dc" name={t("일반")} text={t("공격력 · 공격 속도 · 점프력 같은 공용 능력치")} />
          <Tier color="#7cc4ff" name={t("레어")} text={t("캐릭터 고유 스킬")} />
          <Tier color="#c79bff" name={t("에픽")} text={t("더 강력한 캐릭터 고유 스킬")} />
          <Tier color={GOLD} name={t("전설")} text={t("골드 상자에서만 나오는 결전 스킬")} />
        </div>
      </Block>
      <Block title={t("Lv8까지의 길")}>
        <LevelTrack />
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          <Stagebox step="1" title={t("고유 레벨")} text={t("레어·에픽은 Lv5, 전설은 Lv3까지. 스킬 설명에 적힌 대로 개수·범위·피해가 늘어난다.")} />
          <Stagebox step="2" title={t("숙련")} text={t("그 위로 Lv7까지. 발동형 스킬은 레벨당 피해 +15% · 재사용 -6%, 상시형은 기본 공격 피해 +8%.")} />
          <Stagebox step="3" title={t("각성 · Lv8")} accent text={t("이름이 바뀌고 스킬이 상위 형태로 깨어난다. 같은 스킬이지만 한 단계 위의 모습.")} />
        </div>
      </Block>
      <Block title={t("각성하면")}>
        <Lines items={[
          [t("발동형"), t("피해 ×1.6 · 재사용 -25% · 시전할 때마다 한 번 더 연속으로 발동")],
          [t("상시형"), t("기본 공격 피해 +35%, 일부는 관통·도탄·치명타 같은 고유 보너스가 붙는다")],
          [t("이펙트"), t("캐릭터마다 정해진 각성색으로 물들고 더 크고 밝아진다 — 화염술사는 청염, 기사는 성광")],
        ]} />
        <Note>{t("각성 카드에는 바뀔 이름과 효과가 미리 적혀 있다. 일시정지 화면 「내 빌드」에서 아이콘에 마우스를 올리면 각성까지 남은 단계를 볼 수 있다.")}</Note>
      </Block>
      <Block title={t("전설의 끝 · Lv10 초월")}>
        <Lines items={[
          ["Lv9", t("초월 수련 — 발동형은 피해 +20% · 재사용 -5%, 상시형은 기본 공격 피해 +10%")],
          ["Lv10", t("초월 — 이름이 한 번 더 바뀌고 하늘에서 천광이 내리꽂힌다. 발동형은 피해 추가 ×1.5 · 재사용 추가 -20% · 시전마다 두 번 더 연속 발동하고, 시전할 때 주변에 초월 폭발이 일어난다")],
          [t("상시형"), t("기본 공격 피해 추가 ×1.5, 5초마다 초월 공명 폭발")],
          [t("표식"), t("초월한 동안 발밑에 초월 문장이 돌고, 이펙트가 초월색으로 더 크고 밝아진다")],
        ]} />
        <Note>{t("초월은 골드 상자에서 나오는 전설 특성만 가능하다. 레어·에픽은 Lv8 각성이 끝이다.")}</Note>
      </Block>
    </div>
  );
}

function Growth() {
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("골드")}>
        <Lines items={[
          [t("상점"), t("게임 중 ESC → 상점. 체력 · 공격 · 속사 · 민첩 · 자석 · 응급 치료. 단계가 오를수록 값이 오르고, 응급 치료는 횟수 제한이 없다")],
          [t("소환"), t("메인 화면 「뽑기」에서 골드나 뽑기권으로 영웅을 소환한다 — VIII장")],
        ]} />
      </Block>
      <Block title={t("영웅 해금과 강화")}>
        <Lines items={[
          [t("해금"), t("소환으로 같은 영웅의 사본을 아래 수만큼 모으면 그 영웅을 쓸 수 있다")],
          [t("강화"), t("해금 뒤 남는 사본과 골드로 레벨을 올린다(최대 Lv{max}). 레벨마다 공격력 +8% · 체력 +6%", { max: CHAR_MAX_LEVEL })],
          [t("선택권"), t("지정 선택권 1장으로 원하는 영웅을 즉시 해금한다 — 캐릭터 선택 화면에서 사용")],
        ]} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-[13px]" style={{ borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ color: "#9a8460" }}>
                {[t("등급"), t("해금 사본"), t("Lv1→{max} 강화 사본", { max: CHAR_MAX_LEVEL }), t("소환 확률")].map((h) => <th key={h} className="border-b px-3 py-2 text-left text-[11px] font-bold tracking-[0.12em]" style={{ borderColor: UI.line }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {GRADES.map((g) => (
                <tr key={g} style={{ color: INK }}>
                  <td className="border-b px-3 py-2 font-bold" style={{ borderColor: "rgba(170,140,90,0.12)", color: GRADE_C[g] }}>{t(GRADE_META[g].label)}</td>
                  <td className="border-b px-3 py-2 tabular-nums" style={{ borderColor: "rgba(170,140,90,0.12)" }}>{t("{n}개", { n: GRADE_META[g].copiesToUnlock })}</td>
                  <td className="border-b px-3 py-2 tabular-nums" style={{ borderColor: "rgba(170,140,90,0.12)" }}>{t("{n}개", { n: totalUpgrade(g) })}</td>
                  <td className="border-b px-3 py-2 tabular-nums" style={{ borderColor: "rgba(170,140,90,0.12)" }}>{pct(GACHA_RATES[g])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>{t("희귀한 등급일수록 사본이 드물게 나오므로 필요한 개수는 적다. 해금 기준을 넘는 사본은 다음 접속 때 자동으로 해금된다.")}</Note>
      </Block>
      <Block title={t("룬과 랭킹")}>
        <Lines items={[
          [t("룬"), t("판마다 받는 룬 조각으로 모든 영웅에게 적용되는 영구 능력치를 올린다")],
          [t("룬 스킬"), t("공용 룬을 Lv 4·7·10까지 새기면 조건부 스킬이 깨어나고 강해진다 — 체력이 낮을 때 질주 · 처치마다 공격 속도 중첩 · 주기적 피해 차단 결계 등")],
          [t("영웅 룬"), t("캐릭터마다 하나씩 있는 전용 룬")],
          [t("랭킹"), t("점수와 생존 시간으로 다른 영웅들과 겨룬다")],
        ]} />
      </Block>
    </div>
  );
}

// ===== 소환 · 출석/임무 (수치는 게임 데이터에서 직접 읽음 — 조정해도 가이드가 따라감) =====
const GRADES: Grade[] = ["common", "epic", "legendary", "mythic"];
const GRADE_C: Record<Grade, string> = { common: "#c3ccd8", epic: "#b98cff", legendary: "#f0b445", mythic: "#ff5468" };
const pct = (r: number) => `${+(r * 100).toFixed(2)}%`;
const totalUpgrade = (g: Grade) => Array.from({ length: CHAR_MAX_LEVEL - 1 }, (_, i) => upgradeCopyCost(g, i + 1)).reduce((a, b) => a + b, 0);
const won = (n: number) => n.toLocaleString();

function Summon() {
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("소환 비용")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <CostCard title={t("{n}회 소환", { n: 1 })} ticket={PULL_TICKET_SINGLE} gold={PULL_COST_SINGLE} />
          <CostCard title={t("{n}회 소환", { n: 10 })} ticket={PULL_TICKET_TEN} gold={PULL_COST_TEN} note={t("골드는 1회 10번보다 {n}% 저렴", { n: Math.round((1 - PULL_COST_TEN / (PULL_COST_SINGLE * 10)) * 100) })} />
        </div>
        <Lines items={[
          [t("결제 선택"), t("소환 버튼 왼쪽에서 뽑기권 / 골드를 고른다")],
          [t("뽑기권"), t("스테이지 보스·중간보스 처치 때 50% 확률로 3장, 그리고 출석과 임무 보상(IX장)")],
          [t("확률"), GRADES.slice().reverse().map((g) => `${t(GRADE_META[g].label)} ${pct(GACHA_RATES[g])}`).join(" · ")],
        ]} />
      </Block>
      <Block title={t("천장")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Item glyph={<Glyph kind="gem" tone="#f0b445" />} name={t("레전드 이상 · {n}회 확정", { n: PITY_LEG })}
            text={t("레전드 이상 없이 {a}회가 지나면 다음은 반드시 레전드 이상. {b}회째부터는 회당 +{c}%p씩 확률이 오른다", { a: PITY_LEG - 1, b: PITY_SOFT, c: Math.round(PITY_SOFT_STEP * 100) })} />
          <Item glyph={<Glyph kind="skull" tone="#ff5468" />} name={t("신화 · {n}회 확정", { n: PITY_MYTH })} text={t("신화 없이 {n}회가 지나면 다음은 반드시 신화", { n: PITY_MYTH - 1 })} />
        </div>
        <Lines items={[
          [t("초기화"), t("레전드나 신화를 얻으면 레전드 천장이, 신화를 얻으면 신화 천장이 0으로 돌아간다")],
          [t("게이지"), t("뽑기 화면 가운데 게이지에서 현재 횟수를 확인한다. 빗금 구간이 확률 상승 구간")],
        ]} />
      </Block>
      <Block title={t("누적 소환 보상")}>
        <div className="flex flex-wrap items-center gap-2">
          {PULL_MILESTONES.map((m) => (
            <span key={m} className="flex items-center gap-1.5 rounded-[2px] px-2.5 py-1.5" style={CELL}>
              <RewardIcon kind="selector" size={22} />
              <span className="text-[13px] font-bold tabular-nums" style={{ color: "#c9a8f2" }}>{t("{n}회", { n: won(m) })}</span>
            </span>
          ))}
        </div>
        <Note>{t("누적 소환 횟수가 표시된 수에 닿으면 지정 선택권이 자동 지급된다. 받은 칸에는 붉은 인장이 찍힌다.")}</Note>
      </Block>
      <Block title={t("소환 연출과 기록")}>
        <Lines items={[
          [t("연출"), t("제단의 소환진이 불붙고, 빛이 모였다가 폭발하며 카드가 나타난다. 최고 등급에 따라 빛의 색이 바뀐다(에픽 보라 · 레전드 금 · 신화 핏빛)")],
          [t("공개"), t("일반·에픽 카드는 연달아 뒤집히고, 레전드 이상은 마지막에 따로 떨리며 공개된다")],
          [t("건너뛰기"), t("오른쪽 위 「건너뛰기」로 바로 결과 화면을 본다")],
          [t("기록"), t("뽑기 화면 「소환 기록」에서 최근 {n}회를 본다. 등급별로 거를 수 있고, 10회 소환은 묶어서, 천장으로 얻은 영웅은 「천장」, 새로 해금된 영웅은 「신규」로 표시된다", { n: PULL_LOG_MAX })],
        ]} />
      </Block>
    </div>
  );
}
function CostCard({ title, ticket, gold, note }: { title: string; ticket: number; gold: number; note?: string }) {
  return (
    <div className="rounded-[3px] px-4 py-3" style={CELL}>
      <div className="text-[15px] text-[#f1ddb0]" style={{ fontFamily: TITLE_FONT, fontWeight: 800 }}>{title}</div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-bold" style={{ color: INK }}>
        <span className="flex items-center gap-1.5"><RewardIcon kind="tickets" size={22} />{t("뽑기권 {n}장", { n: won(ticket) })}</span>
        <span className="px-1 text-[12px] font-normal" style={{ color: DIM }}>{t("또는")}</span>
        <span className="flex items-center gap-1.5"><RewardIcon kind="gold" size={22} />{t("골드 {n}", { n: won(gold) })}</span>
      </div>
      {note && <div className="mt-1 text-[12px]" style={{ color: DIM }}>{note}</div>}
    </div>
  );
}

function Daily() {
  const big = ATTEND.map((r, i) => ({ day: i + 1, r })).filter((x) => x.day % 7 === 0);
  return (
    <div className="flex flex-col gap-8">
      <Block title={t("어디서 받나")}>
        <Lines items={[
          [t("입구"), t("메인 화면 왼쪽 「출석부」 · 「임무」 버튼")],
          [t("알림"), t("받을 보상이 있으면 버튼 모서리에 붉은 보석과 개수가 뜬다")],
          [t("갱신"), t("일일은 매일 자정, 주간은 매주 월요일 자정(기기 시각 기준)")],
        ]} />
      </Block>
      <Block title={t("출석부 · {n}일", { n: ATTEND_DAYS })}>
        <div className="flex items-center gap-4">
          <WaxSeal size={52} seed={5} style={{ transform: "rotate(-12deg)" }} />
          <Lines items={[
            [t("하루 한 번"), t("「출석 도장 찍기」를 누르면 그날 칸에 인장이 찍히고 보상을 받는다")],
            [t("이어 받기"), t("빠진 날이 있어도 날짜가 아니라 다음 칸부터 이어서 받는다")],
            [t("새 출석부"), t("{n}일을 모두 받으면 다음 날부터 처음 칸으로 돌아간다", { n: ATTEND_DAYS })],
          ]} />
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          {big.map((b) => (
            <div key={b.day} className="rounded-[3px] px-3 py-2" style={CELL}>
              <div className="text-[11px] font-bold tracking-[0.15em]" style={{ color: GOLD }}>{t("{n}일째 특별", { n: b.day })}</div>
              <RewardList reward={b.r} size={22} className="mt-1" />
            </div>
          ))}
        </div>
      </Block>
      <Block title={t("일일 임무")}>
        <QuestTable list={DAILY} />
        <div className="flex flex-wrap items-center gap-3">
          {DAILY_CHESTS.map((c, i) => (
            <span key={c.at} className="flex items-center gap-2 rounded-[3px] px-3 py-2" style={CELL}>
              <IronChest size={34} tier={i as 0 | 1 | 2} />
              <span className="flex flex-col">
                <span className="text-[12px] font-bold" style={{ color: GOLD }}>{t("활동 {n}점", { n: c.at })}</span>
                <RewardList reward={c.reward} size={18} />
              </span>
            </span>
          ))}
        </div>
        <Note>{t("일일 임무 보상을 받을 때마다 활동 점수가 쌓이고, 점수에 맞춰 궤짝을 연다.")}</Note>
      </Block>
      <Block title={t("주간 임무")}>
        <QuestTable list={WEEKLY} />
        <div className="flex items-center gap-3 rounded-[3px] px-3 py-2" style={CELL}>
          <IronChest size={40} tier={2} />
          <span className="flex flex-col">
            <span className="text-[13px] font-bold text-[#f1ddb0]">{t("주간 완주 궤짝")}</span>
            <span className="text-[12px]" style={{ color: DIM }}>{t("주간 임무를 모두 받으면 열린다")}</span>
          </span>
          <RewardList reward={WEEKLY_CHEST} size={22} className="ml-auto" />
        </div>
      </Block>
      <Block title={t("진행이 쌓이는 때")}>
        <Lines items={[
          [t("판 종료"), t("쓰러지면 그 판의 전투 · 처치 수 · 버틴 시간이 기록된다")],
          [t("중간에 나감"), t("일시정지에서 나가거나 다시해도 그때까지의 처치 수와 시간은 기록된다(1분 이상이면 전투 1회)")],
          [t("보스"), t("스테이지 보스·중간보스를 쓰러뜨린 순간 바로 기록된다")],
          [t("모두 받기"), t("임무 화면 오른쪽 「보상 모두 받기」로 한 번에 받는다")],
        ]} />
      </Block>
    </div>
  );
}
function QuestTable({ list }: { list: typeof DAILY }) {
  return (
    <div className="flex flex-col">
      {list.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5 text-[13px]" style={{ borderColor: "rgba(170,140,90,0.12)" }}>
          <span className="w-28 shrink-0 font-bold text-[#f1ddb0]">{t(m.title)}</span>
          <span className="min-w-0 flex-1" style={{ color: INK }}>{t(m.desc)}</span>
          <RewardList reward={m.reward} size={20} />
        </div>
      ))}
    </div>
  );
}

// ===== 공용 조각 =====
const CELL = { border: "1px solid #3a3022", background: "rgba(8,7,6,0.55)" } as const;

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-2 text-[13px] tracking-[0.06em]" style={{ color: "#dcc59a", fontFamily: TITLE_FONT, fontWeight: 800 }}>
        <span className="h-[5px] w-[5px] rotate-45" style={{ background: GOLD }} />{title}
        <span className="h-px flex-1" style={{ background: UI.line }} />
      </h3>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Lines({ items }: { items: [string, string][] }) {
  return (
    <dl className="flex flex-col gap-1.5">
      {items.map(([k, v], i) => (
        <div key={i} className="flex gap-3 text-[13.5px] leading-relaxed">
          <dt className="w-20 shrink-0 font-bold" style={{ color: k ? "#f1ddb0" : "transparent" }}>{k || "·"}</dt>
          <dd style={{ color: INK }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-l-2 py-1 pl-3 text-[13px] leading-relaxed" style={{ borderColor: UI.bronze, color: DIM }}>{children}</p>
  );
}

function Key({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <kbd className={`inline-flex h-10 items-center justify-center rounded-[3px] text-sm font-bold ${wide ? "min-w-[72px] px-3" : "w-10"}`}
      style={{ color: "#ece3cf", background: "linear-gradient(180deg,#46423b,#26231f)", border: "1px solid #6a6254", boxShadow: "0 3px 0 #0c0b09, inset 0 1px 0 rgba(255,240,210,0.14)" }}>
      {children}
    </kbd>
  );
}

function MouseGlyph() {
  return (
    <svg viewBox="0 0 48 72" className="h-20 w-14 shrink-0" fill="none">
      <rect x="4" y="4" width="40" height="64" rx="20" stroke="#6a6254" strokeWidth="2.5" fill="#1c1a17" />
      <path d="M24 4v24M4 28h40" stroke="#6a6254" strokeWidth="2" />
      <path d="M24 4a20 20 0 0 0-20 20v4h20z" fill="rgba(214,183,122,0.3)" />
      <rect x="21" y="12" width="6" height="11" rx="3" fill={GOLD} />
    </svg>
  );
}

function Flow({ steps }: { steps: { glyph: React.ReactNode; title: string; text: string }[] }) {
  return (
    <ol className="grid gap-4 md:grid-cols-3">
      {steps.map((s, i) => (
        <li key={i} className="relative rounded-[3px] p-4" style={CELL}>
          <div className="flex items-center gap-3">
            {s.glyph}
            <span className="text-[15px] text-[#f1ddb0]" style={{ fontFamily: TITLE_FONT, fontWeight: 800 }}>{s.title}</span>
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
    <div className="flex items-center gap-3 rounded-[3px] px-3 py-2.5" style={CELL}>
      {glyph}
      <div>
        <div className="text-[13.5px] font-bold text-[#f1ddb0]">{name}</div>
        <div className="text-[12px]" style={{ color: DIM }}>{text}</div>
      </div>
    </div>
  );
}

function Timeline({ marks }: { marks: { at: string; title: string; text: string }[] }) {
  return (
    <ol className="relative grid gap-4 sm:grid-cols-5 sm:gap-2">
      <span aria-hidden className="absolute bottom-2 left-[11px] top-2 w-px sm:bottom-auto sm:left-2 sm:right-2 sm:top-[11px] sm:h-px sm:w-auto" style={{ background: "linear-gradient(90deg, rgba(214,183,122,0.55), rgba(214,183,122,0.12))" }} />
      {marks.map((m, i) => (
        <li key={i} className="relative flex gap-3 sm:flex-col sm:gap-2">
          <span className="relative z-10 mt-0.5 flex h-[22px] w-[22px] shrink-0 rotate-45 items-center justify-center border" style={{ borderColor: GOLD, background: "#14110d" }}>
            <span className="h-2 w-2" style={{ background: i === marks.length - 1 ? "#a58cc8" : i === 3 ? "#c87a6a" : GOLD }} />
          </span>
          <div>
            <div className="text-[11px] font-bold tabular-nums" style={{ color: GOLD }}>{m.at}</div>
            <div className="text-[13.5px] font-bold text-[#f1ddb0]">{m.title}</div>
            <div className="text-[12px] leading-snug" style={{ color: DIM }}>{m.text}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Tier({ color, name, text }: { color: string; name: string; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-[3px] px-3 py-2.5" style={CELL}>
      <span className="min-w-10 shrink-0 text-center text-xs font-bold" style={{ color }}>{name}</span>
      <span className="h-6 w-px" style={{ background: UI.line }} />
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
        return (
          <div key={lv} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="w-full" style={{ height: 10 + lv * 6, border: "1px solid #3a3022", background: evo ? "linear-gradient(180deg,#d6b77a,#7a5a2a)" : mastery ? "linear-gradient(180deg,#6f6656,#3a352d)" : "linear-gradient(180deg,#56503f,#2a2620)" }} />
            <span className="text-[10px] font-bold tabular-nums" style={{ color: evo ? GOLD : DIM }}>Lv{lv}</span>
          </div>
        );
      })}
    </div>
  );
}

function Stagebox({ step, title, text, accent = false }: { step: string; title: string; text: string; accent?: boolean }) {
  return (
    <div className="rounded-[3px] p-4" style={accent ? { border: `1px solid ${UI.bronze}`, background: "linear-gradient(180deg,rgba(90,70,36,0.35),rgba(10,9,8,0.6))" } : CELL}>
      <div className="flex items-center gap-2">
        <span className="text-lg" style={{ color: accent ? GOLD : UI.faint, fontFamily: TITLE_FONT, fontWeight: 800 }}>{step}</span>
        <span className="text-[13.5px] font-bold text-[#f1ddb0]">{title}</span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: INK }}>{text}</p>
    </div>
  );
}

function PageBtn({ dir, label, disabled, onClick }: { dir: "prev" | "next"; label: string; disabled: boolean; onClick: () => void }) {
  if (disabled) return <span className="w-28" />;
  return <Btn variant="secondary" onClick={onClick} className="px-4 py-1.5 text-[13px]">{dir === "prev" ? `← ${label}` : `${label} →`}</Btn>;
}

// 손으로 그린 단색 선화 문양 — 철틀 칸 안에 청동선
type GlyphKind = "sword" | "gem" | "card" | "coin" | "heart" | "magnet" | "chest" | "skull" | "bow" | "bomb" | "shield" | "staff" | "altar" | "sack" | "ward" | "moon";
function Glyph({ kind, size = 36, tone = GOLD }: { kind: GlyphKind; size?: number; tone?: string }) {
  const p: Record<GlyphKind, React.ReactNode> = {
    bow: <><path d="M12 6c8 4 8 20 0 24" /><path d="M12 6v24" /><path d="M8 18h18M23 15l3 3-3 3" /></>,
    bomb: <><circle cx="16" cy="21" r="8" /><path d="M21 14l3-3" /><path d="M25 9l1-2M27 11l2-1M24 7l-1-2" /><path d="M12 19a4 4 0 0 1 4-4" /></>,
    shield: <><path d="M18 5l10 4v8c0 7-5 11-10 13-5-2-10-6-10-13V9z" /><path d="M18 9v18M12 14h12" /></>,
    staff: <><path d="M10 30l14-20" /><circle cx="25" cy="8" r="3.5" /><path d="M21 6l-2-2M28 11l2 1" /></>,
    altar: <><path d="M8 28h20M10 28l2-6h12l2 6" /><path d="M14 22v-5h8v5" /><path d="M18 16c-3-3-1-6 0-9 1 3 3 6 0 9z" /></>,
    sack: <><path d="M13 11c0-3 2-4 5-4s5 1 5 4" /><path d="M12 12h12l2 13c0 2-4 3-8 3s-8-1-8-3z" /><circle cx="18" cy="20" r="3" /></>,
    ward: <><circle cx="18" cy="18" r="11" /><circle cx="18" cy="18" r="6.5" /><path d="M18 7v4M18 25v4M7 18h4M25 18h4" /></>,
    moon: <><path d="M23 7a11 11 0 1 0 6 15 9 9 0 0 1-6-15z" /><path d="M15 21c0 2 1.2 3 2.2 3s2.2-1 2.2-3c0-1.5-2.2-4-2.2-4s-2.2 2.5-2.2 4z" /></>,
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
    <span className="flex shrink-0 items-center justify-center rounded-[3px]" style={{ width: size, height: size, border: "1px solid #5a4a32", background: "radial-gradient(circle at 50% 35%, #2a251e, #0c0a08 75%)", boxShadow: "inset 0 2px 6px rgba(0,0,0,0.7)" }}>
      <svg viewBox="0 0 36 34" style={{ width: size * 0.72, height: size * 0.72 }} fill="none" stroke={tone} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{p[kind]}</svg>
    </span>
  );
}
