import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { OWNER_EMAIL, OWNER_NAME, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `문의 | ${SITE_NAME}` };

export default function ContactPage() {
  return (
    <InfoPage title="문의">
      <p>게임 이용 중 불편한 점, 버그 제보, 제안은 아래 이메일로 보내 주세요.</p>
      <ul>
        <li>운영자 — {OWNER_NAME}</li>
        <li>이메일 — <a href={`mailto:${OWNER_EMAIL}`}>{OWNER_EMAIL}</a></li>
      </ul>
    </InfoPage>
  );
}
