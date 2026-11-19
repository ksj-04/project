import Link from "next/link";
import { SITE_NAME, OWNER_NAME, OWNER_EMAIL } from "@/lib/site";

const FOOTER_LINKS = [
  { title: "사이트", links: [{ href: "/about", label: "소개" }, { href: "/guide", label: "사용법" }, { href: "/sources", label: "자료 출처" }] },
  { title: "안내", links: [{ href: "/contact", label: "문의" }, { href: "/privacy", label: "개인정보처리방침" }] },
];

// 게임 구성 요약(푸터 한 칸) — 숫자는 content3d / progress3d 실제 데이터 기준
const GAME_FACTS = ["캐릭터 10종", "스테이지 8개", "오래 생존하기 · 랭킹", "특성 Lv8 각성", "룬 성장"];

const GOLD = {
  backgroundImage: "linear-gradient(180deg,#ffe9a0 0%,#ffb43a 50%,#e8731c 100%)",
  WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent",
} as const;

// plain: 박스·테두리 없이 배경 위에 바로 얹는 형태(로그인 화면)
export default function SiteFooter({ className = "", variant = "full", plain = false }: { className?: string; variant?: "full" | "bar"; plain?: boolean }) {
  const year = new Date().getFullYear();

  // 메뉴 화면용 컴팩트 한 줄 바
  if (variant === "bar") {
    return (
      <footer className={`w-full text-center ${className}`}>
        <div className="mx-auto h-px w-40 max-w-[60%] bg-gradient-to-r from-transparent via-amber-500/50 to-transparent" />
        <div className="mx-auto mt-1.5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-[11px] font-bold text-slate-300/80 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">
          <span className="font-black" style={GOLD}>© {year} {SITE_NAME}</span>
          <span className="text-slate-500">·</span>
          <span>로그라이크 생존 액션</span>
          <span className="text-slate-500">·</span>
          <span className="text-amber-200/70">프로젝트</span>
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
        : "overflow-hidden rounded-b-3xl border-x border-b border-amber-900/30 bg-gradient-to-b from-[#120d08]/80 to-[#0a0806]/90 px-6 py-6 backdrop-blur-sm"}>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          {/* 브랜드 */}
          <div className="text-center sm:text-left">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ui/logo-pandus.webp" alt={`${SITE_NAME} ROGUELIKE SURVIVAL`} draggable={false} className="mx-auto -ml-2 h-20 w-auto select-none sm:mx-0" />
            <p className={`mt-1.5 max-w-xs text-xs font-medium leading-relaxed ${sub}`}>
              몰려오는 몬스터를 쓰러뜨리며 버티는 3D 로그라이크 생존 액션. 브라우저에서 설치 없이 바로 플레이할 수 있습니다.
            </p>
          </div>

          {/* 링크 + 게임 구성 */}
          <nav className={`flex flex-wrap justify-center gap-x-12 gap-y-5 text-xs font-bold ${sub} sm:justify-end`}>
            {!plain && ( // 로그인 화면(plain)에서는 숨김
              <div className="flex flex-col gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700/80">게임</span>
                {GAME_FACTS.map((f) => <span key={f}>{f}</span>)}
              </div>
            )}
            {FOOTER_LINKS.map((col) => (
              <div key={col.title} className="flex flex-col gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700/80">{col.title}</span>
                {col.links.map((l) => (
                  <Link key={l.href} href={l.href} className="transition-colors hover:text-amber-300">{l.label}</Link>
                ))}
              </div>
            ))}
          </nav>
        </div>

        {/* 하단 저작권 바 */}
        <div className={`mt-6 flex flex-col items-center justify-between gap-1.5 border-t ${plain ? "border-white/10 text-slate-400" : "border-amber-900/25 text-slate-500"} pt-4 text-[11px] font-semibold sm:flex-row`}>
          <span>© {year} {OWNER_NAME} · {SITE_NAME}</span>
          <span>문의 : <a href={`mailto:${OWNER_EMAIL}`} className="transition-colors hover:text-amber-300">{OWNER_EMAIL}</a></span>
        </div>
      </div>
    </footer>
  );
}
