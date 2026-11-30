import type { Metadata } from "next";
import Link from "next/link";
import InfoPage from "../_components/InfoPage";
import { SITE_NAME } from "@/lib/site";
import { CHARACTERS } from "@/lib/game/content3d";
import { RUNES, RUNE_MAX, RUNE_RATE, RUNE_SKILL_LV, HERO_RUNES, HERO_RUNE_MAX, HERO_RUNE_RATE, HERO_STAT, runeCost } from "@/lib/game/progress3d";

export const metadata: Metadata = {
  title: `룬 성장 | ${SITE_NAME}`,
  description: "팬더스의 공용 룬 6종과 룬 스킬, 캐릭터 전용 룬 10종, 강화 확률과 장인의 기운, 룬 조각 모으는 방법을 정리했습니다.",
};

export default function RunesPage() {
  const name = (id: string) => CHARACTERS.find((c) => c.id === id)?.name ?? id;
  const c1 = runeCost(0), c9 = runeCost(RUNE_MAX - 1);
  return (
    <InfoPage title="룬 성장">
      <p>
        특성은 한 판이 끝나면 사라지지만, 룬은 계정에 계속 남는 영구 성장이에요. 판이 끝날 때마다 받는 룬 조각과 골드로 룬을 새기면 다음 판부터
        조금씩 강해진 상태로 시작합니다. 몇 판 연속으로 막히는 스테이지가 있으면 룬을 올리고 다시 가 보세요. 체감이 꽤 큽니다.
      </p>

      <h2>공용 룬 6종</h2>
      <p>모든 캐릭터에게 똑같이 적용되는 룬이에요. 각각 최대 Lv{RUNE_MAX}까지 올릴 수 있습니다.</p>
      <ul>
        {RUNES.map((r) => <li key={r.id}>{r.name} — {r.stat} 레벨당 {r.fmt(r.per)} (최대 {r.fmt(r.per * RUNE_MAX)}). {r.desc}</li>)}
      </ul>

      <h2>룬 스킬</h2>
      <p>
        공용 룬은 레벨마다 능력치가 쌓이는 것과 별개로, Lv{RUNE_SKILL_LV[0]}이 되면 그 룬만의 스킬이 깨어나요. 스킬은 체력이 낮을 때나
        적을 처치했을 때처럼 조건이 맞아야 발동하고, Lv{RUNE_SKILL_LV[1]}과 Lv{RUNE_SKILL_LV[2]}에서 한 단계씩 더 강해집니다.
        전투 중에는 체력 바 아래에 스킬 상태(준비·충전·중첩)가 표시돼요.
      </p>
      <ul>
        {RUNES.map((r) => (
          <li key={r.id}>
            {r.name} — 「{r.skill.name}」: {r.skill.text(r.skill.tiers[0])}. <small>단계별 {r.skill.tiers.map((v, i) => `Lv${RUNE_SKILL_LV[i]} ${r.skill.short(v)}`).join(" → ")}</small>
          </li>
        ))}
      </ul>

      <h2>캐릭터 전용 룬</h2>
      <p>캐릭터마다 하나씩, 그 캐릭터를 쓸 때만 효과가 나는 룬이 있어요. 최대 Lv{HERO_RUNE_MAX}이고 공용 룬보다 재료가 더 들지만 효과가 확실합니다.</p>
      <ul>
        {HERO_RUNES.map((h) => <li key={h.charId}>{name(h.charId)} — 「{h.name}」: {h.stats.map((s) => `${HERO_STAT[s.k].label} 레벨당 ${HERO_STAT[s.k].fmt(s.per)}`).join(", ")}. <small>{h.lore}</small></li>)}
      </ul>

      <h2>강화 확률과 장인의 기운</h2>
      <p>
        룬은 무조건 오르는 게 아니라 확률로 새겨져요. 공용 룬은 처음엔 {RUNE_RATE[0]}%지만 레벨이 오를수록 낮아져서, 마지막 단계는
        {" "}{RUNE_RATE[RUNE_MAX - 1]}%입니다. 전용 룬은 {HERO_RUNE_RATE.join("% → ")}% 순서로 떨어져요.
      </p>
      <p>
        실패해도 레벨이 내려가진 않아요. 대신 재료는 그대로 쓰이고, 실패할 때마다 ‘장인의 기운’이 쌓여서 다음 시도의 성공 확률이 올라갑니다.
        기운은 기본 확률의 30%(최소 3%p)씩 쌓이고, 성공하면 다시 0으로 돌아가요. 운이 아무리 없어도 계속 시도하면 결국은 성공하게 만들어 뒀습니다.
        저도 테스트하면서 Lv9에서 연속으로 실패해 보니까 이게 없으면 너무 억울하더라고요.
      </p>
      <p>
        비용은 레벨이 오를수록 늘어나요. 공용 룬 첫 강화는 룬 조각 {c1.shards}개와 골드 {c1.gold}, 마지막 강화는 룬 조각 {c9.shards}개와 골드 {c9.gold.toLocaleString()}가 듭니다.
      </p>

      <h2>룬 조각 모으는 방법</h2>
      <ul>
        <li>판이 끝날 때 — 버틴 시간과 처치 수에 따라 받아요. 금방 죽어도 최소 1개는 들어오고, 오래 생존하기는 버틴 시간과 웨이브만큼 더 줍니다.</li>
        <li><Link href="/survival">오래 생존하기</Link> 티어를 처음 달성했을 때 — 실버부터 마스터까지 한 번씩 보상이 있어요.</li>
        <li>출석부와 일일·주간 임무 보상 — 메인 화면 왼쪽 출석부·임무 버튼에서 받습니다.</li>
      </ul>

      <h2>무엇부터 올릴까</h2>
      <p>
        처음엔 힘의 룬과 생명의 룬을 같이 올리는 걸 추천해요. 딜이 부족해서 보스를 못 잡는 경우보다 초반에 체력이 모자라서 쓰러지는 경우가
        훨씬 많았거든요. 그다음은 수호의 룬(받는 피해 감소)이 생각보다 효과가 좋습니다. 주로 쓰는 캐릭터가 정해지면 그 캐릭터의 전용 룬을 올리세요.
      </p>
    </InfoPage>
  );
}
