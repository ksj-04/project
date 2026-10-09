// 캐릭터 3D 모델 빌더 — 엔진(인게임)과 메뉴 프리뷰에서 공용으로 사용.
// 능력(ability) id 별로 실루엣/피부/의상/머리장식/든 도구가 모두 다르다.
import * as THREE from "three";

export interface CharLook {
  skin: number; cloth: number; cloth2: number; accent: number; hair: number;
  build: "muscle" | "mage" | "slim"; head: string; item: string; cape?: number; metal?: number;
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
    knight:    { cloth: 0x9aa7b8, cloth2: 0x5a6b80, accent: 0xffcf4d, build: "muscle", head: "helmet", item: "sword", metal: 0.5 },
    skiskel:   { skin: 0xe9edf2, cloth: 0x6fa8d8, cloth2: 0x3f6f9f, accent: 0xbfe0ff, hair: 0xffffff, build: "slim", head: "skull", item: "none" },
    archer:    { skin: 0xd6a77a, cloth: 0x3f7a39, cloth2: 0x285224, accent: 0x8a5a33, hair: 0x4a3220, build: "slim", head: "hood", item: "bow" },
    herb:      { cloth: 0x6fae55, cloth2: 0x4a7d3a, accent: 0xcdd36a, hair: 0x5a7a3a, build: "slim", head: "hat", item: "none" },
    spirit:    { skin: 0xd8c3e0, cloth: 0x7fd0ff, cloth2: 0x3f8fd0, accent: 0xbfefff, hair: 0xe8f6ff, build: "mage", head: "wizard", item: "staff" },
    miner:     { cloth: 0xc79a53, cloth2: 0x8a6a33, accent: 0xffd34d, build: "muscle", head: "helmet_lamp", item: "pickaxe" },
    assassin:  { skin: 0xb9c3cf, cloth: 0x2b2d3a, cloth2: 0x15151b, accent: 0x7c3aed, hair: 0x111118, build: "slim", head: "hood", item: "dagger" },
    frost:     { skin: 0xdcecff, cloth: 0x8fd4ff, cloth2: 0x3f8fd0, accent: 0xffffff, hair: 0xeaf6ff, build: "mage", head: "wizard", item: "staff" },
    paladin:   { cloth: 0xffe6a3, cloth2: 0xd4a843, accent: 0xfff2c0, build: "muscle", head: "helmet_plume", item: "sword", cape: 0xffd36b, metal: 0.5 },
    plague:    { skin: 0x9bb07a, cloth: 0x3a4636, cloth2: 0x20281e, accent: 0xb7d96a, hair: 0x14160f, build: "mage", head: "beak", item: "none" },
    pyro:      { skin: 0xd6703a, cloth: 0xff7a2a, cloth2: 0xb33a00, accent: 0xffd24a, hair: 0xff5a1a, build: "mage", head: "wizard", item: "staff" },
    brawler:   { skin: 0xd09050, cloth: 0xe0773a, cloth2: 0x8a3a1a, accent: 0xffcf4d, hair: 0x2a1a10, build: "muscle", head: "hair", item: "none" },
    mechanic:  { skin: 0xc7cfd8, cloth: 0x8a94a0, cloth2: 0x4a525c, accent: 0x33c9ff, hair: 0x2a2d33, build: "slim", head: "helmet_visor", item: "wrench", metal: 0.6 },
    chrono:    { cloth: 0x9b8cff, cloth2: 0x5b4bd0, accent: 0xbfb0ff, hair: 0x6a5acd, build: "mage", head: "hood", item: "staff" },
    onepunch:  { skin: 0xf0c89a, cloth: 0xf2c84b, cloth2: 0xd44a2a, accent: 0xffffff, hair: 0xf0c89a, build: "muscle", head: "bald", item: "none", cape: 0xd44a2a },
    bloodmage: { skin: 0xc98f8f, cloth: 0x6b2b3a, cloth2: 0x3a1420, accent: 0xff2a4a, hair: 0x1a1016, build: "mage", head: "hood", item: "staff" },
    void:      { skin: 0x5a4a7a, cloth: 0x6b3bff, cloth2: 0x2a1060, accent: 0xcbb3ff, hair: 0x1a0a2a, build: "mage", head: "crown", item: "staff" },
    duality:   { skin: 0xd6b86a, cloth: 0xffd36b, cloth2: 0x3a2a6a, accent: 0xffffff, hair: 0xffd84d, build: "muscle", head: "halo", item: "none", cape: 0xff5a2a },
  };
  return { ...base, ...(table[a] ?? {}) };
}

function addHead(body: THREE.Group, L: CharLook, y: number, hairM: THREE.Material, accent: THREE.Material, cloth2: THREE.Material, dark: THREE.Material) {
  const metalM = new THREE.MeshStandardMaterial({ color: L.cloth2, metalness: 0.6, roughness: 0.35 });
  const coneMat = new THREE.MeshStandardMaterial({ color: L.cloth, roughness: 0.7 });
  const hoodMat = new THREE.MeshStandardMaterial({ color: L.cloth2, roughness: 0.75 });
  const h = L.head;
  if (h === "hair") {
    const hcap = mk(new THREE.SphereGeometry(0.29, 16, 16), hairM, 0, y + 0.08, -0.03); hcap.scale.set(1.02, 0.72, 1.02); body.add(hcap);
    const quiff = mk(new THREE.BoxGeometry(0.32, 0.16, 0.2), hairM, 0, y + 0.16, 0.12); quiff.rotation.x = -0.4; body.add(quiff);
    body.add(mk(new THREE.BoxGeometry(0.1, 0.22, 0.32), hairM, -0.26, y + 0.02, -0.02));
    body.add(mk(new THREE.BoxGeometry(0.1, 0.22, 0.32), hairM, 0.26, y + 0.02, -0.02));
  } else if (h === "helmet" || h === "helmet_plume" || h === "helmet_lamp" || h === "helmet_visor") {
    body.add(mk(new THREE.SphereGeometry(0.3, 16, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), metalM, 0, y + 0.05, 0));
    body.add(mk(new THREE.BoxGeometry(0.5, 0.05, 0.5), metalM, 0, y + 0.0, 0));
    body.add(mk(new THREE.BoxGeometry(0.07, 0.3, 0.07), metalM, 0, y - 0.04, 0.26));
    if (h === "helmet_visor") body.add(mk(new THREE.BoxGeometry(0.42, 0.09, 0.05), accent, 0, y + 0.02, 0.25));
    if (h === "helmet_plume") body.add(mk(new THREE.ConeGeometry(0.08, 0.42, 8), accent, 0, y + 0.44, -0.04));
    if (h === "helmet_lamp") body.add(mk(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 10), accent, 0, y + 0.14, 0.28));
  } else if (h === "hat") {
    body.add(mk(new THREE.CylinderGeometry(0.46, 0.5, 0.05, 16), hairM, 0, y + 0.12, 0));
    body.add(mk(new THREE.CylinderGeometry(0.2, 0.24, 0.22, 14), hairM, 0, y + 0.23, 0));
  } else if (h === "wizard") {
    body.add(mk(new THREE.CylinderGeometry(0.34, 0.4, 0.06, 16), cloth2, 0, y + 0.14, 0));
    const cone = mk(new THREE.ConeGeometry(0.25, 0.6, 16), coneMat, 0, y + 0.46, -0.02); cone.rotation.x = 0.1; body.add(cone);
    body.add(mk(new THREE.SphereGeometry(0.06, 10, 10), accent, 0, y + 0.74, 0.04));
  } else if (h === "hood") {
    const hood = mk(new THREE.SphereGeometry(0.33, 16, 16, 0, Math.PI * 2, 0, Math.PI * 0.72), hoodMat, 0, y + 0.05, -0.02); hood.scale.set(1.05, 1.1, 1.14); body.add(hood);
    body.add(mk(new THREE.BoxGeometry(0.3, 0.22, 0.02), dark, 0, y - 0.02, 0.215));
    body.add(mk(new THREE.SphereGeometry(0.035, 8, 8), accent, -0.08, y, 0.23));
    body.add(mk(new THREE.SphereGeometry(0.035, 8, 8), accent, 0.08, y, 0.23));
  } else if (h === "beak") {
    body.add(mk(new THREE.SphereGeometry(0.3, 16, 16, 0, Math.PI * 2, 0, Math.PI * 0.72), hoodMat, 0, y + 0.06, -0.02));
    const beak = mk(new THREE.ConeGeometry(0.1, 0.34, 10), accent, 0, y - 0.03, 0.26); beak.rotation.x = Math.PI / 2; body.add(beak);
    body.add(mk(new THREE.SphereGeometry(0.06, 10, 10), accent, -0.1, y + 0.05, 0.19));
    body.add(mk(new THREE.SphereGeometry(0.06, 10, 10), accent, 0.1, y + 0.05, 0.19));
  } else if (h === "crown") {
    const hcap = mk(new THREE.SphereGeometry(0.29, 16, 16), hairM, 0, y + 0.06, -0.03); hcap.scale.set(1.02, 0.72, 1.02); body.add(hcap);
    body.add(mk(new THREE.CylinderGeometry(0.26, 0.26, 0.1, 12), accent, 0, y + 0.22, 0));
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; body.add(mk(new THREE.ConeGeometry(0.05, 0.14, 6), accent, Math.cos(a) * 0.24, y + 0.32, Math.sin(a) * 0.24)); }
  } else if (h === "halo") {
    const hcap = mk(new THREE.SphereGeometry(0.29, 16, 16), hairM, 0, y + 0.08, -0.03); hcap.scale.set(1.02, 0.72, 1.02); body.add(hcap);
    const quiff = mk(new THREE.BoxGeometry(0.32, 0.16, 0.2), hairM, 0, y + 0.16, 0.12); quiff.rotation.x = -0.4; body.add(quiff);
    const halo = mk(new THREE.TorusGeometry(0.26, 0.03, 8, 20), new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xffcf4d, emissiveIntensity: 1.2 }), 0, y + 0.44, 0); halo.rotation.x = Math.PI / 2; body.add(halo);
  }
}

function addItem(arm: THREE.Group, item: string, accent: THREE.Material, dark: THREE.Material) {
  if (item === "none") return;
  const steel = new THREE.MeshStandardMaterial({ color: 0xcfd6de, metalness: 0.6, roughness: 0.3 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 });
  const g = new THREE.Group(); g.position.set(0, -0.9, 0.08);
  if (item === "sword") { g.add(mk(new THREE.BoxGeometry(0.06, 0.7, 0.02), steel, 0, 0.32, 0)); g.add(mk(new THREE.BoxGeometry(0.24, 0.06, 0.06), accent, 0, 0.0, 0)); g.add(mk(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 8), wood, 0, -0.12, 0)); }
  else if (item === "dagger") { g.add(mk(new THREE.ConeGeometry(0.05, 0.28, 6), steel, 0, 0.16, 0)); g.add(mk(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), dark, 0, -0.02, 0)); }
  else if (item === "staff") { g.add(mk(new THREE.CylinderGeometry(0.035, 0.035, 0.98, 8), wood, 0, 0.22, 0)); g.add(mk(new THREE.SphereGeometry(0.1, 12, 12), accent, 0, 0.74, 0)); }
  else if (item === "bow") { const b = mk(new THREE.TorusGeometry(0.3, 0.03, 8, 16, Math.PI * 1.25), wood, 0, 0.1, 0); b.rotation.z = Math.PI / 2; g.add(b); }
  else if (item === "pickaxe") { g.add(mk(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 8), wood, 0, 0.26, 0)); const hh = mk(new THREE.BoxGeometry(0.42, 0.07, 0.07), steel, 0, 0.58, 0); hh.rotation.z = 0.12; g.add(hh); }
  else if (item === "wrench") { g.add(mk(new THREE.BoxGeometry(0.07, 0.5, 0.05), steel, 0, 0.24, 0)); g.add(mk(new THREE.TorusGeometry(0.08, 0.03, 6, 12), steel, 0, 0.5, 0)); }
  arm.add(g);
}

// 캐릭터 모델 생성 (툰 변환은 호출자가 수행)
export function buildCharacterModel(ability: string, color?: number): CharModel {
  const group = new THREE.Group();
  const body = new THREE.Group(); group.add(body);
  const L = charLook(ability, color);
  const skin = new THREE.MeshStandardMaterial({ color: L.skin, roughness: 0.55 });
  const skinD = new THREE.MeshStandardMaterial({ color: tint(L.skin, 0.86), roughness: 0.6 });
  const cloth = new THREE.MeshStandardMaterial({ color: L.cloth, roughness: 0.7, metalness: L.metal ?? 0 });
  const cloth2 = new THREE.MeshStandardMaterial({ color: L.cloth2, roughness: 0.65, metalness: L.metal ?? 0 });
  const accent = new THREE.MeshStandardMaterial({ color: L.accent, metalness: 0.5, roughness: 0.3 });
  const hairM = new THREE.MeshStandardMaterial({ color: L.hair, roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15151b, roughness: 0.6 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x23242a, roughness: 0.6 });
  const slim = L.build !== "muscle";
  const y = 1.98;

  if (L.build === "muscle") {
    body.add(mk(new THREE.BoxGeometry(0.78, 0.52, 0.42), cloth, 0, 1.4, 0));
    body.add(mk(new THREE.SphereGeometry(0.2, 14, 14), cloth, -0.18, 1.46, 0.2));
    body.add(mk(new THREE.SphereGeometry(0.2, 14, 14), cloth, 0.18, 1.46, 0.2));
    body.add(mk(new THREE.BoxGeometry(0.5, 0.46, 0.38), cloth2, 0, 1.02, 0.02));
    body.add(mk(new THREE.SphereGeometry(0.24, 12, 12), skin, -0.46, 1.56, 0));
    body.add(mk(new THREE.SphereGeometry(0.24, 12, 12), skin, 0.46, 1.56, 0));
    body.add(mk(new THREE.BoxGeometry(0.62, 0.14, 0.42), accent, 0, 0.8, 0));
    body.add(mk(new THREE.BoxGeometry(0.64, 0.4, 0.44), cloth2, 0, 0.62, 0));
  } else {
    body.add(mk(new THREE.BoxGeometry(0.54, 0.62, 0.34), cloth, 0, 1.3, 0));
    body.add(mk(new THREE.SphereGeometry(0.15, 12, 12), cloth, -0.31, 1.5, 0));
    body.add(mk(new THREE.SphereGeometry(0.15, 12, 12), cloth, 0.31, 1.5, 0));
    body.add(mk(new THREE.BoxGeometry(0.48, 0.1, 0.36), accent, 0, 1.0, 0));
    if (L.build === "mage") {
      body.add(mk(new THREE.CylinderGeometry(0.3, 0.62, 0.95, 16), cloth, 0, 0.5, 0));
      body.add(mk(new THREE.CylinderGeometry(0.3, 0.64, 0.14, 16), cloth2, 0, 0.06, 0));
    } else {
      body.add(mk(new THREE.BoxGeometry(0.48, 0.34, 0.34), cloth2, 0, 0.78, 0));
    }
  }

  if (L.cape != null) {
    const capeM = new THREE.MeshStandardMaterial({ color: L.cape, roughness: 0.7, side: THREE.DoubleSide });
    const cape = mk(new THREE.BoxGeometry(0.66, 1.0, 0.05), capeM, 0, 1.2, -0.26); cape.rotation.x = 0.12; body.add(cape);
  }

  body.add(mk(new THREE.CylinderGeometry(0.12, 0.16, 0.16, 10), skin, 0, 1.76, 0));
  const headSkin = L.head === "skull" ? new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.5 }) : skin;
  const head = mk(new THREE.SphereGeometry(0.27, 18, 18), headSkin, 0, y, 0); head.scale.set(0.98, 1.02, 0.96); body.add(head);
  if (L.head === "skull") {
    body.add(mk(new THREE.SphereGeometry(0.06, 8, 8), dark, -0.1, y + 0.02, 0.22));
    body.add(mk(new THREE.SphereGeometry(0.06, 8, 8), dark, 0.1, y + 0.02, 0.22));
    body.add(mk(new THREE.BoxGeometry(0.14, 0.05, 0.04), dark, 0, y - 0.13, 0.24));
  } else if (L.head !== "beak" && L.head !== "hood") {
    body.add(mk(new THREE.SphereGeometry(0.04, 8, 8), dark, -0.1, y, 0.24));
    body.add(mk(new THREE.SphereGeometry(0.04, 8, 8), dark, 0.1, y, 0.24));
    body.add(mk(new THREE.BoxGeometry(0.12, 0.03, 0.04), dark, 0, y - 0.12, 0.25));
  }
  addHead(body, L, y, hairM, accent, cloth2, dark);

  const au = slim ? 0.13 : 0.16, al = slim ? 0.11 : 0.14;
  const shoulderY = slim ? 1.5 : 1.56, shoulderX = slim ? 0.33 : 0.48;
  const sleeve = L.build === "mage" ? cloth : skin;
  const arm = (side: number) => {
    const pv = new THREE.Group(); pv.position.set(side * shoulderX, shoulderY, 0);
    pv.add(mk(new THREE.CapsuleGeometry(au, 0.36, 6, 10), sleeve, 0, -0.26, 0));
    pv.add(mk(new THREE.CapsuleGeometry(al, 0.34, 6, 10), skinD, 0, -0.6, 0.02));
    pv.add(mk(new THREE.SphereGeometry(slim ? 0.12 : 0.15, 12, 12), skin, 0, -0.86, 0.04));
    body.add(pv); return pv;
  };
  const armL = arm(-1), armR = arm(1);

  const legCloth = L.build === "mage" ? cloth2 : cloth;
  const leg = (side: number) => {
    const pv = new THREE.Group(); pv.position.set(side * 0.2, 0.95, 0);
    const len = L.build === "mage" ? 0.22 : 0.42;
    pv.add(mk(new THREE.CapsuleGeometry(slim ? 0.14 : 0.17, len, 6, 10), legCloth, 0, -0.3, 0));
    if (L.build !== "mage") pv.add(mk(new THREE.CapsuleGeometry(0.13, 0.38, 6, 10), skin, 0, -0.64, 0));
    pv.add(mk(new THREE.BoxGeometry(0.22, 0.16, 0.4), boot, 0, L.build === "mage" ? -0.56 : -0.9, 0.07));
    body.add(pv); return pv;
  };
  const legL = leg(-1), legR = leg(1);

  addItem(armR, L.item, accent, dark);
  return { group, body, armL, armR, legL, legR };
}
