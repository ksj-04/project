// 프롭 GLB의 임베드 텍스처를 webp로 압축(three EXT_texture_webp 지원).
import fs from "fs"; import path from "path";
import { NodeIO } from "@gltf-transform/core";
import { EXTTextureWebP, KHRTextureTransform, KHRMeshQuantization } from "@gltf-transform/extensions";
import { textureCompress, dedup, prune } from "@gltf-transform/functions";
import sharp from "sharp";
const dir = process.argv[2];
const io = new NodeIO().registerExtensions([EXTTextureWebP, KHRTextureTransform, KHRMeshQuantization]);
const files = fs.readdirSync(dir).filter(f => f.startsWith("bl_") && f.endsWith(".glb"));
let tot0 = 0, tot1 = 0;
for (const f of files) {
  const p = path.join(dir, f); const before = fs.statSync(p).size; tot0 += before;
  const doc = await io.read(p);
  await doc.transform(
    dedup(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 82 }),
    prune(),
  );
  await io.write(p, doc);
  const after = fs.statSync(p).size; tot1 += after;
  if (before !== after) console.log(`${f}: ${(before/1e6).toFixed(2)}->${(after/1e6).toFixed(2)}MB`);
}
console.log(`PROP_OPT_DONE total ${(tot0/1e6).toFixed(1)}->${(tot1/1e6).toFixed(1)}MB`);
