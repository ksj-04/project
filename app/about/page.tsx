import type { Metadata } from "next";
import InfoPage from "../_components/InfoPage";
import { OWNER_NAME, SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `소개 | ${SITE_NAME}` };

export default function AboutPage() {
  return (
    <InfoPage title="소개">
      <p>{SITE_NAME}는 {OWNER_NAME}이 학교 프로젝트로 만든 {SITE_DESCRIPTION}입니다.</p>
      <p>몬스터를 쓰러뜨리며 레벨을 올리고, 레벨업마다 특성을 골라 나만의 빌드를 완성합니다. 스테이지를 클리어하면 다음 맵이 열리고, 뽑기로 새 캐릭터를 모읍니다.</p>

      <h2>게임 모드</h2>
      <ul>
        <li>게임 시작 — 초원 평원부터 용암 지옥까지 8개 스테이지. 5분을 버티면 스테이지 보스가 등장하고, 처치하면 열리는 포탈로 다음 챕터로 넘어갑니다.</li>
        <li>오래 생존하기 — 랜덤 맵에서 웨이브가 끝없이 이어지는 모드. 2분 30초마다 보스가, 10웨이브마다 2페이즈 최종보스가 나옵니다. 생존 시간으로 랭킹과 티어가 매겨집니다.</li>
      </ul>

      <h2>주요 기능</h2>
      <ul>
        <li>캐릭터 10종 — 일반·에픽·레전드·신화 등급, 캐릭터마다 다른 무기와 전용 특성</li>
        <li>특성과 각성 — 레어·에픽·전설 특성을 Lv8까지 올리면 이름과 연출이 바뀌는 각성 특성으로 진화</li>
        <li>레벨업 성장 — 레벨이 오를 때마다 체력·공격력·이동 속도가 오르고 받는 피해도 함께 커짐</li>
        <li>중간보스와 보물상자 — 40초마다 나오는 중간보스가 열쇠를 떨어뜨리고, 열쇠로 은색·골드 상자를 엽니다</li>
        <li>룬 — 공격력·체력·이동 속도 등 6종의 공용 룬과 캐릭터 전용 룬으로 영구 성장</li>
        <li>일시정지 빌드 창 — ESC를 누르면 보유한 버프와 스택, 현재 능력치를 한눈에 확인(아이콘에 마우스를 올리면 상세 설명)</li>
        <li>인게임 가이드 — 메인 화면의 가이드 버튼에서 조작과 규칙을 장별로 정리</li>
      </ul>

      <h2>최근 업데이트</h2>
      <ul>
        <li>특성 Lv8 각성 추가 — 숙련 단계(Lv6~7)와 각성 단계(Lv8), 각성 시 캐릭터별 색으로 이펙트 변경</li>
        <li>레벨업 시 능력치 성장 추가</li>
        <li>일시정지 화면에 보유 버프·능력치 패널과 버프 툴팁 추가</li>
        <li>메인 화면에 가이드 추가</li>
        <li>게임 진행·맵 로딩·중간보스 전투 중 끊김 개선</li>
      </ul>

      <h2>사용 기술</h2>
      <p>Next.js, React, Tailwind CSS, Three.js로 만들었으며 브라우저에서 바로 실행됩니다. 3D 모델은 Tripo로 제작하고 애니메이션은 Mixamo를 사용했습니다.</p>
    </InfoPage>
  );
}
