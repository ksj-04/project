import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { OWNER_EMAIL, SITE_NAME } from "@/lib/site";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("개인정보처리방침 | {name}", { name: t(SITE_NAME) }) };
}

export default async function PrivacyPage() {
  const { t, tj } = await getT();
  return (
    <InfoPage title={t("개인정보처리방침")}>
      <h2>{t("수집하는 정보")}</h2>
      <ul>
        <li>{t("회원가입 시 입력한 아이디·유저이름·비밀번호, 게임 진행 기록(재화·캐릭터·룬·클리어 기록)과 랭킹 기록을 운영 서버의 데이터베이스에 저장합니다.")}</li>
        <li>{t("비밀번호는 원문을 저장하지 않고 복원할 수 없는 해시(scrypt)로만 보관합니다.")}</li>
        <li>{t("계정 찾기용 복구 코드도 원문 없이 해시로만 보관하며, 코드는 발급 시점에 이용자에게만 한 번 표시됩니다.")}</li>
        <li>{t("로그인 상태 유지를 위해 세션 쿠키(최대 30일)를 사용합니다.")}</li>
      </ul>
      <h2>{t("이용 목적과 보관")}</h2>
      <ul>
        <li>{t("수집한 정보는 로그인, 다른 기기에서의 게임 이어하기, 랭킹 표시에만 사용합니다.")}</li>
        <li>{t("랭킹에는 유저이름과 기록이 다른 이용자에게 공개됩니다.")}</li>
        <li>{t("계정 삭제를 원하면 아래 이메일로 요청해 주세요. 요청 시 계정과 모든 기록을 삭제합니다.")}</li>
      </ul>
      <h2>{t("광고와 쿠키")}</h2>
      <ul>
        <li>{t("Google과 같은 서드 파티 공급업체가 쿠키를 사용해 광고를 게재합니다.")}</li>
        <li>{t("쿠키는 이전 방문 기록을 토대로 광고를 보여주는 데 쓰입니다.")}</li>
        <li>{tj("{link}에서 맞춤 광고를 거부할 수 있습니다.", { link: <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">{t("Google 광고 설정")}</a> })}</li>
      </ul>
      <h2>{t("문의")}</h2>
      <p>{tj("개인정보 관련 문의는 {email}로 보내 주세요.", { email: <a href={`mailto:${OWNER_EMAIL}`}>{OWNER_EMAIL}</a> })}</p>
    </InfoPage>
  );
}
