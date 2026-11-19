"use client";

// DEV 전용 보스 스킬 검증 — 실제 엔진으로 스테이지 보스를 플레이어 앞에 소환하고 지정 스킬을 즉시 시전.
// 사용: /bossdev/fight?t=3&s=0   (t=테마: 3=삼두룡, 4=좀비왕 / s=스킬 번호 / slam=1 이면 슬램 공격)
import { useEffect, useRef } from "react";
import { Engine3D } from "@/lib/game/engine3d";

type Dev = { boss: null | { obj: { position: { x: number; z: number; y: number } }; skillCd: number; skillIdx: number; bossTimer: number }; player: { position: { x: number; z: number } }; spawnBossNow(): Promise<void> };

export default function BossFight() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const host = hostRef.current; if (!host) return;
    const q = new URLSearchParams(window.location.search);
    const t = Number(q.get("t") ?? "3") || 0;
    const s = Number(q.get("s") ?? "0") || 0;
    const engine = new Engine3D(host, { onHud() {}, onLevelUp() {}, onGameOver() {}, onPause() {} }, { startTheme: t, maxHp: 1e9, damageMult: 0 });
    engine.start();
    const dev = engine as unknown as Dev;
    (window as unknown as { __eng: unknown }).__eng = engine;
    const d = dev as unknown as { themeIndex: number; camDist: number; camPitch: number; scene: { traverse(f: (o: { visible: boolean; isInstancedMesh?: boolean; castShadow?: boolean }) => void): void }; renderer: { setPixelRatio(n: number): void; shadowMap: { enabled: boolean } } };
    // 경량 모드(헤드리스 소프트웨어 렌더 검증용): 풀/인스턴스 숨김 + 그림자 끔 + 해상도 배율↓
    const lite = () => { if (q.get("lite") === "0") return; d.scene.traverse((o) => { if (o.isInstancedMesh) o.visible = false; }); d.renderer.shadowMap.enabled = false; d.renderer.setPixelRatio(0.6); };
    const liteTimer = window.setInterval(lite, 1000);
    if (q.get("bt")) d.themeIndex = Number(q.get("bt")); // 배경은 t 테마 그대로, 보스 종류만 bt 테마 것으로
    const timer = window.setTimeout(async () => {
      if (q.get("mini")) { // 중간보스(사신) 검증: 소환 후 boss 슬롯에 연결(캡처 스크립트 공용) — 템플릿 로드 대기
        const m = dev as unknown as { reaperTpl: unknown; spawnMiniBoss(): void; enemies: { isMini: boolean }[]; boss: unknown };
        for (let i = 0; i < 100 && !m.reaperTpl; i++) await new Promise((r) => setTimeout(r, 100));
        m.spawnMiniBoss();
        const r = m.enemies.find((x) => x.isMini) as unknown as NonNullable<Dev["boss"]> | undefined; if (!r) { document.title = "NOMINI"; return; }
        m.boss = null; (window as unknown as { __mini: unknown }).__mini = r;
        d.camDist = Number(q.get("cd") ?? "30"); d.camPitch = 0.5;
        const p = dev.player.position; r.obj.position.x = p.x; r.obj.position.z = p.z - Number(q.get("d") ?? "14");
        if (q.get("walk")) r.skillCd = 999; else { r.skillIdx = s; r.skillCd = 0.3; }
        document.title = "CAST"; return;
      }
      await (dev as unknown as { spawnBossNow(k?: string): Promise<void> }).spawnBossNow(q.get("fb") ? `final${q.get("fb")}` : undefined); // fb=1|2: 10웨이브 최종보스
      d.camDist = Number(q.get("cd") ?? "48"); d.camPitch = 0.62; // 보스+스킬 전체가 보이게
      const b = dev.boss; if (!b) { document.title = "NOBOSS"; return; }
      const p = dev.player.position;
      b.obj.position.x = p.x; b.obj.position.z = p.z - Number(q.get("d") ?? "22"); // 카메라 정면 방향(−Z)으로 d m
      if (q.get("walk")) { b.skillCd = 999; b.bossTimer = 999; } // 걷기만(이동 애니·무기 자세 확인)
      else if (q.get("slam")) { b.skillCd = 99; b.bossTimer = 0; } else { b.skillIdx = s; b.skillCd = 0; b.bossTimer = 99; }
      document.title = "CAST";
    }, 1500);
    return () => { window.clearTimeout(timer); window.clearInterval(liteTimer); engine.destroy(); };
  }, []);
  return <div ref={hostRef} className="fixed inset-0 h-full w-full bg-black" aria-hidden />;
}
