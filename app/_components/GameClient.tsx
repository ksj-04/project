"use client";

import { useEffect, useRef, useState } from "react";
import { GameEngine } from "@/lib/game/engine";
import { STAGES } from "@/lib/game/content";
import { computeStats, type CharacterDef, type ClientProfile, type OwnedItem } from "@/lib/game/meta";
import { postJson } from "@/lib/api";
import type { GameResult, HudState, UpgradeOption } from "@/lib/game/types";

type Phase = "playing" | "levelup" | "stageclear" | "over";

interface StageReward {
  gold: number;
  diamond: number;
  firstClear: boolean;
}

const rarityRing: Record<UpgradeOption["rarity"], string> = {
  common: "border-slate-500/70 hover:border-slate-300",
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
  startStage,
  character,
  equipped,
  onExit,
  onReward,
}: {
  displayName: string;
  startStage: number; // 0-based
  character: CharacterDef;
  equipped: OwnedItem[];
  onExit: () => void;
  onReward: (profile: ClientProfile) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [runId, setRunId] = useState(0);

  const [hud, setHud] = useState<HudState | null>(null);
  const [phase, setPhase] = useState<Phase>("playing");
  const [options, setOptions] = useState<UpgradeOption[]>([]);
  const [clearedStage, setClearedStage] = useState(0);
  const [reward, setReward] = useState<StageReward | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [submitMsg, setSubmitMsg] = useState("");

  // Latest-values refs so the game loop is not recreated on every parent render.
  const cfgRef = useRef({ startStage, character, equipped });
  const onRewardRef = useRef(onReward);
  useEffect(() => {
    cfgRef.current = { startStage, character, equipped };
    onRewardRef.current = onReward;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    setHud(null);
    setPhase("playing");
    setResult(null);
    setReward(null);
    setSubmitMsg("");

    const { startStage: ss, character: ch, equipped: eq } = cfgRef.current;
    const stats = computeStats(ch, eq);

    const grantStageReward = async (stageNumber: number) => {
      try {
        const data = await postJson<{ profile: ClientProfile; reward: StageReward }>(
          "/api/stage/clear",
          { stage: stageNumber - 1 }
        );
        setReward(data.reward);
        onRewardRef.current(data.profile);
      } catch {
        /* reward is best-effort; ignore network errors here */
      }
    };

    const submitScore = async (r: GameResult) => {
      try {
        const data = await postJson<{ isNewBest: boolean }>("/api/scores", {
          score: r.score,
          stage: r.stage,
          kills: r.kills,
          duration: r.duration,
        });
        setSubmitMsg(data.isNewBest ? "🎉 최고 점수 갱신! 서버에 저장됨" : "점수가 저장되었습니다");
      } catch (e) {
        setSubmitMsg(e instanceof Error ? e.message : "점수 저장 실패");
      }
    };

    const engine = new GameEngine(
      canvas,
      {
        onHud: (h) => setHud(h),
        onLevelUp: (opts) => {
          setOptions(opts);
          setPhase("levelup");
        },
        onStageClear: (stage) => {
          setClearedStage(stage);
          setReward(null);
          setPhase("stageclear");
          void grantStageReward(stage);
        },
        onGameOver: (r) => {
          setResult(r);
          setPhase("over");
          void submitScore(r);
        },
        onVictory: (r) => {
          setResult(r);
          setPhase("over");
          void grantStageReward(r.stage);
          void submitScore(r);
        },
      },
      {
        startStage: ss,
        stats,
        startWeapon: ch.startWeapon,
        color: ch.color,
        emoji: ch.emoji,
      }
    );
    engineRef.current = engine;
    engine.start();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [runId]);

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

      {hud && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-3 text-white">
            <div className="flex items-center gap-2">
              <span className="rounded-xl bg-black/45 px-3 py-1.5 text-sm font-black tracking-wide backdrop-blur-sm">
                {character.emoji} STAGE {hud.stage}
                <span className="ml-1 text-slate-300">· {hud.stageName}</span>
              </span>
              <span className="rounded-xl bg-black/45 px-3 py-1.5 text-xs font-bold text-slate-300 backdrop-blur-sm">
                ⏱ {fmtTime(hud.time)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-xl bg-black/45 px-3 py-1.5 text-sm font-black text-yellow-300 backdrop-blur-sm">
                {hud.score.toLocaleString()}
              </span>
              <span className="rounded-xl bg-black/45 px-3 py-1.5 text-xs font-bold text-slate-300 backdrop-blur-sm">
                ☠ {hud.kills}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="relative h-5 w-full overflow-hidden rounded-full bg-black/50 ring-1 ring-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-red-600 via-rose-500 to-rose-300 transition-[width] duration-200"
                style={{ width: `${hpPct}%` }}
              />
              <span className="absolute inset-0 flex items-center justify-center text-[11px] font-black text-white drop-shadow">
                {hud.hp} / {hud.maxHp}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-sky-500 px-2 py-0.5 text-xs font-black text-white shadow">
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

          <div className="flex flex-wrap gap-1.5">
            {hud.weapons.map((wp) => (
              <span
                key={wp.id}
                className="rounded-lg bg-black/45 px-2 py-1 text-xs font-bold text-white ring-1 ring-white/10 backdrop-blur-sm"
                title={wp.name}
              >
                {wp.icon}
                <span className="ml-0.5 text-amber-300">{wp.level}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {hud && phase === "playing" && hud.time < 6 && (
        <div className="pointer-events-none absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/60 px-4 py-2 text-sm font-bold text-white backdrop-blur">
          WASD · 방향키로 이동 · 무기는 자동 발사
        </div>
      )}

      {phase === "levelup" && (
        <Overlay>
          <p className="animate-pulse text-center text-sm font-black uppercase tracking-[0.3em] text-sky-400">
            Level Up
          </p>
          <h2 className="mt-1 text-center text-3xl font-black text-white">강화 선택</h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {options.map((o) => (
              <button
                key={o.id}
                onClick={() => pickUpgrade(o)}
                className={`flex flex-col items-start gap-2 rounded-2xl border-2 bg-slate-900/80 p-4 text-left transition-all hover:scale-[1.03] active:scale-95 ${rarityRing[o.rarity]}`}
              >
                <span className="text-3xl">{o.icon}</span>
                <span className="text-base font-black text-white">{o.title}</span>
                <span className="text-xs font-medium leading-5 text-slate-300">{o.description}</span>
                <span className="mt-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-black uppercase text-slate-300">
                  {o.rarity}
                </span>
              </button>
            ))}
          </div>
        </Overlay>
      )}

      {phase === "stageclear" && (
        <Overlay>
          <p className="text-center text-sm font-black uppercase tracking-[0.3em] text-emerald-400">
            Stage Clear
          </p>
          <h2 className="mt-2 text-center text-4xl font-black text-white">
            스테이지 {clearedStage} 클리어!
          </h2>
          <RewardRow reward={reward} />
          <p className="mt-4 text-center text-slate-300">
            다음:{" "}
            <span className="font-black text-white">
              {clearedStage + 1}. {STAGES[clearedStage]?.name}
            </span>
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <button
              onClick={continueStage}
              className="rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 px-8 py-3 text-lg font-black text-white transition-all hover:brightness-110 active:scale-95"
            >
              계속 →
            </button>
            <button
              onClick={onExit}
              className="rounded-full bg-white/10 px-6 py-3 text-lg font-black text-white transition-all hover:bg-white/20"
            >
              나가기
            </button>
          </div>
        </Overlay>
      )}

      {phase === "over" && result && (
        <Overlay>
          <div className="text-center text-5xl">{result.victory ? "🏆" : "💀"}</div>
          <h2
            className={`mt-2 text-center text-4xl font-black ${result.victory ? "text-yellow-300" : "text-rose-400"}`}
          >
            {result.victory ? "승리!" : "게임 오버"}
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

          {result.victory && <RewardRow reward={reward} />}
          {submitMsg && <p className="mt-4 text-center text-sm font-bold text-slate-300">{submitMsg}</p>}

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              onClick={restart}
              className="rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 px-7 py-3 text-base font-black text-white transition-all hover:brightness-110 active:scale-95"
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

      {phase === "playing" && (
        <button
          onClick={onExit}
          className="absolute right-3 bottom-3 z-10 rounded-lg bg-black/50 px-3 py-1.5 text-xs font-bold text-slate-300 backdrop-blur hover:bg-black/70 hover:text-white"
        >
          나가기
        </button>
      )}
    </div>
  );
}

function RewardRow({ reward }: { reward: StageReward | null }) {
  return (
    <div className="mt-5 flex items-center justify-center gap-3">
      <span className="flex items-center gap-1.5 rounded-full bg-amber-500/20 px-4 py-2 text-lg font-black text-amber-300 ring-1 ring-amber-500/40">
        🪙 +{reward ? reward.gold : "…"}
      </span>
      <span className="flex items-center gap-1.5 rounded-full bg-sky-500/20 px-4 py-2 text-lg font-black text-sky-300 ring-1 ring-sky-500/40">
        💎 +{reward ? reward.diamond : "…"}
      </span>
      {reward?.firstClear && (
        <span className="rounded-full bg-fuchsia-500/20 px-3 py-2 text-xs font-black text-fuchsia-300 ring-1 ring-fuchsia-500/40">
          첫 클리어 보너스!
        </span>
      )}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="w-full max-w-2xl rounded-3xl border border-white/10 bg-slate-950/90 p-6 shadow-2xl sm:p-8">
        {children}
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/5">
      <div className={`text-2xl font-black ${accent ? "text-yellow-300" : "text-white"}`}>{value}</div>
      <div className="mt-1 text-xs font-bold text-slate-400">{label}</div>
    </div>
  );
}
