import * as THREE from "three";

// ---------------------------------------------------------------------------
// 기계공학자 전투 드론 3D 모델 (MMORPG 스타일)
// - 금속 장갑 동체 + 발광 코어/센서 + 쿼드 로터 + 하부 레이저 포신
// - 지오메트리/재질은 모듈 단위로 1회만 생성해 공유(드론이 많아도 가볍게)
// - 모델 정면은 +Z
// ---------------------------------------------------------------------------

export interface DroneParts {
  grp: THREE.Group;      // 위치/요(yaw) 제어용 루트 (rotation.order = "YXZ")
  body: THREE.Group;     // 기울기(뱅킹)/보빙 제어용
  rotors: THREE.Object3D[];
  barrel: THREE.Object3D;
  /** 포구 위치(루트 로컬 좌표, 스케일 반영) */
  tip: THREE.Vector3;
  scale: number;
}

let G: Record<string, THREE.BufferGeometry> | null = null;
const M = new Map<number, Record<string, THREE.Material>>();

const noOutline = (m: THREE.Material) => { m.userData.outlineParameters = { visible: false }; return m; };

function geos() {
  if (G) return G;
  // 동체: 위아래가 납작한 유선형 캡슐
  const hull = new THREE.SphereGeometry(1, 28, 18); hull.scale(0.46, 0.2, 0.62);
  const canopy = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2); canopy.scale(0.24, 0.16, 0.32);
  const plate = new THREE.BoxGeometry(1, 1, 1);
  const arm = new THREE.BoxGeometry(0.09, 0.05, 0.62); arm.translate(0, 0, 0.31);
  const nacelle = new THREE.CylinderGeometry(0.09, 0.075, 0.16, 16);
  const ring = new THREE.TorusGeometry(0.47, 0.025, 8, 40); ring.rotateX(Math.PI / 2); ring.scale(1, 1, 1.32);
  const guard = new THREE.TorusGeometry(0.25, 0.018, 6, 32); guard.rotateX(Math.PI / 2);
  const blade = new THREE.BoxGeometry(0.46, 0.012, 0.055);
  const disc = new THREE.CircleGeometry(0.25, 32); disc.rotateX(-Math.PI / 2);
  const barrel = new THREE.CylinderGeometry(0.045, 0.06, 0.5, 12); barrel.rotateX(Math.PI / 2); barrel.translate(0, 0, 0.25);
  const sleeve = new THREE.CylinderGeometry(0.075, 0.075, 0.16, 12); sleeve.rotateX(Math.PI / 2);
  const lens = new THREE.SphereGeometry(1, 16, 12);
  const fin = new THREE.BoxGeometry(0.03, 0.16, 0.22);
  const thr = new THREE.CircleGeometry(0.14, 20); thr.rotateX(Math.PI / 2);
  G = { hull, canopy, plate, arm, nacelle, ring, guard, blade, disc, barrel, sleeve, lens, fin, thr };
  return G;
}

function mats(accent: number) {
  let m = M.get(accent);
  if (m) return m;
  const add = (color: number, opacity: number) => noOutline(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  m = {
    armor: new THREE.MeshStandardMaterial({ color: 0x3b4654, metalness: 0.85, roughness: 0.28 }),
    armorL: new THREE.MeshStandardMaterial({ color: 0xc9d3de, metalness: 0.8, roughness: 0.22 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x14181e, metalness: 0.6, roughness: 0.45 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe0b45a, metalness: 0.9, roughness: 0.25, emissive: 0x3a2400, emissiveIntensity: 0.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0c2a3a, metalness: 0.3, roughness: 0.05, emissive: accent, emissiveIntensity: 0.35 }),
    neon: noOutline(new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 2.4, toneMapped: false })),
    eye: noOutline(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 3, toneMapped: false })),
    blur: add(accent, 0.22),
    thrust: add(accent, 0.85),
  };
  M.set(accent, m);
  return m;
}

/**
 * 드론 생성. mini=true 면 기본 공격용 소형 돌격 드론(로터 2개 + 슬림 동체)
 */
export function makeDrone(accent: number, scale = 1, mini = false): DroneParts {
  const g = geos(), m = mats(accent);
  const grp = new THREE.Group(); grp.rotation.order = "YXZ";
  const body = new THREE.Group(); body.scale.setScalar(scale); grp.add(body);
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, parent: THREE.Object3D = body) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.scale.set(sx, sy, sz); parent.add(o); return o;
  };

  // 동체
  mk(g.hull, m.armor);
  mk(g.hull, m.armorL, 0, 0.035, 0.02, 0.82, 0.85, 0.78);            // 상부 밝은 장갑판
  mk(g.canopy, m.glass, 0, 0.1, 0.06);                              // 조종석 캐노피
  mk(g.ring, m.neon, 0, -0.01, 0);                                  // 동체 둘레 네온 라인
  mk(g.plate, m.gold, 0, 0.17, -0.2, 0.06, 0.05, 0.32);             // 등쪽 금장 스파인
  mk(g.fin, m.armor, 0.13, 0.15, -0.38); mk(g.fin, m.armor, -0.13, 0.15, -0.38); // 꼬리 안테나 핀
  mk(g.lens, m.dark, 0, -0.02, 0.56, 0.13, 0.1, 0.08);              // 센서 하우징
  mk(g.lens, m.eye, 0, -0.02, 0.6, 0.075, 0.06, 0.05);               // 센서 눈
  mk(g.thr, m.thrust, 0, -0.19, -0.05);                              // 하부 반중력 추진 코어

  // 하부 레이저 포신
  const barrel = new THREE.Group(); barrel.position.set(0, -0.2, 0.12); body.add(barrel);
  mk(g.sleeve, m.dark, 0, 0, 0.02, 1, 1, 1, barrel);
  mk(g.barrel, m.armorL, 0, 0, 0, 1, 1, 1, barrel);
  mk(g.lens, m.neon, 0, 0, 0.5, 0.05, 0.05, 0.05, barrel);            // 포구 발광
  mk(g.plate, m.gold, 0, 0.065, 0.12, 0.03, 0.03, 0.24, barrel);       // 포신 레일

  // 로터 암
  const rotors: THREE.Object3D[] = [];
  const angs = mini ? [Math.PI / 2, -Math.PI / 2] : [Math.PI / 4, -Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4];
  for (const a of angs) {
    const arm = new THREE.Group(); arm.rotation.y = a; body.add(arm);
    mk(g.arm, m.armor, 0, 0.02, 0.18, 1, 1, 1, arm);
    const hub = new THREE.Group(); hub.position.set(0, 0.04, 0.78); arm.add(hub);
    mk(g.nacelle, m.armorL, 0, 0, 0, 1, 1, 1, hub);
    mk(g.lens, m.neon, 0, -0.09, 0, 0.05, 0.03, 0.05, hub);           // 모터 하부 발광
    mk(g.guard, m.armor, 0, 0.09, 0, 1, 1, 1, hub);                    // 프롭 가드
    const rot = new THREE.Group(); rot.position.y = 0.1; hub.add(rot);
    mk(g.blade, m.dark, 0, 0, 0, 1, 1, 1, rot); mk(g.blade, m.dark, 0, 0, 0, 1, 1, 1, rot).rotation.y = Math.PI / 2;
    mk(g.disc, m.blur, 0, 0.005, 0, 1, 1, 1, rot);                     // 회전 잔상
    rot.rotation.y = Math.random() * 6.28;
    rotors.push(rot);
  }
  if (mini) body.scale.set(scale * 0.85, scale, scale * 1.1);

  return { grp, body, rotors, barrel, tip: new THREE.Vector3(0, -0.2 * scale, 0.66 * scale), scale };
}

/** 루트 로컬 포구 좌표 → 월드 좌표 (yaw 만 고려) */
export function droneTip(d: DroneParts, out: THREE.Vector3): THREE.Vector3 {
  const yaw = d.grp.rotation.y, s = Math.sin(yaw), c = Math.cos(yaw), p = d.grp.position;
  return out.set(p.x + d.tip.x * c + d.tip.z * s, p.y + d.tip.y, p.z - d.tip.x * s + d.tip.z * c);
}
