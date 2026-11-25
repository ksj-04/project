import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `자료 출처 | ${SITE_NAME}`,
  description: "팬더스를 만들 때 사용한 3D 모델, 애니메이션, 텍스처, 글꼴, 라이브러리의 출처를 정리했습니다.",
};

const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

export default function SourcesPage() {
  return (
    <InfoPage title="자료 출처">
      <p>
        게임 코드, 게임 규칙, 사이트에 있는 글은 전부 직접 작성했어요. 맵 지형과 석상·유적·나무 같은 지형물도 대부분 코드로 직접 만들었습니다.
        그 밖에 외부 도구나 자료를 쓴 부분은 아래에 정리해 뒀어요.
      </p>

      <h2>3D 모델 · 애니메이션</h2>
      <ul>
        <li>캐릭터와 몬스터, 보스 3D 모델 — <A href="https://www.tripo3d.ai">Tripo</A>로 만든 뒤 게임에 맞게 크기와 동작 구간을 손봤어요.</li>
        <li>일부 캐릭터 애니메이션 — <A href="https://www.mixamo.com">Adobe Mixamo</A>의 달리기·공격 동작을 사용했어요.</li>
        <li>풀, 꽃, 바위 같은 작은 소품 — <A href="https://www.blender.org">Blender</A>에서 스크립트로 생성했어요.</li>
      </ul>

      <h2>텍스처</h2>
      <ul>
        <li>나무껍질, 잎, 바위 표면 텍스처 — <A href="https://polyhaven.com">Poly Haven</A>의 CC0(퍼블릭 도메인) 텍스처를 줄여서 썼어요.</li>
        <li>지면, 석재, 룬 문자 같은 나머지 무늬 — 게임이 시작될 때 코드로 그려서 만들어요.</li>
      </ul>

      <h2>소리</h2>
      <p>효과음과 배경음은 녹음 파일 없이 브라우저의 Web Audio로 실시간 합성해서 냅니다.</p>

      <h2>글꼴</h2>
      <ul>
        <li><A href="https://fonts.google.com/specimen/Nanum+Myeongjo">나눔명조</A> — 제목과 강조 글씨 (Google Fonts, SIL Open Font License)</li>
        <li><A href="https://vercel.com/font">Geist</A> — 본문 기본 글꼴</li>
      </ul>

      <h2>라이브러리</h2>
      <ul>
        <li><A href="https://nextjs.org">Next.js</A> · <A href="https://react.dev">React</A> — 사이트와 화면 구성</li>
        <li><A href="https://threejs.org">Three.js</A> — 3D 렌더링, 그림자, 블룸 같은 후처리</li>
        <li><A href="https://tailwindcss.com">Tailwind CSS</A> — 화면 디자인</li>
      </ul>

      <p>혹시 출처 표기가 빠졌거나 잘못된 게 있으면 문의 페이지로 알려 주세요. 바로 고치겠습니다.</p>
    </InfoPage>
  );
}
