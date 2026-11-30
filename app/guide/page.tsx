import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { SITE_NAME } from "@/lib/site";
import {
  GRADE_META, GACHA_RATES, PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN,
  PULL_MILESTONES, PITY_LEG, PITY_SOFT, PITY_SOFT_STEP, PITY_MYTH, PULL_LOG_MAX, CHAR_MAX_LEVEL, type Grade,
} from "@/lib/game/content3d";
import { ATTEND_DAYS, DAILY, WEEKLY, DAILY_CHESTS, REWARD_NAME, rewardEntries, type Reward } from "@/lib/game/quest";
import { SPECIALS, AFFIXES, SURV_EVENTS } from "@/lib/game/mobs";
import { CHALLENGE_LEVEL } from "@/lib/game/weekly";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("사용법 | {name}", { name: t(SITE_NAME) }) };
}

// 수치는 게임 데이터에서 직접 읽는다(밸런스를 바꿔도 사용법이 따라감)
// 게임 데이터의 이름·설명은 서버에서 한국어 원문이므로 표시할 때 t() 한다
const GRADES: Grade[] = ["mythic", "legendary", "epic", "common"];
const pct = (r: number) => `${+(r * 100).toFixed(2)}%`;
const n = (v: number) => v.toLocaleString();

export default async function GuidePage() {
  const { t, tj } = await getT();
  const rw = (r: Reward) => rewardEntries(r).map((e) => `${t(REWARD_NAME[e.kind])} ${n(e.amount)}`).join(" · ");
  return (
    <InfoPage title={t("사용법")}>
      <p>{tj("메인 화면 오른쪽 위 {guide} 버튼을 누르면 게임 안에서도 같은 내용을 볼 수 있습니다.", { guide: <b>{t("가이드")}</b> })}</p>

      <h2>{t("시작하기")}</h2>
      <ul>
        <li>{t("회원가입 후 로그인하면 메인 메뉴가 열립니다.")}</li>
        <li>{t("캐릭터에서 플레이할 캐릭터를, 스테이지에서 맵을 고른 뒤 게임 시작을 누릅니다.")}</li>
        <li>{t("끝없이 버티고 싶다면 오래 생존하기를 선택합니다.")}</li>
        <li>{tj("메인 화면 왼쪽의 {att}·{mis} 버튼에서 매일 보상을 받습니다. 받을 보상이 있으면 붉은 보석에 개수가 표시됩니다.", { att: <b>{t("출석부")}</b>, mis: <b>{t("임무")}</b> })}</li>
      </ul>

      <h2>{t("조작")}</h2>
      <ul>
        <li>WASD — {t("이동")}</li>
        <li>Shift — {t("질주")}</li>
        <li>Space — {t("점프")}</li>
        <li>{t("마우스 — 시점 회전 · 휠 — 카메라 확대/축소")}</li>
        <li>{t("ESC — 일시정지 메뉴(보유 버프·능력치 확인, 상점)")}</li>
        <li>{t("공격은 가장 가까운 적을 향해 자동으로 나갑니다.")}</li>
      </ul>

      <h2>{t("전투의 기본")}</h2>
      <ul>
        <li>{t("적을 처치하면 경험치와 골드가 떨어집니다. 경험치를 모아 레벨이 오르면 특성 3개 중 하나를 고릅니다.")}</li>
        <li>{t("레벨이 오를 때마다 체력·공격력·이동 속도가 오르는 대신 받는 피해도 늘어납니다. 게임 시작은 체력 +75, 공격력 +1.5%, 이동 속도 +0.2, 받는 피해 +0.075배이고, 오래 생존하기는 그 두 배(체력 +150, 공격력 +3%, 이동 속도 +0.4, 받는 피해 +0.15배)입니다.")}</li>
        <li>{t("40초마다 중간보스가 나옵니다. 처치하면 열쇠를 얻고, 열쇠로 맵의 보물상자를 열 수 있습니다.")}</li>
        <li>{t("5분을 버티면 스테이지 보스가 등장합니다. 보스를 쓰러뜨린 뒤 포탈에 들어가면 다음 챕터로 넘어가고 체력이 40% 회복됩니다.")}</li>
        <li>{t("바위·나무·기둥 같은 지형물은 지나갈 수 없습니다. 점프로 윗면보다 높이 뛰면 그 위에 올라설 수 있습니다(2단 점프로 더 높이). 너무 가파른 절벽·화산 사면·맵 끝 산자락은 오를 수 없습니다.")}</li>
        <li>{t("스테이지마다 지형과 랜드마크가 완전히 다릅니다 — 거대 기사 석상과 룬 환상열석이 있는 안개 낀 고대 숲, 사구, 빙하 호수, 독 늪, 수정 동굴, 고목 숲, 메사 협곡, 용암 강과 화산.")}</li>
        <li>{t("게임 중 ESC → 상점에서 골드로 체력·공격·속사·민첩·자석·응급 치료를 살 수 있습니다.")}</li>
        <li>{t("바닥에 붉은 선이나 원이 깔리면 곧 화살·돌진·폭발이 옵니다. 선 옆으로, 원 밖으로 비켜서면 피할 수 있습니다.")}</li>
      </ul>

      <h2>{t("몬스터와 정예")}</h2>
      <ul>
        {SPECIALS.map((s) => <li key={s.id}><b>{t(s.name)}</b>({t(s.role)} · {t("{m}분 {s}초부터", { m: Math.floor(s.minTime / 60), s: s.minTime % 60 })}) — {t(s.desc)} {t(s.tip)}</li>)}
        <li>{t("정예 몬스터는 몸이 1.5배 크고 체력 4배·피해 1.5배(경험치 5배·금화 6배)이며, 이름 앞에 접두어가 붙고 그 색으로 빛납니다. 5분을 넘기면 접두어가 두 개 붙기도 합니다.")}</li>
        {AFFIXES.map((a) => <li key={a.id}><b>{t(a.name)}</b> — {t(a.desc)}</li>)}
      </ul>

      <h2>{t("오래 생존하기 · 주간 도전")}</h2>
      <ul>
        <li>{t("오래 생존하기는 포탈 없이 쓰러질 때까지 버티는 모드입니다. 2분 30초마다 보스가 나오고, 웨이브가 오를수록 적이 강해집니다. 버틴 시간이 랭킹 기록이 됩니다.")}</li>
        <li>{t("오래 생존하기에서는 보스가 없을 때 1분~1분 30초마다 전장 이벤트가 일어납니다. 왼쪽 위 체력창 아래 추적 창과 미니맵 마름모 표시로 확인합니다.")}</li>
        {SURV_EVENTS.map((e) => <li key={e.id}><b>{t(e.name)}</b> — {t(e.how)} {t("보상: {reward}.", { reward: t(e.reward) })}</li>)}
        <li>{t("주간 도전은 오래 생존하기와 같은 규칙으로, 붉은 일식 아래의 전용 맵 「시련의 원형투기장」에서 겨룹니다. 매주 지정 영웅(강화 Lv.{lv} 고정·개인 룬 미적용)과 저주 2개·축복 1개가 정해지고, 모두 같은 조건이어야 하므로 전장 이벤트는 없습니다. 지난주 순위에 따라 다음 주에 보상을 받습니다.", { lv: CHALLENGE_LEVEL })}</li>
      </ul>

      <h2>{t("특성과 각성")}</h2>
      <ul>
        <li>{t("특성은 일반·레어·에픽·전설 등급이 있습니다. 고유 레벨(전설 Lv3, 그 외 Lv5)까지는 기본 효과가 커집니다.")}</li>
        <li>{t("그 위 숙련 단계에서는 피해와 재사용 대기시간이 조금씩 좋아집니다.")}</li>
        <li>{t("Lv8에 도달하면 각성 — 특성의 이름과 이펙트가 바뀌고, 피해가 크게 오르며 발동형 스킬은 한 번 더 연속 발동합니다.")}</li>
        <li>{t("전설 특성은 Lv10까지 오릅니다. Lv10 초월에 도달하면 이름이 한 번 더 바뀌고, 시전마다 두 번 더 연속 발동하며 주변에 초월 폭발을 일으킵니다.")}</li>
      </ul>

      <h2>{t("성장")}</h2>
      <ul>
        <li>{t("소환으로 같은 영웅의 사본을 모으면 해금됩니다 — {list}.", { list: GRADES.slice().reverse().map((g) => t("{grade} {n}개", { grade: t(GRADE_META[g].label), n: GRADE_META[g].copiesToUnlock })).join(", ") })}</li>
        <li>{t("해금 뒤 남는 사본과 골드로 영웅을 강화합니다(최대 Lv{max}, 레벨마다 공격력 +8% · 체력 +6%).", { max: CHAR_MAX_LEVEL })}</li>
        <li>{t("지정 선택권 1장으로 원하는 영웅을 즉시 해금합니다. 누적 소환 보상과 출석 {days}일째 보상으로 얻습니다.", { days: ATTEND_DAYS })}</li>
        <li>{t("룬 메뉴에서 룬 조각으로 공용 룬과 캐릭터 전용 룬을 올려 영구 능력치를 키웁니다.")}</li>
        <li>{t("오래 생존하기 기록은 랭킹에 올라가고, 버틴 시간에 따라 브론즈부터 마스터까지 티어가 정해집니다.")}</li>
      </ul>

      <h2>{t("소환")}</h2>
      <ul>
        <li>{t("1회 소환은 뽑기권 {a}장 또는 골드 {b}, 10회 소환은 뽑기권 {c}장 또는 골드 {d}입니다.", { a: PULL_TICKET_SINGLE, b: n(PULL_COST_SINGLE), c: PULL_TICKET_TEN, d: n(PULL_COST_TEN) })}</li>
        <li>{t("뽑기권은 스테이지 보스·중간보스 처치 때 50% 확률로 3장, 그리고 출석과 임무 보상으로 얻습니다.")}</li>
        <li>{t("확률 — {list}", { list: GRADES.map((g) => `${t(GRADE_META[g].label)} ${pct(GACHA_RATES[g])}`).join(" · ") })}</li>
        <li>{t("천장 — 레전드 이상은 {leg}회째 확정({soft}회째부터 회당 +{step}%p), 신화는 {myth}회째 확정입니다. 해당 등급을 얻으면 천장이 초기화됩니다.", { leg: PITY_LEG, soft: PITY_SOFT, step: Math.round(PITY_SOFT_STEP * 100), myth: PITY_MYTH })}</li>
        <li>{t("누적 소환 {list}회에 지정 선택권을 받습니다.", { list: PULL_MILESTONES.map(n).join(" · ") })}</li>
        <li>{tj("뽑기 화면의 {log}에서 최근 {n}회를 등급별로 확인할 수 있습니다. 천장으로 얻은 영웅과 새로 해금된 영웅은 따로 표시됩니다.", { log: <b>{t("소환 기록")}</b>, n: PULL_LOG_MAX })}</li>
        <li>{t("소환하면 제단 연출이 재생되고, 레전드 이상은 마지막에 따로 공개됩니다. 오른쪽 위 건너뛰기로 바로 결과를 볼 수 있습니다.")}</li>
      </ul>

      <h2>{t("출석과 임무")}</h2>
      <ul>
        <li>{t("출석부는 {days}일 주기입니다. 하루 한 번 도장을 찍고, 빠진 날이 있어도 다음 칸부터 이어서 받습니다. 7일마다 특별 보상, {days}일째에는 지정 선택권을 줍니다.", { days: ATTEND_DAYS })}</li>
        <li>{t("일일 임무({n}개)는 매일 자정에 갱신됩니다 — {list}.", { n: DAILY.length, list: DAILY.map((m) => t(m.title)).join(", ") })}</li>
        <li>{t("일일 임무 보상을 받으면 활동 점수가 쌓이고, {list}에 궤짝을 엽니다.", { list: DAILY_CHESTS.map((c) => t("{n}점({reward})", { n: c.at, reward: rw(c.reward) })).join(", ") })}</li>
        <li>{t("주간 임무({n}개)는 매주 월요일 자정에 갱신되며, 모두 받으면 주간 완주 궤짝이 열립니다.", { n: WEEKLY.length })}</li>
        <li>{t("전투를 끝내거나 일시정지에서 나가도 그때까지의 처치 수와 버틴 시간이 임무에 반영됩니다.")}</li>
      </ul>
    </InfoPage>
  );
}
