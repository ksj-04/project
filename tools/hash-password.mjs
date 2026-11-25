// 관리자 비밀번호 해시 만들기 — 결과를 환경변수 ADMIN_PASSWORD_HASH 에 넣는다(로컬: .env.local / 배포: Vercel 환경변수).
// 사용법: node tools/hash-password.mjs "새비밀번호"
// lib/server/auth.ts 의 hashPassword 와 같은 형식(scrypt$<salt hex>$<hash hex>).
import { randomBytes, scryptSync } from "node:crypto";

const pw = process.argv[2];
if (!pw || pw.length < 8) {
  console.error('사용법: node tools/hash-password.mjs "새비밀번호"  (8자 이상)');
  process.exit(1);
}
const salt = randomBytes(16);
console.log(`scrypt$${salt.toString("hex")}$${scryptSync(pw, salt, 64).toString("hex")}`);
