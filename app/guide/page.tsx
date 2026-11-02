import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `사용법 | ${SITE_NAME}` };

export default function GuidePage() {
  return (
    <InfoPage title="사용법">
      <h2>시작하기</h2>
      <ul>
        <li>회원가입 후 로그인하면 메인 메뉴가 열립니다.</li>
        <li>캐릭터 선택에서 플레이할 캐릭터를, 스테이지 선택에서 맵을 고른 뒤 게임 시작을 누릅니다.</li>
      </ul>
      <h2>조작법</h2>
      <ul>
        <li>WASD — 이동</li>
        <li>Space — 점프</li>
        <li>마우스 — 시점 회전</li>
        <li>ESC — 일시정지 메뉴</li>
      </ul>
      <h2>성장</h2>
      <ul>
        <li>스테이지를 클리어하면 다음 스테이지가 열리고 뽑기권을 얻습니다.</li>
        <li>뽑기에서 캐릭터를 얻고, 같은 캐릭터를 모아 강화할 수 있습니다.</li>
      </ul>
    </InfoPage>
  );
}
