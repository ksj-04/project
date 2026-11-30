"use client";

import Link from "next/link";
import { SITE_NAME, OWNER_EMAIL } from "@/lib/site";
import { useT } from "@/lib/i18n/react";
import FamilySite from "./FamilySite";

const FOOTER_LINKS = [
  { title: "사이트", links: [{ href: "/about", label: "소개" }, { href: "/guide", label: "사용법" }, { href: "/sources", label: "자료 출처" }] },
  { title: "안내", links: [{ href: "/contact", label: "문의" }, { href: "/privacy", label: "개인정보처리방침" }] },
];

// 게임 구성(푸터 한 칸) — 항목마다 상세 안내 페이지로 연결. 숫자는 content3d / progress3d 실제 데이터 기준
const GAME_FACTS = [
  { href: "/characters", label: "캐릭터 10종" }, { href: "/stages", label: "스테이지 8개" }, { href: "/survival", label: "오래 생존하기 · 랭킹" },
  { href: "/traits", label: "특성 Lv8 각성" }, { href: "/runes", label: "룬 성장" },
];

// 제작에 사용한 도구(푸터 브랜드 칸 한 줄) — 고유명사라 번역하지 않음
const MADE_WITH = ["Next.js", "React", "Three.js", "Tailwind CSS", "Tripo", "Mixamo", "Blender", "Unity Hub"];

// plain: 박스·테두리 없이 배경 위에 바로 얹는 형태(로그인 화면)
// intro: 푸터 첫 단에 게임 소개 + 안내 페이지 바로가기(로그인 화면 전용 — 가입 전 방문자·검색엔진이 읽는 내용)
// 서버에서도 렌더링되므로(로그인 확인 전 화면·안내 페이지) 전역 t() 대신 useT() 로 번역
export default function SiteFooter({ className = "", variant = "full", plain = false, intro = false }: { className?: string; variant?: "full" | "bar"; plain?: boolean; intro?: boolean }) {
  const { t, tj } = useT();

  // 메뉴 화면용 컴팩트 한 줄 바 — 오른쪽 FAMILY SITE(위로 펼침)
  if (variant === "bar") {
    return (
      <footer className={`pointer-events-auto w-full max-w-5xl ${className}`}>
        <div className="mx-auto h-px w-full bg-gradient-to-r from-transparent via-amber-500/40 to-transparent" />
        <div className="mt-1.5 flex items-center justify-end gap-3 px-1 text-[11px] font-bold text-slate-300/80 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">
          <FamilySite />
        </div>
      </footer>
    );
  }

  const sub = plain ? "text-slate-300" : "text-slate-400";
  return (
    <footer className={`relative z-10 w-full max-w-5xl ${className}`}>
      {/* 상단 엠버 악센트 라인 */}
      {!plain && <div className="h-px w-full bg-gradient-to-r from-transparent via-amber-500/50 to-transparent" />}

      <div className={plain
        ? "px-2 py-4 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]"
        : "rounded-b-3xl border-x border-b border-amber-900/30 bg-gradient-to-b from-[#120d08]/80 to-[#0a0806]/90 px-6 py-6 backdrop-blur-sm"}>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          {/* 브랜드 */}
          <div className="text-center sm:text-left">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ui/logo-pandus.webp" alt={`${t(SITE_NAME)} ROGUELIKE SURVIVAL`} draggable={false} className="mx-auto -ml-2 h-20 w-auto select-none sm:mx-0" />
            {intro ? (
              // 로그인 화면: 가입 전 방문자·검색엔진이 읽는 게임 소개(로고 아래 설명 자리)
              <div className={`mt-1.5 max-w-md space-y-1.5 text-xs font-medium leading-relaxed ${sub}`}>
                <h1 className="text-[13px] font-black text-slate-100">{t("{name} — 브라우저에서 바로 하는 3D 로그라이크 생존 액션", { name: t(SITE_NAME) })}</h1>
                <p>
                  {t("사방에서 몰려오는 몬스터를 쓰러뜨리면서 최대한 오래 버티는 게임이에요. 이동과 점프만 하면 공격은 알아서 나가고, 레벨이 오를 때마다 카드 세 장 중 하나를 골라 나만의 기술 조합을 만들어 갑니다. 5분을 버티면 스테이지 보스가 나오고, 쓰러뜨리면 다음 스테이지로 넘어가요.")}
                </p>
                <p>
                  {t("설치 없이 브라우저에서 바로 실행되고, 가입하면 캐릭터와 룬, 기록이 계정에 저장돼서 다른 기기에서도 이어서 할 수 있어요. 처음이라면 오른쪽 안내를 한 번 훑어보고 시작하면 훨씬 수월합니다.")}
                </p>
              </div>
            ) : (
              <p className={`mt-1.5 max-w-xs text-xs font-medium leading-relaxed ${sub}`}>
                {t("몰려오는 몬스터를 쓰러뜨리며 버티는 3D 로그라이크 생존 액션. 브라우저에서 설치 없이 바로 플레이할 수 있습니다.")}
              </p>
            )}
            <p className={`mt-1.5 text-[11px] font-semibold ${sub}`}>
              {tj("문의 : {email}", { email: <a href={`mailto:${OWNER_EMAIL}`} className="transition-colors hover:text-amber-300">{OWNER_EMAIL}</a> })}
            </p>
            <p className={`mt-1 text-[11px] font-semibold ${sub}`}>
              {t("제작 도구 : {tools}", { tools: MADE_WITH.join(" · ") })}
            </p>
          </div>

          {/* 링크 + 게임 구성 */}
          <nav className={`flex flex-wrap justify-center gap-x-12 gap-y-5 text-xs font-bold ${sub} sm:justify-end`}>
            {(!plain || intro) && ( // 게임 안내 칸 — 로그인 화면은 intro일 때 표시
              <div className="flex flex-col gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700/80">{t("게임")}</span>
                {GAME_FACTS.map((f) => <Link key={f.href} href={f.href} className="transition-colors hover:text-amber-300">{t(f.label)}</Link>)}
              </div>
            )}
            {FOOTER_LINKS.map((col) => (
              <div key={col.title} className="flex flex-col gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700/80">{t(col.title)}</span>
                {col.links.map((l) => (
                  <Link key={l.href} href={l.href} className="transition-colors hover:text-amber-300">{t(l.label)}</Link>
                ))}
              </div>
            ))}
          </nav>
        </div>

        {/* 하단 바 — 오른쪽 FAMILY SITE(위로 펼침) */}
        <div className={`mt-6 flex items-center justify-end gap-3 border-t ${plain ? "border-white/10 text-slate-400" : "border-amber-900/25 text-slate-500"} pt-4 text-[11px] font-semibold`}>
          <FamilySite />
        </div>
      </div>
    </footer>
  );
}
