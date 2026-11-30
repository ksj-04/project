// 게임(클라이언트)에서 쓰는 번역 사전을 하나로 합친다. 영역별 파일로 나눈 건 편집 충돌을 줄이기 위해서일 뿐, 키는 전역으로 공유된다.
// core(공용 용어집)를 마지막에 합쳐 용어 번역이 항상 우선하게 한다.
// 안내 페이지(/about 등) 본문 사전(pages1·pages2)은 서버에서만 쓰므로 여기 넣지 않는다 → lib/i18n/server.ts
import type { Dict } from "../core";
import shell from "./shell";
import traits from "./traits";
import engine from "./engine";
import hud from "./hud";
import guide from "./guide";
import meta from "./meta";
import app from "./app";
import core from "./core";

export const DICT: Dict = { ...shell, ...traits, ...engine, ...hud, ...guide, ...meta, ...app, ...core };
