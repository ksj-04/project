// public/models 아래 파일 목록 → public/models/manifest.json
// 배포판 로더(lib/game/modelLoader.ts exists())가 파일마다 HEAD 요청(존재 확인 왕복)을 보내는 대신 이 목록을 본다.
// package.json 의 prebuild 에서 자동 실행된다(배포 = next build 직전). 개발 서버는 목록 없이 HEAD 로 확인하므로
// 개발 중 모델 파일을 넣거나 빼도 다시 생성할 필요 없다.
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL("..", import.meta.url)), "public", "models");
const out = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(glb|gltf|fbx|bin)$/i.test(name)) out.push(relative(root, p).split(sep).join("/"));
  }
};
walk(root);
out.sort();
writeFileSync(join(root, "manifest.json"), JSON.stringify({ files: out }));
console.log(`model manifest: ${out.length} files`);
