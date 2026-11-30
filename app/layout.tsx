import type { Metadata } from "next";
import { Geist, Geist_Mono, Nanum_Myeongjo } from "next/font/google";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import { getT } from "@/lib/i18n/server";
import { htmlLang } from "@/lib/i18n/core";
import { LangProvider } from "@/lib/i18n/react";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// 메타 화면(룬·랭킹·생존) 제목/명판용 세리프 — 한글 글리프는 unicode-range 분할로 필요할 때만 로드
const titleFont = Nanum_Myeongjo({
  variable: "--font-title",
  weight: ["700", "800"],
  subsets: ["latin"],
  preload: false,
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    metadataBase: new URL(SITE_URL),
    title: t(SITE_NAME),
    description: t(SITE_DESCRIPTION),
    alternates: {
      types: { "application/rss+xml": "/rss.xml" },
    },
    verification: {
      other: {
        "naver-site-verification": "4e7462b1396aa2ed29ebfc3f3abae939da4bab87",
      },
    },
  };
}

// 언어: 쿠키(로그인 화면 좌측 상단 언어 선택) → 브라우저 언어 → 한국어. 클라이언트는 <html data-lang> 을 읽는다(lib/i18n)
// 레이아웃 방향은 게임 HUD 가 깨지지 않게 항상 ltr — 아랍어 문장은 globals.css 의 bidi 규칙과 안내 페이지 dir="rtl" 로 처리
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { lang } = await getT();
  return (
    <html
      lang={htmlLang(lang)}
      data-lang={lang}
      className={`${geistSans.variable} ${geistMono.variable} ${titleFont.variable} h-full antialiased`}
    >
      <head>
        {/* Google Tag Manager (GTM-TPVBM87Z) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-TPVBM87Z');`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        {/* Google Tag Manager (noscript) */}
        <noscript>
          <iframe
            src="https://www.googletagmanager.com/ns.html?id=GTM-TPVBM87Z"
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>
        <LangProvider lang={lang}>{children}</LangProvider>
      </body>
    </html>
  );
}
