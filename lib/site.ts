export const SITE_NAME = "팬더스";
export const SITE_DESCRIPTION = "몰려오는 적을 처치하는 로그라이크 생존 액션 게임";

// NEXT_PUBLIC_SITE_URL이 있으면 우선 사용하고, 없으면 Vercel 프로덕션 도메인을 사용
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000")
).replace(/\/$/, "");

// 운영자 정보 — 푸터·안내 페이지에서 사용
export const OWNER_NAME = "김성진";
export const OWNER_EMAIL = "kimsj23690@gmail.com";
