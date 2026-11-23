import type { Metadata } from "next";
import { Geist, Geist_Mono, Nanum_Myeongjo } from "next/font/google";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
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

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  alternates: {
    types: { "application/rss+xml": "/rss.xml" },
  },
  verification: {
    other: {
      "naver-site-verification": "4e7462b1396aa2ed29ebfc3f3abae939da4bab87",
    },
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} ${titleFont.variable} h-full antialiased`}
    >
      <head>
        {/* Google Tag (GTM-TPVBM87Z) */}
        <script async src="https://www.googletagmanager.com/gtm.js?id=GTM-TPVBM87Z" />
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
