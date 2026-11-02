import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { OWNER_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `개인정보처리방침 | ${SITE_NAME}` };

export default function PrivacyPage() {
  return (
    <InfoPage title="개인정보처리방침">
      <h2>수집하는 정보</h2>
      <p>회원가입 시 입력한 아이디·유저이름·비밀번호와 게임 진행 기록은 이용자의 브라우저(localStorage)에만 저장되며, 운영자 서버로 전송되지 않습니다.</p>
      <h2>광고와 쿠키</h2>
      <ul>
        <li>Google과 같은 서드 파티 공급업체가 쿠키를 사용해 광고를 게재합니다.</li>
        <li>쿠키는 이전 방문 기록을 토대로 광고를 보여주는 데 쓰입니다.</li>
        <li><a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">Google 광고 설정</a>에서 맞춤 광고를 거부할 수 있습니다.</li>
      </ul>
      <h2>문의</h2>
      <p>개인정보 관련 문의는 <a href={`mailto:${OWNER_EMAIL}`}>{OWNER_EMAIL}</a>로 보내 주세요.</p>
    </InfoPage>
  );
}
