"""Lists all parts of an .ifc file and draws it from four sides, every part in its own colour.
blender -b --factory-startup -P inspect_ifc.py -- <part of the file name> <output folder>"""
import bpy, bmesh, ast, colorsys, glob, os, sys
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), *[".."] * 4))
sys.path.insert(0, os.path.join(ROOT, "blender"))
import import_ifc

pattern, out = sys.argv[sys.argv.index("--") + 1:][:2]
os.makedirs(out, exist_ok=True)
found = [p for p in glob.glob(os.path.join(ROOT, "models", "*.ifc")) if pattern in os.path.basename(p)]
if len(found) != 1:
    sys.exit(f"'{pattern}' matches {len(found)} files, it has to be exactly 1: {[os.path.basename(p) for p in found]}")

ifc = import_ifc.Ifc(found[0])
parts = {}
for loops, color, n in ifc.faces():
    parts.setdefault(n, (color, []))[1].append(loops)
if not parts:
    sys.exit(f"No readable shapes found. Unread: {dict(ifc.unknown)}")


def bounds(pts):
    return [Vector([f(p[k] for p in pts) for k in range(3)]) for f in (min, max)]


rows = []
for n, (color, faces) in parts.items():
    lo, hi = bounds([p for ls in faces for l in ls for p in l])
    rows.append((n, color, len(faces), lo, hi))
rows.sort(key=lambda r: -(r[4] - r[3]).length)
lo, hi = bounds([p for r in rows for p in r[3:]])
size = hi - lo
show = lambda v: "(" + ", ".join(f"{c:.0f}" for c in v) + ")"
print("RESULT", os.path.basename(found[0]))
print("RESULT whole machine: size", show(size), "from", show(lo), "to", show(hi), "| parts:", len(rows))
print("RESULT   id | size x,y,z | from | to | faces | colour")
tiny = [r[0] for r in rows if max(r[4] - r[3]) < 20]
for n, color, count, a, b in rows:
    if n in tiny:
        continue
    tag = "" if max(b - a) >= 60 else "  (small: left out unless in KEEP)"
    print("RESULT  ", n, "|", show(b - a), "|", show(a), "|", show(b), "|", count, "|", "none" if color is None else "%.2f %.2f %.2f" % color, tag)
if tiny:
    print(f"RESULT   and {len(tiny)} parts smaller than 20 mm, mostly lettering and screws: {tiny}")
if max(size) < 20:
    print("RESULT WARNING: this file looks like metres, build_machines.py expects mm")
if ifc.unknown:
    print("RESULT WARNING: shapes that can't be read:", dict(ifc.unknown))

# The id lists in build_machines.py are shared by all machines
tree = ast.parse(open(os.path.join(ROOT, "blender", "build_machines.py"), encoding="utf8").read())
lists = {}
for node in tree.body:
    if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") in ("SKIP", "KIND", "KEEP", "REBUILT", "PILE_ONLY", "MACHINES"):
        lists[node.targets[0].id] = ast.literal_eval(node.value)
if any(m[1] in os.path.basename(found[0]) for m in lists.pop("MACHINES", [])):
    print("RESULT note: this machine is already on the site")
else:
    for name, ids in lists.items():
        hit = sorted(set(ids) & set(parts))
        if hit:
            print(f"RESULT WARNING: ids {hit} are already in {name} for another machine")

# ---- Pictures ----
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
mid = (lo + hi) / 2
for i, (n, color, count, a, b) in enumerate(rows):
    bm = bmesh.new()
    for loops in parts[n][1]:
        pts = [p for l in loops for p in l]
        vs = [bm.verts.new((p - mid) / max(size)) for p in pts]
        for poly in [range(len(pts))] if len(loops) == 1 else tessellate_polygon(loops):
            try:
                bm.faces.new([vs[k] for k in poly])
            except ValueError:
                pass
    mesh = bpy.data.meshes.new(str(n))
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new(str(n), mesh)
    o.color = (*colorsys.hsv_to_rgb(i * 0.381 % 1, 0.75 if i else 0.0, 0.95), 1)
    scene.collection.objects.link(o)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type, cam.data.ortho_scale = "ORTHO", 1.25
scene.collection.objects.link(cam)
scene.camera = cam
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.color_type = "OBJECT"
scene.display.shading.show_cavity = True
scene.render.resolution_x = scene.render.resolution_y = 800
for k, (label, way) in enumerate((("front", (0, -1, 0)), ("three-quarter", (0.8, -1, 0.5)), ("back", (-0.8, 1, 0.5)), ("below", (0.6, -0.8, -0.8)))):
    cam.location = Vector(way) * 3
    cam.rotation_euler = (-Vector(way)).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(out, f"ifc_{k + 1}.png")
    bpy.ops.render.render(write_still=True)
    print("RESULT picture", label, scene.render.filepath)
