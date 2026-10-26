// Quantize terrain GLBs (KHR_mesh_quantization — read natively by three GLTFLoader).
import fs from "fs";
import path from "path";
import { NodeIO } from "@gltf-transform/core";
import { KHRMeshQuantization } from "@gltf-transform/extensions";
import { weld, quantize, dedup, prune } from "@gltf-transform/functions";

const dir = process.argv[2];
const only = process.argv.slice(3);              // optional: specific filenames
const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
let files = fs.readdirSync(dir).filter((f) => f.endsWith(".glb"));
if (only.length) files = files.filter((f) => only.includes(f));
// themes with >1 (bloom) vertex colors on the TERRAIN must NOT color-quantize (clamps to [0,1])
const KEEP_COLOR = new Set(["lava.glb", "crystal.glb"]);
for (const f of files) {
  const p = path.join(dir, f);
  const before = fs.statSync(p).size;
  const doc = await io.read(p);
  const q = KEEP_COLOR.has(f)
    ? quantize({ pattern: /^(POSITION|NORMAL)$/, quantizePosition: 14, quantizeNormal: 10 })
    : quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8, quantizeTexcoord: 12 });
  await doc.transform(dedup(), weld(), q, prune());
  await io.write(p, doc);
  const after = fs.statSync(p).size;
  console.log(`${f}: ${(before/1e6).toFixed(2)}MB -> ${(after/1e6).toFixed(2)}MB`);
}
console.log("OPT_DONE");
