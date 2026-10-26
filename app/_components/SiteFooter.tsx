import { SITE_NAME } from "@/lib/site";

export default function SiteFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={`relative z-10 w-full max-w-5xl text-center text-[11px] font-bold text-slate-500 ${className}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <span>© {new Date().getFullYear()} {SITE_NAME}</span>
        <span className="text-slate-700">|</span>
        <a href="/rss.xml" className="transition-colors hover:text-slate-300">RSS</a>
        <span className="text-slate-700">|</span>
        <a href="/sitemap.xml" className="transition-colors hover:text-slate-300">사이트맵</a>
      </div>
      <p className="mt-1 text-slate-600">로그라이크 생존 액션 게임 · 학교 프로젝트</p>
    </footer>
  );
}
