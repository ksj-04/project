import * as THREE from "three";

// ---------------------------------------------------------------------------
// 군인 — 건쉽 화력 지원(so_l_gunship) 전투기 3D 모델
// - 쌍발 제트 전투 건쉽: 유선형 동체(lathe) + 버블 캐노피 + 후퇴익/LERX + 쌍수직미익(외향 캔트)
//   + 측면 공기흡입구 + 쌍 노즐 애프터버너 + 날개 하부 미사일 + 좌측 6연장 개틀링 + 105mm 곡사포
// - 패널 라인/리벳 캔버스 텍스처로 금속 외피 디테일
// - 지오메트리/재질/텍스처는 모듈 단위로 1회 생성해 재사용(트레잇 재획득·vfx.clear 재생성에도 재컴파일 없음)
// - 모델 정면 +Z, 위 +Y. 좌측(-X)이 사격면(선회 중심 쪽)
// ---------------------------------------------------------------------------

export interface GunshipParts {
  grp: THREE.Group;          // 위치·요(yaw) 루트 (rotation.order = "YXZ")
  body: THREE.Group;         // 뱅크(roll)·피치 제어용
  gunSpin: THREE.Group;      // 개틀링 회전 뭉치
  gunMuzzle: THREE.Object3D; // 개틀링 포구
  cannon: THREE.Group;       // 105mm 포신(반동용)
  cannonMuzzle: THREE.Object3D;
  flames: THREE.Mesh[];      // 애프터버너 화염(깜빡임)
  nozzles: THREE.Object3D[]; // 노즐 끝(배기 파티클 위치)
  wingtips: THREE.Object3D[];// 날개 끝(비행운 위치)
  strobes: THREE.Mesh[];     // 꼬리 충돌방지등
  spin: number;              // 개틀링 현재 회전 속도
  recoil: number;            // 포 반동 0..1
}

let G: Record<string, THREE.BufferGeometry> | null = null;
let M: Record<string, THREE.Material> | null = null;

const noOutline = <T extends THREE.Material>(m: T) => { m.userData.outlineParameters = { visible: false }; return m; };

// 패널 라인·리벳·미세 얼룩 외피 텍스처
function panelTexture(): THREE.Texture {
  const S = 512; const cv = document.createElement("canvas"); cv.width = S; cv.height = S;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#8d96a0"; g.fillRect(0, 0, S, S);
  // 미세 얼룩(웨더링)
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 2 + Math.random() * 10;
    g.fillStyle = `rgba(${Math.random() < 0.5 ? "40,46,54" : "190,198,206"},${0.03 + Math.random() * 0.05})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // 톤이 살짝 다른 패널들
  for (let i = 0; i < 26; i++) {
    const w = 40 + Math.random() * 120, h = 30 + Math.random() * 90, x = Math.random() * S, y = Math.random() * S;
    g.fillStyle = `rgba(${Math.random() < 0.5 ? "60,68,78" : "170,178,188"},0.12)`; g.fillRect(x, y, w, h);
  }
  // 패널 라인
  g.strokeStyle = "rgba(28,32,38,0.75)"; g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) { const y = (i / 8) * S + (i % 2 ? 6 : 0); g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
  for (let r = 0; r < 8; r++) for (let k = 0; k < 3; k++) {
    const x = Math.random() * S, y0 = (r / 8) * S; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + S / 8); g.stroke();
  }
  // 리벳
  g.fillStyle = "rgba(30,34,40,0.55)";
  for (let i = 0; i <= 8; i++) for (let x = 4; x < S; x += 11) { g.fillRect(x, (i / 8) * S + 5, 1.6, 1.6); }
  // 정비 해치
  g.strokeStyle = "rgba(24,28,34,0.8)"; g.lineWidth = 1.5;
  for (let i = 0; i < 7; i++) { const x = Math.random() * (S - 40), y = Math.random() * (S - 30); g.strokeRect(x, y, 22 + Math.random() * 20, 14 + Math.random() * 14); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// XZ 평면 다각형 → 두께 있는 판(날개류). pts: [x, z] (위에서 본 형상)
function wingGeo(pts: [number, number][], thick: number): THREE.BufferGeometry {
  const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.45, bevelSize: 0.05, bevelSegments: 2, curveSegments: 4 });
  g.rotateX(Math.PI / 2); // shape y → +z, 두께는 -y 방향
  g.translate(0, thick * 0.5, 0);
  g.computeVertexNormals();
  return g;
}
// 측면 다각형(수직미익). pts: [z, y]
function finGeo(pts: [number, number][], thick: number): THREE.BufferGeometry {
  const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.4, bevelSize: 0.04, bevelSegments: 2, curveSegments: 4 });
  g.rotateY(-Math.PI / 2); // shape x → +z
  g.translate(thick * 0.5, 0, 0);
  g.computeVertexNormals();
  return g;
}

function geos() {
  if (G) return G;
  // 동체: 축(Y)을 따라 도는 단면 반경 프로파일 → +Z 로 눕힘, 위아래 납작
  const prof: [number, number][] = [[0.001, 3.95], [0.1, 3.75], [0.24, 3.35], [0.4, 2.7], [0.54, 1.9], [0.63, 1.0], [0.68, 0.1], [0.68, -1.0], [0.64, -2.0], [0.56, -2.8], [0.5, -3.25]];
  // Lathe는 y 오름차순이어야 법선이 바깥을 향함(내림차순이면 면이 뒤집혀 검게 보임)
  const fuse = new THREE.LatheGeometry(prof.slice().reverse().map(([r, y]) => new THREE.Vector2(r, y)), 40);
  fuse.rotateX(Math.PI / 2); fuse.scale(1.12, 0.78, 1);
  const spine = new THREE.SphereGeometry(1, 28, 14); spine.scale(0.36, 0.26, 2.4);
  const canopy = new THREE.SphereGeometry(1, 36, 16, 0, Math.PI * 2, 0, Math.PI / 2); canopy.scale(0.33, 0.4, 1.15);
  const frame = new THREE.TorusGeometry(1, 0.06, 6, 30, Math.PI); frame.scale(0.34, 0.4, 1);
  const wingR = wingGeo([[0.5, 1.0], [4.4, -1.45], [4.45, -1.95], [0.5, -2.45]], 0.1);
  const wingL = wingGeo([[-0.5, 1.0], [-0.5, -2.45], [-4.45, -1.95], [-4.4, -1.45]], 0.1);
  const lerxR = wingGeo([[0.45, 2.5], [0.95, 0.5], [0.5, 0.5]], 0.06);
  const lerxL = wingGeo([[-0.45, 2.5], [-0.5, 0.5], [-0.95, 0.5]], 0.06);
  const stabR = wingGeo([[0.45, -2.45], [2.2, -3.35], [2.25, -3.75], [0.45, -3.55]], 0.07);
  const stabL = wingGeo([[-0.45, -2.45], [-0.45, -3.55], [-2.25, -3.75], [-2.2, -3.35]], 0.07);
  const fin = finGeo([[-1.85, 0], [-3.05, 1.8], [-3.5, 1.82], [-3.55, 0]], 0.08);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const intake = new THREE.CylinderGeometry(0.3, 0.34, 2.2, 6, 1); intake.rotateX(Math.PI / 2); intake.scale(1, 1.25, 1);
  const intakeMouth = new THREE.CircleGeometry(0.27, 6); intakeMouth.scale(1, 1.25, 1);
  const nozzle = new THREE.CylinderGeometry(0.29, 0.34, 0.7, 24, 1, true); nozzle.rotateX(Math.PI / 2);
  const petals = new THREE.CylinderGeometry(0.3, 0.3, 0.06, 12, 1); petals.rotateX(Math.PI / 2); // 노즐 끝 링(12각 = 페탈 느낌)
  const core = new THREE.CircleGeometry(0.27, 24); core.rotateY(Math.PI); // -Z 를 바라봄
  const flameO = new THREE.ConeGeometry(0.26, 2.6, 20, 1, true); flameO.rotateX(-Math.PI / 2); flameO.translate(0, 0, -1.3);
  const flameI = new THREE.ConeGeometry(0.16, 1.5, 16, 1, true); flameI.rotateX(-Math.PI / 2); flameI.translate(0, 0, -0.75);
  const missile = new THREE.CylinderGeometry(0.075, 0.075, 1.5, 12); missile.rotateX(Math.PI / 2);
  const mNose = new THREE.ConeGeometry(0.075, 0.32, 12); mNose.rotateX(Math.PI / 2); mNose.translate(0, 0, 0.91);
  const mFin = new THREE.BoxGeometry(0.28, 0.02, 0.18);
  const pylon = new THREE.BoxGeometry(0.06, 0.14, 0.9);
  const barrel = new THREE.CylinderGeometry(0.028, 0.03, 1.35, 8); barrel.rotateX(Math.PI / 2); barrel.translate(0, 0, 0.68);
  const housing = new THREE.CylinderGeometry(0.17, 0.19, 0.7, 16); housing.rotateX(Math.PI / 2);
  const clamp = new THREE.TorusGeometry(0.12, 0.025, 6, 16);
  const cannon = new THREE.CylinderGeometry(0.07, 0.085, 1.7, 14); cannon.rotateX(Math.PI / 2); cannon.translate(0, 0, 0.85);
  const brake = new THREE.BoxGeometry(0.22, 0.14, 0.24);
  const lamp = new THREE.SphereGeometry(1, 12, 8);
  G = { fuse, spine, canopy, frame, wingR, wingL, lerxR, lerxL, stabR, stabL, fin, box, intake, intakeMouth, nozzle, petals, core, flameO, flameI, missile, mNose, mFin, pylon, barrel, housing, clamp, cannon, brake, lamp };
  return G;
}

function mats() {
  if (M) return M;
  const tex = panelTexture();
  const add = (color: number, opacity: number) => noOutline(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  M = {
    // 씬에 환경맵이 없어 금속도가 높으면 검게 죽는다 → 금속도는 낮게, 밝기는 기본색으로 확보
    hull: new THREE.MeshStandardMaterial({ color: 0xe2e8ee, map: tex, metalness: 0.2, roughness: 0.48 }),
    hullD: new THREE.MeshStandardMaterial({ color: 0xa4aeb8, map: tex, metalness: 0.2, roughness: 0.52 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a3038, metalness: 0.3, roughness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc4ccd6, metalness: 0.5, roughness: 0.3 }),
    gun: new THREE.MeshStandardMaterial({ color: 0x40464e, metalness: 0.5, roughness: 0.35 }),
    heat: new THREE.MeshStandardMaterial({ color: 0x8a6a50, metalness: 0.5, roughness: 0.35, emissive: 0x6a2008, emissiveIntensity: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2a5a78, metalness: 0.4, roughness: 0.05, emissive: 0x1a6a90, emissiveIntensity: 0.7 }),
    goldGlass: noOutline(new THREE.MeshStandardMaterial({ color: 0xffd27a, metalness: 1, roughness: 0.1, transparent: true, opacity: 0.22, emissive: 0x3a2400, emissiveIntensity: 0.6 })),
    white: new THREE.MeshStandardMaterial({ color: 0xe6eaee, metalness: 0.3, roughness: 0.45 }),
    red: new THREE.MeshStandardMaterial({ color: 0xc02a2a, metalness: 0.3, roughness: 0.5 }),
    accent: noOutline(new THREE.MeshStandardMaterial({ color: 0xffc23a, emissive: 0xffb020, emissiveIntensity: 2.2, toneMapped: false })),
    navR: noOutline(new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff2020, emissiveIntensity: 4, toneMapped: false })),
    navG: noOutline(new THREE.MeshStandardMaterial({ color: 0x2aff6a, emissive: 0x20ff60, emissiveIntensity: 4, toneMapped: false })),
    strobe: noOutline(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 6, toneMapped: false })),
    core: noOutline(new THREE.MeshBasicMaterial({ color: 0xffd0a0, toneMapped: false })),
    flameO: add(0xff6a1a, 0.55),
    flameI: add(0x9fd8ff, 0.85),
  };
  return M;
}

export function makeGunship(scale = 1): GunshipParts {
  const g = geos(), m = mats();
  const grp = new THREE.Group(); grp.rotation.order = "YXZ";
  const body = new THREE.Group(); body.rotation.order = "YXZ"; body.scale.setScalar(scale); grp.add(body);
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, parent: THREE.Object3D = body) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; parent.add(o); return o;
  };

  // 동체 · 등뼈 · 캐노피
  mk(g.fuse, m.hull);
  mk(g.spine, m.hullD, 0, 0.3, -0.9);
  mk(g.canopy, m.glass, 0, 0.3, 1.75);
  mk(g.canopy, m.goldGlass, 0, 0.31, 1.75, 1.04, 1.04, 1.02).castShadow = false; // 금 코팅 반사막
  mk(g.frame, m.dark, 0, 0.3, 1.3, 0.93, 0.93, 1);                         // 캐노피 프레임 아치(전·후석 구분)
  mk(g.frame, m.dark, 0, 0.3, 2.2, 0.93, 0.93, 1);
  mk(g.box, m.dark, 0, -0.42, 0.4, 0.5, 0.06, 3.4);                       // 동체 하부 무장창 라인
  mk(g.box, m.accent, 0.66, 0.02, -0.4, 0.02, 0.05, 2.6).castShadow = false; // 측면 발광 라인
  mk(g.box, m.accent, -0.66, 0.02, -0.4, 0.02, 0.05, 2.6).castShadow = false;
  mk(g.box, m.dark, 0, 0.12, 3.2, 0.02, 0.02, 0.9);                      // 피토관
  mk(g.box, m.steel, 0, 0.12, 3.95, 0.025, 0.025, 0.6);

  // 공기흡입구
  for (const s of [-1, 1]) {
    mk(g.intake, m.hullD, s * 0.78, -0.12, 0.2);
    mk(g.intakeMouth, m.dark, s * 0.78, -0.12, 1.31);
  }

  // 주익 · LERX · 수평미익
  mk(g.wingR, m.hull, 0, 0.0, 0); mk(g.wingL, m.hull, 0, 0.0, 0);
  mk(g.lerxR, m.hullD, 0, 0.1, 0); mk(g.lerxL, m.hullD, 0, 0.1, 0);
  mk(g.stabR, m.hull, 0, -0.05, 0); mk(g.stabL, m.hull, 0, -0.05, 0);
  // 주익 끝 노란 줄무늬
  mk(g.box, m.accent, 4.25, 0.01, -1.72, 0.25, 0.115, 0.5).castShadow = false;
  mk(g.box, m.accent, -4.25, 0.01, -1.72, 0.25, 0.115, 0.5).castShadow = false;

  // 쌍수직미익(외향 캔트) + 상단 경고 띠 + 충돌방지등
  const strobes: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const t = new THREE.Group(); t.position.set(s * 0.52, 0.28, 0); t.rotation.z = -s * 0.34; body.add(t);
    mk(g.fin, m.hull, 0, 0, 0, 1, 1, 1, t);
    const band = mk(g.box, m.accent, 0, 1.55, -3.2, 0.11, 0.16, 0.42, t); band.castShadow = false;
    const st = mk(g.lamp, m.strobe, 0, 1.86, -3.48, 0.06, 0.06, 0.06, t); st.castShadow = false; strobes.push(st);
  }

  // 쌍 노즐 · 애프터버너
  const flames: THREE.Mesh[] = []; const nozzles: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const nz = new THREE.Group(); nz.position.set(s * 0.36, -0.05, -3.35); body.add(nz);
    mk(g.nozzle, m.heat, 0, 0, 0, 1, 1, 1, nz);
    mk(g.petals, m.dark, 0, 0, -0.36, 1, 1, 1, nz);
    mk(g.core, m.core, 0, 0, -0.2, 1, 1, 1, nz).castShadow = false;
    const fo = mk(g.flameO, m.flameO, 0, 0, -0.3, 1, 1, 1, nz); fo.castShadow = false; flames.push(fo);
    const fi = mk(g.flameI, m.flameI, 0, 0, -0.3, 1, 1, 1, nz); fi.castShadow = false; flames.push(fi);
    const tip = new THREE.Object3D(); tip.position.set(0, 0, -0.45); nz.add(tip); nozzles.push(tip);
  }

  // 날개 하부 미사일 4발(파일런 + 탄두 + 십자 핀 + 빨간 띠)
  for (const x of [-2.9, -1.9, 1.9, 2.9]) {
    const z = x * x > 6 ? -1.0 : -0.55;
    mk(g.pylon, m.hullD, x, -0.12, z);
    const ms = new THREE.Group(); ms.position.set(x, -0.27, z); body.add(ms);
    mk(g.missile, m.white, 0, 0, 0, 1, 1, 1, ms);
    mk(g.mNose, m.dark, 0, 0, 0, 1, 1, 1, ms);
    mk(g.box, m.red, 0, 0, 0.45, 0.16, 0.16, 0.08, ms);
    mk(g.mFin, m.white, 0, 0, -0.62, 1, 1, 1, ms); mk(g.mFin, m.white, 0, 0, -0.62, 1, 1, 1, ms).rotation.z = Math.PI / 2;
  }

  // 좌측 6연장 개틀링(아래 바깥쪽을 향함)
  const gunMount = new THREE.Group(); gunMount.rotation.order = "YXZ"; gunMount.position.set(-0.72, -0.34, 0.9); gunMount.rotation.set(0.55, -Math.PI / 2, 0); body.add(gunMount);
  mk(g.housing, m.gun, 0, 0, 0.1, 1, 1, 1, gunMount);
  const gunSpin = new THREE.Group(); gunSpin.position.z = 0.4; gunMount.add(gunSpin);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; mk(g.barrel, m.steel, Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0, 1, 1, 1, gunSpin); }
  mk(g.clamp, m.gun, 0, 0, 0.5, 1, 1, 1, gunSpin); mk(g.clamp, m.gun, 0, 0, 1.15, 1, 1, 1, gunSpin);
  const gunMuzzle = new THREE.Object3D(); gunMuzzle.position.z = 1.85; gunMount.add(gunMuzzle);

  // 좌측 후방 105mm 곡사포
  const canMount = new THREE.Group(); canMount.rotation.order = "YXZ"; canMount.position.set(-0.7, -0.24, -1.0); canMount.rotation.set(0.62, -Math.PI / 2, 0); body.add(canMount);
  mk(g.housing, m.hullD, 0, 0, 0, 1.25, 1.25, 1, canMount);
  const cannon = new THREE.Group(); canMount.add(cannon);
  mk(g.cannon, m.gun, 0, 0, 0, 1, 1, 1, cannon);
  mk(g.brake, m.gun, 0, 0, 1.72, 1, 1, 1, cannon);
  const cannonMuzzle = new THREE.Object3D(); cannonMuzzle.position.z = 1.9; cannon.add(cannonMuzzle);

  // 항법등 + 날개 끝(비행운)
  const wingtips: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    mk(g.lamp, s < 0 ? m.navR : m.navG, s * 4.48, 0.02, -1.72, 0.07, 0.07, 0.07).castShadow = false;
    const w = new THREE.Object3D(); w.position.set(s * 4.45, 0, -1.95); body.add(w); wingtips.push(w);
  }

  return { grp, body, gunSpin, gunMuzzle, cannon, cannonMuzzle, flames, nozzles, wingtips, strobes, spin: 4, recoil: 0 };
}

/** 매 프레임 애니메이션: 개틀링 회전, 포 반동 복귀, 애프터버너 깜빡임, 충돌방지등 점멸 */
export function animateGunship(p: GunshipParts, t: number, dt: number) {
  p.spin = Math.max(4, p.spin - dt * 30);
  p.gunSpin.rotation.z += p.spin * dt;
  p.recoil = Math.max(0, p.recoil - dt * 3.2);
  p.cannon.position.z = -0.45 * p.recoil * p.recoil;
  for (let i = 0; i < p.flames.length; i++) {
    const f = p.flames[i], inner = i % 2 === 1;
    const n = 0.86 + Math.sin(t * 61 + i * 1.7) * 0.07 + Math.sin(t * 23 + i) * 0.06 + Math.random() * 0.05;
    f.scale.set(inner ? 1 : 0.95 + n * 0.08, inner ? 1 : 0.95 + n * 0.08, n);
  }
  const on = (t % 1.1) < 0.07 || ((t + 0.18) % 1.1) < 0.07; // 이중 점멸
  for (const s of p.strobes) s.visible = on;
}
