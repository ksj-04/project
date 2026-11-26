"use client";

// DEV 전용 성능 계측 — 실제 게임 구성(실모델·스폰·이펙트)으로 자동 조종하며 시작 시간과 프레임 시간을 기록한다.
// 사용: /perfdev?c=knight&t=0        (스테이지, t=테마)
//       /perfdev?c=knight&s=1        (오래 생존하기 대형 맵)
// 결과: window.__perf = { ctorMs, readyMs, frames[], longTasks[], progs[] } — 헤드리스 측정 스크립트가 읽는다. 프로덕션에선 아무것도 안 함.
// 개발 모드 StrictMode 는 이펙트를 한 번 실행했다 정리하고 다시 실행한다 → 엔진을 한 틱 늦게 만들어 버려지는 첫 엔진이 생기지 않게(측정 왜곡 방지).
import { useEffect, useRef } from "react";
import { Engine3D } from "@/lib/game/engine3d";
import { buildEngineOptions, getCharacter } from "@/lib/game/content3d";

type Perf = { navToEffectMs: number; ctorMs: number; readyMs: number; firstFrameMs: number; frames: unknown[]; longTasks: { at: number; ms: number }[]; progs: { at: number; name: string }[] };

export default function PerfDev() {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 배포판에선 꺼짐 — 성능 측정용 빌드(NEXT_PUBLIC_PERF_HARNESS=1)에서만 동작
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_PERF_HARNESS !== "1") return;
    const host = hostRef.current; if (!host) return;
    let engine: Engine3D | null = null, raf = 0, obs: PerformanceObserver | null = null;
    const timer = window.setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      const perf: Perf = { navToEffectMs: performance.now(), ctorMs: 0, readyMs: -1, firstFrameMs: 0, frames: [], longTasks: [], progs: [] };
      (window as unknown as { __perf: Perf }).__perf = perf;
      try {
        obs = new PerformanceObserver((list) => { for (const e of list.getEntries()) perf.longTasks.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) }); });
        obs.observe({ type: "longtask", buffered: true });
      } catch { /* 미지원 */ }
      // 동기 셰이더 대기(첫 사용 시 링크 상태 조회)·큰 텍스처 업로드가 어디서 일어나는지 호출 경로 기록
      const slow: { at: number; ms: number; what: string; stack: string }[] = []; (perf as unknown as { slow: typeof slow }).slow = slow;
      const hook = (name: "getProgramInfoLog" | "getProgramParameter" | "texSubImage2D" | "texImage2D") => {
        const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
        const orig = proto[name];
        if ((orig as unknown as { __hooked?: boolean }).__hooked) return;
        const f = function (this: unknown, ...a: unknown[]) {
          const s = performance.now(), r = orig.apply(this, a), d = performance.now() - s;
          if (d > 15) {
            const lim = (Error as unknown as { stackTraceLimit: number }).stackTraceLimit; (Error as unknown as { stackTraceLimit: number }).stackTraceLimit = 60;
            const st = new Error().stack ?? ""; (Error as unknown as { stackTraceLimit: number }).stackTraceLimit = lim;
            const frames = st.split("\n").slice(2).map((l) => l.trim().replace(/^at /, ""));
            const game = frames.filter((l) => /lib_game|outlineEffect|EffectComposer|Pass\b|shadow/i.test(l)).map((l) => l.replace(/\s*\(.*$/, ""));
            // 어떤 재질의 프로그램인지(three 프로그램 목록에서 같은 GL 프로그램을 찾는다)
            let prog = "";
            if (name === "getProgramInfoLog") {
              const e = (window as unknown as { __eng?: { renderer: { info: { programs: { program: unknown; name: string; cacheKey: string }[] } } } }).__eng;
              const p = e?.renderer.info.programs.find((x) => x.program === a[0]);
              if (p) prog = ` [${p.name}|${p.cacheKey.slice(0, 70)}]`;
            }
            slow.push({ at: Math.round(s), ms: Math.round(d), what: name + prog, stack: [...new Set(game)].slice(0, 8).join(" < ") });
          }
          return r;
        };
        (f as unknown as { __hooked: boolean }).__hooked = true;
        proto[name] = f;
      };
      hook("getProgramInfoLog"); hook("getProgramParameter"); hook("texSubImage2D"); hook("texImage2D");
      const char = getCharacter(q.get("c") ?? "knight");
      const t0 = performance.now();
      const eng: Engine3D = new Engine3D(
        host,
        { onHud() {}, onLevelUp(c) { setTimeout(() => eng.chooseUpgrade(c[0].id), 0); }, onGameOver() {}, onPause() {}, onReady() { perf.readyMs = performance.now() - t0; } },
        { ...buildEngineOptions(char, 1), startTheme: Number(q.get("t") ?? "0") || 0, survival: q.get("s") === "1" || q.get("trial") === "1", trial: q.get("trial") === "1" }, // trial=1: 주간 도전 투기장
      );
      engine = eng;
      perf.ctorMs = performance.now() - t0;
      perf.frames = eng.devPerf();
      eng.start();
      const t1 = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => { perf.firstFrameMs = performance.now() - t1; }));
      (window as unknown as { __eng: unknown }).__eng = eng;
      // 셰이더 프로그램 생성 추적(언제 · 어떤 재질 종류가 새 프로그램을 만들었나)
      const r = (eng as unknown as { renderer: { info: { programs: { id: number }[] | null } } }).renderer;
      const seen = new Set<number>();
      const poll = () => {
        for (const p of r.info.programs ?? []) if (!seen.has(p.id)) { seen.add(p.id); const pp = p as unknown as { name: string; type?: string; cacheKey?: string }; perf.progs.push({ at: Math.round(performance.now()), name: `${pp.name || pp.type || "?"}|${(pp.cacheKey ?? "").slice(0, 60)}` }); }
        raf = requestAnimationFrame(poll);
      };
      raf = requestAnimationFrame(poll);
    }, 0);
    return () => { window.clearTimeout(timer); cancelAnimationFrame(raf); obs?.disconnect(); engine?.destroy(); };
  }, []);
  return <div ref={hostRef} className="fixed inset-0 h-full w-full bg-black" aria-hidden />;
}
