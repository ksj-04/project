import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `자료 출처 | ${SITE_NAME}` };

export default function SourcesPage() {
  return (
    <InfoPage title="자료 출처">
      <p>게임 코드와 글은 직접 작성했습니다. 사용한 외부 도구와 자료는 아래와 같습니다.</p>
      <h2>3D 모델 · 애니메이션</h2>
      <ul>
        <li>캐릭터 · 몬스터 3D 모델 제작 — <a href="https://www.tripo3d.ai" target="_blank" rel="noopener noreferrer">Tripo</a></li>
        <li>캐릭터 애니메이션 — <a href="https://www.mixamo.com" target="_blank" rel="noopener noreferrer">Adobe Mixamo</a></li>
      </ul>
      <h2>라이브러리</h2>
      <ul>
        <li><a href="https://nextjs.org" target="_blank" rel="noopener noreferrer">Next.js</a> · <a href="https://react.dev" target="_blank" rel="noopener noreferrer">React</a></li>
        <li><a href="https://threejs.org" target="_blank" rel="noopener noreferrer">Three.js</a></li>
        <li><a href="https://tailwindcss.com" target="_blank" rel="noopener noreferrer">Tailwind CSS</a></li>
      </ul>
    </InfoPage>
  );
}
