"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { buildCharacterModel } from "@/lib/game/charModel";
import { loadCharacterModel, type LoadedCharModel } from "@/lib/game/modelLoader";

// 캐릭터 선택 화면용 실시간 3D 프리뷰 (천천히 회전)
export default function CharacterPreview({ ability, color, className }: { ability: string; color?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const w = host.clientWidth || 280, h = host.clientHeight || 220;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = false;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, w / h, 0.1, 100);
    cam.position.set(0, 1.3, 4.7); cam.lookAt(0, 1.05, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(3, 6, 5); scene.add(key);
    const rim = new THREE.DirectionalLight(0x88aaff, 0.7); rim.position.set(-4, 3, -3); scene.add(rim);

    const { group } = buildCharacterModel(ability, color);
    const pivot = new THREE.Group(); pivot.add(group); scene.add(pivot);

    // 실제 FBX 모델이 있으면 교체 (idle 재생)
    let anim: LoadedCharModel | null = null;
    let cancelled = false;
    loadCharacterModel(ability).then((m) => {
      if (cancelled) { m?.dispose(); return; }
      if (!m) return;
      group.visible = false;
      pivot.add(m.group);
      m.setLocomotion(false);
      anim = m;
    }).catch(() => {});

    // 개발용: 프리뷰 회전 고정/각도지정 훅 (소총 위치 튜닝 시 동일 각도 비교용)
    let spin = true, manualYaw: number | null = null;
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __preview: { spin(on: boolean): void; yaw(rad: number): void; cam(px: number, py: number, pz: number, ly: number): void } }).__preview = {
        spin: (on: boolean) => { spin = on; if (on) manualYaw = null; },
        yaw: (rad: number) => { manualYaw = rad; spin = false; },
        cam: (px: number, py: number, pz: number, ly: number) => { cam.position.set(px, py, pz); cam.lookAt(0, ly, 0); },
      };
    }

    let raf = 0, t = 0, last = performance.now();
    const loop = () => {
      const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
      t += 0.016;
      if (manualYaw != null) pivot.rotation.y = manualYaw;
      else if (spin) pivot.rotation.y = t * 0.5;
      if (anim) anim.update(dt); else group.position.y = Math.sin(t * 1.6) * 0.03;
      renderer.render(scene, cam);
      raf = requestAnimationFrame(loop);
    };
    loop();

    const onResize = () => {
      const nw = host.clientWidth, nh = host.clientHeight;
      if (nw && nh) { renderer.setSize(nw, nh); cam.aspect = nw / nh; cam.updateProjectionMatrix(); }
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelled = true;
      anim?.dispose();
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.geometry.dispose(); const mt = m.material; if (Array.isArray(mt)) mt.forEach((x) => x.dispose()); else (mt as THREE.Material).dispose(); }
      });
      renderer.dispose();
      try { host.removeChild(renderer.domElement); } catch { /* ignore */ }
    };
  }, [ability, color]);

  return <div ref={ref} className={className} />;
}
