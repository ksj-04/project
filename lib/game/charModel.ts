// 캐릭터 3D 모델 빌더 — 엔진(인게임)과 메뉴 프리뷰에서 공용으로 사용.
// 능력(ability) id 별로 실루엣/피부/의상/머리장식/든 도구가 모두 다르다.
import * as THREE from "three";

export interface CharLook {
  skin: number; cloth: number; cloth2: number; accent: number; hair: number;
  build: "muscle" | "mage" | "slim"; head: string; item: string; offhand?: string; cape?: number; metal?: number;
  glove?: number; boot?: number; // 장갑/부츠 색 (없으면 피부/기본 어두운색)
}
export interface CharModel { group: THREE.Group; body: THREE.Group; armL: THREE.Group; armR: THREE.Group; legL: THREE.Group; legR: THREE.Group; }

function tint(hex: number, f: number): number {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * f));
  const b = Math.min(255, Math.round((hex & 255) * f));
  return (r << 16) | (g << 8) | b;
}
function mk(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m;
}

export function charLook(a: string, playerColor?: number): CharLook {
  const base: CharLook = { skin: 0xcf9b6e, cloth: playerColor ?? 0x7a3b2a, cloth2: 0x3a2a1a, accent: 0xffcf4d, hair: 0x241b12, build: "muscle", head: "hair", item: "none" };
  const table: Record<string, Partial<CharLook>> = {
    knight:    { cloth: 0x9aa7b8, cloth2: 0x5a6b80, accent: 0xffcf4d, build: "muscle", head: "helmet", item: "sword", offhand: "shield", metal: 0.5, glove: 0x7c8795, boot: 0x4e5d70 },
    skiskel:   { skin: 0xe9edf2, cloth: 0x6fa8d8, cloth2: 0x3f6f9f, accent: 0xbfe0ff, hair: 0xffffff, build: "slim", head: "skull", item: "none", glove: 0xe9edf2, boot: 0x3f6f9f },
    archer:    { skin: 0xd6a77a, cloth: 0x3f7a39, cloth2: 0x285224, accent: 0x8a5a33, hair: 0x4a3220, build: "slim", head: "hood", item: "bow", glove: 0x5a3a22, boot: 0x3a2a18 },
    herb:      { cloth: 0x6fae55, cloth2: 0x4a7d3a, accent: 0xcdd36a, hair: 0x5a7a3a, build: "slim", head: "hat", item: "none", glove: 0x4a7d3a, boot: 0x5a3a22 },
    spirit:    { skin: 0xd8c3e0, cloth: 0x7fd0ff, cloth2: 0x3f8fd0, accent: 0xbfefff, hair: 0xe8f6ff, build: "mage", head: "wizard", item: "staff", boot: 0x3f8fd0 },
    miner:     { cloth: 0xc79a53, cloth2: 0x8a6a33, accent: 0xffd34d, build: "muscle", head: "helmet_lamp", item: "pickaxe", glove: 0x8a6a33, boot: 0x4a3420 },
    assassin:  { skin: 0xb9c3cf, cloth: 0x2b2d3a, cloth2: 0x15151b, accent: 0x7c3aed, hair: 0x111118, build: "slim", head: "hood", item: "dagger", glove: 0x15151b, boot: 0x111118 },
    frost:     { skin: 0xdcecff, cloth: 0x8fd4ff, cloth2: 0x3f8fd0, accent: 0xffffff, hair: 0xeaf6ff, build: "mage", head: "wizard", item: "staff", boot: 0x3f8fd0 },
    paladin:   { cloth: 0xffe6a3, cloth2: 0xd4a843, accent: 0xfff2c0, build: "muscle", head: "helmet_plume", item: "sword", offhand: "shield", cape: 0xffd36b, metal: 0.5, glove: 0xd4a843, boot: 0xb88a2e },
    plague:    { skin: 0x9bb07a, cloth: 0x3a4636, cloth2: 0x20281e, accent: 0xb7d96a, hair: 0x14160f, build: "mage", head: "beak", item: "none", boot: 0x20281e },
    pyro:      { skin: 0xd6703a, cloth: 0xff7a2a, cloth2: 0xb33a00, accent: 0xffd24a, hair: 0xff5a1a, build: "mage", head: "wizard", item: "staff", boot: 0xb33a00 },
    brawler:   { skin: 0xd09050, cloth: 0xe0773a, cloth2: 0x8a3a1a, accent: 0xffcf4d, hair: 0x2a1a10, build: "muscle", head: "hair", item: "none", glove: 0x8a3a1a, boot: 0x2a1a10 },
    mechanic:  { skin: 0xc7cfd8, cloth: 0x8a94a0, cloth2: 0x4a525c, accent: 0x33c9ff, hair: 0x2a2d33, build: "slim", head: "helmet_visor", item: "wrench", metal: 0.6, glove: 0x4a525c, boot: 0x3a414a },
    chrono:    { cloth: 0x9b8cff, cloth2: 0x5b4bd0, accent: 0xbfb0ff, hair: 0x6a5acd, build: "mage", head: "hood", item: "staff", boot: 0x5b4bd0 },
    // 일격의 지배자 — 엠블럼(불꽃 가시 건틀릿)에 맞춘 흑갈색 가죽 격투복 + 청동 건틀릿 + 불씨색 장식(망토 없음)
    onepunch:  { skin: 0xd8a074, cloth: 0x3b2a22, cloth2: 0x221813, accent: 0xff8a2a, hair: 0x17110d, build: "muscle", head: "hair", item: "none", glove: 0xb8873a, boot: 0x2a1d16, metal: 0.12 },
    bloodmage: { skin: 0xc98f8f, cloth: 0x6b2b3a, cloth2: 0x3a1420, accent: 0xff2a4a, hair: 0x1a1016, build: "mage", head: "hood", item: "staff", boot: 0x3a1420 },
    void:      { skin: 0x5a4a7a, cloth: 0x6b3bff, cloth2: 0x2a1060, accent: 0xcbb3ff, hair: 0x1a0a2a, build: "mage", head: "crown", item: "staff", glove: 0x2a1060 },
    rift:      { skin: 0xcdbce0, cloth: 0x5a2b8a, cloth2: 0x2a1046, accent: 0xffd34d, hair: 0x2a0a3a, build: "muscle", head: "crown", item: "sword", cape: 0x7b2bff, metal: 0.45, glove: 0x2a1046, boot: 0x2a1046 },
  };
  return { ...base, ...(table[a] ?? {}) };
}

function addHead(body: THREE.Group, L: CharLook, y: number, hairM: THREE.Material, accent: THREE.Material, cloth2: THREE.Material, dark: THREE.Material) {
  const steelM = new THREE.MeshStandardMaterial({ color: 0xcfd6de, metalness: 0.72, roughness: 0.26 });
  const metalM = new THREE.MeshStandardMaterial({ color: L.cloth2, metalness: 0.7, roughness: 0.3 });
  const coneMat = new THREE.MeshStandardMaterial({ color: L.cloth, roughness: 0.68 });
  const hoodMat = new THREE.MeshStandardMaterial({ color: L.cloth2, roughness: 0.75 });
  const h = L.head;
  if (h === "hair") {
    // 매끄러운 헤어 캡 + 스타일된 앞머리 갈래 + 옆머리
    const cap = mk(new THREE.SphereGeometry(0.3, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.64), hairM, 0, y + 0.03, -0.02); cap.scale.set(1.03, 1.02, 1.05); body.add(cap);
    const fringe: [number, number][] = [[-0.17, -0.55], [-0.06, -0.62], [0.06, -0.6], [0.17, -0.5]];
    for (const [dx, rot] of fringe) { const tuft = mk(new THREE.ConeGeometry(0.07, 0.2, 8), hairM, dx, y + 0.19, 0.13); tuft.rotation.x = rot; body.add(tuft); }
    body.add(mk(new THREE.BoxGeometry(0.09, 0.26, 0.34), hairM, -0.27, y - 0.01, -0.02));
    body.add(mk(new THREE.BoxGeometry(0.09, 0.26, 0.34), hairM, 0.27, y - 0.01, -0.02));
  } else if (h === "helmet" || h === "helmet_plume" || h === "helmet_lamp" || h === "helmet_visor") {
    const dome = mk(new THREE.SphereGeometry(0.3, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.6), steelM, 0, y + 0.05, 0); dome.scale.set(1.05, 1.0, 1.05); body.add(dome);
    body.add(mk(new THREE.TorusGeometry(0.3, 0.035, 10, 26), accent, 0, y + 0.0, 0)); // 테두리 금속띠
    body.add(mk(new THREE.BoxGeometry(0.06, 0.28, 0.08), steelM, 0, y - 0.04, 0.28)); // 코 가리개
    if (h === "helmet_visor") body.add(mk(new THREE.BoxGeometry(0.44, 0.08, 0.05), new THREE.MeshStandardMaterial({ color: 0x33e5ff, emissive: 0x22c9ff, emissiveIntensity: 1.3 }), 0, y + 0.02, 0.27));
    if (h === "helmet_plume") { body.add(mk(new THREE.BoxGeometry(0.05, 0.1, 0.5), metalM, 0, y + 0.42, -0.02)); for (let i = 0; i < 6; i++) body.add(mk(new THREE.ConeGeometry(0.055, 0.22, 6), accent, 0, y + 0.44, -0.2 + i * 0.08)); }
    if (h === "helmet_lamp") { const lamp = mk(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 14), new THREE.MeshStandardMaterial({ color: 0xffe14a, emissive: 0xffcf4d, emissiveIntensity: 1.5 }), 0, y + 0.16, 0.28); lamp.rotation.x = Math.PI / 2; body.add(lamp); }
  } else if (h === "hat") {
    // 밀짚 챙모자
    body.add(mk(new THREE.CylinderGeometry(0.5, 0.56, 0.04, 26), hairM, 0, y + 0.12, 0));
    body.add(mk(new THREE.SphereGeometry(0.25, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), hairM, 0, y + 0.13, 0));
    body.add(mk(new THREE.TorusGeometry(0.21, 0.025, 8, 22), accent, 0, y + 0.16, 0));
  } else if (h === "wizard") {
    // 챙 + 긴 고깔(끝 처짐) + 별 + 삐져나온 머리
    body.add(mk(new THREE.CylinderGeometry(0.35, 0.44, 0.05, 24), cloth2, 0, y + 0.14, 0));
    const cone = mk(new THREE.ConeGeometry(0.26, 0.68, 22), coneMat, 0, y + 0.5, -0.03); cone.rotation.x = 0.14; body.add(cone);
    body.add(mk(new THREE.SphereGeometry(0.05, 12, 12), accent, 0.05, y + 0.82, 0.03));
    body.add(mk(new THREE.BoxGeometry(0.11, 0.1, 0.3), hairM, -0.24, y - 0.03, 0));
    body.add(mk(new THREE.BoxGeometry(0.11, 0.1, 0.3), hairM, 0.24, y - 0.03, 0));
  } else if (h === "hood") {
    const hood = mk(new THREE.SphereGeometry(0.33, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.74), hoodMat, 0, y + 0.05, -0.02); hood.scale.set(1.08, 1.12, 1.16); body.add(hood);
    body.add(mk(new THREE.ConeGeometry(0.13, 0.3, 12), hoodMat, 0, y + 0.24, -0.16)); // 뒤로 뻗은 두건 끝
    body.add(mk(new THREE.CircleGeometry(0.17, 20), dark, 0, y - 0.02, 0.216)); // 그림자 얼굴
    body.add(mk(new THREE.SphereGeometry(0.032, 10, 10), accent, -0.07, y, 0.226)); // 빛나는 눈
    body.add(mk(new THREE.SphereGeometry(0.032, 10, 10), accent, 0.07, y, 0.226));
  } else if (h === "beak") {
    // 역병 의사 — 넓은 챙 + 두건 + 부리 + 둥근 고글
    body.add(mk(new THREE.CylinderGeometry(0.44, 0.48, 0.04, 24), cloth2, 0, y + 0.18, 0));
    body.add(mk(new THREE.CylinderGeometry(0.17, 0.23, 0.2, 18), cloth2, 0, y + 0.28, 0));
    body.add(mk(new THREE.SphereGeometry(0.29, 18, 16, 0, Math.PI * 2, 0, Math.PI * 0.72), hoodMat, 0, y + 0.03, -0.02));
    const beak = mk(new THREE.ConeGeometry(0.1, 0.42, 12), accent, 0, y - 0.06, 0.24); beak.rotation.x = Math.PI / 2 + 0.25; body.add(beak);
    for (const sx of [-0.1, 0.1]) {
      body.add(mk(new THREE.TorusGeometry(0.06, 0.016, 8, 18), dark, sx, y + 0.05, 0.2));
      body.add(mk(new THREE.CircleGeometry(0.05, 16), new THREE.MeshStandardMaterial({ color: 0xbfe0ff, emissive: 0x5a8aff, emissiveIntensity: 0.6 }), sx, y + 0.05, 0.205));
    }
  } else if (h === "crown") {
    const cap = mk(new THREE.SphereGeometry(0.3, 20, 18, 0, Math.PI * 2, 0, Math.PI * 0.62), hairM, 0, y + 0.03, -0.02); cap.scale.set(1.02, 0.82, 1.02); body.add(cap);
    body.add(mk(new THREE.CylinderGeometry(0.28, 0.28, 0.1, 22), accent, 0, y + 0.22, 0));
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; body.add(mk(new THREE.ConeGeometry(0.045, 0.16, 6), accent, Math.cos(a) * 0.26, y + 0.33, Math.sin(a) * 0.26)); }
    body.add(mk(new THREE.SphereGeometry(0.05, 12, 12), new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0xff1744, emissiveIntensity: 1.0 }), 0, y + 0.27, 0.27)); // 이마 보석
  } else if (h === "skull") {
    body.add(mk(new THREE.BoxGeometry(0.17, 0.06, 0.15), new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.5 }), 0, y - 0.2, 0.11)); // 아래턱
  }
}

function addItem(arm: THREE.Group, item: string, accent: THREE.Material, dark: THREE.Material) {
  if (item === "none") return;
  const steel = new THREE.MeshStandardMaterial({ color: 0xd7dde4, metalness: 0.72, roughness: 0.24 });
  const steelDark = new THREE.MeshStandardMaterial({ color: 0xaeb6bf, metalness: 0.6, roughness: 0.34 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffcf4d, metalness: 0.6, roughness: 0.3 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x4a2e18, roughness: 0.8 });
  const gem = new THREE.MeshStandardMaterial({ color: 0x7fe9ff, emissive: 0x33c9ff, emissiveIntensity: 1.1, roughness: 0.2 });
  const g = new THREE.Group(); g.position.set(0, -0.9, 0.08);
  if (item === "sword") {
    g.add(mk(new THREE.BoxGeometry(0.085, 0.72, 0.03), steel, 0, 0.42, 0));           // 날
    g.add(mk(new THREE.BoxGeometry(0.012, 0.72, 0.034), steelDark, 0, 0.42, 0));       // 중앙 홈(풀러)
    const tip = mk(new THREE.ConeGeometry(0.045, 0.14, 4), steel, 0, 0.85, 0); tip.rotation.y = Math.PI / 4; g.add(tip);
    g.add(mk(new THREE.BoxGeometry(0.28, 0.06, 0.07), gold, 0, 0.04, 0));              // 크로스가드
    g.add(mk(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10), grip, 0, -0.1, 0));    // 손잡이
    g.add(mk(new THREE.SphereGeometry(0.045, 12, 12), gold, 0, -0.22, 0));             // 폼멜
  } else if (item === "dagger") {
    g.add(mk(new THREE.ConeGeometry(0.05, 0.34, 6), steel, 0, 0.22, 0));
    g.add(mk(new THREE.BoxGeometry(0.15, 0.04, 0.05), dark, 0, 0.02, 0));
    g.add(mk(new THREE.CylinderGeometry(0.028, 0.028, 0.15, 8), dark, 0, -0.08, 0));
  } else if (item === "staff") {
    g.add(mk(new THREE.CylinderGeometry(0.035, 0.042, 1.0, 10), wood, 0, 0.22, 0));
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; const claw = mk(new THREE.ConeGeometry(0.028, 0.15, 6), gold, Math.cos(a) * 0.09, 0.7, Math.sin(a) * 0.09); claw.rotation.z = -Math.cos(a) * 0.6; claw.rotation.x = Math.sin(a) * 0.6; g.add(claw); } // 발톱 홀더
    g.add(mk(new THREE.SphereGeometry(0.1, 16, 14), gem, 0, 0.76, 0));                 // 마력 보석
  } else if (item === "bow") {
    const b = mk(new THREE.TorusGeometry(0.34, 0.025, 8, 22, Math.PI * 1.3), wood, 0, 0.14, 0); b.rotation.z = Math.PI / 2; g.add(b);
    g.add(mk(new THREE.CylinderGeometry(0.004, 0.004, 0.62, 6), new THREE.MeshStandardMaterial({ color: 0xeeeae0 }), 0, 0.14, -0.02)); // 시위
    const arrow = mk(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), wood, 0, 0.14, 0.05); arrow.rotation.x = Math.PI / 2; g.add(arrow);
    g.add(mk(new THREE.ConeGeometry(0.03, 0.08, 6), steel, 0, 0.14, 0.3)); // 화살촉
  } else if (item === "pickaxe") {
    g.add(mk(new THREE.CylinderGeometry(0.035, 0.035, 0.74, 8), wood, 0, 0.28, 0));
    const head = mk(new THREE.BoxGeometry(0.14, 0.08, 0.08), steel, 0, 0.62, 0); g.add(head);
    const l = mk(new THREE.ConeGeometry(0.05, 0.22, 8), steel, -0.2, 0.62, 0); l.rotation.z = Math.PI / 2 + 0.25; g.add(l);
    const r = mk(new THREE.ConeGeometry(0.05, 0.22, 8), steel, 0.2, 0.62, 0); r.rotation.z = -Math.PI / 2 - 0.25; g.add(r);
  } else if (item === "wrench") {
    g.add(mk(new THREE.BoxGeometry(0.08, 0.5, 0.05), steel, 0, 0.24, 0));
    g.add(mk(new THREE.TorusGeometry(0.09, 0.03, 8, 16, Math.PI * 1.4), steel, 0, 0.5, 0));
    g.add(mk(new THREE.TorusGeometry(0.07, 0.026, 8, 16, Math.PI * 1.4), steel, 0, 0.0, 0));
  } else if (item === "shield") {
    const face = new THREE.MeshStandardMaterial({ color: 0x9aa7b8, metalness: 0.55, roughness: 0.38 });
    const sh = mk(new THREE.CylinderGeometry(0.27, 0.23, 0.06, 6), face, 0, 0.1, 0); sh.rotation.x = Math.PI / 2; g.add(sh);
    g.add(mk(new THREE.TorusGeometry(0.22, 0.022, 8, 6), gold, 0, 0.1, 0.035));         // 테두리
    g.add(mk(new THREE.SphereGeometry(0.055, 12, 12), gold, 0, 0.1, 0.06));             // 중앙 보스
    g.rotation.z = 0.12;
  }
  arm.add(g);
}

// 둥근 모서리의 부드러운 발(부츠) — 박스보다 매끄럽다
function makeFoot(mat: THREE.Material, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group(); g.position.set(x, y, z);
  const heel = mk(new THREE.SphereGeometry(0.14, 12, 12), mat, 0, 0, -0.02); heel.scale.set(1, 0.8, 1.1); g.add(heel);
  const toe = mk(new THREE.CapsuleGeometry(0.12, 0.16, 6, 12), mat, 0, -0.02, 0.14); toe.rotation.x = Math.PI / 2; toe.scale.set(1, 1, 0.8); g.add(toe);
  return g;
}

// 캐릭터 모델 생성 (툰 변환은 호출자가 수행) — 부드러운 캡슐/구 기반의 고퀄 휴머노이드
export function buildCharacterModel(ability: string, color?: number): CharModel {
  const group = new THREE.Group();
  const body = new THREE.Group(); group.add(body);
  const L = charLook(ability, color);
  const skin = new THREE.MeshStandardMaterial({ color: L.skin, roughness: 0.5 });
  const skinD = new THREE.MeshStandardMaterial({ color: tint(L.skin, 0.9), roughness: 0.55 });
  const cloth = new THREE.MeshStandardMaterial({ color: L.cloth, roughness: 0.62, metalness: L.metal ?? 0 });
  const cloth2 = new THREE.MeshStandardMaterial({ color: L.cloth2, roughness: 0.6, metalness: L.metal ?? 0 });
  const accent = new THREE.MeshStandardMaterial({ color: L.accent, metalness: 0.45, roughness: 0.32 });
  const hairM = new THREE.MeshStandardMaterial({ color: L.hair, roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15151b, roughness: 0.6 });
  const bootM = new THREE.MeshStandardMaterial({ color: L.boot ?? 0x26272e, roughness: 0.5, metalness: 0.12 });
  const gloveM = new THREE.MeshStandardMaterial({ color: L.glove ?? L.skin, roughness: 0.5 });
  const build = L.build;
  const muscle = build === "muscle";
  const y = 1.98;

  // ----- 몸통 -----
  if (build === "mage") {
    // 치렁한 로브 (아래로 넓어지는 매끄러운 형태)
    body.add(mk(new THREE.CylinderGeometry(0.27, 0.66, 1.2, 22), cloth, 0, 0.62, 0));
    body.add(mk(new THREE.SphereGeometry(0.28, 18, 16), cloth, 0, 1.28, 0));            // 가슴
    body.add(mk(new THREE.TorusGeometry(0.27, 0.045, 10, 22), accent, 0, 1.08, 0));     // 허리끈
  } else {
    const r = muscle ? 0.34 : 0.27;
    const torso = mk(new THREE.CapsuleGeometry(r, 0.5, 8, 18), cloth, 0, 1.16, 0); torso.scale.set(1.06, 1.02, 0.82); body.add(torso);
    // 가슴/복부 음영 패널
    const chest = mk(new THREE.CapsuleGeometry(r * 0.78, 0.34, 6, 14), cloth2, 0, 1.12, 0.12); chest.scale.set(1.0, 1.0, 0.5); body.add(chest);
    // 벨트 + 버클
    body.add(mk(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 0.13, 22), accent, 0, 0.82, 0));
    body.add(mk(new THREE.BoxGeometry(0.15, 0.11, 0.05), cloth2, 0, 0.82, r * 0.78));
    // 어깨
    const sr = muscle ? 0.21 : 0.16, sx = muscle ? 0.42 : 0.31;
    body.add(mk(new THREE.SphereGeometry(sr, 18, 16), cloth, -sx, 1.5, 0));
    body.add(mk(new THREE.SphereGeometry(sr, 18, 16), cloth, sx, 1.5, 0));
  }

  // ----- 망토 -----
  if (L.cape != null) {
    const capeM = new THREE.MeshStandardMaterial({ color: L.cape, roughness: 0.68, side: THREE.DoubleSide, metalness: 0.04 });
    const cape = mk(new THREE.CylinderGeometry(0.38, 0.6, 1.35, 20, 1, true, Math.PI * 0.72, Math.PI * 0.56), capeM, 0, 1.0, -0.22);
    cape.rotation.x = 0.1; body.add(cape);
    body.add(mk(new THREE.TorusGeometry(0.2, 0.05, 8, 18, Math.PI), capeM, 0, 1.62, -0.06)); // 어깨 깃
  }

  // ----- 목 + 머리 -----
  body.add(mk(new THREE.CylinderGeometry(0.11, 0.14, 0.18, 14), skin, 0, 1.74, 0));
  const headSkin = L.head === "skull" ? new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.5 }) : skin;
  const head = mk(new THREE.SphereGeometry(0.27, 24, 22), headSkin, 0, y, 0); head.scale.set(0.98, 1.05, 0.97); body.add(head);
  if (L.head === "skull") {
    body.add(mk(new THREE.SphereGeometry(0.055, 10, 10), dark, -0.1, y + 0.02, 0.22));
    body.add(mk(new THREE.SphereGeometry(0.055, 10, 10), dark, 0.1, y + 0.02, 0.22));
    body.add(mk(new THREE.BoxGeometry(0.14, 0.05, 0.04), dark, 0, y - 0.13, 0.24));
  } else if (L.head !== "beak" && L.head !== "hood") {
    // 흰자 + 눈동자 (좀 더 또렷한 눈)
    for (const sx of [-0.1, 0.1]) {
      const white = mk(new THREE.SphereGeometry(0.045, 12, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), sx, y + 0.01, 0.235); white.scale.set(1, 1.2, 0.6); body.add(white);
      body.add(mk(new THREE.SphereGeometry(0.022, 10, 10), dark, sx, y + 0.01, 0.265));
      body.add(mk(new THREE.BoxGeometry(0.07, 0.02, 0.02), hairM, sx, y + 0.1, 0.235)); // 눈썹
    }
    body.add(mk(new THREE.BoxGeometry(0.11, 0.025, 0.04), new THREE.MeshStandardMaterial({ color: tint(L.skin, 0.7), roughness: 0.6 }), 0, y - 0.12, 0.25));
  }
  addHead(body, L, y, hairM, accent, cloth2, dark);

  // ----- 팔 (상완=옷, 하완/손=장갑) -----
  const shoulderY = muscle ? 1.54 : 1.48, shoulderX = muscle ? 0.44 : 0.32;
  const au = muscle ? 0.15 : 0.12, al = muscle ? 0.13 : 0.1;
  const arm = (side: number) => {
    const pv = new THREE.Group(); pv.position.set(side * shoulderX, shoulderY, 0);
    pv.add(mk(new THREE.CapsuleGeometry(au, 0.34, 8, 14), cloth, 0, -0.26, 0));           // 상완
    pv.add(mk(new THREE.CapsuleGeometry(al, 0.3, 8, 14), gloveM, 0, -0.58, 0.01));         // 하완(장갑)
    const hand = mk(new THREE.SphereGeometry(muscle ? 0.135 : 0.115, 14, 14), gloveM, 0, -0.8, 0.03); hand.scale.set(1, 1.1, 1); pv.add(hand); // 주먹
    body.add(pv); return pv;
  };
  const armL = arm(-1), armR = arm(1);

  // ----- 다리 (허벅지=옷, 종아리/발=부츠) -----
  const hipX = muscle ? 0.19 : 0.17;
  const leg = (side: number) => {
    const pv = new THREE.Group(); pv.position.set(side * hipX, 0.92, 0);
    if (build === "mage") {
      pv.add(mk(new THREE.CapsuleGeometry(0.14, 0.2, 8, 14), cloth2, 0, -0.26, 0));
      pv.add(makeFoot(bootM, 0, -0.52, 0.04));
    } else {
      pv.add(mk(new THREE.CapsuleGeometry(muscle ? 0.16 : 0.14, 0.34, 8, 14), cloth, 0, -0.3, 0));   // 허벅지
      pv.add(mk(new THREE.CapsuleGeometry(muscle ? 0.135 : 0.12, 0.3, 8, 14), bootM, 0, -0.64, 0));   // 종아리(부츠)
      pv.add(makeFoot(bootM, 0, -0.88, 0.04));
    }
    body.add(pv); return pv;
  };
  const legL = leg(-1), legR = leg(1);

  addItem(armR, L.item, accent, dark);
  if (L.offhand) addItem(armL, L.offhand, accent, dark);
  return { group, body, armL, armR, legL, legR };
}
