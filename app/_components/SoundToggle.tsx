"use client";

import { useSyncExternalStore } from "react";
import { menuAudio } from "@/lib/game/menuAudio";
import { PlateButton, PlateIcon } from "./hudFrames";

const sub = (cb: () => void) => menuAudio.subscribe(cb);
const get = () => menuAudio.muted;
const getServer = () => false;

// 사운드 켜기/끄기(음악 + 메뉴 효과음 + 게임 효과음) — 상단 바 석판 명판 버튼(음소거 시 흐리게)
export default function SoundToggle() {
  const muted = useSyncExternalStore(sub, get, getServer);
  return <PlateButton icon={<PlateIcon kind="sound" off={muted} />} label={muted ? "음소거" : "사운드"} title={muted ? "사운드 켜기" : "사운드 끄기"} dim={muted} sfx="none" onClick={() => menuAudio.toggleMute()} />;
}
