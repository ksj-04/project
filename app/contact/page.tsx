import type { Metadata } from "next";
import Link from "next/link";
import InfoPage from "../_components/InfoPage";
import { OWNER_EMAIL, OWNER_NAME, SITE_NAME } from "@/lib/site";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    title: t("문의 | {name}", { name: t(SITE_NAME) }),
    description: t("팬더스 버그 제보, 건의, 계정 관련 문의 방법을 안내합니다."),
  };
}

export default async function ContactPage() {
  const { t, tj } = await getT();
  return (
    <InfoPage title={t("문의")}>
      <p>
        {t("게임하다가 불편한 점이 있거나, 버그를 발견했거나, 이런 기능이 있으면 좋겠다 싶은 게 있으면 아래 메일로 보내 주세요. 혼자 운영하고 있어서 답장이 하루 이틀 늦을 수 있는데, 보내 주신 메일은 전부 읽고 있어요.")}
      </p>
      <ul>
        <li>{t("운영자 — {name}", { name: OWNER_NAME })}</li>
        <li>{tj("이메일 — {email}", { email: <a href={`mailto:${OWNER_EMAIL}`}>{OWNER_EMAIL}</a> })}</li>
      </ul>

      <h2>{t("버그를 제보할 때")}</h2>
      <p>{t("아래 내용을 같이 적어 주시면 원인을 훨씬 빨리 찾을 수 있어요. 다 몰라도 괜찮으니 아는 만큼만 적어 주세요.")}</p>
      <ul>
        <li>{t("어떤 모드였는지(게임 시작 / 오래 생존하기)와 스테이지, 사용한 캐릭터")}</li>
        <li>{t("무슨 일이 있었는지, 그 직전에 무엇을 했는지(예: 골드 상자를 연 직후, 보스가 나오자마자)")}</li>
        <li>{t("사용한 기기와 브라우저(예: 윈도우 노트북 크롬, 아이폰 사파리)")}</li>
        <li>{t("가능하면 스크린샷이나 짧은 화면 녹화")}</li>
      </ul>
      <p>
        {t("게임이 갑자기 느려지는 경우엔 게임 중에 F3을 누르면 위쪽에 FPS가 표시되는데, 그 숫자를 같이 알려 주시면 큰 도움이 됩니다.")}
      </p>

      <h2>{t("계정 관련")}</h2>
      <p>
        {tj("비밀번호를 잊었다면 가입 직후에 받은 복구 코드로 로그인 화면에서 새 비밀번호를 설정할 수 있어요. 로그인해 있을 때는 메인 화면의 「복구 코드」 버튼으로 코드를 새로 받을 수도 있습니다. 복구 코드도 잃어버렸거나 계정을 삭제하고 싶으면 메일로 아이디를 알려 주세요. 계정 삭제를 요청하시면 진행 기록과 랭킹 기록까지 전부 지웁니다. 개인정보를 어떻게 다루는지는 {link}에 있어요.", { link: <Link href="/privacy">{t("개인정보처리방침")}</Link> })}
      </p>

      <h2>{t("자주 받는 질문")}</h2>
      <h3>{t("설치해야 하나요?")}</h3>
      <p>{t("아니요. 브라우저에서 바로 실행돼요. 크롬이나 엣지 최신 버전을 추천합니다.")}</p>
      <h3>{t("휴대폰에서도 되나요?")}</h3>
      <p>{t("화면에 조이스틱이 나와서 할 수는 있지만, 3D라서 컴퓨터에서 하는 게 훨씬 쾌적해요.")}</p>
      <h3>{t("다른 기기에서 이어서 할 수 있나요?")}</h3>
      <p>{t("네. 같은 아이디로 로그인하면 캐릭터, 룬, 재화가 그대로 이어집니다.")}</p>
      <h3>{t("게임이 끊겨요.")}</h3>
      <p>
        {t("다른 탭이나 프로그램을 좀 닫고 해 보세요. 게임이 알아서 화질을 조금 낮춰서 속도를 맞추긴 하는데, 노트북이라면 전원을 연결하고 하는 것만으로도 꽤 좋아집니다.")}
      </p>
    </InfoPage>
  );
}
