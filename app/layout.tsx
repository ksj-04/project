import type { Metadata } from "next";
import { Geist, Geist_Mono, Cinzel, Black_Han_Sans } from "next/font/google";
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

// 판타지 디스플레이 폰트 — Latin(각인풍 세리프) + 한글(묵직한 디스플레이).
// 한글 서브셋은 preload 미지원이라 preload:false (Next 빌드 경고 방지).
const cinzel = Cinzel({
  variable: "--font-fantasy",
  subsets: ["latin"],
  weight: ["600", "700", "900"],
  display: "swap",
});

const blackHanSans = Black_Han_Sans({
  variable: "--font-logo",
  weight: "400",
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
      className={`${geistSans.variable} ${geistMono.variable} ${cinzel.variable} ${blackHanSans.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
