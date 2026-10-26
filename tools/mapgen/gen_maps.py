# -*- coding: utf-8 -*-
# High-quality stylized stage terrain generator (Blender 5.2, headless).
#   Mirrors engine3d.ts terrainHeight() exactly (gameplay height stays valid),
#   then adds fine detail noise + slope/height vertex colors + scattered rock
#   outcrops, and exports one GLB per theme into public/models/env/terrain/.
#   Optionally renders a game-angle preview PNG (Cycles CPU) to judge the look.
#
# Run:
#   blender --background --python gen_maps.py -- --themes 0 --preview --res 301 \
#           --out "D:/프로젝트(5)/public/models/env/terrain" \
#           --shots "<scratch>/shots"
import bpy, bmesh, math, sys, os, json, random
import numpy as np
from mathutils import Vector

# ---------------- args ----------------
argv = sys.argv
argv = argv[argv.index("--") + 1:] if "--" in argv else []
def argval(flag, default=None, cast=str):
    if flag in argv:
        i = argv.index(flag)
        if i + 1 < len(argv) and not argv[i + 1].startswith("--"):
            return cast(argv[i + 1])
    return default
def argmulti(flag):
    out = []
    if flag in argv:
        i = argv.index(flag) + 1
        while i < len(argv) and not argv[i].startswith("--"):
            out.append(int(argv[i])); i += 1
    return out

RES   = argval("--res", 301, int)
OUT   = argval("--out", os.path.join(os.getcwd(), "terrain"))
SHOTS = argval("--shots", os.path.join(os.getcwd(), "shots"))
PREVIEW = "--preview" in argv
sel_themes = argmulti("--themes")
os.makedirs(OUT, exist_ok=True)
if PREVIEW: os.makedirs(SHOTS, exist_ok=True)

# ---------------- constants mirror engine3d.ts ----------------
ARENA = 145.0             # engine3d.ts ARENA와 동일해야 함
SIZE  = ARENA * 2 + 60     # terrain plane extent (matches engine)

# theme params: name/file, tAmp, tFreq, feats, palette, style
def hx(h): return ((h >> 16 & 255) / 255.0, (h >> 8 & 255) / 255.0, (h & 255) / 255.0)
THEMES = [
  dict(file="grassland", tAmp=1.0, tFreq=1.0, style="grass",
       feats=[(-30,24,16,12),(32,-16,14,13),(20,42,16,11),(-52,-44,20,14)],
       ground=0x3c6b3a, accent=0x7cf3a0, rock=0x6a5a44, peak=0x9fd36b),
  dict(file="desert", tAmp=0.8, tFreq=0.7, style="desert",
       feats=[(34,20,20,16),(-38,-12,22,18),(12,-44,18,13),(-24,44,18,12)],
       ground=0xc0a35a, accent=0xffd36b, rock=0x8a6b40, peak=0xe8cd86),
  dict(file="snow", tAmp=0.6, tFreq=1.0, style="snow",
       feats=[(34,26,11,26),(-30,16,10,28),(18,-38,11,22),(-24,-30,16,18)],
       ground=0xaec4d4, accent=0xeaf6ff, rock=0x5a5f68, peak=0xffffff),
  dict(file="lava", tAmp=1.1, tFreq=1.2, style="lava",
       feats=[(22,-16,16,15),(-30,24,13,14),(-44,-36,14,20),(44,34,13,17)],
       ground=0x281818, accent=0xff6a2a, rock=0x171010, peak=0x4a2a1e),
  dict(file="swamp", tAmp=0.8, tFreq=1.3, style="swamp",
       feats=[(-26,-22,18,11),(30,26,17,12),(44,-18,13,10),(-46,34,13,9)],
       ground=0x33452c, accent=0x9bff5a, rock=0x2b382a, peak=0x6f8a3a),
  dict(file="crystal", tAmp=1.3, tFreq=1.7, style="crystal",
       feats=[(30,22,8,26),(-26,16,7,24),(12,-36,8,28),(-40,-26,9,22),(-6,34,7,20)],
       ground=0x2f2a44, accent=0x8be9ff, rock=0x241f38, peak=0x7fb7ff),
  dict(file="ancient", tAmp=1.0, tFreq=0.9, style="forest",
       feats=[(34,22,18,20),(-32,-20,20,18),(10,44,16,16),(-10,-40,16,14)],
       ground=0x4a3f2e, accent=0xd8b36b, rock=0x3a2f22, peak=0x7a6a44),
  dict(file="wasteland", tAmp=1.2, tFreq=0.6, style="waste",
       feats=[(32,26,20,20),(-38,-22,22,22),(6,-40,15,13),(44,-30,14,15)],
       ground=0x6b5238, accent=0xffb36b, rock=0x54402e, peak=0x8f7250),
]

# ---------------- noise (vectorized value-noise fBm) ----------------
def _hash(ix, iz, seed):
    s = np.sin(ix.astype(np.float64) * 127.1 + iz.astype(np.float64) * 311.7 + seed * 74.7) * 43758.5453
    return s - np.floor(s)
def _vnoise(x, z, seed):
    x0 = np.floor(x).astype(np.int64); z0 = np.floor(z).astype(np.int64)
    fx = x - x0; fz = z - z0
    ux = fx * fx * (3 - 2 * fx); uz = fz * fz * (3 - 2 * fz)
    c00 = _hash(x0, z0, seed);     c10 = _hash(x0 + 1, z0, seed)
    c01 = _hash(x0, z0 + 1, seed); c11 = _hash(x0 + 1, z0 + 1, seed)
    return (c00 * (1 - ux) + c10 * ux) * (1 - uz) + (c01 * (1 - ux) + c11 * ux) * uz
def fbm(x, z, seed=1, oct=5, freq=1.0, lac=2.0, gain=0.5):
    amp = 1.0; tot = 0.0; norm = 0.0; f = freq
    for o in range(oct):
        tot += amp * _vnoise(x * f, z * f, seed + o)
        norm += amp; amp *= gain; f *= lac
    return tot / norm

def terrain_height(X, Z, th):
    f = th["tFreq"]
    h = (np.sin(X*0.07*f)*3.4 + np.cos(Z*0.062*f)*3.4 + np.sin((X+Z)*0.045*f)*2.8
         + np.sin(X*0.15)*1.3 + np.cos(Z*0.16)*1.3) * th["tAmp"]
    for (fx, fz, fr, fh) in th["feats"]:
        dx = X - fx; dz = Z - fz
        h = h + fh * np.exp(-(dx*dx + dz*dz) / (2*fr*fr))
    R = np.sqrt(X*X + Z*Z)
    edge = R > ARENA
    h = np.where(edge, h - (R - ARENA)**2 * 0.14, h)
    return h

def srgb_to_linear(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def lerp(a, b, t):
    return a + (b - a) * t[..., None]

# ---------------- vertex colors ----------------
def vertex_colors(X, Z, H, ny, th):
    base = np.array(hx(th["ground"])); accent = np.array(hx(th["accent"]))
    rock = np.array(hx(th["rock"]));   peak = np.array(hx(th["peak"]))
    style = th["style"]
    # height ratio (local, clamped) + slope
    hr = np.clip((H - H.min()) / max(1e-3, (H.max() - H.min())), 0, 1)
    slope = np.clip(1.0 - ny, 0, 1)                 # 0 flat .. 1 vertical
    fv = fbm(X, Z, seed=7, oct=5, freq=0.08)         # 0..1 patchy
    fine = fbm(X, Z, seed=19, oct=4, freq=0.5)       # finer speckle

    fz = fbm(X, Z, seed=5, oct=3, freq=0.018)        # broad color zones
    fine2 = fbm(X, Z, seed=23, oct=2, freq=1.3)      # crisp micro-breakup (masks toon bands)
    col = lerp(base, peak, hr)                        # low->high base gradient
    col = lerp(col, rock, np.clip((slope - 0.32) / 0.4, 0, 1))  # rock on steeps
    col *= (0.70 + 0.55 * fv)[..., None]              # patchy brightness
    col *= (0.86 + 0.26 * fine)[..., None]
    col *= (0.92 + 0.16 * fine2)[..., None]           # fine grain
    col *= (0.9 + 0.2 * fz)[..., None]                # broad light/dark zones

    if style == "snow":
        snow = np.clip((hr - 0.35) * 1.6 + (ny - 0.55) * 1.2, 0, 1)
        col = lerp(col, peak, snow)                  # white caps
        hollow = np.clip((0.3 - hr) * 2, 0, 1)
        col = lerp(col, np.array(hx(0x8fb0cc)), hollow * 0.5)
    elif style == "lava":
        crack = np.clip((0.4 - hr) * 1.8, 0, 1) * np.clip((fv - 0.45) * 3, 0, 1)
        glow = np.array([1.0, 0.42, 0.12]) * 1.9     # >bloom threshold -> glows
        col = lerp(col, glow, crack)
        col = lerp(col, np.array([1.0, 0.8, 0.3]) * 1.6, (crack * np.clip((fine-0.6)*4,0,1)))
    elif style == "crystal":
        shine = np.clip((hr - 0.45) * 1.5, 0, 1)
        col = lerp(col, accent * 1.3, shine * 0.7)
        spark = np.clip((fine - 0.8) * 6, 0, 1) * np.clip((fv-0.4),0,1)
        col = lerp(col, np.array([0.8, 1.0, 1.0]) * 1.5, spark)
    elif style == "swamp":
        moss = np.clip((fv - 0.5) * 2, 0, 1) * (1 - slope)
        col = lerp(col, np.array(hx(0x4a6b2a)), moss * 0.45)
    elif style == "grass":
        warm = np.array(hx(0x9ab83f)); cool = np.array(hx(0x2f6f38))
        col = lerp(cool, warm, np.clip(fv * 1.15, 0, 1))          # two-tone meadow
        col = lerp(col, rock, np.clip((slope - 0.34) / 0.4, 0, 1))
        col = lerp(col, peak, np.clip((hr - 0.55) * 1.6, 0, 1) * 0.5)
        dirt = np.clip((0.32 - hr) * 2.4, 0, 1) * np.clip((fv - 0.45) * 2, 0, 1)
        col = lerp(col, np.array(hx(0x5c4a2e)), dirt * 0.6)       # dirt hollows
        fl = np.clip((fine - 0.8) * 6, 0, 1) * (1 - slope) * np.clip(fv - 0.25, 0, 1)
        col = lerp(col, np.array(hx(0xf0dc56)), fl * 0.55)        # wildflower speckle
    elif style == "forest":
        moss = np.clip((fv - 0.55) * 2.2, 0, 1) * (1 - slope)
        col = lerp(col, np.array(hx(0x53612f)), moss * 0.4)
    elif style == "desert":
        col = lerp(col, peak, np.clip((hr-0.5)*1.2,0,1) * 0.4)
    elif style == "waste":
        crackle = np.clip((fine - 0.72) * 6, 0, 1)
        col = lerp(col, rock * 0.7, crackle * 0.4)
    # 전역 채도 부스트 — 화려하게
    luma = (col[..., 0]*0.3 + col[..., 1]*0.59 + col[..., 2]*0.11)[..., None]
    col = luma + (col - luma) * 1.28
    return np.clip(col, 0, 3.0)                       # allow >1 for bloom

# ---------------- build one theme ----------------
def clear_scene():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    for b in list(bpy.data.meshes): bpy.data.meshes.remove(b)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)

def make_vcol_material(name):
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    attr = nt.nodes.new("ShaderNodeVertexColor"); attr.layer_name = "Col"
    try: bsdf.inputs["Roughness"].default_value = 0.92
    except Exception: pass
    try: bsdf.inputs["Specular IOR Level"].default_value = 0.15
    except Exception:
        try: bsdf.inputs["Specular"].default_value = 0.15
        except Exception: pass
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    # emission from same color for stylized glow (lava/crystal) via Cycles preview
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = (1, 1, 1, 1)
    return mat

def set_point_colors(mesh, cols_lin):
    ca = mesh.color_attributes.new(name="Col", type='FLOAT_COLOR', domain='POINT')
    n = len(mesh.vertices)
    flat = np.empty(n * 4, dtype=np.float32)
    flat[0::4] = cols_lin[:, 0]; flat[1::4] = cols_lin[:, 1]
    flat[2::4] = cols_lin[:, 2]; flat[3::4] = 1.0
    ca.data.foreach_set("color", flat)
    try: mesh.color_attributes.active_color_index = 0
    except Exception: pass
    try: mesh.attributes.active_color = ca
    except Exception: pass

def build_terrain(th, res):
    xs = np.linspace(-SIZE/2, SIZE/2, res)
    X, Z = np.meshgrid(xs, xs)                        # X across cols, Z down rows
    H = terrain_height(X, Z, th)
    detail = (fbm(X, Z, seed=3, oct=5, freq=0.22) - 0.5) * 0.7   # +-0.35 cosmetic
    detail += (fbm(X, Z, seed=11, oct=3, freq=0.9) - 0.5) * 0.25
    Hd = H + detail
    Hd = np.maximum(Hd, -32.0)   # 코너 급락 클램프(벽에 가려지는 영역) — bbox 비대/섀도우범위 방지
    # normals via gradient (world: Y up, X/Z plane). dydx,dydz
    gx, gz = np.gradient(Hd, xs, xs)
    ny = 1.0 / np.sqrt(gx*gx + gz*gz + 1.0)
    cols = vertex_colors(X, Z, Hd, ny, th)
    cols_lin = srgb_to_linear(cols.reshape(-1, 3))

    # verts (world: x=X, y=height, z=Z), faces (quads)
    verts = np.column_stack([X.ravel(), Hd.ravel(), Z.ravel()]).astype(np.float32)
    idx = np.arange(res*res).reshape(res, res)
    a = idx[:-1, :-1].ravel(); b = idx[:-1, 1:].ravel()
    c = idx[1:, 1:].ravel();   d = idx[1:, :-1].ravel()
    faces = np.column_stack([a, b, c, d]).tolist()

    mesh = bpy.data.meshes.new("terrain_" + th["file"])
    mesh.from_pydata(verts.tolist(), [], faces)
    mesh.update()
    set_point_colors(mesh, cols_lin)
    obj = bpy.data.objects.new("terrain_" + th["file"], mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(make_vcol_material("mat_" + th["file"]))
    # smooth shading with autosmooth-ish: keep flat-ish stylized -> use smooth + modifier? keep smooth
    for p in mesh.polygons: p.use_smooth = True
    return obj, Hd, xs

def build_rocks(th, Hd, xs, res):
    """Scattered low-poly boulder outcrops embedded on the surface (cosmetic)."""
    rng = random.Random(hash(th["file"]) & 0xFFFF)
    stone = np.array(hx(th["rock"])) * 0.7 + np.array(hx(0x9a938a)) * 0.42   # granite, matches theme
    def h_at(x, z):
        i = int(np.clip((z + SIZE/2) / SIZE * (res-1), 0, res-1))
        j = int(np.clip((x + SIZE/2) / SIZE * (res-1), 0, res-1))
        return Hd[i, j]
    objs = []
    n = 20 if th["style"] not in ("lava", "crystal", "waste") else 28
    for k in range(n):
        ang = rng.random() * math.tau
        r = 20 + rng.random() * (ARENA - 28)
        x = math.cos(ang) * r; z = math.sin(ang) * r
        y = h_at(x, z)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)   # rounder boulder(디테일)
        for v in bm.verts:
            v.co += Vector((rng.uniform(-.14,.14), rng.uniform(-.14,.14), rng.uniform(-.14,.14)))
        me = bpy.data.meshes.new("rock_%d" % k); bm.to_mesh(me); bm.free()
        tint = stone * rng.uniform(0.82, 1.12)
        vco = np.array([v.co[:] for v in me.vertices])          # local coords
        top = np.clip((vco[:, 2] + 1) / 2, 0, 1)                # lighter on top
        rc = tint[None, :] * (0.78 + 0.34 * top)[:, None]
        set_point_colors(me, srgb_to_linear(np.clip(rc, 0, 1)))
        me.materials.append(bpy.data.materials["mat_" + th["file"]])
        for p in me.polygons: p.use_smooth = True   # 매끈 바위(디테일)
        ob = bpy.data.objects.new("rock_%d" % k, me)
        s = rng.uniform(1.1, 2.6) * (1.2 if th["style"] == "crystal" else 1.0)
        ob.scale = (s * rng.uniform(.9,1.1), s * rng.uniform(.8,1.02), s * rng.uniform(.9,1.1))
        ob.location = (x, y + s*0.2, z)
        ob.rotation_euler = (rng.uniform(0,.3), rng.random()*math.tau, rng.uniform(0,.3))
        bpy.context.collection.objects.link(ob)
        objs.append(ob)
    return objs

def export_theme(th, objs):
    for o in bpy.data.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    path = os.path.join(OUT, th["file"] + ".glb")
    # export_yup=False: verts are already in three/glTF convention (x, y=height, z).
    # (Blender's native up is Z; we authored height on Y, so DON'T let the exporter swap axes.)
    kw = dict(filepath=path, export_format='GLB', use_selection=True,
              export_yup=False, export_apply=True)
    try: bpy.ops.export_scene.gltf(**kw)
    except TypeError:
        kw.pop("export_apply", None); bpy.ops.export_scene.gltf(**kw)
    return path

def render_preview(th):
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    try: scn.cycles.device = 'CPU'
    except Exception: pass
    scn.cycles.samples = 24
    scn.render.resolution_x = 1100; scn.render.resolution_y = 620
    scn.render.film_transparent = False
    try: scn.view_settings.view_transform = 'Standard'
    except Exception: pass
    # world sky-ish
    world = bpy.data.worlds.new("w"); scn.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    sky = hx(th.get("sky", 0x86b7d8) if False else th["accent"])
    if bg: bg.inputs[0].default_value = (0.45, 0.6, 0.78, 1); bg.inputs[1].default_value = 0.6
    # sun
    sl = bpy.data.lights.new("sun", 'SUN'); sl.energy = 3.2
    so = bpy.data.objects.new("sun", sl); bpy.context.collection.objects.link(so)
    so.rotation_euler = (math.radians(52), math.radians(18), math.radians(40))
    # camera — third-person game-ish, elevated looking toward center
    cam = bpy.data.cameras.new("cam"); cam.lens = 40
    co = bpy.data.objects.new("cam", cam); bpy.context.collection.objects.link(co)
    co.location = (98, 76, 150)
    # aim at a point near center-ground
    tgt = Vector((0, 2, -6))
    d = (co.location - tgt);
    co.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    scn.camera = co
    scn.render.filepath = os.path.join(SHOTS, th["file"] + ".png")
    bpy.ops.render.render(write_still=True)
    return scn.render.filepath

# ---------------- main ----------------
idxs = sel_themes if sel_themes else list(range(len(THEMES)))
summary = []
for ti in idxs:
    th = THEMES[ti]
    clear_scene()
    terr, Hd, xs = build_terrain(th, RES)
    # 지형-구움 바위 제거: 모든 바위는 텍스처+충돌되는 프롭(bl_rock*)으로 통일
    path = export_theme(th, [terr])
    sz = os.path.getsize(path)
    shot = render_preview(th) if PREVIEW else None
    summary.append((th["file"], sz, shot))
    print("THEME %d %-10s verts=%d glb=%.2fMB shot=%s" % (
        ti, th["file"], RES*RES, sz/1e6, shot))
print("DONE", json.dumps(summary))
