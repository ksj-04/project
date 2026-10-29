import { SITE_NAME, SITE_DESCRIPTION } from "@/lib/site";

const GOLD = {
  backgroundImage: "linear-gradient(180deg,#ffe9a0 0%,#ffb43a 50%,#e8731c 100%)",
  WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent",
} as const;

export default function SiteFooter({ className = "", variant = "full" }: { className?: string; variant?: "full" | "bar" }) {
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
          <span className="text-amber-200/70">학교 프로젝트</span>
        </div>
      </footer>
    );
  }

  return (
    <footer className={`relative z-10 w-full max-w-5xl ${className}`}>
      {/* 상단 엠버 악센트 라인 */}
      <div className="h-px w-full bg-gradient-to-r from-transparent via-amber-500/50 to-transparent" />

      <div className="overflow-hidden rounded-b-3xl border-x border-b border-amber-900/30 bg-gradient-to-b from-[#120d08]/70 to-[#0a0806]/80 px-6 py-7 backdrop-blur-sm">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          {/* 브랜드 */}
          <div className="text-center sm:text-left">
            <div className="flex items-center justify-center gap-2 sm:justify-start">
              <span className="text-lg">⚔️</span>
              <span className="text-lg font-black" style={GOLD}>{SITE_NAME}</span>
            </div>
            <p className="mt-1.5 max-w-xs text-xs font-medium leading-relaxed text-slate-400">
              {SITE_DESCRIPTION}
            </p>
          </div>

          {/* 링크 */}
          <nav className="flex flex-col items-center gap-2 text-xs font-bold text-slate-400 sm:items-end">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-700/80">바로가기</span>
            <a href="/rss.xml" className="transition-colors hover:text-amber-300">RSS 피드</a>
            <a href="/sitemap.xml" className="transition-colors hover:text-amber-300">사이트맵</a>
          </nav>
        </div>

        {/* 하단 저작권 바 */}
        <div className="mt-6 flex flex-col items-center justify-between gap-1.5 border-t border-amber-900/25 pt-4 text-[11px] font-semibold text-slate-500 sm:flex-row">
          <span>© {year} <span className="font-black" style={GOLD}>{SITE_NAME}</span></span>
          <span>로그라이크 생존 액션 · 학교 프로젝트</span>
        </div>
      </div>
    </footer>
  );
}
