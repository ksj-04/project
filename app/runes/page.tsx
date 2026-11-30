import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import InfoPage from "../_components/InfoPage";
import { SITE_NAME } from "@/lib/site";
import { CHARACTERS } from "@/lib/game/content3d";
import { RUNES, RUNE_MAX, RUNE_RATE, RUNE_SKILL_LV, HERO_RUNES, HERO_RUNE_MAX, HERO_RUNE_RATE, HERO_STAT, runeCost } from "@/lib/game/progress3d";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    title: t("룬 성장 | {name}", { name: t(SITE_NAME) }),
    description: t("팬더스의 공용 룬 6종과 룬 스킬, 캐릭터 전용 룬 10종, 강화 확률과 장인의 기운, 룬 조각 모으는 방법을 정리했습니다."),
  };
}

export default async function RunesPage() {
  const { t, tj, lang, rtl } = await getT();
  const name = (id: string) => t(CHARACTERS.find((c) => c.id === id)?.name ?? id);
  const c1 = runeCost(0), c9 = runeCost(RUNE_MAX - 1);
  // 단계 화살표 — 아랍어(오른쪽→왼쪽)는 읽는 방향에 맞춰 ←
  const arrow = rtl ? " ← " : " → ";
  const listSep = lang === "zh" || lang === "ja" ? "、" : lang === "ar" ? "، " : ", ";
  return (
    <InfoPage title={t("룬 성장")}>
      <p>
        {t("특성은 한 판이 끝나면 사라지지만, 룬은 계정에 계속 남는 영구 성장이에요. 판이 끝날 때마다 받는 룬 조각과 골드로 룬을 새기면 다음 판부터 조금씩 강해진 상태로 시작합니다. 몇 판 연속으로 막히는 스테이지가 있으면 룬을 올리고 다시 가 보세요. 체감이 꽤 큽니다.")}
      </p>

      <h2>{t("공용 룬 6종")}</h2>
      <p>{t("모든 캐릭터에게 똑같이 적용되는 룬이에요. 각각 최대 Lv{max}까지 올릴 수 있습니다.", { max: RUNE_MAX })}</p>
      <ul>
        {RUNES.map((r) => <li key={r.id}>{t("{name} — {stat} 레벨당 {per} (최대 {max}). {desc}", { name: t(r.name), stat: t(r.stat), per: r.fmt(r.per), max: r.fmt(r.per * RUNE_MAX), desc: t(r.desc) })}</li>)}
      </ul>

      <h2>{t("룬 스킬")}</h2>
      <p>
        {t("공용 룬은 레벨마다 능력치가 쌓이는 것과 별개로, Lv{a}이 되면 그 룬만의 스킬이 깨어나요. 스킬은 체력이 낮을 때나 적을 처치했을 때처럼 조건이 맞아야 발동하고, Lv{b}과 Lv{c}에서 한 단계씩 더 강해집니다. 전투 중에는 체력 바 아래에 스킬 상태(준비·충전·중첩)가 표시돼요.", { a: RUNE_SKILL_LV[0], b: RUNE_SKILL_LV[1], c: RUNE_SKILL_LV[2] })}
      </p>
      <ul>
        {RUNES.map((r) => (
          <li key={r.id}>
            {t("{name} — 「{sub}」: {text}.", { name: t(r.name), sub: t(r.skill.name), text: t(r.skill.text(r.skill.tiers[0])) })}{" "}
            <small>{tj("단계별 {tiers}", {
              tiers: r.skill.tiers.map((v, i) => <Fragment key={i}>{i > 0 && arrow}<bdi>Lv{RUNE_SKILL_LV[i]} {t(r.skill.short(v))}</bdi></Fragment>),
            })}</small>
          </li>
        ))}
      </ul>

      <h2>{t("캐릭터 전용 룬")}</h2>
      <p>{t("캐릭터마다 하나씩, 그 캐릭터를 쓸 때만 효과가 나는 룬이 있어요. 최대 Lv{max}이고 공용 룬보다 재료가 더 들지만 효과가 확실합니다.", { max: HERO_RUNE_MAX })}</p>
      <ul>
        {HERO_RUNES.map((h) => (
          <li key={h.charId}>
            {t("{name} — 「{sub}」: {text}.", {
              name: name(h.charId), sub: t(h.name),
              text: h.stats.map((s) => t("{stat} 레벨당 {per}", { stat: t(HERO_STAT[s.k].label), per: HERO_STAT[s.k].fmt(s.per) })).join(listSep),
            })}{" "}
            <small>{t(h.lore)}</small>
          </li>
        ))}
      </ul>

      <h2>{t("강화 확률과 장인의 기운")}</h2>
      <p>
        {t("룬은 무조건 오르는 게 아니라 확률로 새겨져요. 공용 룬은 처음엔 {first}%지만 레벨이 오를수록 낮아져서, 마지막 단계는 {last}%입니다. 전용 룬은 {hero}% 순서로 떨어져요.", {
          first: RUNE_RATE[0], last: RUNE_RATE[RUNE_MAX - 1], hero: HERO_RUNE_RATE.join(`%${arrow}`),
        })}
      </p>
      <p>
        {t("실패해도 레벨이 내려가진 않아요. 대신 재료는 그대로 쓰이고, 실패할 때마다 ‘장인의 기운’이 쌓여서 다음 시도의 성공 확률이 올라갑니다. 기운은 기본 확률의 30%(최소 3%p)씩 쌓이고, 성공하면 다시 0으로 돌아가요. 운이 아무리 없어도 계속 시도하면 결국은 성공하게 만들어 뒀습니다. 저도 테스트하면서 Lv9에서 연속으로 실패해 보니까 이게 없으면 너무 억울하더라고요.")}
      </p>
      <p>
        {t("비용은 레벨이 오를수록 늘어나요. 공용 룬 첫 강화는 룬 조각 {s1}개와 골드 {g1}, 마지막 강화는 룬 조각 {s9}개와 골드 {g9}가 듭니다.", {
          s1: c1.shards, g1: c1.gold, s9: c9.shards, g9: c9.gold.toLocaleString(),
        })}
      </p>

      <h2>{t("룬 조각 모으는 방법")}</h2>
      <ul>
        <li>{t("판이 끝날 때 — 버틴 시간과 처치 수에 따라 받아요. 금방 죽어도 최소 1개는 들어오고, 오래 생존하기는 버틴 시간과 웨이브만큼 더 줍니다.")}</li>
        <li>{tj("{link} 티어를 처음 달성했을 때 — 실버부터 마스터까지 한 번씩 보상이 있어요.", { link: <Link href="/survival">{t("오래 생존하기")}</Link> })}</li>
        <li>{t("출석부와 일일·주간 임무 보상 — 메인 화면 왼쪽 출석부·임무 버튼에서 받습니다.")}</li>
      </ul>

      <h2>{t("무엇부터 올릴까")}</h2>
      <p>
        {t("처음엔 힘의 룬과 생명의 룬을 같이 올리는 걸 추천해요. 딜이 부족해서 보스를 못 잡는 경우보다 초반에 체력이 모자라서 쓰러지는 경우가 훨씬 많았거든요. 그다음은 수호의 룬(받는 피해 감소)이 생각보다 효과가 좋습니다. 주로 쓰는 캐릭터가 정해지면 그 캐릭터의 전용 룬을 올리세요.")}
      </p>
    </InfoPage>
  );
}
