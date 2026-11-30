import Link from "next/link";
import { SITE_NAME } from "@/lib/site";
import { getT } from "@/lib/i18n/server";
import SiteFooter from "./SiteFooter";

// 소개/사용법/자료 출처/문의/개인정보처리방침 공용 레이아웃
// title 은 각 페이지가 번역해서 넘긴다. 아랍어면 본문을 오른쪽→왼쪽(dir="rtl")으로
export default async function InfoPage({ title, children }: { title: string; children: React.ReactNode }) {
  const { t, rtl } = await getT();
  return (
    <main className="flex min-h-[100dvh] w-full flex-col items-center bg-gradient-to-b from-[#0b1020] to-[#05070f] px-4 py-8 text-white">
      <div className="w-full max-w-3xl" dir={rtl ? "rtl" : "ltr"}>
        <Link href="/" className="text-sm font-bold text-slate-400 transition-colors hover:text-amber-300">{t("← {name}로 돌아가기", { name: t(SITE_NAME) })}</Link>
        <h1 className="mt-4 text-2xl font-black">{title}</h1>
        <div className={`mt-5 space-y-4 text-sm leading-relaxed text-slate-300 [&_h2]:mt-6 [&_h2]:text-base [&_h2]:font-black [&_h2]:text-amber-200 [&_h3]:mt-5 [&_h3]:text-[15px] [&_h3]:font-black [&_h3]:text-slate-100 [&_small]:text-xs [&_small]:text-slate-400 [&_li]:list-disc [&_a]:text-sky-300 [&_a:hover]:underline ${rtl ? "[&_li]:mr-5" : "[&_li]:ml-5"}`}>
          {children}
        </div>
      </div>
      <SiteFooter className="mt-auto pt-12" />
    </main>
  );
}
