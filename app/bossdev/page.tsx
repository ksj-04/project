"use client";

// DEV 전용 모델/애니 검증 페이지 — 헤드리스 스크린샷용(정면/측면/위 3분할 고정 렌더).
// 사용 예:
//   /bossdev?m=boss_dragon&clip=walk&t=0.4      (적 템플릿: walk|attack|idle|<anims 이름 정규식>)
//   /bossdev?m=char:skiskel&clip=idle&t=0.5      (플레이어 캐릭터: idle|run|attack)
// 렌더가 끝나면 document.title 이 "READY" 로 바뀐다.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { loadCharacterModel, loadEnemyTemplate } from "@/lib/game/modelLoader";

export default function BossDev() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const host = hostRef.current; if (!host) return;
    const q = new URLSearchParams(window.location.search);
    const m = q.get("m") ?? "boss_dragon";
    const clipName = q.get("clip") ?? "walk";
    const t = Number(q.get("t") ?? "0") || 0;
    const W = 1200, H = 420;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(W, H); renderer.setPixelRatio(1); renderer.setScissorTest(true);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x30343c);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(3, 6, 4); scene.add(sun);
    const grid = new THREE.GridHelper(4, 16, 0x888888, 0x555555); scene.add(grid);
    const axes = new THREE.AxesHelper(0.6); axes.position.set(-1.6, 0.01, -1.6); scene.add(axes); // +Z 파랑 = 정면
    let disposed = false;
    (async () => {
      let obj: THREE.Object3D | null = null; let height = 1;
      if (m.startsWith("char:")) {
        const cm = await loadCharacterModel(m.slice(5), 1.8);
        if (!cm) { document.title = "FAIL"; return; }
        obj = cm.group; height = 1.8;
        if (clipName === "run") cm.setLocomotion(true);
        if (clipName === "attack") cm.triggerAttack();
        const steps = Math.max(1, Math.round((t + 0.6) / 0.02));
        for (let i = 0; i < steps; i++) { if (clipName === "attack") cm.triggerAttack(); cm.update(0.02); }
      } else {
        const tpl = await loadEnemyTemplate(m, false);
        if (!tpl) { document.title = "FAIL"; return; }
        obj = skeletonClone(tpl.root);
        const mixer = new THREE.AnimationMixer(obj);
        const all = [tpl.clips.run, tpl.clips.attack, tpl.clips.idle, ...tpl.anims].filter(Boolean) as THREE.AnimationClip[];
        const bk = clipName.startsWith("b:") ? clipName.slice(2) : null; // 보스 프로필 클립: b:walk|b:run|b:attack|b:slam|b:sk0|b:sk1
        const bc = tpl.boss && bk ? (bk.startsWith("sk") ? tpl.boss.skills[Number(bk.slice(2))] : (tpl.boss as unknown as Record<string, THREE.AnimationClip | null>)[bk]) ?? null : null;
        const clip = bk ? bc : clipName === "walk" ? tpl.clips.run : clipName === "attack" ? tpl.clips.attack : clipName === "idle" ? tpl.clips.idle
          : all.find((c) => new RegExp(clipName, "i").test(c.name)) ?? null;
        console.log("[bossdev] clips:", all.map((c) => `${c.name}(${c.duration.toFixed(2)})`).join(", "));
        const strip = Number(q.get("strip") ?? "0");
        if (strip > 0 && clip) {
          // 필름스트립: 클립 전체를 N 프레임으로 나눠 한 줄에 렌더(고정 프레이밍, 3/4 정면 또는 측면)
          scene.add(obj);
          const a = mixer.clipAction(clip); a.play(); mixer.update(0); obj.updateMatrixWorld(true);
          const b0 = new THREE.Box3().setFromObject(obj); const cc = new THREE.Vector3(); b0.getCenter(cc); const s0 = new THREE.Vector3(); b0.getSize(s0);
          const RR = Math.max(s0.x, s0.y, s0.z) * 0.75 + 0.15;
          const side = q.get("view") === "s";
          const cam = new THREE.PerspectiveCamera(35, (W / strip) / H, 0.01, 100);
          const t0 = Number(q.get("t0") ?? "0"), t1 = Number(q.get("t1") ?? String(clip.duration));
          let prev = 0;
          for (let i = 0; i < strip; i++) {
            const tt = t0 + (t1 - t0) * (i / Math.max(1, strip - 1));
            mixer.update(tt - prev); prev = tt; obj.updateMatrixWorld(true);
            const dir = side ? new THREE.Vector3(1, 0.2, 0.05).normalize() : new THREE.Vector3(0.55, 0.3, 1).normalize();
            cam.position.copy(cc).addScaledVector(dir, RR * 2.6); cam.lookAt(cc); cam.updateProjectionMatrix();
            renderer.setViewport((W / strip) * i, 0, W / strip, H); renderer.setScissor((W / strip) * i, 0, W / strip, H);
            renderer.render(scene, cam);
          }
          document.title = "READY " + all.map((c) => `${c.name}:${c.duration.toFixed(2)}`).join(" ");
          return;
        }
        if (clip) { const a = mixer.clipAction(clip); a.play(); mixer.update(t); }
        obj.updateMatrixWorld(true);
      }
      if (disposed || !obj) return;
      scene.add(obj);
      // 본 위치 표시(옵션)
      if (q.get("bones")) {
        obj.updateMatrixWorld(true);
        const cols = [0xff2266, 0x22ff66, 0x2299ff, 0xffee22];
        q.get("bones")!.split(";").forEach((pat, gi) => {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(0.008 * height), new THREE.MeshBasicMaterial({ color: cols[gi % 4], depthTest: false }));
          const re = new RegExp(pat, "i");
          obj!.traverse((o) => { if ((o as THREE.Bone).isBone && re.test(o.name)) { const d = dot.clone(); o.getWorldPosition(d.position); d.renderOrder = 99; scene.add(d); } });
        });
      }
      const box = new THREE.Box3().setFromObject(obj); const c = new THREE.Vector3(); box.getCenter(c); const sz = new THREE.Vector3(); box.getSize(sz);
      let R = Math.max(sz.x, sz.y, sz.z) * 0.85 + 0.2;
      if (q.get("c")) { const v = q.get("c")!.split(",").map(Number); c.set(v[0], v[1], v[2]); R = Number(q.get("r") ?? "0.3"); } // 확대 프레이밍
      // gv=1: 지면 높이 수평 시점(정면·측면·대각) — 발이 바닥(그리드)에 닿는지 확인용
      const views: [number, number, number][] = q.get("gv") ? [[0, 0.001, 1], [1, 0.001, 0], [0.7, 0.001, 0.7]] : [[0, 0.25, 1], [1, 0.25, 0], [0.35, 1.6, 0.6]]; // 정면, 측면(+X에서), 위
      if (q.get("gv")) { c.y = 0.12; }
      const cam = new THREE.PerspectiveCamera(35, (W / 3) / H, 0.01, 100);
      views.forEach((v, i) => {
        const dir = new THREE.Vector3(...v).normalize();
        cam.position.copy(c).addScaledVector(dir, R * 2.4); cam.lookAt(c); cam.updateProjectionMatrix();
        renderer.setViewport((W / 3) * i, 0, W / 3, H); renderer.setScissor((W / 3) * i, 0, W / 3, H);
        renderer.render(scene, cam);
      });
      // --dump-dom 용 본 월드 위치 덤프
      const info: Record<string, number[]> = {};
      obj.traverse((o) => { if ((o as THREE.Bone).isBone) { const v = new THREE.Vector3(); o.getWorldPosition(v); info[o.name] = v.toArray().map((x) => Math.round(x * 1000) / 1000); } });
      // 현재 포즈(스키닝 적용) 기준 메시 최저점 — 발이 지면(y=0)에 닿는지 확인용
      { obj.updateMatrixWorld(true); let mn = Infinity; const bb = new THREE.Box3();
        obj.traverse((o) => { const sm = o as THREE.SkinnedMesh; if (sm.isSkinnedMesh) { sm.skeleton.update(); sm.computeBoundingBox(); bb.copy(sm.boundingBox!).applyMatrix4(sm.matrixWorld); mn = Math.min(mn, bb.min.y); } });
        const top = new THREE.Box3().setFromObject(obj).max.y; info.posedMinY = [Math.round(mn * 1000) / 1000, Math.round(top * 1000) / 1000]; }
      const rifle = obj.getObjectByName("rifle");
      if (rifle) { const wq = new THREE.Quaternion(); rifle.getWorldQuaternion(wq); const r3 = (v: THREE.Vector3) => v.toArray().map((x) => Math.round(x * 1000) / 1000); info.rifleFwd = r3(new THREE.Vector3(0, 0, 1).applyQuaternion(wq)); info.rifleUp = r3(new THREE.Vector3(0, 1, 0).applyQuaternion(wq)); }
      const pre = document.createElement("pre"); pre.id = "bones"; pre.style.display = "none"; pre.textContent = JSON.stringify(info); document.body.appendChild(pre);
      document.title = "READY";
    })();
    return () => { disposed = true; renderer.dispose(); host.innerHTML = ""; };
  }, []);
  return <div ref={hostRef} style={{ position: "fixed", inset: 0, background: "#000" }} />;
}
