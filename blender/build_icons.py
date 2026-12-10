"""Builds models/icons.blend and public/models/icons.glb: a book, tools and a headset.
Every part knows how far it flies out ("out"), how it turns on the way ("turn") and when it comes back ("order").

Run it with:  npm run icons"""
import bpy, bmesh, os
from math import cos, pi, radians, sin
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, rough, metal=0.0, coat=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.08
    if glow:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = glow
    return m


RED = material("Red", (0.42, 0.0, 0.0), 0.22, coat=1)
WHITE = material("White", (0.82, 0.82, 0.83), 0.35, coat=0.4)
BLACK = material("Black", (0.014, 0.014, 0.016), 0.4)
STEEL = material("Steel", (0.6, 0.6, 0.62), 0.24, 1.0)
GLOW = material("Glow", (1.0, 0.03, 0.01), 0.4, glow=3)
GRAY = material("Gray", (0.3, 0.3, 0.32), 0.5)

icon = None
count = 0


def start(name):
    global icon, count
    icon = bpy.data.objects.new(f"Icon_{name}", None)
    scene.collection.objects.link(icon)
    count = 0


def part(bm, mat, out, turn=(0, 0, 0), order=0.0, frame=Matrix(), soft=0.012):
    """Finishes a part. "frame" puts it in its place; "out" is measured in that same frame."""
    global count
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("part")
    bm.to_mesh(mesh)
    bm.free()
    mesh.transform(frame)
    lo, hi = [Vector([f(v.co[k] for v in mesh.vertices) for k in range(3)]) for f in (min, max)]
    mid = (lo + hi) / 2
    mesh.transform(Matrix.Translation(-mid))
    mesh.materials.append(mat)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=0.6)
    o = bpy.data.objects.new(f"{icon.name[5:]}_{count:02d}", mesh)
    scene.collection.objects.link(o)
    o.parent, o.location = icon, mid
    if soft:
        b = o.modifiers.new("Round", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = soft, 3, "ANGLE", 0.7
    w = o.modifiers.new("Normals", "WEIGHTED_NORMAL")
    w.keep_sharp = True
    web = lambda v: [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]   # website axes
    o["out"] = web(frame.to_3x3() @ Vector(out))
    o["turn"] = web(turn)
    o["order"] = order
    count += 1
    return o


# ---------- Shapes ----------
def prism(pts, y0, y1):
    """A flat outline (x, z), as deep as y0..y1."""
    bm = bmesh.new()
    a, b = [[bm.verts.new((x, y, z)) for x, z in pts] for y in (y0, y1)]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(len(pts)):
        k = (i + 1) % len(pts)
        bm.faces.new((a[i], a[k], b[k], b[i]))
    return bm


def lathe(profile, seg=48, lobes=0, deep=0.0):
    """Turns a profile (radius, z) around the z axis. Lobes make finger grooves."""
    bm = bmesh.new()
    rows = []
    for r, z in profile:
        rows.append([bm.verts.new(((r * (1 - deep * (0.5 + 0.5 * cos(lobes * 2 * pi * k / seg)))) * cos(2 * pi * k / seg),
                                   (r * (1 - deep * (0.5 + 0.5 * cos(lobes * 2 * pi * k / seg)))) * sin(2 * pi * k / seg), z)) for k in range(seg)])
    for a, b in zip(rows, rows[1:]):
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    for row in (rows[0], rows[-1]):
        if profile[rows.index(row)][0] > 0.002:
            bm.faces.new(row)
    return bm


def sweep(pts, w, h, seg=4, up=Vector((0, 1, 0))):
    """A band with rounded corners along a path."""
    bm = bmesh.new()
    pts = [Vector(p) for p in pts]
    last = None
    shape = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        r = min(w, h) * 0.3
        for k in range(seg + 1):
            a = radians(a0 + 90 * k / seg)
            shape.append((sx * (w / 2 - r) + r * cos(a), sy * (h / 2 - r) + r * sin(a)))
    rows = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(up).normalized()
        rows.append([bm.verts.new(p + side * x + up * y) for x, y in shape])
    for a, b in zip(rows, rows[1:]):
        for k in range(len(shape)):
            bm.faces.new((a[k], a[(k + 1) % len(shape)], b[(k + 1) % len(shape)], b[k]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1][::-1])
    return bm


def tube(pts, r, seg=16):
    bm = bmesh.new()
    pts = [Vector(p) for p in pts]
    up, rows = None, []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = t.orthogonal().normalized() if up is None else (up - t * up.dot(t)).normalized()
        side = t.cross(up)
        rows.append([bm.verts.new(p + (up * cos(2 * pi * k / seg) + side * sin(2 * pi * k / seg)) * r) for k in range(seg)])
    for a, b in zip(rows, rows[1:]):
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1][::-1])
    return bm


def cut(bm, tools):
    """Cuts holes: every tool is a bmesh."""
    def obj(b):
        bmesh.ops.recalc_face_normals(b, faces=b.faces)
        m = bpy.data.meshes.new("t")
        b.to_mesh(m)
        b.free()
        o = bpy.data.objects.new("t", m)
        scene.collection.objects.link(o)
        return o
    base = obj(bm)
    others = [obj(t) for t in tools]
    for t in others:
        d = base.modifiers.new("cut", "BOOLEAN")
        d.operation, d.object, d.solver = "DIFFERENCE", t, "EXACT"
    bpy.context.view_layer.update()
    out = bmesh.new()
    out.from_mesh(base.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh())
    for o in (base, *others):
        bpy.data.objects.remove(o)
    return out


def box(x0, x1, y0, y1, z0, z1):
    return prism([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1)


# ---------- 1. The book: open, its pages towards you ----------
# Built lying flat (x right, y up the page, z towards the reader) and then tilted.
start("Book")
TILT = Matrix.Translation((0, 0, -0.12)) @ Matrix.Rotation(radians(62), 4, "X")
HALF, TALL = 1.02, 0.7
N = 18
page = lambda u, lift: 0.06 + lift * (u ** 0.35) * (1 - 0.55 * u) * 1.15           # the bulge of an open page
for s, way in ((-1, "left"), (1, "right")):
    # Cover
    part(box(*sorted((s * 0.07, s * (HALF + 0.09))), -TALL - 0.08, TALL + 0.08, -0.04, 0.02), RED, (s * 0.5, 0, -0.75), (0.2, s * 0.5, 0), 0.0, TILT, 0.02)
    # Four blocks of pages
    for layer in range(4):
        z0, z1 = 0.055 * layer, 0.055 * (layer + 1) - 0.007
        edge = HALF - 0.018 * layer
        top = [(s * (0.02 + (edge - 0.02) * k / N), 0.02 + page(k / N, 0.12) * (z1 / 0.22) * 1.1) for k in range(N + 1)]
        low = [(s * (0.02 + (edge - 0.02) * k / N), 0.02 + page(k / N, 0.12) * (z0 / 0.22) * 1.1) for k in range(N + 1)]
        part(prism(top + low[::-1], -TALL, TALL), WHITE if layer % 2 else GRAY if layer == 0 else WHITE,
             (s * (0.3 + 0.16 * layer), 0.1 * layer, 0.1 + 0.36 * layer), (0.15 * layer, s * -0.25 * (layer + 1), 0.1 * s), 0.15 + 0.12 * layer, TILT, 0.004)
    # Lines of text
    surface = lambda x: 0.02 + page(x / HALF, 0.12) * 1.1
    for row in range(5):
        y = 0.44 - row * 0.21
        x0, x1 = 0.2, (0.88 if row % 3 != 2 else 0.62)
        if way == "right" and row < 2:
            x0 = 0.56
        pts = [(s * (x0 + (x1 - x0) * k / 10), surface(x0 + (x1 - x0) * k / 10) + 0.0) for k in range(11)]
        if s < 0:
            pts = pts[::-1]
        bm = prism([(x, z + 0.012) for x, z in pts] + [(x, z - 0.01) for x, z in pts[::-1]], y - 0.032, y + 0.032)
        part(bm, RED if row == 0 and way == "left" else BLACK, (s * 0.5, 0.1 * (2 - row), 1.5 + 0.12 * row), (0.3 * (row - 2), 0.4 * s, 0.5 * (row - 2)), 0.62 + 0.05 * row, TILT, 0.003)
# The diamond of the logo, as the picture on the right page
d = 0.15
bm = bmesh.new()
for z in (0.0, 0.02):
    vs = [bm.verts.new((0.34 + dx, 0.335 + dy, 0.02 + page((0.34 + dx) / HALF, 0.12) * 1.1 + z)) for dx, dy in ((-0.1, 0), (0, -0.17), (0.1, 0), (0, 0.17))]
    bm.faces.new(vs if z else vs[::-1])
bm.verts.ensure_lookup_table()
for k in range(4):
    bm.faces.new([bm.verts[k], bm.verts[(k + 1) % 4], bm.verts[4 + (k + 1) % 4], bm.verts[4 + k]])
part(bm, GLOW, (0.3, 0.3, 1.9), (0.6, 0.6, 1.2), 0.8, TILT, 0.003)
part(box(-0.075, 0.075, -TALL - 0.08, TALL + 0.08, -0.075, 0.0), RED, (0, 0, -1.1), (0, 0.4, 0), 0.05, TILT, 0.025)     # spine
part(box(-0.018, 0.018, -TALL + 0.01, TALL - 0.01, 0.0, 0.06), GLOW, (0, 0, 0.9), (0.4, 0, 0), 0.45, TILT, 0.005)         # light in the fold
ribbon = [(0.0, TALL * 0.9, 0.15), (0.03, TALL * 0.3, 0.12), (0.05, -TALL * 0.4, 0.11), (0.06, -TALL - 0.05, 0.1), (0.08, -TALL - 0.22, -0.02)]
smooth = []
for i in range(len(ribbon) - 1):
    for k in range(6):
        smooth.append(Vector(ribbon[i]).lerp(Vector(ribbon[i + 1]), k / 6))
part(sweep(smooth, 0.07, 0.014, 2, Vector((0, 0.1, 1))), RED, (0.1, -0.9, 0.7), (0.8, 0, 0.3), 0.75, TILT, 0)

# ---------- 2. The tools: a screwdriver crossed with a wrench ----------
start("Tool")
DRIVER = Matrix.Translation((0, -0.17, 0)) @ Matrix.Rotation(radians(40), 4, "Y")
part(lathe([(0.0, 0.0), (0.0, 1.28), (0.1, 1.275), (0.18, 1.235), (0.215, 1.16), (0.215, 1.1)][1:], 48), WHITE, (0, 0, 1.0), (0, 0, 2.0), 0.4, DRIVER, 0)
part(lathe([(0.215, 1.1), (0.235, 1.0), (0.235, 0.62), (0.215, 0.55)], 96, 8, 0.13), RED, (0, 0, 0.62), (0, 0, -1.6), 0.3, DRIVER, 0.006)
part(lathe([(0.2, 0.55), (0.2, 0.49)], 48), BLACK, (0, 0, 0.4), (0, 0, 1), 0.22, DRIVER)
part(lathe([(0.215, 0.49), (0.215, 0.32), (0.18, 0.2), (0.14, 0.12)], 96, 8, 0.1), RED, (0, 0, 0.18), (0, 0, 1.4), 0.15, DRIVER, 0.006)
part(lathe([(0.12, 0.14), (0.14, 0.1), (0.14, 0.02), (0.1, -0.03)], 48), STEEL, (0, 0, -0.1), (0, 0, 1), 0.1, DRIVER)
part(lathe([(0.152, 0.075), (0.152, 0.045)], 48), GLOW, (0, -0.5, 0.0), (0.8, 0.5, 0), 0.5, DRIVER, 0.004)
part(lathe([(0.066, 0.0), (0.066, -0.95)], 32), STEEL, (0, 0, -0.45), (0, 0, 2), 0.05, DRIVER)
bm = bmesh.new()
rows = []
for z, w, t in ((-0.93, 0.066, 0.066), (-1.02, 0.1, 0.06), (-1.12, 0.12, 0.04), (-1.27, 0.1, 0.016)):
    rows.append([bm.verts.new((max(-w, min(w, w * 1.3 * cos(2 * pi * k / 32))), max(-t, min(t, t * 1.3 * sin(2 * pi * k / 32))), z)) for k in range(32)])
for a, b in zip(rows, rows[1:]):
    for k in range(32):
        bm.faces.new((a[k], a[(k + 1) % 32], b[(k + 1) % 32], b[k]))
bm.faces.new(rows[0]); bm.faces.new(rows[-1])
part(bm, STEEL, (0, 0, -0.85), (0, 0, 3), 0.0, DRIVER, 0.005)

WRENCH = Matrix.Translation((0, 0.14, 0)) @ Matrix.Rotation(radians(-40), 4, "Y")
circle = lambda cx, cz, r, n=56: [(cx + r * cos(2 * pi * k / n), cz + r * sin(2 * pi * k / n)) for k in range(n)]
T = 0.085
a = radians(15)
jaw = [(x * cos(a) - z * sin(a), 0.98 + x * sin(a) + z * cos(a)) for x, z in ((-0.17, 0.6), (-0.17, 0.02), (-0.085, -0.09), (0.085, -0.09), (0.17, 0.02), (0.17, 0.6))]
part(cut(prism(circle(0, 0.98, 0.36), -T, T), [prism(jaw, -1, 1)]), STEEL, (0, 0.1, 0.75), (0.5, 0.4, 0.8), 0.25, WRENCH, 0.02)
part(cut(prism([(-0.14, -0.86), (0.14, -0.86), (0.115, -0.6), (0.115, 0.55), (0.18, 0.74), (-0.18, 0.74), (-0.115, 0.55), (-0.115, -0.6)], -T * 0.8, T * 0.8),
         [box(-0.055, 0.055, -1, -T * 0.45, -0.5, 0.48)]), STEEL, (0, 0.6, 0.0), (0.3, 0.2, 0), 0.15, WRENCH, 0.014)
part(box(-0.045, 0.045, -T * 0.7, -T * 0.4, -0.48, 0.46), RED, (0, -0.7, 0.1), (0.2, 0.9, 0), 0.6, WRENCH, 0.008)
part(cut(prism(circle(0, -0.98, 0.27), -T, T), [prism(circle(0, -0.98, 0.15, 12), -1, 1)]), STEEL, (0, 0.1, -0.7), (-0.6, 0.3, 0.8), 0.25, WRENCH, 0.02)
nut = [(0.155 * cos(radians(60 * k) + a), 1.1 + 0.155 * sin(radians(60 * k) + a)) for k in range(6)]
part(cut(prism(nut, -0.1, 0.1), [prism(circle(nut[0][0] * 0, 1.1, 0.075, 32), -1, 1)]), GLOW, (0.5, -0.5, 0.75), (1.5, 0.8, 2.0), 0.7, WRENCH, 0.014)

# ---------- 3. The headset ----------
start("Headset")
R0, UP = 0.82, 0.18
arc = lambda r, a0, a1, n: [(r * cos(radians(a0 + (a1 - a0) * k / n)), 0, UP + r * 1.02 * sin(radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]
for (a0, a1), out, turn in (((8, 58), (0.75, 0, 0.35), (0, 0.6, 0.2)), ((61, 119), (0, 0, 0.8), (0.5, 0, 0)), ((122, 172), (-0.75, 0, 0.35), (0, -0.6, -0.2))):
    part(sweep(arc(R0, a0, a1, 20), 0.09, 0.3), RED, out, turn, 0.35, soft=0)
part(sweep(arc(R0 - 0.085, 28, 152, 40), 0.1, 0.24), BLACK, (0, -0.1, 0.35), (0.3, 0, 0), 0.45, soft=0)
part(sweep(arc(R0, 58.8, 60.2, 2), 0.094, 0.31), GLOW, (0.45, -0.3, 0.7), (0, 0.8, 0), 0.6, soft=0)
part(sweep(arc(R0, 119.8, 121.2, 2), 0.094, 0.31), GLOW, (-0.45, -0.3, 0.7), (0, -0.8, 0), 0.6, soft=0)
for s in (-1, 1):
    CUP = Matrix.Translation((s * 0.79, 0, -0.16)) @ Matrix.Diagonal((1, 1, 1.22, 1)) @ Matrix.Rotation(radians(90 * s), 4, "Y")     # z points outwards
    part(box(s * 0.8 - 0.035, s * 0.8 + 0.035, -0.06, 0.06, 0.05, 0.42), STEEL, (s * 0.2, 0, -0.25), (0, 0.5 * s, 0), 0.3, soft=0.012)
    part(lathe([(0.2, -0.2), (0.3, -0.19), (0.335, -0.14), (0.335, -0.1), (0.3, -0.06), (0.2, -0.05)], 56), BLACK, (0, 0, -0.5), (0.4, 0, 0), 0.2, CUP, 0)
    part(lathe([(0.19, -0.17), (0.19, -0.13)], 40), GLOW, (0, 0, -0.18), (0, 0, 1), 0.15, CUP, 0.005)
    part(lathe([(0.31, -0.06), (0.335, -0.04), (0.335, 0.06), (0.3, 0.09)], 56), WHITE, (0, 0, 0.25), (0, 0, 1), 0.1, CUP, 0.006)
    part(lathe([(0.3, 0.09), (0.29, 0.13), (0.22, 0.17), (0.12, 0.19), (0.0, 0.195)], 56), RED, (0, 0, 0.6), (0, 0.4 * s, 1), 0.05, CUP, 0)
# The microphone hangs on the cup on the right
part(lathe([(0.11, 0.17), (0.11, 0.235), (0.08, 0.26), (0, 0.262)], 40), BLACK, (0, 0, 0.95), (0, 0, 1), 0.5, Matrix.Translation((0.79, 0, -0.3)) @ Matrix.Rotation(radians(90), 4, "Y"), 0)
curve = [Vector((1.0, 0, -0.3)), Vector((1.0, -0.15, -0.95)), Vector((0.75, -0.6, -1.02)), Vector((0.28, -0.72, -0.86))]
arm = []
for k in range(33):
    t = k / 32
    arm.append(curve[0] * (1 - t) ** 3 + curve[1] * 3 * (1 - t) ** 2 * t + curve[2] * 3 * (1 - t) * t * t + curve[3] * t ** 3)
part(tube(arm, 0.032), BLACK, (0.55, -0.4, -0.5), (0.3, 0.4, 0.5), 0.6, soft=0)
way = (curve[3] - curve[2]).normalized()
MIC = Matrix.Translation(curve[3]) @ way.to_track_quat("Z", "Y").to_matrix().to_4x4()
part(lathe([(0.0, -0.06), (0.06, -0.055), (0.085, -0.02), (0.085, 0.14), (0.065, 0.185), (0.0, 0.2)], 40), RED, (-0.1, 0, 0.6), (0.5, 0, 2), 0.75, MIC, 0)
part(lathe([(0.09, 0.02), (0.09, 0.05)], 40), GLOW, (0.2, 0, 0.35), (0.9, 0.4, 0), 0.8, MIC, 0.004)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "models", "icons.blend"))
path = os.path.join(ROOT, "public", "models", "icons.glb")
bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_texcoords=False, export_apply=True, export_yup=True, export_extras=True, export_animations=False)
deps = bpy.context.evaluated_depsgraph_get()
tris = 0
for o in scene.objects:
    if o.type == "MESH":
        m = o.evaluated_get(deps).data
        m.calc_loop_triangles()
        tris += len(m.loop_triangles)
print("RESULT icons", sum(o.type == "MESH" for o in scene.objects), "parts", tris, "triangles", os.path.getsize(path) // 1024, "KB")
