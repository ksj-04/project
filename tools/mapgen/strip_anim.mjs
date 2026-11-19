// 애니메이션 전용 GLB 만들기 — 메시/스킨/재질/텍스처를 제거하고 애니메이션 데이터만 남긴다(의존성 없음).
// 엔진(modelLoader loadSlot)은 run/attack/idle.glb 에서 animations[0] 만 쓰므로, 메시가 통째로 들어간 클립 파일은
// 다운로드·파싱·GPU 업로드만 낭비한다(예: goblin/attack.glb 8.6MB → 수백 KB).
//   node tools/mapgen/strip_anim.mjs <in.glb> [out.glb]   (out 생략 시 덮어씀)
import fs from "node:fs";

const [src, dst = src] = process.argv.slice(2);
if (!src) { console.error("usage: node strip_anim.mjs <in.glb> [out.glb]"); process.exit(1); }

const buf = fs.readFileSync(src);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB");
const jsonLen = buf.readUInt32LE(12);
const j = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
const binStart = 20 + jsonLen + 8;
const binLen = buf.length > 20 + jsonLen ? buf.readUInt32LE(20 + jsonLen) : 0;
const bin = buf.subarray(binStart, binStart + binLen);

if (!j.animations?.length) { console.log(`${src}: 애니메이션 없음 — 건너뜀`); process.exit(0); }

// 애니메이션이 참조하는 accessor 수집 → 재번호
const accMap = new Map();
const newAcc = [];
const useAcc = (i) => {
  if (accMap.has(i)) return accMap.get(i);
  const a = { ...j.accessors[i] };
  if (a.sparse) throw new Error("sparse accessor 미지원");
  accMap.set(i, newAcc.length); newAcc.push(a); return accMap.get(i);
};
for (const an of j.animations) for (const s of an.samplers) { s.input = useAcc(s.input); s.output = useAcc(s.output); }

// accessor 가 쓰는 bufferView 만 새 BIN 으로 재패킹(4바이트 정렬)
const bvMap = new Map();
const newBV = [];
const parts = [];
let off = 0;
for (const a of newAcc) {
  if (a.bufferView == null) continue;
  if (!bvMap.has(a.bufferView)) {
    const bv = j.bufferViews[a.bufferView];
    if (bv.extensions) throw new Error("압축 bufferView(meshopt 등) 미지원");
    const bytes = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
    const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
    bvMap.set(a.bufferView, newBV.length);
    newBV.push({ buffer: 0, byteOffset: off, byteLength: bv.byteLength, ...(bv.byteStride ? { byteStride: bv.byteStride } : {}) });
    parts.push(bytes); off += bv.byteLength;
  }
  a.bufferView = bvMap.get(a.bufferView);
}
let newBin = Buffer.concat(parts);
if (newBin.length % 4) newBin = Buffer.concat([newBin, Buffer.alloc(4 - (newBin.length % 4))]);

// 노드 계층/이름(애니메이션 타깃)은 유지, 메시·스킨 참조만 제거
for (const n of j.nodes ?? []) { delete n.mesh; delete n.skin; delete n.camera; }
const out = { asset: j.asset, scene: j.scene, scenes: j.scenes, nodes: j.nodes, animations: j.animations, accessors: newAcc, bufferViews: newBV, buffers: [{ byteLength: newBin.length }] };

let json = Buffer.from(JSON.stringify(out), "utf8");
if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]);
const total = 12 + 8 + json.length + 8 + newBin.length;
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(newBin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(dst, Buffer.concat([head, jh, json, bh, newBin]));
console.log(`${src}: ${(buf.length / 1048576).toFixed(2)}MB → ${(total / 1048576).toFixed(2)}MB (tracks ${j.animations.reduce((s, a) => s + a.channels.length, 0)})`);
