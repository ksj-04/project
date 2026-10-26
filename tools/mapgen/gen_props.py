# -*- coding: utf-8 -*-
# Stylized Blender prop generator (Blender 5.2, headless).
#   Builds toon-friendly, vertex-colored nature props and exports one GLB each
#   into public/models/env/. Props authored in Blender-native Z-up; exported
#   with +Y up so three's loadEnvModel() (normalizes to unit height) gets them
#   standing upright. Engine themeAssets()/envScale() reference these names.
#
# Run: blender --background --python gen_props.py -- --out "<.../public/models/env>" \
#              [--only bl_tree1 bl_pine1 ...]
import bpy, bmesh, math, sys, os, random
import numpy as np
from mathutils import Vector, Euler

argv = sys.argv; argv = argv[argv.index("--")+1:] if "--" in argv else []
def argval(f, d=None):
    if f in argv:
        i = argv.index(f)
        if i+1 < len(argv) and not argv[i+1].startswith("--"): return argv[i+1]
    return d
OUT = argval("--out", os.path.join(os.getcwd(), "env"))
ONLY = []
if "--only" in argv:
    i = argv.index("--only")+1
    while i < len(argv) and not argv[i].startswith("--"): ONLY.append(argv[i]); i+=1
AO = "--no-ao" not in argv   # 앰비언트 오클루전 베이크(입체감). --no-ao로 끔
TEX = argval("--tex", "")    # PBR 텍스처 폴더(bark/leaf/rock _col/_nrm/_rgh.jpg). 없으면 버텍스컬러만
os.makedirs(OUT, exist_ok=True)

def hx(h): return np.array(((h>>16&255)/255.0,(h>>8&255)/255.0,(h&255)/255.0))
def srgb_lin(c):
    c = np.clip(np.asarray(c,dtype=np.float64),0,4)
    return np.where(c<=0.04045, c/12.92, ((c+0.055)/1.055)**2.4)

# ---- geometry + color accumulators ----
class Build:
    def __init__(self, seed):
        self.V=[]; self.F=[]; self.C=[]; self.Fmat=[]; self.rng=random.Random(seed)
        self.mats=["flat"]  # 재질 슬롯(순서 = material_index)
    def _mi(self, mat):
        if mat not in self.mats: self.mats.append(mat)
        return self.mats.index(mat)
    def emit(self, bm, colfn, mat="flat"):
        bm.verts.index_update(); bm.faces.ensure_lookup_table()
        base=len(self.V); mi=self._mi(mat)
        for v in bm.verts:
            co=v.co; self.V.append((co.x,co.y,co.z)); self.C.append(colfn(co))
        for f in bm.faces:
            self.F.append([base+v.index for v in f.verts]); self.Fmat.append(mi)
        bm.free()
    def cone(self, r1, r2, depth, z, segs=8, colfn=None, mat="flat"):
        bm=bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=depth)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0,0,z+depth/2))
        self.emit(bm, colfn, mat)
    def ico(self, r, z, sub=1, jitter=0.0, scale=(1,1,1), loc=(0,0,0), colfn=None, mat="flat"):
        bm=bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        if jitter:
            for v in bm.verts: v.co += Vector((self.rng.uniform(-jitter,jitter) for _ in range(3)))
        for v in bm.verts: v.co.x*=scale[0]; v.co.y*=scale[1]; v.co.z*=scale[2]
        bmesh.ops.translate(bm, verts=bm.verts, vec=(loc[0],loc[1],z+loc[2]))
        self.emit(bm, colfn, mat)
    def box(self, sx, sy, sz, z, colfn=None, mat="flat"):
        bm=bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts: v.co.x*=sx; v.co.y*=sy; v.co.z*=sz
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0,0,z+sz/2)); self.emit(bm, colfn, mat)
    def prism(self, r, h, z, segs, taper, colfn=None, tilt=0.0, az=0.0):
        """elongated crystal: segs-gon prism tapering to a point."""
        bm=bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r*0.75, depth=h*0.7)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0,0,h*0.35))
        bm2=bmesh.new()
        bmesh.ops.create_cone(bm2, cap_ends=True, segments=segs, radius1=r*0.75, radius2=0.001, depth=h*0.35)
        bmesh.ops.translate(bm2, verts=bm2.verts, vec=(0,0,h*0.85))
        for v in bm2.verts: bm.verts.new(v.co)
        # just emit two pieces separately for simplicity
        if tilt:
            R=Euler((tilt,0,az)).to_matrix()
            for v in bm.verts: v.co=R@v.co
            for v in bm2.verts: v.co=R@v.co
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0,0,z)); self.emit(bm, colfn)
        bmesh.ops.translate(bm2, verts=bm2.verts, vec=(0,0,z)); self.emit(bm2, colfn)

def noise1(rng, a=0.12): return 1.0 + rng.uniform(-a,a)

# ---- color helpers (closures over local coord) ----
def grad_col(base, top, z0, z1, extra=None):
    base=np.array(base); top=np.array(top)
    def f(co):
        t=max(0.0,min(1.0,(co.z-z0)/max(1e-3,z1-z0)))
        c=base*(1-t)+top*t
        if extra is not None: c=extra(co,c)
        return tuple(c)
    return f
def solid(c):
    c=np.array(c)
    def f(co): return tuple(c)
    return f

# ============ PROP GENERATORS ============
def tree_round(b, trunk=0x6b4a2a, leaf=0x2f7a36, leaf_top=0x59b24a):
    r=b.rng
    th=r.uniform(1.2,1.9)
    # trunk: taper + root flare (bark 텍스처 → 밝은 탄색 베이스)
    b.cone(0.17,0.11,th,0.0,segs=7,colfn=grad_col(hx(0x8a6a44),hx(0xb0916a),0,th), mat="bark")
    b.cone(0.27,0.18,0.24,0.0,segs=7,colfn=solid(srgb_inv(0x7a5e3c)), mat="bark")      # root flare
    # full rounded crown from many overlapping faceted blobs (dome: outer lower)
    cz=th+0.7; crown_r=r.uniform(0.95,1.25)
    for i in range(r.randint(8,11)):
        a=r.uniform(0,math.tau); rad=r.uniform(0.0,crown_r*0.72)
        ox=math.cos(a)*rad; oy=math.sin(a)*rad; oz=r.uniform(-0.3,0.95) - rad*0.35
        rr=r.uniform(0.5,0.82)*(1.18 if rad<0.3 else 1.0)
        lc=hx(leaf)*noise1(r,0.16); tc=hx(leaf_top)*noise1(r,0.1)       # per-cluster hue
        b.ico(rr, cz, sub=2, jitter=0.14, scale=(1,1,0.92), loc=(ox,oy,oz),   # sub2=매끈(블록감↓)
              colfn=grad_col(lc*0.76, tc, cz+oz-rr, cz+oz+rr), mat="leaf")
    # lower skirt blobs for fullness
    for i in range(r.randint(2,3)):
        a=r.uniform(0,math.tau); rad=crown_r*r.uniform(0.5,0.85)
        b.ico(r.uniform(0.45,0.62), cz-r.uniform(0.55,0.95), sub=2, jitter=0.12, scale=(1,1,0.85),
              loc=(math.cos(a)*rad, math.sin(a)*rad, 0),
              colfn=grad_col(hx(leaf)*0.68, hx(leaf_top)*0.9, cz-1.3, cz), mat="leaf")

def tree_pine(b, trunk=0x5a3f24, leaf=0x1f5e30, leaf_top=0x3f8a46):
    r=b.rng; th=r.uniform(0.5,0.8)
    b.cone(0.15,0.1,th,0.0,segs=7,colfn=grad_col(hx(0x7a5a38),hx(0x9c7c50),0,th), mat="bark")
    layers=r.randint(5,7); z=th-0.15; rad=r.uniform(1.0,1.3); hstep=r.uniform(0.72,0.95)
    for i in range(layers):
        f=1-i/(layers+0.6)
        lc=hx(leaf)*noise1(r,0.08)
        b.cone(rad*f, rad*f*0.6, hstep*1.08, z, segs=9,
               colfn=grad_col(lc*0.85, hx(leaf_top), z, z+hstep), mat="leaf")
        z += hstep*0.5                      # overlap more -> denser/fuller
    b.cone(rad*0.17, 0.0, hstep*0.9, z, segs=7, colfn=solid(srgb_inv(leaf_top)), mat="leaf")  # tip

def tree_palm(b):
    r=b.rng; th=r.uniform(2.2,3.0); lean=r.uniform(0.1,0.3)
    # curved trunk via stacked segments
    segs=6; x=0; z=0; dx=lean/segs
    prevr=0.16
    for i in range(segs):
        rr=0.16-0.015*i
        b.cone(prevr,rr,th/segs*1.05, z, segs=6, colfn=solid(srgb_inv(0xa6855a)), mat="bark")
        prevr=rr; z+=th/segs;
    top=z
    for i in range(7):
        a=i/7*math.tau
        bm=bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=4, radius1=0.09, radius2=0.0, depth=1.3)
        for v in bm.verts: v.co.y*=0.35
        R=Euler((math.radians(60),0,a)).to_matrix()
        for v in bm.verts: v.co=R@(v.co+Vector((0,0,0.65)))
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0,0,top));
        b.emit(bm, grad_col(hx(0x2f8a3a), hx(0x5cc255), top, top+1.0), mat="leaf")

def tree_dead(b, big=False):
    r=b.rng; th=r.uniform(1.6,2.4)*(1.3 if big else 1.0)
    col=0x6b5436
    b.cone(0.17 if big else 0.13,0.09,th,0.0,segs=6,colfn=grad_col(hx(0x4a3a24),hx(col),0,th), mat="bark")
    for i in range(r.randint(3,5)):
        a=r.uniform(0,math.tau); z=r.uniform(th*0.4,th*0.95); ln=r.uniform(0.5,1.0)
        bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=5,radius1=0.07,radius2=0.02,depth=ln)
        R=Euler((math.radians(r.uniform(35,70)),0,a)).to_matrix()
        for v in bm.verts: v.co=R@(v.co+Vector((0,0,ln/2)))
        bmesh.ops.translate(bm,verts=bm.verts,vec=(0,0,z)); b.emit(bm, solid(srgb_inv(col)), mat="bark")

def bush(b, leaf=0x2d6e32, top=0x4f9a44):
    r=b.rng
    for i in range(r.randint(5,8)):
        rr=r.uniform(0.4,0.68); a=r.uniform(0,math.tau); rad=r.uniform(0,0.45)
        b.ico(rr, rr*0.72, sub=2, jitter=0.12, scale=(1,1,0.82),
              loc=(math.cos(a)*rad, math.sin(a)*rad, r.uniform(-0.1,0.25)),
              colfn=grad_col(hx(leaf)*noise1(r,0.12)*0.8, hx(top), 0, rr*1.7), mat="leaf")

def rock(b, col=0x8d877a, mossy=False):
    # near-spherical so loadEnvModel's height-normalization doesn't widen it into a slab
    r=b.rng
    b.ico(r.uniform(0.6,0.8), 0.18, sub=3, jitter=0.16, scale=(r.uniform(.92,1.08),r.uniform(.92,1.08),r.uniform(.82,1.0)),
          colfn=grad_col(hx(col)*0.85, hx(col)*1.25, -0.3, 0.9,
                         extra=(lambda co,c: c*0.7+hx(0x3f6b2e)*0.5 if (mossy and co.z>0.3) else c)), mat="rock")

def grass_tuft(b, col=0x4f9a34, tip=0x8fd24a, dry=False, big=False):
    r=b.rng
    if dry: col, tip = 0x9a8a3a, 0xc8b85a
    n = r.randint(16,22) if big else r.randint(9,14)
    spread = 0.38 if big else 0.18
    for i in range(n):
        a=r.uniform(0,math.tau); rad=r.uniform(0,spread); ln=r.uniform(0.4,0.72)*(1.35 if big else 1.0)
        bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=False,segments=3,radius1=0.03,radius2=0.0,depth=ln)
        R=Euler((math.radians(r.uniform(8,30)),0,a)).to_matrix()
        for v in bm.verts: v.co=R@(v.co+Vector((0,0,ln/2)))
        bmesh.ops.translate(bm,verts=bm.verts,vec=(math.cos(a)*rad,math.sin(a)*rad,0))
        b.emit(bm, grad_col(hx(col)*noise1(r,0.1), hx(tip), 0, ln))

def flower_patch(b):
    r=b.rng
    heads=[0xf0d24a,0xe86ab0,0xf2f2f2,0x6ab0ff,0xff8a4a,0xc06bff]
    grass_tuft(b)                                     # grassy base
    for i in range(r.randint(5,9)):
        a=r.uniform(0,math.tau); rad=r.uniform(0.05,0.42); st=r.uniform(0.3,0.5)
        ox=math.cos(a)*rad; oy=math.sin(a)*rad; head=r.choice(heads)
        b.ico(0.07, st, sub=1, scale=(1.5,1.5,0.45), loc=(ox,oy,0), colfn=solid(srgb_inv(head)))
        b.ico(0.028, st+0.02, sub=0, loc=(ox,oy,0.03), colfn=solid(srgb_inv(0xffe88a)))

def grass_blade_clump(b):
    # 인스턴싱 전용 — 넓은 잔디 클럼프(원점 바닥). loadInstanceTemplate()이 원좌표 그대로 사용.
    r=b.rng
    for i in range(r.randint(11,16)):
        a=r.uniform(0,math.tau); rad=r.uniform(0,0.28); ln=r.uniform(0.4,0.66)
        bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=False,segments=3,radius1=0.026,radius2=0.0,depth=ln)
        R=Euler((math.radians(r.uniform(5,26)),0,a)).to_matrix()
        for v in bm.verts: v.co=R@(v.co+Vector((0,0,ln/2)))
        bmesh.ops.translate(bm,verts=bm.verts,vec=(math.cos(a)*rad,math.sin(a)*rad,0))
        b.emit(bm, grad_col(hx(0x3c8a2c)*noise1(r,0.12), hx(0xa0dc4e), 0, ln))

def pebble_cluster(b):
    # 인스턴싱 지면 자갈(2~4알). 엔진이 테마색 틴트.
    r=b.rng
    for i in range(r.randint(2,4)):
        a=r.uniform(0,math.tau); rad=r.uniform(0,0.14)
        b.ico(r.uniform(0.07,0.13), 0.0, sub=1, jitter=0.08, scale=(1,1,0.72),
              loc=(math.cos(a)*rad,math.sin(a)*rad,0),
              colfn=grad_col(hx(0x8f877a)*0.8, hx(0x9f968a), -0.05, 0.14))

def ember_cluster(b):
    # 인스턴싱 잉걸(어두운 돌 + 뜨거운 상단 발광 → 블룸). MeshBasic로 렌더.
    r=b.rng
    for i in range(r.randint(2,4)):
        a=r.uniform(0,math.tau); rad=r.uniform(0,0.14)
        b.ico(r.uniform(0.08,0.14), 0.0, sub=1, jitter=0.1, scale=(1,1,0.8),
              loc=(math.cos(a)*rad,math.sin(a)*rad,0),
              colfn=grad_col(hx(0x241310), np.array([1.0,0.42,0.12])*2.2, -0.08, 0.16))

def shard_cluster(b):
    # 인스턴싱 작은 결정(발광 → 블룸). MeshBasic로 렌더.
    r=b.rng
    for i in range(r.randint(2,3)):
        a=r.uniform(0,math.tau); rad=r.uniform(0,0.12); h=r.uniform(0.28,0.5); rr=r.uniform(0.05,0.09)
        bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=5,radius1=rr,radius2=0.0,depth=h)
        bmesh.ops.translate(bm,verts=bm.verts,vec=(0,0,h/2))
        tilt=r.uniform(0,0.3); az=r.uniform(0,math.tau); R=Euler((tilt,0,az)).to_matrix()
        for v in bm.verts: v.co=R@v.co
        bmesh.ops.translate(bm,verts=bm.verts,vec=(math.cos(a)*rad,math.sin(a)*rad,0))
        b.emit(bm, grad_col(np.array([0.5,0.8,1.0])*1.4, np.array([0.85,1.0,1.0])*1.9, 0, h))

def flower(b, head=0xf0d24a):
    r=b.rng; st=r.uniform(0.35,0.55)
    b.cone(0.02,0.015,st,0,segs=4,colfn=solid(srgb_inv(0x3f7a30)))
    # petals
    for i in range(5):
        a=i/5*math.tau
        bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=4,radius1=0.08,radius2=0.03,depth=0.03)
        for v in bm.verts: v.co.y*=1.6
        R=Euler((math.radians(70),0,a)).to_matrix()
        for v in bm.verts: v.co=R@(v.co+Vector((0,0.12,0)))
        bmesh.ops.translate(bm,verts=bm.verts,vec=(0,0,st)); b.emit(bm, solid(srgb_inv(head)))
    b.ico(0.06,st,sub=1,colfn=solid(srgb_inv(0xffe88a)))

def mushroom(b, cap=0xc0392b):
    r=b.rng; st=r.uniform(0.25,0.4)
    b.cone(0.07,0.09,st,0,segs=7,colfn=solid(srgb_inv(0xe8e0cf)))
    b.ico(r.uniform(0.18,0.26), st, sub=1, scale=(1,1,0.6), colfn=solid(srgb_inv(cap)))
    # spots
    for i in range(r.randint(3,5)):
        a=r.uniform(0,math.tau); rr=r.uniform(0.05,0.14)
        b.ico(0.03, st+0.03, sub=0, loc=(math.cos(a)*rr,math.sin(a)*rr,0.02), colfn=solid(srgb_inv(0xfff4e0)))

def cactus(b):
    r=b.rng; h=r.uniform(2.0,2.7); body=0x3a7152; bodytop=0x57986a
    # tall ribbed saguaro body (low segs -> faceted ribs) + domed top
    b.cone(0.26,0.22,h,0,segs=10,colfn=grad_col(hx(body),hx(bodytop),0,h))
    b.ico(0.22, h, sub=1, scale=(1,1,0.7), colfn=solid(srgb_inv(bodytop)))  # rounded top
    arms = 2
    used=[]
    for k in range(arms):
        az=r.uniform(0,math.tau)
        while any(abs(az-u)<1.0 for u in used): az=r.uniform(0,math.tau)
        used.append(az)
        zz=r.uniform(h*0.45,h*0.62); al=r.uniform(0.35,0.5); ah=r.uniform(0.5,0.75)
        dx=math.cos(az); dy=math.sin(az)
        # horizontal elbow out
        bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=7,radius1=0.12,radius2=0.11,depth=al)
        R=Euler((math.radians(90),0,az)).to_matrix()
        for v in bm.verts: v.co=R@(v.co+Vector((0,0,al/2)))
        bmesh.ops.translate(bm,verts=bm.verts,vec=(0,0,zz)); b.emit(bm, grad_col(hx(body),hx(bodytop),zz-0.3,zz+ah))
        # vertical rise + cap
        ex=dx*al; ey=dy*al
        bm2=bmesh.new(); bmesh.ops.create_cone(bm2,cap_ends=True,segments=7,radius1=0.11,radius2=0.1,depth=ah)
        bmesh.ops.translate(bm2,verts=bm2.verts,vec=(ex,ey,zz+ah/2)); b.emit(bm2, grad_col(hx(body),hx(bodytop),zz,zz+ah))
        bm3=bmesh.new(); bmesh.ops.create_icosphere(bm3,subdivisions=1,radius=0.1)
        for v in bm3.verts: v.co.z*=0.7
        bmesh.ops.translate(bm3,verts=bm3.verts,vec=(ex,ey,zz+ah)); b.emit(bm3, solid(srgb_inv(bodytop)))

def crystal(b, col=0x6fb7ff, big=False, tall=False):
    r=b.rng; n=r.randint(3,6); base=0.0
    for i in range(n):
        rr=r.uniform(0.1,0.22)*(1.6 if big else 1.0)
        h=r.uniform(0.5,0.9)*(2.4 if tall else (1.8 if big else 1.0))
        ox=r.uniform(-0.25,0.25); oy=r.uniform(-0.25,0.25)
        bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=6,radius1=rr,radius2=rr*0.6,depth=h*0.6)
        bmesh.ops.translate(bm,verts=bm.verts,vec=(0,0,h*0.3))
        bm2=bmesh.new(); bmesh.ops.create_cone(bm2,cap_ends=True,segments=6,radius1=rr*0.6,radius2=0.001,depth=h*0.45)
        bmesh.ops.translate(bm2,verts=bm2.verts,vec=(0,0,h*0.72))
        tilt=r.uniform(0,0.35); az=r.uniform(0,math.tau); R=Euler((tilt,0,az)).to_matrix()
        for bb in (bm,bm2):
            for v in bb.verts: v.co=R@v.co
            bmesh.ops.translate(bb,verts=bb.verts,vec=(ox,oy,0))
            b.emit(bb, grad_col(hx(col)*1.2, hx(col)*1.9, 0, h))  # bright -> bloom

def ice_shard(b):
    crystal(b, col=0xbfe8ff, big=False)

def lava_rock(b, big=False):
    r=b.rng
    b.ico(r.uniform(0.62,0.85)*(1.25 if big else 1.0), 0.18, sub=1, jitter=0.26,
          scale=(1,1,0.92),
          colfn=grad_col(hx(0x1a1110), hx(0x332018), -0.4, 0.9,
                 extra=(lambda co,c: (np.array([1.0,0.42,0.12])*1.9) if co.z<0.0 and (abs(co.x)+abs(co.y))>0.5 else c)))

def stump(b):
    r=b.rng; h=r.uniform(0.3,0.45)
    b.cone(0.3,0.26,h,0,segs=9,colfn=grad_col(hx(0x7a5e3c),hx(0x9c7c50),0,h), mat="bark")
    b.ico(0.24,h,sub=1,scale=(1,1,0.15),colfn=solid(srgb_inv(0xb09468)), mat="bark")

def rock_big(b, col=0x8d877a):
    r=b.rng
    b.ico(r.uniform(0.95,1.2),0.28,sub=3,jitter=0.22,scale=(r.uniform(.9,1.1),r.uniform(.9,1.1),r.uniform(.82,1.02)),
          colfn=grad_col(hx(col)*0.82, hx(col)*1.22, -0.5, 1.3), mat="rock")

def srgb_inv(hexv):  # pass-through sRGB tuple for solid()
    return tuple(hx(hexv))

# ============ REGISTRY ============
PROPS = {
 "bl_tree1": lambda b: tree_round(b),
 "bl_tree2": lambda b: tree_round(b, leaf=0x357f3b, leaf_top=0x62bb50),
 "bl_tree_snow": lambda b: tree_round(b, leaf=0x3f6f4a, leaf_top=0xeef6ff),
 "bl_pine1": lambda b: tree_pine(b),
 "bl_pine2": lambda b: tree_pine(b, leaf=0x24683a, leaf_top=0x4f9a52),
 "bl_pine_snow": lambda b: tree_pine(b, leaf=0x3a6246, leaf_top=0xf0f7ff),
 "bl_palm1": lambda b: tree_palm(b),
 "bl_dead1": lambda b: tree_dead(b),
 "bl_dead2": lambda b: tree_dead(b, big=False),
 "bl_deadbig1": lambda b: tree_dead(b, big=True),
 "bl_bush1": lambda b: bush(b),
 "bl_bush2": lambda b: bush(b, leaf=0x3a7a2e, top=0x6fae3f),
 "bl_rock1": lambda b: rock(b),
 "bl_rock2": lambda b: rock(b, col=0x7a7468, mossy=True),
 "bl_rockbig1": lambda b: rock_big(b),
 "bl_rockbig2": lambda b: rock_big(b, col=0x9a8f7e),
 "bl_grass1": lambda b: grass_tuft(b),
 "bl_grass2": lambda b: grass_tuft(b, col=0x5aa83a, tip=0xa6e05a),
 "bl_grass_big": lambda b: grass_tuft(b, col=0x4a9a34, tip=0x9ad84a, big=True),
 "bl_grass_dry": lambda b: grass_tuft(b, dry=True),
 "bl_flowerpatch": lambda b: flower_patch(b),
 "bl_grassblade": lambda b: grass_blade_clump(b),
 "bl_pebble": lambda b: pebble_cluster(b),
 "bl_ember": lambda b: ember_cluster(b),
 "bl_shard": lambda b: shard_cluster(b),
 "bl_tree3": lambda b: tree_round(b, leaf=0x2a6e3c, leaf_top=0x6cc255),
 "bl_flowerY": lambda b: flower(b, head=0xf0d24a),
 "bl_flowerP": lambda b: flower(b, head=0xe86ab0),
 "bl_flowerW": lambda b: flower(b, head=0xf2f2f2),
 "bl_mushroom1": lambda b: mushroom(b),
 "bl_mushroom2": lambda b: mushroom(b, cap=0x8a3ab0),
 "bl_cactus1": lambda b: cactus(b),
 "bl_crystal1": lambda b: crystal(b),
 "bl_crystalbig1": lambda b: crystal(b, big=True),
 "bl_crystaltall1": lambda b: crystal(b, tall=True),
 "bl_ice1": lambda b: ice_shard(b),
 "bl_lava1": lambda b: lava_rock(b),
 "bl_lavabig1": lambda b: lava_rock(b, big=True),
 "bl_stump1": lambda b: stump(b),
}

TILE = {"bark": 2.2, "leaf": 3.4, "rock": 1.7}
_img_cache = {}
def _img(path, noncolor=False):
    k=(path,noncolor)
    if k in _img_cache: return _img_cache[k]
    im=bpy.data.images.load(path, check_existing=True)
    try: im.scale(512,512)                 # GLB 임베드 용량↓
    except Exception: pass
    if noncolor:
        try: im.colorspace_settings.name='Non-Color'
        except Exception: pass
    _img_cache[k]=im; return im

# 재질: flat=버텍스컬러, bark/rock=색+노멀+러프 텍스처, leaf=초록버텍스+노멀맵(잎 요철)
def get_mat(key):
    mn="m_"+key
    if mn in bpy.data.materials: return bpy.data.materials[mn]
    mat=bpy.data.materials.new(mn); mat.use_nodes=True; nt=mat.node_tree; nt.nodes.clear()
    out=nt.nodes.new("ShaderNodeOutputMaterial"); bsdf=nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    textured = bool(TEX) and key in ("bark","leaf","rock")
    if not textured:
        vc=nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name="Col"
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"]); return mat
    uv=nt.nodes.new("ShaderNodeTexCoord"); mp=nt.nodes.new("ShaderNodeMapping")
    s=TILE.get(key,2.0); mp.inputs["Scale"].default_value=(s,s,s)
    nt.links.new(uv.outputs["UV"], mp.inputs["Vector"])
    base=os.path.join(TEX, key)
    if key!="leaf":                         # bark/rock: 색 텍스처(런타임 COLOR_0 곱)
        ci=nt.nodes.new("ShaderNodeTexImage"); ci.image=_img(base+"_col.jpg")
        nt.links.new(mp.outputs["Vector"], ci.inputs["Vector"]); nt.links.new(ci.outputs["Color"], bsdf.inputs["Base Color"])
    else:                                   # leaf: 초록 버텍스색 유지, 노멀로 잎 요철만
        vc=nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name="Col"; nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    ni=nt.nodes.new("ShaderNodeTexImage"); ni.image=_img(base+"_nrm.jpg", True); nmn=nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(mp.outputs["Vector"], ni.inputs["Vector"]); nt.links.new(ni.outputs["Color"], nmn.inputs["Color"]); nt.links.new(nmn.outputs["Normal"], bsdf.inputs["Normal"])
    ri=nt.nodes.new("ShaderNodeTexImage"); ri.image=_img(base+"_rgh.jpg", True)
    nt.links.new(mp.outputs["Vector"], ri.inputs["Vector"]); nt.links.new(ri.outputs["Color"], bsdf.inputs["Roughness"])
    return mat

def _ensure_world():
    scn=bpy.context.scene
    if scn.world is None:
        w=bpy.data.worlds.new("w"); scn.world=w; w.use_nodes=True
        bg=w.node_tree.nodes.get("Background")
        if bg: bg.inputs[1].default_value=1.0

def bake_ao(obj, mesh):
    scn=bpy.context.scene
    scn.render.engine='CYCLES'
    try: scn.cycles.device='CPU'
    except Exception: pass
    scn.cycles.samples=16
    _ensure_world()
    ao=mesh.color_attributes.new(name="AO", type='FLOAT_COLOR', domain='POINT')
    try: mesh.color_attributes.active_color_index=mesh.color_attributes.find("AO")
    except Exception: pass
    scn.render.bake.target='VERTEX_COLORS'
    for o in bpy.data.objects: o.select_set(False)
    obj.select_set(True); bpy.context.view_layer.objects.active=obj
    try:
        bpy.ops.object.bake(type='AO')
    except Exception as e:
        print("AO bake fail:", e)
        try: mesh.color_attributes.remove(ao)
        except Exception: pass
        mesh.color_attributes.active_color_index=mesh.color_attributes.find("Col"); return
    n=len(mesh.vertices)
    aobuf=np.empty(n*4,dtype=np.float32); ao.data.foreach_get("color",aobuf)
    colattr=mesh.color_attributes["Col"]; colbuf=np.empty(n*4,dtype=np.float32); colattr.data.foreach_get("color",colbuf)
    av=aobuf.reshape(n,4)[:,0]; f=(0.42+0.58*av)   # AO 바닥 0.42
    c=colbuf.reshape(n,4); c[:,0]*=f; c[:,1]*=f; c[:,2]*=f
    colattr.data.foreach_set("color", c.reshape(-1))
    mesh.color_attributes.remove(ao)
    mesh.color_attributes.active_color_index=mesh.color_attributes.find("Col")

def build_and_export(name):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
    b=Build(hash(name)&0xFFFF); PROPS[name](b)
    mesh=bpy.data.meshes.new(name); mesh.from_pydata(b.V,[],b.F); mesh.update()
    ca=mesh.color_attributes.new(name="Col", type='FLOAT_COLOR', domain='POINT')
    cols=srgb_lin(np.array(b.C)); flat=np.empty(len(b.V)*4,dtype=np.float32)
    flat[0::4]=cols[:,0]; flat[1::4]=cols[:,1]; flat[2::4]=cols[:,2]; flat[3::4]=1.0
    ca.data.foreach_set("color", flat)
    try: mesh.color_attributes.active_color_index=0
    except Exception: pass
    # 재질 슬롯(b.mats 순서) + 페이스별 material_index
    for k in b.mats: mesh.materials.append(get_mat(k))
    if len(b.mats) > 1: mesh.polygons.foreach_set("material_index", b.Fmat)
    # 매끈 셰이딩(블록감↓): 바위/나무 smooth, 결정·얼음·잉걸·용암은 각진 유지
    for p in mesh.polygons: p.use_smooth = not name.startswith(("bl_crystal","bl_ice","bl_shard","bl_ember","bl_lava"))
    mesh.update()
    obj=bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(obj)
    obj.select_set(True); bpy.context.view_layer.objects.active=obj
    # UV 언랩(텍스처 매핑용) — bark/leaf/rock 재질이 있을 때
    if TEX and any(k in ("bark","leaf","rock") for k in b.mats):
        try:
            bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.uv.smart_project(angle_limit=1.2, island_margin=0.02)
            bpy.ops.object.mode_set(mode='OBJECT')
        except Exception as e:
            print("UV fail:", e)
            try: bpy.ops.object.mode_set(mode='OBJECT')
            except Exception: pass
    # 앰비언트 오클루전 베이크 → 버텍스컬러에 곱(틈새·수관 아래 어둡게 = 입체감)
    if AO and len(b.V) > 60: bake_ao(obj, mesh)
    path=os.path.join(OUT, name+".glb")
    kw=dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True)
    if TEX: kw["export_image_format"]='JPEG'   # 텍스처 임베드(용량↓)
    bpy.ops.export_scene.gltf(**kw)
    return os.path.getsize(path), len(b.V)

names = ONLY if ONLY else list(PROPS.keys())
for nm in names:
    sz,vc = build_and_export(nm)
    print("PROP %-16s verts=%4d %5.1fKB" % (nm, vc, sz/1024))
print("PROPS_DONE", len(names))
