// 고폴리 히어로 프롭 GLB 단순화 — 업로드 원본(개당 37만~66만 삼각형)을 게임 카메라 거리에 맞는 수준으로 줄인다.
// 텍스처/재질/UV는 그대로, 메시만 meshoptimizer 로 단순화 후 meshopt 압축(EXT_meshopt_compression)으로 저장.
//   필요: npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   node simplify_props.mjs <out-dir> <targetTris> <in.glb...>
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { weld, simplify, meshopt, prune, dedup } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const [outDir, target, ...files] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const tris = (doc) => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute("POSITION").getCount()) / 3, 0), 0);
fs.mkdirSync(outDir, { recursive: true });
for (const f of files) {
  const doc = await io.read(f);
  const before = tris(doc);
  const ratio = Math.min(1, Number(target) / before);
  await doc.transform(dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }), prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const out = path.join(outDir, path.basename(f));
  await io.write(out, doc);
  console.log(`${path.basename(f)}: ${Math.round(before)} → ${Math.round(tris(doc))} tris, ${(fs.statSync(f).size / 1048576).toFixed(2)}MB → ${(fs.statSync(out).size / 1048576).toFixed(2)}MB`);
}
