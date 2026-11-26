// 전장 입장 로딩 화면용 아트 — 스테이지 아치 카드(public/stages/<id>.png, 각 3MB)에서 파생 이미지를 만든다(원본은 그대로).
//   public/stages/load/<id>.webp     아치만(하단 명판 제외, 투명 배경) — 로딩 화면 가운데 "문"
//   public/stages/load/<id>-bg.webp  아치 안 풍경을 크게 흐린 배경 — 전체 화면 분위기(실행 중 CSS blur 비용 없이)
// 사용: node tools/gen-load-art.mjs        (sharp 필요 — 이미 의존성에 있음)
import sharp from "sharp";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = join(root, "public", "stages"), out = join(src, "load");
mkdirSync(out, { recursive: true });
const PLATE_TOP = 0.72; // 명판(이름·설명·불꽃) 시작 높이 — 8장 모두 72~73% 지점(가이드선으로 확인)

for (const f of readdirSync(src).filter((x) => x.endsWith(".png"))) {
  const id = f.replace(/\.png$/, ""), p = join(src, f);
  const { width: w, height: h } = await sharp(p).metadata();
  // 아치(명판 위까지) — 높이 1000px, 투명 유지.
  // 원본은 돌·덩굴 곳곳이 반투명(배경 제거 잔여)이라 밝은 배경 위에선 유령처럼 비친다 → 반투명 픽셀의 알파를 올려 단단하게
  // (완전 투명 근처 = 가장자리 안티에일리어싱은 그대로 둔다)
  const { data, info } = await sharp(p).extract({ left: 0, top: 0, width: w, height: Math.round(h * PLATE_TOP) })
    .resize({ height: 1000 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) { const a = data[i]; if (a > 24) data[i] = Math.min(255, Math.round(24 + (a - 24) * 1.9)); }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality: 86, alphaQuality: 92, effort: 6 }).toFile(join(out, `${id}.webp`));
  // 아치 안 풍경(그림 영역만, 테두리·투명 모서리 제외) — 작게 줄여 흐림을 구워 둠(전체 화면에 늘려도 흐림이라 계단 없음)
  await sharp(p).extract({ left: Math.round(w * 0.33), top: Math.round(h * 0.25), width: Math.round(w * 0.34), height: Math.round(h * 0.4) })
    .flatten({ background: "#000" }).resize({ width: 420 }).blur(7).modulate({ brightness: 0.9, saturation: 1.1 }).webp({ quality: 72 }).toFile(join(out, `${id}-bg.webp`));
  const kb = (n) => (statSync(join(out, n)).size / 1024).toFixed(0);
  console.log(`${id}: arch ${kb(`${id}.webp`)}KB · bg ${kb(`${id}-bg.webp`)}KB`);
}
