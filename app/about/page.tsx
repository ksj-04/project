import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { OWNER_NAME, SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `소개 | ${SITE_NAME}` };

export default function AboutPage() {
  return (
    <InfoPage title="소개">
      <p>{SITE_NAME}는 학생 {OWNER_NAME}이 학교 프로젝트로 만든 {SITE_DESCRIPTION}입니다.</p>
      <p>몰려오는 몬스터를 처치하며 레벨을 올리고, 스테이지를 클리어해 새로운 맵과 캐릭터를 해금하는 것이 목표입니다.</p>
      <h2>주요 기능</h2>
      <ul>
        <li>여러 캐릭터 — 캐릭터마다 다른 스탯과 고유 능력</li>
        <li>지형과 난이도가 다른 스테이지</li>
        <li>뽑기로 캐릭터 획득 및 강화</li>
      </ul>
      <h2>사용 기술</h2>
      <p>Next.js, React, Tailwind CSS, Three.js로 만들었으며 브라우저에서 바로 실행됩니다.</p>
    </InfoPage>
  );
}
