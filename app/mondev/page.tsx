"use client";

// DEV 전용 몬스터 프리뷰 — 인증/HUD 없이 스켈레톤·사신을 풀파이프라인(툰+블룸+외곽선)으로 고정 렌더.
// 사용: /mondev?t=0 (테마 인덱스). 스크린샷 검증용. 프로덕션 기능 아님.
import { useEffect, useRef } from "react";
import { Engine3D } from "@/lib/game/engine3d";

export default function MonDev() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return; // dev 전용
    const host = hostRef.current;
    if (!host) return;
    const t = Number(new URLSearchParams(window.location.search).get("t") ?? "0") || 0;
    const engine = new Engine3D(
      host,
      { onHud() {}, onLevelUp() {}, onGameOver() {}, onPause() {} },
      { preview: "monsters", startTheme: t, maxHp: 999999 }
    );
    engine.start();
    (window as unknown as { __eng: unknown }).__eng = engine;
    return () => engine.destroy();
  }, []);
  return <div ref={hostRef} className="fixed inset-0 h-full w-full bg-black" aria-hidden />;
}
