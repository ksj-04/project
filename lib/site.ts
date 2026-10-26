export const SITE_NAME = "서바이버 오브 미스";
export const SITE_DESCRIPTION = "몰려오는 적을 처치하는 로그라이크 생존 액션 게임";

// NEXT_PUBLIC_SITE_URL이 있으면 우선 사용하고, 없으면 Vercel 프로덕션 도메인을 사용
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000")
).replace(/\/$/, "");
