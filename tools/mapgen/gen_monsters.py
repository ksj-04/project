# -*- coding: utf-8 -*-
# Stylized rigged MONSTER generator (Blender 5.2, headless).
#   Builds a toon-friendly, vertex-colored low-poly monster, rigid-skins it to a
#   small armature, bakes idle/run/attack actions, and exports one GLB per clip
#   into public/models/enemies/<id>/ so the engine's loadEnemyTemplate() +
#   AnimationMixer path (proven by the elite goblin) can consume it.
#
#   Authored Blender-native Z-up; exported +Y up so loadEnemyTemplate()
#   (normalizes to unit height, foot at y=0) stands them upright.
#
# Run: blender --background --python gen_monsters.py -- \
#          --out "<.../public/models/enemies>" [--only skeleton]
import bpy, bmesh, math, sys, os, random
import numpy as np
from mathutils import Vector, Euler

argv = sys.argv; argv = argv[argv.index("--")+1:] if "--" in argv else []
def argval(f, d=None):
    if f in argv:
        i = argv.index(f)
        if i+1 < len(argv) and not argv[i+1].startswith("--"): return argv[i+1]
    return d
OUT = argval("--out", os.path.join(os.getcwd(), "enemies"))
ONLY = []
if "--only" in argv:
    i = argv.index("--only")+1
    while i < len(argv) and not argv[i].startswith("--"): ONLY.append(argv[i]); i+=1
os.makedirs(OUT, exist_ok=True)
FPS = 30

def hx(h): return np.array(((h>>16&255)/255.0,(h>>8&255)/255.0,(h&255)/255.0))
def srgb_lin(c):
    c = np.clip(np.asarray(c,dtype=np.float64),0,4)
    return np.where(c<=0.04045, c/12.92, ((c+0.055)/1.055)**2.4)

# ---- geometry + color + bone-weight accumulator ----
# Each emitted primitive is tagged with a bone name; every one of its verts is
# rigid-skinned (weight 1.0) to that bone. Low-poly segmented bodies look right
# with rigid skinning and it is far more robust headless than smooth auto-weights.
class Build:
    def __init__(self, seed):
        self.V=[]; self.F=[]; self.C=[]; self.Bone=[]  # per-vertex bone name
        self.rng=random.Random(seed)
    def emit(self, bm, colfn, bone):
        bm.verts.index_update(); bm.faces.ensure_lookup_table()
        base=len(self.V)
        for v in bm.verts:
            co=v.co; self.V.append((co.x,co.y,co.z)); self.C.append(colfn(co)); self.Bone.append(bone)
        for f in bm.faces:
            self.F.append([base+v.index for v in f.verts])
        bm.free()
    def _xform(self, bm, scale, loc, rot):
        if rot is not None:
            R=Euler(rot).to_matrix()
            for v in bm.verts: v.co=R@v.co
        if scale!=(1,1,1):
            for v in bm.verts: v.co.x*=scale[0]; v.co.y*=scale[1]; v.co.z*=scale[2]
        bmesh.ops.translate(bm, verts=bm.verts, vec=loc)
    def box(self, sx, sy, sz, loc, colfn, bone, rot=None):
        bm=bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts: v.co.x*=sx; v.co.y*=sy; v.co.z*=sz
        self._xform(bm, (1,1,1), loc, rot); self.emit(bm, colfn, bone)
    def cyl(self, r1, r2, depth, loc, colfn, bone, segs=7, rot=None, cap=True):
        bm=bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=cap, segments=segs, radius1=r1, radius2=r2, depth=depth)
        self._xform(bm, (1,1,1), loc, rot); self.emit(bm, colfn, bone)
    def ico(self, r, loc, colfn, bone, sub=1, scale=(1,1,1), jitter=0.0, rot=None):
        bm=bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        if jitter:
            for v in bm.verts: v.co += Vector((self.rng.uniform(-jitter,jitter) for _ in range(3)))
        self._xform(bm, scale, loc, rot); self.emit(bm, colfn, bone)
    def torus(self, R, rr, loc, colfn, bone, maj=10, mino=5, rot=None, scale=(1,1,1), arc=1.0):
        # manual torus (bmesh.ops.create_torus doesn't exist in this build). arc<1 → open ring (ribs).
        bm=bmesh.new(); grid=[[None]*mino for _ in range(maj)]
        for i in range(maj):
            th=i/maj*math.tau*arc
            for j in range(mino):
                ph=j/mino*math.tau
                x=(R+rr*math.cos(ph))*math.cos(th); y=(R+rr*math.cos(ph))*math.sin(th); z=rr*math.sin(ph)
                grid[i][j]=bm.verts.new((x,y,z))
        imax = maj if arc>=0.999 else maj-1
        for i in range(imax):
            for j in range(mino):
                a=grid[i][j]; c=grid[(i+1)%maj][j]; d=grid[(i+1)%maj][(j+1)%mino]; e=grid[i][(j+1)%mino]
                bm.faces.new((a,c,d,e))
        self._xform(bm, scale, loc, rot); self.emit(bm, colfn, bone)

def solid(c):
    c=np.array(c)
    def f(co): return tuple(c)
    return f
def grad(base, top, z0, z1):
    base=np.array(base); top=np.array(top)
    def f(co):
        t=max(0.0,min(1.0,(co.z-z0)/max(1e-3,z1-z0)))
        return tuple(base*(1-t)+top*t)
    return f
def noise1(rng, a=0.1): return 1.0 + rng.uniform(-a,a)

# ============ RIG SPECS ============
# bones: name -> (head, tail, parent). Z-up. A bone rotates its skinned verts
# around its HEAD. Arms/legs are single-segment (swing from shoulder/hip), matching
# the procedural enemies that rotate whole limb groups.
HUMANOID_BONES = [
    ("hips",  (0.0,0.0,0.90), (0.0,0.0,1.15), None),
    ("spine", (0.0,0.0,1.15), (0.0,0.0,1.55), "hips"),
    ("head",  (0.0,0.0,1.55), (0.0,0.0,1.98), "spine"),
    ("armL",  (0.30,0.0,1.45),(0.30,0.0,0.95),"spine"),
    ("armR",  (-0.30,0.0,1.45),(-0.30,0.0,0.95),"spine"),
    ("legL",  (0.16,0.0,0.88),(0.16,0.0,0.40),"hips"),
    ("legR",  (-0.16,0.0,0.88),(-0.16,0.0,0.40),"hips"),
]
# floating robed boss (no legs). hips bone = robe base so stripRootMotion leaves pose intact.
REAPER_BONES = [
    ("hips",  (0.0,0.0,0.10),(0.0,0.0,0.45), None),
    ("spine", (0.0,0.0,0.45),(0.0,0.0,1.45), "hips"),
    ("head",  (0.0,0.0,1.45),(0.0,0.0,2.10), "spine"),
    ("armL",  (0.34,0.0,1.5),(0.52,0.0,0.95),"spine"),
    ("armR",  (-0.34,0.0,1.5),(-0.6,0.0,0.95),"spine"),  # grips scythe
]

# ============ MONSTER BODIES ============
# Mirror the procedural look in engine3d (buildSkeleton colors/proportions).
def body_skeleton(b):
    r=b.rng
    bone=hx(0xe9e4d4); boneD=hx(0xc2bba6); boneA=hx(0xa89c80); socket=hx(0x1c1610)
    metal=hx(0xd0d6de); metalD=hx(0x8a9099); hilt=hx(0x3a2a18); gold=hx(0x9a7b2e)
    eye=np.array([1.7,0.16,0.1])   # bright red -> bloom
    S=solid
    # ================= PELVIS (hips) =================
    b.box(0.3,0.2,0.14,(0,0,0.9),S(boneA),"hips")                          # sacrum block
    for sx in (-1,1):
        b.box(0.14,0.1,0.22,(sx*0.14,0.0,0.82),S(boneD),"hips",rot=(0,sx*-0.3,0))  # iliac crest (hip wing)
        b.box(0.08,0.1,0.12,(sx*0.11,0.0,0.68),S(boneA),"hips")            # ischium
    # ================= SPINE: lumbar vertebrae =================
    for i in range(3):
        z=0.98+i*0.07
        b.cyl(0.05,0.05,0.045,(0,-0.04,z),S(boneA),"hips" if i==0 else "spine",segs=6)  # vertebra disc
        b.box(0.03,0.07,0.03,(0,-0.09,z),S(boneA),"spine")                 # spinous process (back nub)
    # thoracic spine behind ribcage
    b.cyl(0.045,0.04,0.42,(0,-0.05,1.32),S(boneA),"spine",segs=6)
    # ================= RIBCAGE (horizontal hoops, compressed front-back) =================
    for i in range(6):
        t=i/5.0
        R=0.3-0.085*abs(t-0.35)-0.04*t                                     # barrel: widest mid
        z=1.12+i*0.078
        b.torus(R,0.022,(0,-0.01,z),S(bone if i%2==0 else boneD),"spine",maj=14,mino=4,scale=(1.0,0.78,1.0))
    b.box(0.07,0.04,0.42,(0,0.2,1.3),S(bone),"spine")                      # sternum (front)
    # clavicles + shoulder blades
    for sx in (-1,1):
        b.cyl(0.028,0.022,0.3,(sx*0.0,0.14,1.5),S(boneD),"spine",segs=5,rot=(0,math.radians(sx*70),0))  # clavicle
        b.box(0.12,0.05,0.18,(sx*0.18,-0.12,1.4),S(boneA),"spine",rot=(0,sx*0.3,0))  # scapula
    # neck vertebrae (move with head)
    for i in range(2):
        b.cyl(0.05,0.047,0.05,(0,-0.02,1.56+i*0.06),S(boneD),"head",segs=6)
    # ================= SKULL =================
    b.ico(0.23,(0,-0.01,1.76),S(bone),"head",sub=2,scale=(0.95,1.02,1.0))  # cranium
    b.ico(0.18,(0,0.02,1.86),S(bone),"head",sub=2,scale=(0.9,0.85,0.7))    # crown cap (overlap, rounder top)
    b.box(0.32,0.16,0.14,(0,0.14,1.74),S(bone),"head")                     # brow/face plate
    for sx in (-1,1):                                                      # cheekbones
        b.box(0.08,0.1,0.1,(sx*0.14,0.14,1.66),S(boneD),"head",rot=(0,0,sx*0.25))
        b.ico(0.075,(sx*0.1,0.15,1.75),S(socket),"head",sub=1,scale=(1.1,0.9,1.15))  # deep eye socket
        b.ico(0.04,(sx*0.1,0.2,1.75),S(eye),"head",sub=1)                  # glowing eye (protruding)
    b.box(0.035,0.08,0.09,(0,0.21,1.68),S(socket),"head")                  # nasal cavity (dark)
    # jaw + teeth
    b.box(0.26,0.13,0.08,(0,0.1,1.56),S(boneD),"head")                     # mandible
    b.box(0.22,0.06,0.05,(0,0.19,1.595),S(boneA),"head")                   # upper teeth row base
    for k in range(6):
        b.box(0.028,0.03,0.045,(-0.1+k*0.04,0.21,1.6),S(bone),"head")      # upper teeth
        b.box(0.028,0.03,0.04,(-0.1+k*0.04,0.2,1.555),S(boneD),"head")     # lower teeth
    # ================= ARMS =================
    for side,bn in ((1,"armL"),(-1,"armR")):
        sx=side
        b.ico(0.075,(sx*0.3,0.02,1.43),S(bone),bn,sub=1)                   # shoulder ball
        b.cyl(0.05,0.042,0.4,(sx*0.3,0.02,1.2),S(bone),bn,segs=6)          # humerus
        b.ico(0.052,(sx*0.3,0.02,0.99),S(boneD),bn,sub=1)                  # elbow ball
        b.cyl(0.042,0.034,0.4,(sx*0.3,0.03,0.78),S(boneA),bn,segs=6)       # radius/ulna
        b.ico(0.06,(sx*0.3,0.04,0.56),S(bone),bn,sub=1,scale=(1.1,1,0.7))  # palm
        for f in range(3):                                                 # finger stubs
            b.box(0.018,0.02,0.09,(sx*0.3-0.03+f*0.03,0.07,0.49),S(boneD),bn)
    # longsword in right hand (armR local): blade down -z, bright steel -> subtle bloom
    b.box(0.05,0.045,0.22,(-0.3,0.06,0.5),S(hilt),"armR")                  # grip
    b.ico(0.045,(-0.3,0.06,0.62),S(gold),"armR",sub=1)                     # pommel
    b.box(0.26,0.06,0.06,(-0.3,0.06,0.4),S(gold),"armR")                   # crossguard
    b.box(0.09,0.028,0.5,(-0.3,0.06,0.13),S(metal),"armR")                 # blade
    b.box(0.03,0.032,0.55,(-0.3,0.06,0.13),S(metalD),"armR")              # fuller (center groove, darker)
    b.cyl(0.045,0.0,0.16,(-0.3,0.06,-0.19),S(metal),"armR",segs=4)         # blade tip
    # ================= LEGS =================
    for side,bn in ((1,"legL"),(-1,"legR")):
        sx=side
        b.ico(0.07,(sx*0.16,0,0.86),S(boneD),bn,sub=1)                     # hip joint ball
        b.cyl(0.055,0.046,0.42,(sx*0.16,0,0.64),S(bone),bn,segs=6)         # femur
        b.ico(0.058,(sx*0.16,0.02,0.42),S(boneD),bn,sub=1)                 # knee cap
        b.cyl(0.048,0.038,0.4,(sx*0.16,0,0.22),S(boneA),bn,segs=6)         # tibia
        b.ico(0.045,(sx*0.16,0,0.04),S(boneD),bn,sub=1)                    # ankle
        b.box(0.12,0.26,0.07,(sx*0.16,0.07,0.035),S(bone),bn)             # foot
        for t in range(3):                                                 # toe bones
            b.box(0.025,0.05,0.04,(sx*0.16-0.03+t*0.03,0.2,0.03),S(boneD),bn)
    return HUMANOID_BONES

def body_reaper(b):
    r=b.rng
    robe=hx(0x2a1d3a); robeD=hx(0x160f22); robeH=hx(0x4a3560); boneC=hx(0xe4dcc8); boneD=hx(0xb6ac90)
    metal=hx(0xc6ccd6); metalD=hx(0x7d8390)
    eye=np.array([0.85,0.3,1.9])          # glowing purple -> bloom
    edge=np.array([0.7,0.35,1.7])*1.2     # scythe glow -> bloom
    S=solid
    # ===== ROBE (faceted cone, folds, torn hem) =====
    b.cyl(0.74,0.3,1.5,(0,0,0.85),grad(robeD, robe, 0.1, 1.6),"spine",segs=11)   # main robe
    b.cyl(0.78,0.5,0.45,(0,0,0.3),S(robeD),"hips",segs=11)                        # flared hem base
    # vertical fold ridges (catch AO -> depth)
    for k in range(11):
        a=k/11*math.tau; rr=0.72
        b.cyl(0.07,0.03,1.35,(math.cos(a)*rr*0.9,math.sin(a)*rr*0.9,0.8),S(robeD),"spine",segs=3,rot=(0.06,0,a))
    # torn hem points
    for k in range(9):
        a=k/9*math.tau
        b.cyl(0.09,0.0,0.3,(math.cos(a)*0.74,math.sin(a)*0.74,0.18),S(robeD),"hips",segs=3)
    # shoulder mantle (cowl over shoulders)
    b.cyl(0.52,0.62,0.4,(0,0,1.5),grad(robeH, robeD, 1.4,1.9),"spine",segs=11)
    b.ico(0.5,(0,0,1.62),S(robeD),"spine",sub=1,scale=(1.1,1.0,0.5))             # mantle dome
    # ===== HOOD + face void + eyes =====
    b.cyl(0.42,0.2,0.62,(0,0.0,1.78),grad(robe, robeD, 1.5,2.2),"head",segs=10)  # hood cone
    b.ico(0.3,(0,0.02,2.0),S(robeD),"head",sub=2,scale=(1.0,0.95,1.05))          # hood crown
    b.ico(0.26,(0,0.2,1.74),S(hx(0x070409)),"head",sub=1,scale=(1.0,0.7,1.2))    # dark face void
    for sx in (-1,1):
        b.ico(0.055,(sx*0.11,0.34,1.78),S(eye),"head",sub=1)                     # glowing eye
    b.cyl(0.46,0.3,0.16,(0,0.08,1.56),S(robeD),"head",segs=10)                    # hood brim
    # ===== SLEEVES + skeletal hands =====
    for side,bn in ((1,"armL"),(-1,"armR")):
        sx=side
        b.cyl(0.17,0.1,0.55,(sx*0.42,0.05,1.2),grad(robeD,robe,0.9,1.5),bn,segs=7,rot=(0,sx*0.5,0))  # sleeve
        b.ico(0.1,(sx*0.52,0.08,0.95),S(boneD),bn,sub=1)                          # wrist bone
        b.ico(0.08,(sx*0.55,0.12,0.86),S(boneC),bn,sub=1,scale=(1.1,1,0.7))       # palm
        for f in range(3):
            b.box(0.02,0.022,0.11,(sx*0.55-0.03+f*0.03,0.15,0.8),S(boneC),bn)     # bony fingers
    # ===== SCYTHE in right hand (armR): long shaft + big forward crescent blade =====
    b.cyl(0.04,0.032,2.05,(-0.56,0.14,0.95),S(hx(0x2a1c12)),"armR",segs=6)        # shaft (long)
    b.cyl(0.06,0.05,0.14,(-0.56,0.14,1.98),S(metalD),"armR",segs=6)               # blade socket
    # big crescent blade sweeping forward (+Y) and curling up, in the Y-Z plane
    for i in range(10):
        t=i/9.0; ang=t*2.3
        py=0.14 + math.sin(ang)*0.82; pz=2.0 + (1-math.cos(ang))*0.62
        w=0.2*(1-t*0.72)+0.03                                                      # width tapers to tip
        b.box(0.055, w, 0.16, (-0.56,py,pz), S(metal if t<0.85 else metalD),"armR",rot=(ang,0,0))
        b.box(0.06, 0.035, 0.16, (-0.56, py+w*0.55, pz+0.01), S(edge),"armR",rot=(ang,0,0))  # glowing edge
    return REAPER_BONES

MONSTERS = {
    "skeleton": body_skeleton,
    "reaper": body_reaper,
}

# ============ ANIMATION ============
# Each action = dict bone -> list of (frame, (rx,ry,rz)) euler keys (radians).
# Angles are local to the bone's rest orientation. idle/run loop (first==last key).
def anim_skeleton():
    d2r=math.radians
    idle = {
        "spine": [(0,(0,0,0)),(30,(d2r(3),0,0)),(60,(0,0,0))],
        "head":  [(0,(0,0,0)),(30,(d2r(-4),0,0)),(60,(0,0,0))],
        "armL":  [(0,(0,0,0)),(30,(0,0,d2r(5)),),(60,(0,0,0))],
        "armR":  [(0,(0,0,0)),(30,(0,0,d2r(-5)),),(60,(0,0,0))],
    }
    sw=d2r(38)  # leg/arm swing amplitude for run
    run = {
        "legL": [(0,(sw,0,0)),(9,(-sw,0,0)),(18,(sw,0,0))],
        "legR": [(0,(-sw,0,0)),(9,(sw,0,0)),(18,(-sw,0,0))],
        "armL": [(0,(d2r(-22),0,0)),(9,(d2r(22),0,0)),(18,(d2r(-22),0,0))],
        "armR": [(0,(d2r(22),0,0)),(9,(d2r(-22),0,0)),(18,(d2r(22),0,0))],
        "spine":[(0,(d2r(6),0,0)),(9,(d2r(10),0,0)),(18,(d2r(6),0,0))],
        "hips": [(0,(0,0,0)),(4,(0,0,0)),(9,(0,0,0))],  # (bob handled via spine)
    }
    # attack: raise right arm overhead then chop down (sword), once
    att = {
        "armR": [(0,(0,0,0)),(8,(d2r(-150),0,0)),(16,(d2r(55),0,0)),(24,(0,0,0))],
        "spine":[(0,(0,0,0)),(8,(d2r(-8),0,0)),(16,(d2r(14),0,0)),(24,(0,0,0))],
    }
    return [("idle", idle, 60, True), ("run", run, 18, True), ("attack", att, 24, False)]

def anim_reaper():
    d2r=math.radians
    idle = {
        "spine": [(0,(0,0,0)),(40,(d2r(2),0,d2r(2))),(80,(0,0,0))],
        "head":  [(0,(0,0,0)),(40,(d2r(3),0,0)),(80,(0,0,0))],
        "armL":  [(0,(0,0,0)),(40,(d2r(-6),0,0)),(80,(0,0,0))],
        "armR":  [(0,(0,0,0)),(40,(d2r(4),0,0)),(80,(0,0,0))],
    }
    # hover loop (used for "run"): a touch more sway as it drifts toward player
    run = {
        "spine": [(0,(d2r(-2),0,d2r(-3))),(20,(d2r(2),0,d2r(3))),(40,(d2r(-2),0,d2r(-3)))],
        "armL":  [(0,(d2r(8),0,0)),(20,(d2r(-8),0,0)),(40,(d2r(8),0,0))],
        "armR":  [(0,(d2r(-6),0,0)),(20,(d2r(8),0,0)),(40,(d2r(-6),0,0))],
        "head":  [(0,(d2r(-3),0,0)),(20,(d2r(3),0,0)),(40,(d2r(-3),0,0))],
    }
    # scythe reap: wind up then sweep across
    att = {
        "armR":  [(0,(0,0,0)),(8,(d2r(-40),0,d2r(-55))),(20,(d2r(35),0,d2r(60))),(30,(0,0,0))],
        "spine": [(0,(0,0,0)),(8,(0,0,d2r(-12))),(20,(0,0,d2r(16))),(30,(0,0,0))],
    }
    return [("idle", idle, 80, True), ("run", run, 40, True), ("attack", att, 30, False)]

ANIMS = {
    "skeleton": anim_skeleton,
    "reaper": anim_reaper,
}

# ============ STAGE FINAL BOSSES (static detailed models) ============
# Bosses mostly float / charge / slam (engine AI drives position + bob), so no walk rig
# is needed. We export a single detailed, AO-baked model.glb; the engine clones it and
# the existing isBoss bob animates it. Authored facing +Y → turned 180° at export.
def body_boss_spirit(b):
    # 초원 — 정령의 신: 떠다니는 청록 자연신(빛나는 코어/뿔관/지팡이)
    teal=hx(0x3fd0c0); tealD=hx(0x1f8f86); tealL=hx(0x8ff0e4)
    glow=np.array([0.65,1.5,1.4])*1.1; core=np.array([0.9,1.8,1.7]); S=solid
    # layered flowing robe (faceted cones) + fold ridges + torn hem
    b.cyl(1.05,0.72,0.95,(0,0,0.48),grad(tealD,teal,0.0,1.4),"s",segs=12)
    b.cyl(0.74,0.46,1.05,(0,0,1.35),grad(teal,tealL,1.0,2.3),"s",segs=12)
    for k in range(12):
        a=k/12*math.tau
        b.cyl(0.09,0.035,1.7,(math.cos(a)*0.78,math.sin(a)*0.78,0.95),S(tealD),"s",segs=3,rot=(0.05,0,a))
    for k in range(10):
        a=k/10*math.tau
        b.cyl(0.12,0.0,0.42,(math.cos(a)*1.0,math.sin(a)*1.0,0.2),S(tealD),"s",segs=3)
    # glowing chest core
    b.ico(0.27,(0,0.24,1.5),S(core),"s",sub=2)
    # shoulder mantle
    b.cyl(0.48,0.64,0.34,(0,0,1.98),grad(tealL,tealD,1.85,2.25),"s",segs=12)
    # head + face shadow + glowing eyes
    b.ico(0.4,(0,0.02,2.46),S(teal),"s",sub=2,scale=(0.95,1.0,1.0))
    b.ico(0.3,(0,0.18,2.42),S(tealD),"s",sub=1,scale=(1,0.65,1.1))
    for sx in (-1,1): b.ico(0.075,(sx*0.15,0.3,2.5),S(glow),"s",sub=1)
    # crown of glowing antler spikes
    for sx,tl in ((-2,0.35),(-1,0.55),(0,0.8),(1,0.55),(2,0.35)):
        b.cyl(0.07,0.0,0.6+(2-abs(sx))*0.12,(sx*0.14,-0.02,2.86),S(glow),"s",segs=4,rot=(0,sx*0.22,0))
    # wispy arms + glowing hands
    for sx in (-1,1):
        b.cyl(0.14,0.08,0.82,(sx*0.56,0.06,1.58),grad(tealD,teal,1.2,2.0),"s",segs=6,rot=(0,sx*0.42,0))
        b.ico(0.12,(sx*0.74,0.12,1.14),S(glow*0.85),"s",sub=1)
    # floating staff + orb (right)
    b.cyl(0.05,0.04,2.7,(0.98,0.12,1.5),S(tealD),"s",segs=6)
    b.ico(0.27,(0.98,0.12,2.95),S(core),"s",sub=2)

def body_boss_dragon(b):
    # 용암 — 삼두룡(최강): 붉은 비늘, 머리 셋, 날개, 꼬리
    sc=hx(0x7a1f1f); scD=hx(0x471010); belly=hx(0xcf8a3a); bellyD=hx(0x8f5c1c)
    eye=np.array([1.9,1.35,0.1]); fire=np.array([1.95,0.65,0.1])*1.15; horn=hx(0x241414); S=solid
    # torso (elongated, hulking) + belly plates
    b.ico(1.5,(0,-0.1,1.7),grad(scD,sc,0.5,3.0),"s",sub=2,scale=(1.18,1.5,1.12))
    b.ico(0.98,(0,0.72,1.55),S(belly),"s",sub=2,scale=(1.0,0.78,1.15))
    for i in range(5): b.box(0.5-i*0.05,0.06,0.16,(0,0.78,1.0+i*0.32),S(bellyD),"s")
    # back ridge spikes
    for i in range(7): b.cyl(0.11,0.0,0.4,(0,-0.7,0.9+i*0.38),S(horn),"s",segs=4)
    # chest/upper-body where necks root
    b.ico(0.9,(0,0.35,2.7),grad(scD,sc,2.2,3.4),"s",sub=2,scale=(1.3,0.9,0.95))
    # three long necks + heads (rise high above body, menacing)
    def head(nx, az):
        # neck: stacked tapering segments sweeping up & forward
        for s in range(4):
            t=s/3.0
            b.cyl(0.26-t*0.08,0.22-t*0.08,0.5,(nx+az*0.3*t, 0.45+t*0.5, 2.95+t*0.95),grad(scD,sc,2.6,4.2),"s",segs=7,rot=(math.radians(-30),0,az*0.5))
        hx0=nx+az*0.9; hy=1.35; hz=4.5
        b.ico(0.44,(hx0,hy,hz),S(sc),"s",sub=2,scale=(1.0,1.5,0.95))                 # elongated head
        b.box(0.34,0.6,0.26,(hx0,hy+0.5,hz-0.08),S(scD),"s")                         # snout
        for sx in (-1,1):
            b.ico(0.11,(hx0+sx*0.18,hy+0.18,hz+0.22),S(eye),"s",sub=1)               # glowing eyes
            b.cyl(0.08,0.0,0.5,(hx0+sx*0.2,hy-0.35,hz+0.3),S(horn),"s",segs=4,rot=(math.radians(-34),0,0))  # horns
        b.ico(0.16,(hx0,hy+0.78,hz-0.14),S(fire),"s",sub=1)                          # fire breath glow
        b.box(0.3,0.1,0.16,(hx0,hy+0.64,hz-0.24),S(horn),"s")                        # lower jaw
    head(0.0,0.0); head(-0.72,-1.0); head(0.72,1.0)
    # wings (membrane + ribs)
    for sx in (-1,1):
        b.box(1.9,0.06,1.25,(sx*2.0,-0.35,2.3),S(scD),"s",rot=(0,sx*0.3,sx*0.34))
        for r in range(3):
            b.cyl(0.055,0.02,1.75,(sx*1.45,-0.3,2.4),S(sc),"s",segs=4,rot=(0,sx*0.3,sx*(0.22+r*0.26)))
    # legs + clawed feet
    for sx in (-1,1):
        b.cyl(0.3,0.22,0.95,(sx*0.82,0.12,0.56),S(scD),"s",segs=6)
        b.box(0.42,0.52,0.14,(sx*0.82,0.32,0.08),S(sc),"s")
        for t in range(3): b.cyl(0.05,0.0,0.2,(sx*0.82-0.13+t*0.13,0.56,0.05),S(horn),"s",segs=3)
    # tail (segmented, trailing back) + spike
    for i in range(7):
        t=i/6.0
        b.ico(0.34-t*0.22,(0,-1.35-t*1.0,1.45-t*0.42),S(sc if i%2==0 else scD),"s",sub=1)
    b.cyl(0.16,0.0,0.6,(0,-2.4,0.6),S(horn),"s",segs=4,rot=(math.radians(60),0,0))

BOSSES = {
    "boss_spirit": body_boss_spirit,
    "boss_dragon": body_boss_dragon,
}

# ============ AMBIENT OCCLUSION (입체감의 핵심) ============
# Cycles로 AO를 버텍스컬러에 베이크 → 눈구멍/갈비뼈 틈/관절/턱 아래가 어두워져 입체감.
# gen_props.bake_ao와 동일 기법. 저폴리라 버텍스 단위지만 틈새 음영은 확실히 읽힘.
def _ensure_world():
    scn=bpy.context.scene
    if scn.world is None:
        scn.world=bpy.data.worlds.new("w")
    scn.world.use_nodes=True
    bg=scn.world.node_tree.nodes.get("Background")
    if bg: bg.inputs[1].default_value=1.0

def bake_ao(obj, mesh, floor=0.32):
    scn=bpy.context.scene
    scn.render.engine='CYCLES'
    try: scn.cycles.device='CPU'
    except Exception: pass
    scn.cycles.samples=24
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
        try: mesh.color_attributes.active_color_index=mesh.color_attributes.find("Col")
        except Exception: pass
        return
    n=len(mesh.vertices)
    aobuf=np.empty(n*4,dtype=np.float32); ao.data.foreach_get("color",aobuf)
    colattr=mesh.color_attributes["Col"]; colbuf=np.empty(n*4,dtype=np.float32); colattr.data.foreach_get("color",colbuf)
    av=aobuf.reshape(n,4)[:,0]; f=(floor+(1.0-floor)*av)
    c=colbuf.reshape(n,4); c[:,0]*=f; c[:,1]*=f; c[:,2]*=f
    colattr.data.foreach_set("color", c.reshape(-1))
    mesh.color_attributes.remove(ao)
    mesh.color_attributes.active_color_index=mesh.color_attributes.find("Col")

# ============ BUILD / SKIN / BAKE / EXPORT ============
def _clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
    for a in list(bpy.data.armatures): bpy.data.armatures.remove(a)
    for ac in list(bpy.data.actions): bpy.data.actions.remove(ac)

def build_mesh(name):
    b=Build(hash(name)&0xFFFF); bones=MONSTERS[name](b)
    mesh=bpy.data.meshes.new(name); mesh.from_pydata(b.V,[],b.F); mesh.update()
    ca=mesh.color_attributes.new(name="Col", type='FLOAT_COLOR', domain='POINT')
    cols=srgb_lin(np.array(b.C)); flat=np.empty(len(b.V)*4,dtype=np.float32)
    flat[0::4]=cols[:,0]; flat[1::4]=cols[:,1]; flat[2::4]=cols[:,2]; flat[3::4]=1.0
    ca.data.foreach_set("color", flat)
    try: mesh.color_attributes.active_color_index=0
    except Exception: pass
    for p in mesh.polygons: p.use_smooth = False  # faceted/toon bony look (matches procedural flatShading)
    mesh.update()
    obj=bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(obj)
    # vertex-color material
    mat=bpy.data.materials.new("m_"+name); mat.use_nodes=True; nt=mat.node_tree; nt.nodes.clear()
    out=nt.nodes.new("ShaderNodeOutputMaterial"); bsdf=nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value=0.7
    vc=nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name="Col"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mesh.materials.append(mat)
    if len(b.V) > 40: bake_ao(obj, mesh)   # 입체감: 틈새 음영을 버텍스컬러에 굽는다
    return obj, b.Bone, bones

def build_armature(name, bonespec):
    arm=bpy.data.armatures.new("rig_"+name); aobj=bpy.data.objects.new("rig_"+name, arm)
    bpy.context.collection.objects.link(aobj)
    bpy.context.view_layer.objects.active=aobj
    bpy.ops.object.mode_set(mode='EDIT')
    eb=arm.edit_bones
    for bn,head,tail,parent in bonespec:
        e=eb.new(bn); e.head=head; e.tail=tail; e.use_connect=False
    for bn,head,tail,parent in bonespec:
        if parent: eb[bn].parent=eb[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return aobj

def skin(obj, aobj, vbones):
    mod=obj.modifiers.new("Armature","ARMATURE"); mod.object=aobj
    obj.parent=aobj
    groups={}
    for i,bn in enumerate(vbones): groups.setdefault(bn,[]).append(i)
    for bn,idx in groups.items():
        vg=obj.vertex_groups.new(name=bn); vg.add(idx,1.0,'REPLACE')

def bake_action(aobj, clipname, keys, nframes):
    _rm=[a for a in bpy.data.actions if a.name==clipname]
    for a in _rm: bpy.data.actions.remove(a)
    act=bpy.data.actions.new(clipname)
    if aobj.animation_data is None: aobj.animation_data_create()
    aobj.animation_data.action=act
    bpy.context.view_layer.objects.active=aobj
    bpy.ops.object.mode_set(mode='POSE')
    for pb in aobj.pose.bones: pb.rotation_mode='XYZ'; pb.rotation_euler=(0,0,0)
    for bn,klist in keys.items():
        pb=aobj.pose.bones.get(bn)
        if not pb: continue
        for f,rot in klist:
            pb.rotation_euler=rot
            aobj.keyframe_insert(data_path='pose.bones["%s"].rotation_euler'%bn, frame=f+1)
    bpy.ops.object.mode_set(mode='OBJECT')
    # loop-friendly frame range
    act.frame_range  # touch
    bpy.context.scene.frame_start=1
    bpy.context.scene.frame_end=nframes+1
    return act

def export_clip(obj, aobj, path):
    for o in bpy.data.objects: o.select_set(False)
    obj.select_set(True); aobj.select_set(True)
    bpy.context.view_layer.objects.active=aobj
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
        export_yup=True, export_animations=True, export_animation_mode='ACTIVE_ACTIONS',
        export_skins=True, export_force_sampling=True)
    return os.path.getsize(path)

def build_monster(name):
    bpy.context.scene.render.fps=FPS
    clips=ANIMS[name]()
    outdir=os.path.join(OUT, name); os.makedirs(outdir, exist_ok=True)
    sizes=[]
    for clipname, keys, nframes, loop in clips:
        _clear()
        obj, vbones, bonespec = build_mesh(name)
        aobj = build_armature(name, bonespec)
        skin(obj, aobj, vbones)
        # face the engine's +Z (enemy rotation.y = atan2(toX,toZ) aims +Z at player).
        # bodies are authored facing +Y (Blender) -> turn 180° about up so face -> three +Z.
        aobj.rotation_euler = (0, 0, math.pi)
        bake_action(aobj, clipname, keys, nframes)
        # model.glb carries the idle clip; run/attack get their own file
        fname = "model.glb" if clipname=="idle" else clipname+".glb"
        sz=export_clip(obj, aobj, os.path.join(outdir, fname))
        sizes.append((fname,sz,nframes))
    return sizes

def build_boss(name):
    # static detailed model + AO, exported facing three +Z (no rig).
    _clear()
    b=Build(hash(name)&0xFFFF); BOSSES[name](b)
    mesh=bpy.data.meshes.new(name); mesh.from_pydata(b.V,[],b.F); mesh.update()
    ca=mesh.color_attributes.new(name="Col", type='FLOAT_COLOR', domain='POINT')
    cols=srgb_lin(np.array(b.C)); flat=np.empty(len(b.V)*4,dtype=np.float32)
    flat[0::4]=cols[:,0]; flat[1::4]=cols[:,1]; flat[2::4]=cols[:,2]; flat[3::4]=1.0
    ca.data.foreach_set("color", flat)
    try: mesh.color_attributes.active_color_index=0
    except Exception: pass
    for p in mesh.polygons: p.use_smooth=False
    mesh.update()
    obj=bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(obj)
    mat=bpy.data.materials.new("m_"+name); mat.use_nodes=True; nt=mat.node_tree; nt.nodes.clear()
    out=nt.nodes.new("ShaderNodeOutputMaterial"); bsdf=nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value=0.68
    vc=nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name="Col"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"]); nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mesh.materials.append(mat)
    if len(b.V)>40: bake_ao(obj, mesh)
    obj.rotation_euler=(0,0,math.pi)  # face three +Z (enemy rotation.y aims +Z at player)
    for o in bpy.data.objects: o.select_set(False)
    obj.select_set(True); bpy.context.view_layer.objects.active=obj
    bpy.ops.object.transform_apply(rotation=True)
    outdir=os.path.join(OUT, name); os.makedirs(outdir, exist_ok=True)
    path=os.path.join(outdir,"model.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True)
    return os.path.getsize(path), len(b.V)

names = ONLY if ONLY else (list(MONSTERS.keys()) + list(BOSSES.keys()))
for nm in names:
    if nm in BOSSES:
        sz,vc = build_boss(nm)
        print("BOSS %-16s model.glb %6.1fKB  %dverts" % (nm, sz/1024, vc))
    else:
        res = build_monster(nm)
        for fn,sz,nf in res:
            print("MON %-12s %-10s %5.1fKB  %dframes" % (nm, fn, sz/1024, nf))
print("MONSTERS_DONE", len(names))
