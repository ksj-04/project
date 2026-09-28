"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GameEngine } from "@/lib/game/engine";
import { STAGES } from "@/lib/game/content";
import type { GameResult, HudState, UpgradeOption } from "@/lib/game/types";

type Phase = "playing" | "levelup" | "stageclear" | "over";

const rarityRing: Record<UpgradeOption["rarity"], string> = {
  common: "border-slate-500 hover:border-slate-300",
  rare: "border-sky-500 hover:border-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.25)]",
  epic: "border-fuchsia-500 hover:border-fuchsia-300 shadow-[0_0_28px_rgba(217,70,239,0.35)]",
};

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

export default function GameClient({
  displayName,
  onExit,
}: {
  displayName: string;
  onExit: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [runId, setRunId] = useState(0);

  const [hud, setHud] = useState<HudState | null>(null);
  const [phase, setPhase] = useState<Phase>("playing");
  const [options, setOptions] = useState<UpgradeOption[]>([]);
  const [clearedStage, setClearedStage] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);

  const [submitState, setSubmitState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [submitMsg, setSubmitMsg] = useState("");

  const submitScore = useCallback(async (r: GameResult) => {
    setSubmitState("saving");
    try {
      const res = await fetch("/api/scores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          score: r.score,
          stage: r.stage,
          kills: r.kills,
          duration: r.duration,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "저장 실패");
      setSubmitState("saved");
      setSubmitMsg(
        data.isNewBest ? "🎉 최고 점수 갱신! 서버에 저장되었습니다." : "점수가 서버에 저장되었습니다."
      );
    } catch (e) {
      setSubmitState("error");
      setSubmitMsg(e instanceof Error ? e.message : "저장 중 오류가 발생했습니다.");
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    setHud(null);
    setPhase("playing");
    setResult(null);
    setSubmitState("idle");
    setSubmitMsg("");

    const engine = new GameEngine(canvas, {
      onHud: (h) => setHud(h),
      onLevelUp: (opts) => {
        setOptions(opts);
        setPhase("levelup");
      },
      onStageClear: (stage) => {
        setClearedStage(stage);
        setPhase("stageclear");
      },
      onGameOver: (r) => {
        setResult(r);
        setPhase("over");
        void submitScore(r);
      },
      onVictory: (r) => {
        setResult(r);
        setPhase("over");
        void submitScore(r);
      },
    });
    engineRef.current = engine;
    engine.start();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [runId, submitScore]);

  const pickUpgrade = (opt: UpgradeOption) => {
    engineRef.current?.chooseUpgrade(opt);
    setPhase("playing");
  };

  const continueStage = () => {
    engineRef.current?.continueAfterStage();
    setPhase("playing");
  };

  const restart = () => setRunId((n) => n + 1);

  const hpPct = hud ? Math.max(0, (hud.hp / hud.maxHp) * 100) : 100;
  const xpPct = hud ? (hud.xp / hud.xpToNext) * 100 : 0;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#0b1020] select-none">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* Top HUD */}
      {hud && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-3 text-white">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-black/50 px-3 py-1 text-sm font-black tracking-wide">
                STAGE {hud.stage} · {hud.stageName}
              </span>
              <span className="rounded-lg bg-black/50 px-3 py-1 text-xs font-bold text-slate-300">
                ⏱ {fmtTime(hud.time)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-black/50 px-3 py-1 text-sm font-black text-yellow-300">
                {hud.score.toLocaleString()} 점
              </span>
              <span className="rounded-lg bg-black/50 px-3 py-1 text-xs font-bold text-slate-300">
                ☠ {hud.kills}
              </span>
            </div>
          </div>

          {/* HP + XP bars */}
          <div className="flex flex-col gap-1.5">
            <div className="h-4 w-full overflow-hidden rounded-full bg-black/50 ring-1 ring-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-red-600 to-rose-400 transition-[width] duration-150"
                style={{ width: `${hpPct}%` }}
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-sky-500 px-2 py-0.5 text-xs font-black text-white">
                Lv.{hud.level}
              </span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/50 ring-1 ring-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-150"
                  style={{ width: `${xpPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Stage progress */}
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-400">
              {hud.stageProgress >= 1 ? "BOSS" : "진행"}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/40">
              <div
                className={`h-full rounded-full ${hud.stageProgress >= 1 ? "bg-rose-500" : "bg-emerald-400"}`}
                style={{ width: `${hud.stageProgress * 100}%` }}
              />
            </div>
          </div>

          {/* Weapons */}
          <div className="flex flex-wrap gap-1.5">
            {hud.weapons.map((w) => (
              <span
                key={w.id}
                className="rounded-md bg-black/50 px-2 py-1 text-xs font-bold text-white ring-1 ring-white/10"
                title={w.name}
              >
                {w.icon} {w.level}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Controls hint */}
      {hud && phase === "playing" && hud.time < 6 && (
        <div className="pointer-events-none absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/60 px-4 py-2 text-sm font-bold text-white">
          WASD 또는 방향키로 이동 · 무기는 자동 발사
        </div>
      )}

      {/* Level up */}
      {phase === "levelup" && (
        <Overlay>
          <p className="text-center text-sm font-black uppercase tracking-[0.3em] text-sky-400">
            Level Up
          </p>
          <h2 className="mt-1 text-center text-3xl font-black text-white">강화를 선택하세요</h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {options.map((o) => (
              <button
                key={o.id}
                onClick={() => pickUpgrade(o)}
                className={`flex flex-col items-start gap-2 rounded-2xl border-2 bg-slate-900/80 p-4 text-left transition-all hover:scale-[1.03] ${rarityRing[o.rarity]}`}
              >
                <span className="text-3xl">{o.icon}</span>
                <span className="text-base font-black text-white">{o.title}</span>
                <span className="text-xs font-medium leading-5 text-slate-300">{o.description}</span>
                <span className="mt-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                  {o.rarity}
                </span>
              </button>
            ))}
          </div>
        </Overlay>
      )}

      {/* Stage clear */}
      {phase === "stageclear" && (
        <Overlay>
          <p className="text-center text-sm font-black uppercase tracking-[0.3em] text-emerald-400">
            Stage Clear
          </p>
          <h2 className="mt-2 text-center text-4xl font-black text-white">
            스테이지 {clearedStage} 클리어!
          </h2>
          <p className="mt-3 text-center text-slate-300">
            보스를 처치했습니다. 다음은{" "}
            <span className="font-black text-white">
              스테이지 {clearedStage + 1} · {STAGES[clearedStage]?.name}
            </span>
          </p>
          <div className="mt-6 flex justify-center">
            <button
              onClick={continueStage}
              className="rounded-full bg-emerald-500 px-8 py-3 text-lg font-black text-white transition-all hover:bg-emerald-400"
            >
              계속 →
            </button>
          </div>
        </Overlay>
      )}

      {/* Game over / victory */}
      {phase === "over" && result && (
        <Overlay>
          <h2
            className={`text-center text-4xl font-black ${result.victory ? "text-yellow-300" : "text-rose-400"}`}
          >
            {result.victory ? "🏆 승리!" : "게임 오버"}
          </h2>
          <p className="mt-1 text-center text-slate-300">
            {result.victory
              ? `${displayName}님, 모든 스테이지를 정복했습니다!`
              : `${displayName}님의 도전이 끝났습니다.`}
          </p>

          <div className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-3 text-center">
            <Stat label="점수" value={result.score.toLocaleString()} accent />
            <Stat label="도달 스테이지" value={String(result.stage)} />
            <Stat label="처치 수" value={result.kills.toLocaleString()} />
            <Stat label="생존 시간" value={fmtTime(result.duration)} />
          </div>

          <p
            className={`mt-4 text-center text-sm font-bold ${
              submitState === "error" ? "text-rose-400"
              : submitState === "saved" ? "text-emerald-400"
              : "text-slate-400"
            }`}
          >
            {submitState === "saving" ? "점수 저장 중..." : submitMsg}
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              onClick={restart}
              className="rounded-full bg-sky-500 px-7 py-3 text-base font-black text-white transition-all hover:bg-sky-400"
            >
              다시 도전
            </button>
            <button
              onClick={onExit}
              className="rounded-full bg-white/10 px-7 py-3 text-base font-black text-white transition-all hover:bg-white/20"
            >
              메뉴로
            </button>
          </div>
        </Overlay>
      )}

      {/* Exit button while playing */}
      {phase === "playing" && (
        <button
          onClick={onExit}
          className="absolute right-3 bottom-3 z-10 rounded-lg bg-black/50 px-3 py-1.5 text-xs font-bold text-slate-300 hover:bg-black/70 hover:text-white"
        >
          나가기
        </button>
      )}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-3xl border border-white/10 bg-slate-950/90 p-6 sm:p-8">
        {children}
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-2xl bg-white/5 p-4">
      <div className={`text-2xl font-black ${accent ? "text-yellow-300" : "text-white"}`}>{value}</div>
      <div className="mt-1 text-xs font-bold text-slate-400">{label}</div>
    </div>
  );
}
