"use client";

// DEV 전용 — 플레이어 캐릭터 애니메이션 검증(헤드리스 스크린샷 + 튐 측정).
//   /animdev?c=frost&seq=idle:1,run:1.5,runatk:2,atk:1.5,jump:0.8,idle:1,skill:1.6&n=12&t0=0&t1=9
// seq 상태: idle | run | atk(제자리 공격) | runatk(달리며 공격) | jump(공중) | skill
// 60fps 고정 스텝으로 시뮬레이션하며 매 프레임 "본 회전 변화량"을 기록 → 튐(pop) 상위 구간을 title/console 로 보고.
// n>0 이면 [t0,t1] 구간을 n 컷 필름스트립으로 렌더. 끝나면 document.title 이 "READY ..." 로 바뀐다.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { loadCharacterModel } from "@/lib/game/modelLoader";

type St = "idle" | "run" | "atk" | "runatk" | "jump" | "skill";

export default function AnimDev() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const host = hostRef.current; if (!host) return;
    const q = new URLSearchParams(window.location.search);
    const id = q.get("c") ?? "frost";
    const seq = (q.get("seq") ?? "idle:1,run:1.5,runatk:2,atk:1.5,jump:0.8,idle:1,skill:1.6,idle:1")
      .split(",").map((s) => { const [k, d] = s.split(":"); return { st: k as St, dur: Number(d) || 1 }; });
    const n = Number(q.get("n") ?? "0");
    const fireEvery = Number(q.get("fire") ?? "0.4");
    const view = q.get("view") ?? "f"; // f=3/4 정면, s=측면
    const W = Number(q.get("w") ?? "1500"), H = Number(q.get("h") ?? "360");
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(W, H); renderer.setPixelRatio(1); renderer.setScissorTest(true);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x30343c);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(3, 6, 4); scene.add(sun);
    scene.add(new THREE.GridHelper(6, 24, 0x888888, 0x555555));

    (async () => {
      const cm = await loadCharacterModel(id);
      if (!cm) { document.title = "FAIL"; return; }
      scene.add(cm.group);
      const dbg = cm.debug;
      if (dbg) console.log("[animdev] clips:", dbg.raw.map((c) => `${c.name.slice(0, 30)}(${c.duration.toFixed(2)})`).join(" | "), "→", JSON.stringify(dbg.info));
      // raw=<정규식>: 원본 클립을 잘라내기 전 그대로 [t0,t1] 구간 n 컷으로 렌더(구간 선정용)
      const raw = q.get("raw");
      if (raw && dbg) {
        const clip = dbg.raw.find((c) => new RegExp(raw, "i").test(c.name));
        if (!clip) { document.title = "FAIL noclip"; return; }
        const mixer = new THREE.AnimationMixer(dbg.root); mixer.clipAction(clip).play();
        const N = Math.max(1, n), a0 = Number(q.get("t0") ?? "0"), a1 = Number(q.get("t1") ?? String(clip.duration));
        const cam = new THREE.PerspectiveCamera(30, (W / N) / H, 0.05, 100);
        const dir = view === "s" ? new THREE.Vector3(1, 0.25, 0.02).normalize() : new THREE.Vector3(0.6, 0.3, 1).normalize();
        cam.position.set(0, 1.15, 0).addScaledVector(dir, 6.4); cam.lookAt(0, 1.15, 0);
        let prevT = 0;
        for (let i = 0; i < N; i++) {
          const tt = a0 + (a1 - a0) * (i / Math.max(1, N - 1)); mixer.update(tt - prevT); prevT = tt;
          renderer.setViewport((W / N) * i, 0, W / N, H); renderer.setScissor((W / N) * i, 0, W / N, H); renderer.render(scene, cam);
        }
        document.title = "READY"; return;
      }
      // 측정 대상: 모든 본(손가락 제외)의 '루트 기준' 회전 → 프레임 간 각도 변화
      const bones: THREE.Object3D[] = [];
      cm.group.traverse((o) => { if ((o as THREE.Bone).isBone && !/Hand(Index|Middle|Ring|Pinky|Thumb)|_End|Toe/i.test(o.name)) bones.push(o); });
      const rootQ = new THREE.Quaternion(), tmp = new THREE.Quaternion();
      const snap = () => { cm.group.updateMatrixWorld(true); cm.group.getWorldQuaternion(rootQ); rootQ.invert(); return bones.map((b) => b.getWorldQuaternion(tmp).premultiply(rootQ).clone()); };

      const total = seq.reduce((a, s) => a + s.dur, 0);
      const t0 = Number(q.get("t0") ?? "0"), t1 = Number(q.get("t1") ?? String(total));
      const shots = n > 0 ? Array.from({ length: n }, (_, i) => t0 + (t1 - t0) * (i / Math.max(1, n - 1))) : [];
      const cam = new THREE.PerspectiveCamera(30, (W / Math.max(1, n)) / H, 0.05, 100);
      const dir = view === "s" ? new THREE.Vector3(1, 0.25, 0.02).normalize() : new THREE.Vector3(0.6, 0.3, 1).normalize();
      cam.position.set(0, 1.15, 0).addScaledVector(dir, 6.4); cam.lookAt(0, 1.15, 0);

      // 접지/발 미끄러짐 측정: 발끝 본(ToeBase)의 그룹 기준 위치
      const toes: THREE.Object3D[] = [];
      cm.group.traverse((o) => { if (/(Left|Right)ToeBase$/i.test(o.name)) toes.push(o); });
      const wp = new THREE.Vector3();
      const footStats: Record<string, { minY: number; maxLow: number; stanceV: number; stanceN: number }> = {};
      let prevToe: THREE.Vector3[] = [];
      const toeSamples: Record<string, { y: number; vz: number }[]> = {};
      const DT = 1 / 60;
      let prev = snap(); let t = 0, nextFire = 0, si = 0, segStart = 0, shot = 0;
      const pops: { t: number; v: number; st: string; bone: string }[] = [];
      const perState: Record<string, { max: number; sum: number; cnt: number }> = {};
      const steps = Math.round(total / DT);
      for (let k = 0; k <= steps; k++) {
        while (si < seq.length - 1 && t >= segStart + seq[si].dur) { segStart += seq[si].dur; si++; nextFire = t; }
        const st = seq[si].st;
        cm.setLocomotion(st === "run" || st === "runatk", Number(q.get("speed") ?? "8"));
        cm.setAirborne(st === "jump");
        if ((st === "atk" || st === "runatk") && t >= nextFire) { cm.triggerAttack(); nextFire = t + fireEvery; }
        if (st === "skill" && t >= nextFire) { cm.triggerSkill(); nextFire = t + 99; }
        cm.update(DT); t += DT;
        const cur = snap();
        let mx = 0, mb = 0;
        for (let i = 0; i < cur.length; i++) { const a = cur[i].angleTo(prev[i]); if (a > mx) { mx = a; mb = i; } }
        prev = cur;
        const ps = (perState[st] ??= { max: 0, sum: 0, cnt: 0 }); ps.max = Math.max(ps.max, mx); ps.sum += mx; ps.cnt++;
        pops.push({ t, v: mx, st, bone: bones[mb]?.name ?? "" });
        const tr = q.get("trace")?.split("-").map(Number);
        if (tr && t >= tr[0] && t <= tr[1]) console.log(`[animdev] trace ${t.toFixed(3)} ${st} ${mx.toFixed(3)} ${bones[mb]?.name} ${cm.debug?.state()}`);
        // 가장 낮은 발끝 높이(지면=0) + 지면 접촉 중인 발의 수평 속도(제자리 달리기에서 = 몸이 실제로 나아가야 할 속도)
        if (toes.length && t - segStart > 0.35) { // 전환 직후 0.35s 는 제외
          const fs = (footStats[st] ??= { minY: 1e9, maxLow: -1e9, stanceV: 0, stanceN: 0 });
          // 실제 스키닝된 메시 바닥(=신발 밑창) 높이 — 6프레임마다(비용 큼)
          if (k % 6 === 0) {
            const bb = new THREE.Box3(), tb = new THREE.Box3();
            cm.group.traverse((o) => { const sm = o as THREE.SkinnedMesh; if (sm.isSkinnedMesh) { sm.computeBoundingBox(); if (sm.boundingBox) { tb.copy(sm.boundingBox).applyMatrix4(sm.matrixWorld); bb.union(tb); } } });
            fs.minY = Math.min(fs.minY, bb.min.y); fs.maxLow = Math.max(fs.maxLow, bb.min.y);
          }
          // 디딤발(두 발끝 중 낮은 쪽, 그 프레임 기준 4cm 이내) 수평 속도 = 제자리 달리기에서 몸이 나아가야 할 속도
          const cur = toes.map((b) => b.getWorldPosition(wp).clone());
          if (prevToe.length === cur.length) cur.forEach((p, i) => { (toeSamples[st] ??= []).push({ y: p.y, vz: (p.z - prevToe[i].z) / DT }); });
          prevToe = cur;
        } else prevToe = [];
        while (shot < shots.length && t >= shots[shot]) {
          const w = W / n;
          renderer.setViewport(w * shot, 0, w, H); renderer.setScissor(w * shot, 0, w, H);
          renderer.render(scene, cam); shot++;
        }
      }
      // 튐 보고: 프레임당 회전(rad) 상위 8개(0.15s 이내 중복 제거)
      const sorted = [...pops].sort((a, b) => b.v - a.v); const top: typeof pops = [];
      for (const p of sorted) { if (top.length >= 8) break; if (top.every((x) => Math.abs(x.t - p.t) > 0.15)) top.push(p); }
      const fmt = (p: (typeof pops)[0]) => `${p.t.toFixed(2)}s:${p.v.toFixed(3)}(${p.st},${p.bone.replace(/^mixamorig:?/, "")})`;
      const st = Object.entries(perState).map(([k, v]) => `${k}=max${v.max.toFixed(3)}/avg${(v.sum / v.cnt).toFixed(3)}`).join(" ");
      console.log("[animdev]", id, st, "TOP", top.map(fmt).join(" "));
      // 디딤발 속도: 해당 상태에서 발끝 최저점 +3cm 이내이면서 뒤(−Z)로 움직이는 샘플의 평균 속도
      for (const [k, arr] of Object.entries(toeSamples)) {
        const lo = Math.min(...arr.map((s) => s.y)); const st = arr.filter((s) => s.y < lo + 0.03 && s.vz < 0);
        const fs = footStats[k]; if (fs) { fs.stanceV = st.reduce((a, s) => a - s.vz, 0); fs.stanceN = st.length; }
      }
      console.log("[animdev] feet", Object.entries(footStats).map(([k, v]) => `${k}: sole ${v.minY.toFixed(2)}~${v.maxLow.toFixed(2)}${v.stanceN ? ` stanceV=${(v.stanceV / v.stanceN).toFixed(2)}` : ""}`).join(" | "));
      (window as unknown as { __result: unknown }).__result = { id, perState, top, info: (cm as unknown as { info?: unknown }).info ?? null };
      document.title = "READY";
    })();
    return () => { renderer.dispose(); try { host.removeChild(renderer.domElement); } catch { /* ignore */ } };
  }, []);
  return <div ref={hostRef} style={{ background: "#222", minHeight: "100vh" }} />;
}
