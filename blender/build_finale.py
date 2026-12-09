"""Builds finale.blend: a band ties itself into a knot, the camera flies through it,
and a shower of small knots gathers into a pile.

Run it with:  npm run finale
That REPLACES finale.blend, so changes made by hand in Blender are lost."""
import bpy, json, os
from math import sin, cos, pi, atan2, copysign
from mathutils import Vector, Quaternion, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")

# ---- Timing, in frames (30 per second) ----
END = 300
TIED = 130       # the tip meets the tail
TIGHT = 160      # the knot has pulled tight
FLY = 190        # the camera starts moving
THROUGH = 214    # the camera is inside the knot
SHOWER = 208     # the small knots appear
# ---- Shape ----
LOOSE, SNUG, OPEN = 1.5, 1.0, 2.7   # how wide the knot is at each stage
BONES = 64
RINGS_PER_BONE = 3
SIDES = 24
WIDTH, THICKNESS, ROUNDNESS, TWISTS, SIZE = 0.62, 0.36, 2.6, 1, 2.4   # same as build_loop.py
PILE = Vector((0, 16, 0))           # where the small knots gather
BLUE = (0.004, 0.06, 0.80)
AQUA = (0.12, 0.90, 0.88)
COLORS = [("Coral", "#FF5033"), ("Cream", "#FFF1DC"), ("Teal", "#04636B")]
# --------------------------------------------


def linear(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def smooth(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 0, END
scene.render.fps = 30
scene.render.resolution_x, scene.render.resolution_y = 1280, 720

# ---------- The path: a long run-up, then once around the knot ----------


def knot(tau):
    t = 5 * pi / 3 - tau
    return Vector((sin(t) + 2 * sin(2 * t), -1.15 * sin(3 * t), cos(t) - 2 * cos(2 * t)))


N = 1440
ring = [knot(2 * pi * i / N) for i in range(N)]
lo = Vector([min(p[k] for p in ring) for k in range(3)])
hi = Vector([max(p[k] for p in ring) for k in range(3)])
mid, unit = (lo + hi) / 2, SIZE / max(hi - lo)
ring = [p - mid for p in ring]

start = ring[0]
heading = (ring[1] - ring[-1]).normalized()
# The run-up leaves the knot smoothly and wanders off to the left, out of view
run = [start, start - heading * 1.5, start - heading * 3.2 + Vector((-0.6, 0, 0.1)), Vector((-8.5, 4.2, -1.6)),
       Vector((-13, 3.2, 0.4)), Vector((-18.5, 2.2, 0.9)), Vector((-25, 2.6, -0.4)), Vector((-33, 2.6, 0)),
       Vector((-42, 2.6, 0)), Vector((-52, 2.6, 0)), Vector((-62, 2.6, 0))]


def catmull(p, i, u):
    a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
    if i == 0:
        a = b + heading * 1.5
    return 0.5 * ((2 * b) + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3)


back = [catmull(run, i, k / 60) for i in range(len(run) - 1) for k in range(60)][1:]
points = list(reversed(back)) + ring + [ring[0].copy()]
first = len(back)            # index where the knot begins
dist = [0.0]
for a, b in zip(points, points[1:]):
    dist.append(dist[-1] + (b - a).length)
LENGTH = dist[-1] - dist[first]   # the band is exactly as long as the knot

count = len(points)
tang = [(points[min(i + 1, count - 1)] - points[max(i - 1, 0)]).normalized() for i in range(count)]
tang[first] = tang[-1] = heading
side = [None] * count
side[first] = heading.orthogonal().normalized()
for i in range(first + 1, count):
    side[i] = (tang[i - 1].rotation_difference(tang[i]) @ side[i - 1]).normalized()
for i in range(first - 1, -1, -1):
    side[i] = (tang[i + 1].rotation_difference(tang[i]) @ side[i + 1]).normalized()
# Make the twist match up where the two ends meet
gap = atan2(heading.dot(side[-1].cross(side[first])), side[-1].dot(side[first]))
for i in range(first, count):
    f = (dist[i] - dist[first]) / LENGTH
    side[i] = Quaternion(tang[i], (gap + TWISTS * 2 * pi) * f) @ side[i]


def at(s):
    """Position and direction at distance s; 0 is where the knot begins."""
    s = min(max(s + dist[first], 0), dist[-1])
    lo_, hi_ = 0, count - 1
    while hi_ - lo_ > 1:
        m = (lo_ + hi_) // 2
        lo_, hi_ = (m, hi_) if dist[m] <= s else (lo_, m)
    f = (s - dist[lo_]) / max(dist[hi_] - dist[lo_], 1e-9)
    t = tang[lo_].lerp(tang[hi_], f).normalized()
    u = side[lo_].lerp(side[hi_], f)
    u = (u - t * u.dot(t)).normalized()
    return points[lo_].lerp(points[hi_], f), t, u


# ---------- The band: a straight strip with a row of bones ----------
span = LENGTH * unit / (BONES - 1)
rings = (BONES - 1) * RINGS_PER_BONE + 1


def power(v):
    return copysign(abs(v) ** (2 / ROUNDNESS), v)


verts, faces, colors, owners = [], [], [], []


def add_ring(where, shrink):
    f = where / (BONES - 1)
    mix = 0.5 - 0.5 * cos(2 * pi * f)
    col = [BLUE[k] + (AQUA[k] - BLUE[k]) * mix for k in range(3)] + [1.0]
    for j in range(SIDES):
        a = 2 * pi * j / SIDES
        verts.append((WIDTH * unit * power(cos(a)) * shrink, where * span, THICKNESS * unit * power(sin(a)) * shrink))
        colors.append(col)
        owners.append(where)


# Slightly rounded ends
ends = [(0.0, 0.90), (0.05, 0.97), (0.12, 1.0)]
for where, shrink in ends:
    add_ring(where, shrink)
for i in range(1, rings - 1):
    add_ring(i / RINGS_PER_BONE, 1)
for where, shrink in reversed(ends):
    add_ring(BONES - 1 - where, shrink)
total = len(verts) // SIDES
for i in range(total - 1):
    for j in range(SIDES):
        k = (j + 1) % SIDES
        faces.append((i * SIDES + j, (i + 1) * SIDES + j, (i + 1) * SIDES + k, i * SIDES + k))
faces.append(tuple(range(SIDES)))
faces.append(tuple(reversed(range((total - 1) * SIDES, total * SIDES))))

mesh = bpy.data.meshes.new("Band")
mesh.from_pydata(verts, [], faces)
mesh.polygons.foreach_set("use_smooth", [len(p.vertices) == 4 for p in mesh.polygons])
attr = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
for i, c in enumerate(colors):
    attr.data[i].color = c
import bmesh
bm = bmesh.new()
bm.from_mesh(mesh)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(mesh)
bm.free()

mat = bpy.data.materials.new("Band Glossy")
mat.use_nodes = True
bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Roughness"].default_value = 0.16
vc = mat.node_tree.nodes.new("ShaderNodeVertexColor")
vc.layer_name = "Color"
mat.node_tree.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
mesh.materials.append(mat)
band = bpy.data.objects.new("Band", mesh)
scene.collection.objects.link(band)

arm = bpy.data.armatures.new("Rig")
rig = bpy.data.objects.new("Rig", arm)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for i in range(BONES):
    b = arm.edit_bones.new(f"B{i:02d}")
    b.head = (0, i * span, 0)
    b.tail = (0, (i + 1) * span, 0)
    b.roll = 0
bpy.ops.object.mode_set(mode="OBJECT")
arm.display_type = "STICK"

groups = [band.vertex_groups.new(name=f"B{i:02d}") for i in range(BONES)]
for v, where in enumerate(owners):
    i = min(int(where), BONES - 2)
    f = where - i
    if f < 1:
        groups[i].add([v], 1 - f, "REPLACE")
    if f > 0:
        groups[i + 1].add([v], f, "REPLACE")
band.parent = rig
band.modifiers.new("Rig", "ARMATURE").object = rig

# ---------- Animation ----------
prefs = bpy.context.preferences.edit
prefs.keyframe_new_interpolation_type = "LINEAR"

off_screen = next(s for s in (-k * 0.25 for k in range(400)) if at(s)[0].x * unit * LOOSE < -7.5)
OVERLAP = 0.16   # the two ends sink into each other a little, which hides the join
tail_from = off_screen - LENGTH
rest = [Matrix.Translation((0, i * span, 0)).inverted() for i in range(BONES)]
last = [None] * BONES
for b in rig.pose.bones:
    b.rotation_mode = "QUATERNION"

for f in sorted(set(range(0, END + 1, 2)) | {TIED, TIGHT, FLY, THROUGH}):
    x = min(f / TIED, 1)
    tail = tail_from * (1 - (0.35 * x + 0.65 * smooth(x))) - OVERLAP
    wide = LOOSE
    if f > TIED:
        wide = LOOSE + (SNUG - LOOSE) * smooth((f - TIED) / (TIGHT - TIED))
    if f > FLY:
        wide = SNUG + (OPEN - SNUG) * smooth((f - FLY) / (THROUGH - 4 - FLY))
    if f > THROUGH + 16 and f % 20:
        continue   # out of sight behind the camera from here on
    for i, b in enumerate(rig.pose.bones):
        p, t, u = at(tail + (LENGTH + OVERLAP) * i / (BONES - 1))
        z = u.cross(t)
        p = p * unit * wide
        m = Matrix(((u.x, t.x, z.x, p.x), (u.y, t.y, z.y, p.y), (u.z, t.z, z.z, p.z), (0, 0, 0, 1)))
        loc, q, _ = (rest[i] @ m).decompose()
        if last[i] is not None:
            q.make_compatible(last[i])
        last[i] = q
        b.location, b.rotation_quaternion = loc, q
        b.keyframe_insert("location", frame=f)
        b.keyframe_insert("rotation_quaternion", frame=f)

prefs.keyframe_new_interpolation_type = "BEZIER"


def keys(obj, prop, values):
    for f, v in values:
        setattr(obj, prop, v)
        obj.keyframe_insert(prop, frame=f)


# The knot turns around once while it pulls tight
keys(rig, "rotation_euler", [(0, (0, 0, -0.35)), (TIED, (0, 0, 0.2)), (FLY, (0, 0, 2 * pi)), (THROUGH + 12, (0, 0.5, 2 * pi))])

cam_data = bpy.data.cameras.new("Camera")
cam_data.sensor_fit = "VERTICAL"
cam_data.angle_y = 35 * pi / 180
cam_data.clip_start = 0.05
cam = bpy.data.objects.new("Camera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.rotation_euler = (pi / 2, 0, 0)
keys(cam, "location", [(0, (0, -9.5, 0.3)), (TIED, (0, -7.8, 0)), (TIGHT, (0, -6.6, 0)), (FLY, (0, -6.2, 0)),
                       (THROUGH, (0, 0, 0)), (THROUGH + 22, (0, 3.4, 0)), (END, (0, 4, 0))])

# ---------- The small knots ----------
prefs.keyframe_new_interpolation_type = "LINEAR"
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "public", "models", "loop-light.glb"))
small = next(o for o in bpy.context.selected_objects if o.type == "MESH")
small_mesh = small.data
small_mesh.name = "Small Knot"
bpy.data.objects.remove(small)
mats = []
for name, h in COLORS:
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = linear(h)
    b.inputs["Roughness"].default_value = 0.3
    mats.append(m)
small_mesh.materials.clear()
small_mesh.materials.append(mats[0])

with open(os.path.join(HERE, "pile.json")) as fh:
    pile = json.load(fh)
for n in range(16):
    e = bpy.data.objects.new(f"Knot{n + 1:02d}", None)
    e.empty_display_size = 0.2
    e.rotation_mode = "QUATERNION"
    scene.collection.objects.link(e)
    prev = None
    for k in range(0, len(pile), 2):
        f = SHOWER + k
        x, y, z, qx, qy, qz, qw = pile[k][n]
        e.location = PILE + Vector((x, -z, y))
        q = Quaternion((qw, qx, -qz, qy))
        if prev:
            q.make_compatible(prev)
        prev = q
        e.rotation_quaternion = q
        e.keyframe_insert("location", frame=f)
        e.keyframe_insert("rotation_quaternion", frame=f)
    o = bpy.data.objects.new(f"Small {n + 1:02d}", small_mesh)
    scene.collection.objects.link(o)
    o.parent = e
    o.material_slots[0].link = "OBJECT"
    o.material_slots[0].material = mats[n % 3]
    # Invisible until the shower starts
    for hidden, f in ((True, 0), (False, SHOWER)):
        o.hide_viewport = o.hide_render = hidden
        o.keyframe_insert("hide_viewport", frame=f)
        o.keyframe_insert("hide_render", frame=f)

# ---------- Preview lights (the website has its own) ----------
for name, loc, watts, size in (("Key", (-4, -6, 6), 700, 4), ("Fill", (6, -4, 0), 250, 4), ("Pile Key", (-5, 6, 8), 1500, 5)):
    d = bpy.data.lights.new(name, "AREA")
    d.energy, d.size = watts, size
    o = bpy.data.objects.new(name, d)
    o.location = loc
    target = PILE if name == "Pile Key" else Vector((0, 0, 0))
    o.rotation_euler = (target - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)
world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
color = bg.inputs["Color"]
for f, h in ((0, "#FF5A3C"), (FLY + 8, "#FF5A3C"), (THROUGH + 6, "#10191C")):
    color.default_value = linear(h)
    color.keyframe_insert("default_value", frame=f)
scene.view_settings.view_transform = "Standard"
for f, label in ((0, "Enter"), (TIED, "Tied"), (TIGHT, "Tight"), (FLY, "Fly"), (THROUGH, "Through"), (END, "Pile")):
    scene.timeline_markers.new(label, frame=f)
scene.frame_set(0)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "finale.blend"))
print("RESULT band length", round(LENGTH * unit, 2), "off-screen at", round(off_screen, 1), "bones", BONES, "verts", len(verts))
