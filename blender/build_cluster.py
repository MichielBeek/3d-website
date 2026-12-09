"""Builds a cluster of loops in three colours and renders a picture of it.
Runs in a separate background Blender, so it never touches the open window."""
import bpy, os, random
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
# ---- Settings you can play with ----
COUNT = 16
COLORS = {"Coral": "#FF5A3C", "Cream": "#FFF1DC", "Teal": "#0B6B70"}
BACKGROUND = "#10191C"
SEED = 7
# ------------------------------------


def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


bpy.ops.wm.read_factory_settings(use_empty=True)
src = open(os.path.join(HERE, "build_loop.py"), encoding="utf8").read()
# Lighter version of the same loop, because there are many of them
src = src.replace("RINGS = 240", "RINGS = 120").replace("SIDES = 32", "SIDES = 16")
src = src.replace("if 30 <", "if 15 <").replace("RINGS - 30", "RINGS - 15")
exec(compile(src, "build_loop.py", "exec"), {})

scene = bpy.context.scene
base = bpy.data.objects["Loop"]
mesh = base.data
tris = len(mesh.polygons) * 2
bpy.data.objects.remove(base)

mats = []
for name, hexa in COLORS.items():
    for finish, rough in (("Glossy", 0.12), ("Satin", 0.4)):
        m = bpy.data.materials.new(f"{name} {finish}")
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = rgb(hexa)
        b.inputs["Roughness"].default_value = rough
        mats.append(m)

random.seed(SEED)
polys = [list(p.vertices) for p in mesh.polygons]


def tree(loc, rot):
    return BVHTree.FromPolygons([loc + rot @ v.co for v in mesh.vertices], polys)


# Place each loop as close to the middle as it fits without cutting into another
trees, spots = [], []
for i in range(COUNT):
    best = None
    for _ in range(70):
        d = Vector([random.gauss(0, 1) for _ in range(3)])
        d.z *= 0.9
        d.normalize()
        q = Quaternion([random.gauss(0, 1) for _ in range(4)]).normalized()
        r = 0.0
        while r < 6:
            near = [t for t, p in zip(trees, spots) if (p - d * r).length < 2.7]
            t = tree(d * r, q)
            inside = any((p - d * r).length < 0.9 for p in spots)
            if not inside and not any(t.overlap(o) for o in near):
                break
            r += 0.15
        if best is None or r < best[0]:
            best = (r, d * r, q, t)
    _, loc, q, t = best
    trees.append(t)
    spots.append(loc)
    mt = mats[(i % 3) * 2 + (i // 3) % 2]
    o = bpy.data.objects.new(f"Loop {i + 1:02d} {mt.name}", mesh)
    scene.collection.objects.link(o)
    o.location, o.rotation_mode, o.rotation_quaternion = loc, "QUATERNION", q
    if not o.data.materials:
        o.data.materials.append(mt)
    o.material_slots[0].link = "OBJECT"
    o.material_slots[0].material = mt

cam = bpy.data.objects["Preview Camera"]
cam.location = (0, -15, 0)
cam.rotation_euler = (Vector((0, 15, 0))).to_track_quat("-Z", "Y").to_euler()
for n, loc, w, size in (("Key Light", (-6, -8, 8), 2200, 4), ("Fill Light", (8, -7, -2), 450, 5),
                        ("Rim Light", (4, 7, 7), 1800, 4)):
    l = bpy.data.objects[n]
    l.location = loc
    l.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    l.data.energy, l.data.size = w, size
w = scene.world
bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = rgb(BACKGROUND)
bg.inputs["Strength"].default_value = 1
scene.render.engine = "CYCLES"
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = 900
scene.render.filepath = os.path.join(HERE, "cluster_preview.png")
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "cluster.blend"))
bpy.ops.render.render(write_still=True)
print("RESULT triangles each", tris, "total", tris * COUNT, "radius", max(s.length for s in spots))
