// 툰 외곽선 효과 — three/examples/jsm/effects/OutlineEffect.js(MIT, three.js authors)를 이 게임용으로 옮겨 성능만 고친 판.
// 바뀐 점(렌더 결과는 원본과 동일):
//  1) 프레임마다 쓰는 임시 기록(원래 재질·onBeforeRender)을 객체 키 대신 Map 으로 두고 매 프레임 clear()
//     — 원본은 한 번이라도 그린 객체의 uuid 키가 계속 쌓여(투사체·이펙트가 생길 때마다) 매 프레임 Object.keys 순회 비용이 플레이 시간에 비례해 늘었다.
//  2) 외곽선이 꺼진 메시는 보이지 않는 외곽선 재질로 바꿔 끼우는 대신 이번 패스에서 레이어로 잠시 제외(결과 동일, 재질 교체·상태 갱신 생략).
//     노멀 없는 메시·점·스프라이트는 원본과 똑같이 그대로 둔다(외곽선 패스에서 원래 재질로 한 번 더 그려지는 기존 화면 유지).
//  3) compile(): 외곽선 패스와 같은 재질 교체 상태로 셰이더를 비동기 컴파일(첫 등장 순간 멈춤 방지)
import * as THREE from "three";

type OutlineParams = { thickness?: number; color?: number[]; alpha?: number; visible?: boolean; keepAlive?: boolean };
type CacheEntry = { material: THREE.ShaderMaterial; used: boolean; keepAlive: boolean; count: number };
type BeforeRender = THREE.Object3D["onBeforeRender"];

const VERT = [
  "#include <common>", "#include <uv_pars_vertex>", "#include <displacementmap_pars_vertex>", "#include <fog_pars_vertex>",
  "#include <morphtarget_pars_vertex>", "#include <skinning_pars_vertex>", "#include <logdepthbuf_pars_vertex>", "#include <clipping_planes_pars_vertex>",
  "uniform float outlineThickness;",
  "vec4 calculateOutline( vec4 pos, vec3 normal, vec4 skinned ) {",
  "  float thickness = outlineThickness;",
  "  const float ratio = 1.0;",
  "  vec4 pos2 = projectionMatrix * modelViewMatrix * vec4( skinned.xyz + normal, 1.0 );",
  "  vec4 norm = normalize( pos - pos2 );",
  "  return pos + norm * thickness * pos.w * ratio;",
  "}",
  "void main() {",
  "  #include <uv_vertex>", "  #include <beginnormal_vertex>", "  #include <morphnormal_vertex>", "  #include <skinbase_vertex>", "  #include <skinnormal_vertex>",
  "  #include <begin_vertex>", "  #include <morphtarget_vertex>", "  #include <skinning_vertex>", "  #include <displacementmap_vertex>", "  #include <project_vertex>",
  "  vec3 outlineNormal = - objectNormal;",
  "  gl_Position = calculateOutline( gl_Position, outlineNormal, vec4( transformed, 1.0 ) );",
  "  #include <logdepthbuf_vertex>", "  #include <clipping_planes_vertex>", "  #include <fog_vertex>",
  "}",
].join("\n");
const FRAG = [
  "#include <common>", "#include <fog_pars_fragment>", "#include <logdepthbuf_pars_fragment>", "#include <clipping_planes_pars_fragment>",
  "uniform vec3 outlineColor;", "uniform float outlineAlpha;",
  "void main() {",
  "  #include <clipping_planes_fragment>", "  #include <logdepthbuf_fragment>",
  "  gl_FragColor = vec4( outlineColor, outlineAlpha );",
  "  #include <tonemapping_fragment>", "  #include <colorspace_fragment>", "  #include <fog_fragment>", "  #include <premultiplied_alpha_fragment>",
  "}",
].join("\n");

const params = (m: THREE.Material) => m.userData.outlineParameters as OutlineParams | undefined;
/** 이 재질이 외곽선을 그리는가(원본 updateOutlineMaterial 의 visible 판정과 같은 규칙) */
function drawsOutline(m: THREE.Material): boolean {
  const p = params(m);
  if (m.visible === false || (p && p.visible === false)) return false;
  const mm = m as THREE.Material & { wireframe?: boolean };
  return !(mm.wireframe === true || m.depthTest === false);
}

export class OutlineEffect {
  enabled = true;
  autoClear: boolean;
  private renderer: THREE.WebGLRenderer;
  private cache = new Map<string, CacheEntry>();                         // 원래 재질 uuid → 외곽선 재질
  private originals = new Map<THREE.Material, THREE.Material>();         // 외곽선 재질 → 원래 재질(이번 프레임)
  private beforeRenders = new Map<THREE.Object3D, BeforeRender>();       // 객체 → 원래 onBeforeRender(이번 프레임)
  private hidden = new Map<THREE.Object3D, number>();                    // 외곽선 패스에서 제외한 객체 → 원래 레이어 마스크
  private readonly removeThresholdCount = 60;
  private readonly defaults: { thickness: number; color: THREE.Color; alpha: number; keepAlive: boolean };
  private readonly onBeforeRenderHook: BeforeRender;

  constructor(renderer: THREE.WebGLRenderer, p: { defaultThickness?: number; defaultColor?: number[]; defaultAlpha?: number; defaultKeepAlive?: boolean } = {}) {
    this.renderer = renderer;
    this.autoClear = renderer.autoClear;
    this.defaults = {
      thickness: p.defaultThickness ?? 0.003, color: new THREE.Color().fromArray(p.defaultColor ?? [0, 0, 0]),
      alpha: p.defaultAlpha ?? 1, keepAlive: p.defaultKeepAlive ?? false,
    };
    this.onBeforeRenderHook = ((_r: unknown, _s: unknown, _c: unknown, _g: unknown, material: THREE.Material) => {
      const original = this.originals.get(material);
      if (original) this.updateUniforms(material as THREE.ShaderMaterial, original);
    }) as unknown as BeforeRender;
  }

  private createMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      type: "OutlineEffect",
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, THREE.UniformsLib.displacementmap, {
        outlineThickness: { value: this.defaults.thickness }, outlineColor: { value: this.defaults.color }, outlineAlpha: { value: this.defaults.alpha },
      }]),
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide,
    } as THREE.ShaderMaterialParameters);
  }

  private getOutlineMaterial(original: THREE.Material): THREE.ShaderMaterial {
    let data = this.cache.get(original.uuid);
    if (!data) { data = { material: this.createMaterial(), used: true, keepAlive: this.defaults.keepAlive, count: 0 }; this.cache.set(original.uuid, data); }
    data.used = true;
    this.originals.set(data.material, original);
    this.updateOutlineMaterial(data.material, original, data);
    return data.material;
  }

  private updateUniforms(material: THREE.ShaderMaterial, original: THREE.Material) {
    const p = params(original), u = material.uniforms;
    u.outlineAlpha.value = original.opacity;
    if (p) {
      if (p.thickness !== undefined) u.outlineThickness.value = p.thickness;
      if (p.color !== undefined) (u.outlineColor.value as THREE.Color).fromArray(p.color);
      if (p.alpha !== undefined) u.outlineAlpha.value = p.alpha;
    }
    const o = original as THREE.Material & { displacementMap?: THREE.Texture | null; displacementScale?: number; displacementBias?: number };
    if (o.displacementMap) { u.displacementMap.value = o.displacementMap; u.displacementScale.value = o.displacementScale; u.displacementBias.value = o.displacementBias; }
  }

  private updateOutlineMaterial(material: THREE.ShaderMaterial, original: THREE.Material, data: CacheEntry) {
    const p = params(original);
    const o = original as THREE.Material & { displacementMap?: THREE.Texture | null; fog?: boolean };
    material.fog = o.fog ?? false;
    material.toneMapped = original.toneMapped;
    material.premultipliedAlpha = original.premultipliedAlpha;
    (material as unknown as { displacementMap: THREE.Texture | null }).displacementMap = o.displacementMap ?? null;
    if (p) {
      material.visible = original.visible === false ? false : p.visible !== undefined ? p.visible : true;
      material.transparent = p.alpha !== undefined && p.alpha < 1.0 ? true : original.transparent;
      if (p.keepAlive !== undefined) data.keepAlive = p.keepAlive;
    } else {
      material.transparent = original.transparent;
      material.visible = original.visible;
    }
    if ((original as THREE.Material & { wireframe?: boolean }).wireframe === true || original.depthTest === false) material.visible = false;
    if (original.clippingPlanes) {
      material.clipping = true;
      material.clippingPlanes = original.clippingPlanes; material.clipIntersection = original.clipIntersection; material.clipShadows = original.clipShadows;
    }
    (material as unknown as { version: number }).version = original.version; // 원본과 같음(런타임에선 일반 필드)
  }

  /** 외곽선 대상이면 재질을 바꿔 끼우고, 외곽선이 꺼진 메시는 이번 패스에서 제외(레이어 0 — 자식은 계속 순회되므로 자식의 외곽선은 그대로) */
  private setOutline = (object: THREE.Object3D) => {
    const o = object as THREE.Mesh;
    // 원본과 같은 호환 조건 — 아니면 손대지 않는다
    if (o.isMesh !== true || o.material === undefined || o.geometry?.attributes.normal === undefined) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    // (컴파일 중엔 원본처럼 보이지 않는 외곽선 재질로 교체 — compileAsync 는 레이어와 무관하게 모든 재질을 컴파일하므로,
    //  숨기면 원래 재질의 그림자-끔 변형까지 쓸데없이 컴파일된다)
    if (!this.compiling && !mats.some(drawsOutline)) { this.hidden.set(object, object.layers.mask); object.layers.mask = 0; return; }
    if (Array.isArray(o.material)) o.material = o.material.map((m) => this.getOutlineMaterial(m));
    else o.material = this.getOutlineMaterial(o.material);
    this.beforeRenders.set(object, object.onBeforeRender);
    object.onBeforeRender = this.onBeforeRenderHook;
  };

  private restore() {
    for (const [object, before] of this.beforeRenders) {
      const o = object as THREE.Mesh;
      if (Array.isArray(o.material)) o.material = o.material.map((m) => this.originals.get(m) ?? m);
      else o.material = this.originals.get(o.material) ?? o.material;
      object.onBeforeRender = before;
    }
    for (const [object, mask] of this.hidden) object.layers.mask = mask;
    this.beforeRenders.clear(); this.originals.clear(); this.hidden.clear();
    for (const [key, d] of this.cache) {
      if (d.used) { d.used = false; d.count = 0; continue; }
      if (++d.count > this.removeThresholdCount && !d.keepAlive) this.cache.delete(key);
    }
  }

  render(scene: THREE.Object3D, camera: THREE.Camera) {
    const r = this.renderer;
    if (!this.enabled) { r.render(scene, camera); return; }
    const ac = r.autoClear; r.autoClear = this.autoClear;
    r.render(scene, camera);
    r.autoClear = ac;
    this.renderOutline(scene, camera);
  }

  renderOutline(scene: THREE.Object3D, camera: THREE.Camera) {
    this.withOutlineState(scene, () => this.renderer.render(scene, camera));
  }

  /** 외곽선 패스와 같은 상태(재질 교체·그림자 끔)로 셰이더만 비동기 컴파일 — target 은 조명을 가진 실제 장면 */
  compile(obj: THREE.Object3D, camera: THREE.Camera, target: THREE.Scene | null): Promise<unknown> {
    let p: Promise<unknown> = Promise.resolve();
    this.compiling = true;
    try { this.withOutlineState(obj, () => { p = this.renderer.compileAsync(obj, camera, target); }); }
    finally { this.compiling = false; }
    return p;
  }
  private compiling = false;

  private withOutlineState(root: THREE.Object3D, draw: () => void) {
    const r = this.renderer, sc = root as THREE.Scene;
    const ac = r.autoClear, au = root.matrixWorldAutoUpdate, bg = sc.isScene ? sc.background : null, sh = r.shadowMap.enabled;
    root.matrixWorldAutoUpdate = false;
    if (sc.isScene) sc.background = null;
    r.autoClear = false; r.shadowMap.enabled = false;
    root.traverse(this.setOutline);
    try { draw(); }
    finally {
      this.restore();
      root.matrixWorldAutoUpdate = au;
      if (sc.isScene) sc.background = bg;
      r.autoClear = ac; r.shadowMap.enabled = sh;
    }
  }

  setSize(width: number, height: number) { this.renderer.setSize(width, height); }
}
