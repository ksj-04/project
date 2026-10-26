import { SITE_NAME, SITE_DESCRIPTION } from "@/lib/site";

export default function SiteFooter({ className = "" }: { className?: string }) {
  const year = new Date().getFullYear();

  return (
    <footer className={`relative z-10 w-full max-w-5xl ${className}`}>
      {/* 상단 그라데이션 악센트 라인 */}
      <div className="h-px w-full bg-gradient-to-r from-transparent via-sky-500/40 to-transparent" />

      <div className="rounded-b-3xl border-x border-b border-white/5 bg-slate-950/40 px-6 py-7 backdrop-blur-sm">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          {/* 브랜드 */}
          <div className="text-center sm:text-left">
            <div className="flex items-center justify-center gap-2 sm:justify-start">
              <span className="text-lg">🎮</span>
              <span className="bg-gradient-to-r from-sky-400 to-cyan-300 bg-clip-text text-base font-black text-transparent">
                {SITE_NAME}
              </span>
            </div>
            <p className="mt-1.5 max-w-xs text-xs font-medium leading-relaxed text-slate-400">
              {SITE_DESCRIPTION}
            </p>
          </div>

          {/* 링크 */}
          <nav className="flex flex-col items-center gap-2 text-xs font-bold text-slate-400 sm:items-end">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">
              바로가기
            </span>
            <a href="/rss.xml" className="transition-colors hover:text-sky-300">
              RSS 피드
            </a>
            <a href="/sitemap.xml" className="transition-colors hover:text-sky-300">
              사이트맵
            </a>
          </nav>
        </div>

        {/* 하단 저작권 바 */}
        <div className="mt-6 flex flex-col items-center justify-between gap-1.5 border-t border-white/5 pt-4 text-[11px] font-semibold text-slate-600 sm:flex-row">
          <span>© {year} {SITE_NAME}</span>
          <span>로그라이크 생존 액션 · 학교 프로젝트</span>
        </div>
      </div>
    </footer>
  );
}
