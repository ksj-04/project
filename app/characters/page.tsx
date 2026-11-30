import type { Metadata } from "next";
import Link from "next/link";
import InfoPage from "../_components/InfoPage";
import { SITE_NAME } from "@/lib/site";
import { CHARACTERS, GRADE_META, GACHA_RATES, PITY_LEG, PITY_MYTH, type Grade } from "@/lib/game/content3d";
import { TRAITS } from "@/lib/game/traits";
import { HERO_RUNE_BY_CHAR } from "@/lib/game/progress3d";
import { getT } from "@/lib/i18n/server";
import type { Lang } from "@/lib/i18n/core";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    title: t("캐릭터 10종 | {name}", { name: t(SITE_NAME) }),
    description: t("팬더스에 나오는 캐릭터 10명의 능력치, 고유 능력, 전용 특성과 플레이 팁을 정리했습니다."),
  };
}

const WEAPON: Record<string, string> = { melee: "근접 대검·주먹", bolt: "소총(단발)", spread: "부채꼴 사격", orbit: "회전 구체", flame: "화염 방사", laser: "레이저" };

// 직접 플레이하면서 느낀 점 — 캐릭터마다 손으로 쓴 설명
const NOTES: Record<string, { play: string; tip: string }> = {
  knight: {
    play: "처음 가입하면 바로 주는 캐릭터예요. 체력이 10명 중에 제일 높아서 몇 대 맞아도 쉽게 안 죽습니다. 대신 대검이라 적한테 붙어야 공격이 들어가요. 게임을 만들면서 테스트를 거의 이 캐릭터로 했는데, 초반엔 답답해도 회전 베기가 붙는 순간부터 확 편해집니다.",
    tip: "레벨업 때 회전 베기랑 철벽을 먼저 챙기면 초반 5분이 훨씬 수월해요. 골드 상자에서 「성검 엑스칼리버」가 나오면 그 판은 거의 끝났다고 보시면 됩니다.",
  },
  skiskel: {
    play: "원래 이 자리는 해골 캐릭터였는데, 모델을 넣고 보니 영 어색해서 소총 든 군인으로 갈아엎었습니다. 멀리서 쏘는 캐릭터라 초반이 제일 편하고, 3.5초마다 알아서 수류탄을 던져줘서 몰려오는 적 정리가 쉬워요.",
    tip: "집속 수류탄과 네이팜을 같이 올리면 수류탄 한 번에 화면이 정리됩니다. 전설 중엔 「건쉽 화력 지원」이 보는 맛이 제일 좋아요.",
  },
  archer: {
    play: "체력이 90으로 낮은 편이라 처음 몇 분은 조심해야 해요. 대신 공격 속도가 빠르고 화살이 적 사이를 튕겨 다니는 도탄이 붙으면 화면 전체가 화살로 덮입니다. 피하면서 쏘는 재미가 있는 캐릭터예요.",
    tip: "「매의 눈」으로 치명타 확률을 올리고 분열·폭발 화살을 섞으면 딜이 크게 뜁니다. 체력이 낮으니 생명의 룬을 같이 올려 두는 걸 추천해요.",
  },
  frost: {
    play: "적을 얼려서 묶어두는 캐릭터입니다. 회전하는 얼음 구체가 몸 주위를 돌아서 가까이 붙은 적을 자동으로 쳐 줘요. 딜이 폭발적이진 않은데 안정감이 좋아서 보스전에서 특히 편합니다.",
    tip: "전설 「빙하기」는 보스까지 얼려버려요. 보스 패턴이 버거운 스테이지에서 한 번 노려볼 만합니다.",
  },
  pyro: {
    play: "광역 피해로 따지면 상위권이에요. 하늘에서 메테오가 떨어지는 「작열 강림」이 기본 능력이라 적이 뭉쳐 있을수록 강합니다. 다만 화염 방사가 사거리가 짧아서 적이 어느 정도 가까이 와야 맞아요.",
    tip: "「점화」를 먼저 찍어 두면 모든 공격에 화상이 붙어서 지속 피해가 꽤 쌓입니다. 「불사조」는 일직선을 다 뚫고 가니 길게 늘어선 적한테 써 보세요.",
  },
  mechanic: {
    play: "자동으로 싸워 주는 포탑 두 대를 데리고 다닙니다. 손이 덜 가는 캐릭터라 처음 하는 분들께 추천하기 좋아요. 포탑이 계속 쏘고 있으니 저는 주로 피하는 데만 집중합니다.",
    tip: "오버클럭으로 포탑 연사를 올리고, 전설 「드론 군단」이 나오면 드론 8기가 추가로 붙어서 사실상 혼자 다니는 군대가 됩니다.",
  },
  chrono: {
    play: "경험치를 두 배로 받는 캐릭터예요. 레벨업이 빨라서 특성이 남들보다 훨씬 빨리 모입니다. 거기에 주기적으로 주변 적의 시간을 멈추는 능력이 있어서 위급할 때 숨 돌릴 틈이 생겨요.",
    tip: "「되감기」는 치명상을 입었을 때 체력을 되돌려 줘서 한 번은 살아남게 해 줍니다. 오래 생존하기 기록 노릴 때 꼭 챙기세요.",
  },
  onepunch: {
    play: "성장 방식이 다른 캐릭터들과 완전히 달라요. 공격력과 점프 특성을 각각 10까지 올리면 ‘진화’하고, 그 뒤로는 30마리를 잡을 때마다 하늘에서 운석이 떨어지는 궁극기를 쓸 수 있습니다. 보스가 아닌 적은 주먹에 맞으면 하늘로 날아가 버려요.",
    tip: "진화 전까지는 약한 편이라 공격력·점프 특성이 나오면 무조건 집어 주세요. 전설 「절대 일격」은 보스 최대 체력을 한 번에 크게 깎습니다.",
  },
  bloodmage: {
    play: "때릴 때마다 체력을 흡수해서 오래 버티는 맛이 있는 캐릭터입니다. 적을 많이 잡을수록 조금씩 강해지는 누적 성장도 있어서 판 후반으로 갈수록 세져요.",
    tip: "전설 「불사의 진조」는 죽음에 이르면 한 번 완전히 부활시켜 줍니다. 박쥐 떼는 알아서 적을 쫓아가니 이동하면서 싸우기 편해요.",
  },
  rift: {
    play: "제일 마지막에 만든 캐릭터고, 연출에 제일 공을 많이 들였어요. 공격한 자리에 시공간 균열이 남는데, 8개가 쌓이면 한꺼번에 터지면서 연쇄 폭발이 일어납니다. 30마리를 잡으면 화면이 흑백으로 갈라지는 「차원 붕괴」로 전장을 통째로 쓸어버려요.",
    tip: "「균열 가속」으로 필요한 균열 수를 줄이면 폭발이 훨씬 자주 터집니다. 뽑기 확률이 0.5%라 쉽게 안 나오는데, 천장이 있어서 언젠가는 반드시 얻을 수 있어요.",
  },
};

const GRADE_ORDER: Grade[] = ["common", "epic", "legendary", "mythic"];
const pct = (r: number) => `${+(r * 100).toFixed(2)}%`;

// 「이름」 인용부호·목록 구분자 — 언어별 표기
const quote = (lang: Lang, s: string) => (lang === "en" ? `“${s}”` : lang === "ar" ? `«${s}»` : `「${s}」`);
const listSep = (lang: Lang) => (lang === "zh" || lang === "ja" ? "、" : lang === "ar" ? "، " : ", ");

export default async function CharactersPage() {
  const { t, tj, lang } = await getT();
  const gradeList = GRADE_ORDER.map((g) => t("{grade} {n}장({rate})", { grade: t(GRADE_META[g].label), n: GRADE_META[g].copiesToUnlock, rate: pct(GACHA_RATES[g]) })).join(listSep(lang));
  return (
    <InfoPage title={t("캐릭터 10종")}>
      <p>
        {t("팬더스에는 지금 캐릭터가 10명 있습니다. 등급은 일반·에픽·레전드·신화 네 단계인데, 등급이 높다고 무조건 센 건 아니고 플레이 스타일이 꽤 달라요. 아래는 제가 직접 플레이해 보면서 느낀 특징이랑 같이 정리한 내용입니다.")}
      </p>
      <p>
        {tj("처음엔 수습 기사만 쓸 수 있고, 나머지는 뽑기로 같은 캐릭터를 여러 장 모아서 해금합니다. 등급별로 필요한 장수와 확률은 {list}이에요. 레전드 이상은 {leg}번, 신화는 {myth}번 뽑으면 확정으로 나오는 천장이 있습니다. 자세한 건 {link}에 있어요.", {
          list: gradeList, leg: PITY_LEG, myth: PITY_MYTH,
          link: <Link href="/guide">{t("사용법")}</Link>,
        })}
      </p>

      {GRADE_ORDER.map((g) => (
        <section key={g}>
          <h2>{t("{grade} 등급", { grade: t(GRADE_META[g].label) })}</h2>
          {CHARACTERS.filter((c) => c.grade === g).map((c) => {
            const n = NOTES[c.id], legends = TRAITS.filter((tr) => tr.char === c.ability && tr.rarity === "legendary").slice(0, 3), rune = HERO_RUNE_BY_CHAR[c.id];
            return (
              <article key={c.id} className="mt-5 space-y-2">
                <h3>{t(c.name)}</h3>
                <p><small>{t("체력 {hp} · 이동 속도 {spd} · 공격력 ×{dmg} · 공격 속도 ×{rate} · 시작 무기 {weapon} · 고유 능력 「{ability}」", {
                  hp: c.stats.maxHp, spd: c.stats.moveSpeed, dmg: c.stats.damageMult, rate: c.stats.fireRateMult,
                  weapon: t(WEAPON[c.startWeapon] ?? c.startWeapon), ability: t(c.abilityName),
                })}</small></p>
                {n && <p>{t(n.play)}</p>}
                {n && <p>{t(n.tip)}</p>}
                {legends.length > 0 && (
                  <p><small>
                    {t("전설 특성 예시: {list}", { list: legends.map((tr) => quote(lang, t(tr.title))).join(lang === "ko" ? " " : listSep(lang)) })}
                    {rune ? <> · {t("전용 룬 「{name}」", { name: t(rune.name) })}</> : null}
                  </small></p>
                )}
              </article>
            );
          })}
        </section>
      ))}

      <h2>{t("강화")}</h2>
      <p>
        {tj("캐릭터를 해금한 뒤에도 같은 캐릭터가 또 나오면 그 사본과 골드로 레벨을 올릴 수 있어요. 최대 Lv10까지 오르고, 레벨마다 공격력 8%, 체력 6%씩 올라갑니다. 캐릭터마다 따로 올리는 전용 룬도 있는데, 그건 {link} 페이지에 정리해 뒀어요.", {
          link: <Link href="/runes">{t("룬 성장")}</Link>,
        })}
      </p>
    </InfoPage>
  );
}
