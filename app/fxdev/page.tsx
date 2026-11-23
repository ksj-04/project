"use client";

// DEV 전용 전투 이펙트/특성 프리뷰 — 인증·HUD 없이 캐릭터를 바로 전장에 세운다. 프로덕션 기능 아님.
// 사용: /fxdev?c=knight&lv=3&t=0  (c=캐릭터 id, lv=전용 특성 레벨, t=테마)
//       /fxdev/icons               (특성 일러스트 전체 보기)
import { useEffect, useRef } from "react";
import { Engine3D } from "@/lib/game/engine3d";
import { buildEngineOptions, getCharacter } from "@/lib/game/content3d";

export default function FxDev() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return; // dev 전용
    const q = new URLSearchParams(window.location.search);
    const host = hostRef.current;
    if (!host) return;
    const char = getCharacter(q.get("c") ?? "knight");
    const engine = new Engine3D(
      host,
      { onHud() {}, onLevelUp() {}, onGameOver() {}, onPause() {} },
      { ...buildEngineOptions(char, 1), startTheme: Number(q.get("t") ?? "0") || 0, maxHp: 999999, survival: q.get("s") === "1" }
    );
    engine.start();
    engine.devGrantTraits(Number(q.get("lv") ?? "3") || 0);
    (window as unknown as { __eng: unknown }).__eng = engine;
    return () => engine.destroy();
  }, []);
  return <div ref={hostRef} className="fixed inset-0 h-full w-full bg-black" aria-hidden />;
}
