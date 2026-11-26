"use client";

// DEV 전용 맵 프리뷰 — 인증/HUD 없이 테마별 지형을 풀파이프라인(툰+블룸+외곽선)으로 렌더.
// 사용: /mapdev?t=0 (테마 인덱스) · /mapdev?s=1 (오래 생존하기 대형 맵). 스크린샷 검증용. 프로덕션 기능 아님.
import { useEffect, useRef } from "react";
import { Engine3D } from "@/lib/game/engine3d";

export default function MapDev() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return; // dev 전용
    const host = hostRef.current;
    if (!host) return;
    const q = new URLSearchParams(window.location.search);
    const t = Number(q.get("t") ?? "0") || 0;
    const engine = new Engine3D(
      host,
      { onHud() {}, onLevelUp() {}, onGameOver() {}, onPause() {} },
      { demo: true, startTheme: t, startWeapon: "flame", ability: "pyro", color: 0xff7a2a, maxHp: 999999, moveSpeed: 6, survival: q.get("s") === "1" || q.get("trial") === "1", trial: q.get("trial") === "1" } // s=1: 오래 생존하기 대형 맵 · trial=1: 주간 도전 투기장
    );
    engine.start();
    (window as unknown as { __eng: unknown }).__eng = engine; // dev 디버그용
    return () => engine.destroy();
  }, []);
  return <div ref={hostRef} className="fixed inset-0 h-full w-full bg-black" aria-hidden />;
}
