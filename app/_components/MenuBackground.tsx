"use client";

import { useEffect, useRef } from "react";
import { Engine3D } from "@/lib/game/engine3d";

// 메인 메뉴 뒤에서 실제 게임 엔진을 데모(자동 전투) 모드로 돌려 배경을 만든다.
export default function MenuBackground() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = new Engine3D(
      host,
      { onHud() {}, onLevelUp() {}, onGameOver() {}, onPause() {} },
      { demo: true, startTheme: 0, startWeapon: "spread", ability: "chad", color: 0x7a3b2a, maxHp: 999999, moveSpeed: 7 }
    );
    engine.start();
    return () => engine.destroy();
  }, []);

  return <div ref={hostRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />;
}
