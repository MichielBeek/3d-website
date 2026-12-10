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


# ---------- 1. The book: a thick hardcover, open, with one page turning ----------
# Built lying flat (x right, y up the page, z towards the reader) and then tilted.
start("Book")
TILT = Matrix.Translation((0, 0, -0.16)) @ Matrix.Rotation(radians(60), 4, "X")
HALF, TALL, THICK, LAYERS = 1.0, 0.72, 0.2, 7
N = 28


def slab(outline, z0, z1):
    """A flat outline (x, y), as thick as z0..z1."""
    bm = bmesh.new()
    low, high = [[bm.verts.new((x, y, z)) for x, y in outline] for z in (z0, z1)]
    bm.faces.new(low)
    bm.faces.new(high[::-1])
    for i in range(len(outline)):
        k = (i + 1) % len(outline)
        bm.faces.new((low[i], low[k], high[k], high[i]))
    return bm


def top_of(u, f=1.0):
    """How high the pages lie at u (0: the fold, 1: the edge); f: 0 is the bottom page, 1 the top one."""
    u = max(0.0, min(1.0, u))
    body = THICK * (0.3 + 0.7 * min(1, u / 0.16) ** 0.6)
    bulge = 0.15 * sin(pi * u ** 0.62) * (1 - 0.35 * u)
    return 0.02 + f * (body + bulge)


def sheet(s, u0, u1, y0, y1, up=0.0, thin=0.012):
    """A strip that lies on the top page."""
    us = [u0 + (u1 - u0) * k / 14 for k in range(15)]
    pts = [(s * u * HALF, top_of(u) + up + thin) for u in us] + [(s * u * HALF, top_of(u) - 0.006) for u in us[::-1]]
    return prism(pts if s > 0 else pts[::-1], y0, y1)


for s in (-1, 1):
    # The cover, with round corners
    x0, x1, y1, r = 0.11, HALF + 0.08, TALL + 0.08, 0.09
    outline = [(s * x0, -y1), (s * (x1 - r), -y1)] + [(s * (x1 - r + r * sin(a)), -y1 + r - r * cos(a)) for a in (pi / 8, pi / 4, pi * 3 / 8)] + [(s * x1, -y1 + r)]
    outline += [(s * x1, y1 - r)] + [(s * (x1 - r + r * cos(a)), y1 - r + r * sin(a)) for a in (pi / 8, pi / 4, pi * 3 / 8)] + [(s * (x1 - r), y1), (s * x0, y1)]
    part(slab(outline if s > 0 else outline[::-1], -0.05, 0.015), RED, (s * 0.55, 0, -0.8), (0.2, s * 0.5, 0), 0.0, TILT, 0.016)
    # Steel corners on the cover
    for t in (-1, 1):
        c = 0.2
        tri = [(s * (x1 + 0.012), t * (y1 + 0.012)), (s * (x1 + 0.012 - c), t * (y1 + 0.012)), (s * (x1 + 0.012), t * (y1 + 0.012 - c))]
        tri = [(s * (x1 + 0.012), t * (y1 - 0.05)), (s * (x1 - 0.05), t * (y1 + 0.012)), tri[1], tri[2]]
        part(slab(tri if s * t < 0 else tri[::-1], -0.062, 0.027), STEEL, (s * 0.85, t * 0.6, -0.35), (1.2 * t, 0.6 * s, 0.8), 0.25, TILT, 0.006)
    # The pages: blocks that lie on top of each other, the lower ones a bit wider
    for layer in range(LAYERS):
        f0, f1 = layer / LAYERS, (layer + 1) / LAYERS - 0.022
        edge = HALF - 0.004 * layer
        us = [0.012 + (1 - 0.012) * k / N for k in range(N + 1)]
        pts = [(s * u * edge, top_of(u, f1)) for u in us] + [(s * u * edge, top_of(u, f0)) for u in us[::-1]]
        part(prism(pts if s > 0 else pts[::-1], -TALL, TALL), WHITE, (s * (0.25 + 0.1 * layer), 0.06 * layer, -0.1 + 0.26 * layer),
             (0.08 * layer, s * -0.16 * (layer + 1), 0.06 * s * layer), 0.1 + 0.07 * layer, TILT, 0.003)

# What is printed on the left page: a big heading, a picture and two columns of fine lines
part(sheet(-1, 0.2, 0.62, 0.47, 0.545), RED, (-0.7, 0.5, 1.5), (0.4, -0.5, 0.6), 0.6, TILT, 0.004)
part(sheet(-1, 0.68, 0.88, 0.47, 0.545), BLACK, (-1.0, 0.5, 1.2), (0.6, -0.8, -0.6), 0.6, TILT, 0.004)
for col, (u0, u1) in enumerate(((0.2, 0.5), (0.58, 0.88))):
    for row in range(6):
        y = 0.3 - row * 0.085
        short = 0.12 if row in (2, 5) else 0
        part(sheet(-1, u0 + (short if col == 0 else 0), u1 - (0 if col == 0 else 0), y - 0.013, y + 0.013), GRAY, (-0.5 - 0.5 * col, 0.12 * (3 - row), 1.3 + 0.1 * row), (0.3 * (row - 2), -0.4, 0.5 * (row - 3)), 0.6 + 0.03 * row, TILT, 0)
for col, (u0, u1) in enumerate(((0.2, 0.5), (0.58, 0.88))):
    for row in range(3):
        y = -0.36 - row * 0.085
        part(sheet(-1, u0, u1, y - 0.013, y + 0.013), GRAY, (-0.5 - 0.5 * col, -0.3 - 0.1 * row, 1.1), (0.4, -0.4, 0.4 * (row - 1)), 0.7, TILT, 0)

# The right page: the diamond of the logo in a ring
ring_at = 0.56
bm = bmesh.new()
rows = []
for rad, up in ((0.3, -0.004), (0.3, 0.014), (0.25, 0.014), (0.25, -0.004)):
    rows.append([bm.verts.new((ring_at + rad * cos(2 * pi * k / 56), 0.14 + rad * sin(2 * pi * k / 56), top_of(ring_at + rad * cos(2 * pi * k / 56)) + up)) for k in range(56)])
for a, b in zip(rows, rows[1:]):
    for k in range(56):
        bm.faces.new((a[k], a[(k + 1) % 56], b[(k + 1) % 56], b[k]))
part(bm, RED, (0.5, 0.3, 1.4), (0.8, 0.5, 0.4), 0.7, TILT, 0)
bm = bmesh.new()
tips = [(ring_at - 0.1, 0.14), (ring_at, 0.14 - 0.175), (ring_at + 0.1, 0.14), (ring_at, 0.14 + 0.175)]
low, high = [[bm.verts.new((x, y, top_of(x) + up)) for x, y in tips] for up in (-0.004, 0.026)]
bm.faces.new(low); bm.faces.new(high[::-1])
for k in range(4):
    bm.faces.new((low[k], low[(k + 1) % 4], high[(k + 1) % 4], high[k]))
part(bm, GLOW, (0.4, 0.4, 1.9), (0.6, 0.6, 1.2), 0.8, TILT, 0.004)
for row in range(3):
    y = -0.33 - row * 0.085
    part(sheet(1, 0.26, 0.86 - (0.2 if row == 2 else 0), y - 0.013, y + 0.013), GRAY, (0.8, -0.3 - 0.1 * row, 1.1), (0.4, 0.4, 0.4 * (row - 1)), 0.7, TILT, 0)

# One page that is just being turned: it rises out of the fold and curls over
for n, (angle, bend, size) in enumerate(((98, 52, 0.5),)):
    pts, x, z, steps = [], 0.004, 0.07, 22
    for k in range(steps + 1):
        pts.append((x, z))
        a = radians(angle + bend * (k / steps) ** 1.5)
        x, z = x + cos(a) * size / steps, z + sin(a) * size / steps
    other = []
    for k, (px, pz) in enumerate(pts):
        a = radians(angle + bend * (k / steps) ** 1.5)
        other.append((px - sin(a) * 0.007, pz + cos(a) * 0.007))
    part(prism(pts + other[::-1], -TALL + 0.01, TALL - 0.01), WHITE, (0.25 - 0.5 * n, 0.3, 1.0 + 0.3 * n), (0.3, 0.6 - 1.2 * n, 0.3), 0.5 + 0.2 * n, TILT, 0)

# The round spine, small bands at its ends, the light in the fold and a ribbon
back = [(0.13 * cos(radians(a)), -0.015 - 0.085 * sin(radians(a))) for a in range(0, 181, 12)]
part(prism(back, -TALL - 0.08, TALL + 0.08), RED, (0, 0, -1.2), (0, 0.4, 0), 0.05, TILT, 0.01)
for t in (-1, 1):
    part(prism([(0.085 * cos(radians(a)), 0.0 + 0.05 * sin(radians(a))) for a in range(0, 181, 20)], *sorted((t * (TALL - 0.005), t * (TALL + 0.03)))), BLACK, (0, t * 0.6, -0.4), (0.6 * t, 0, 0), 0.3, TILT, 0.004)
part(box(-0.014, 0.014, -TALL + 0.01, TALL - 0.01, 0.0, 0.085), GLOW, (0, 0, 0.9), (0.4, 0, 0), 0.45, TILT, 0.004)
smooth = []
ribbon = [(0.05, -TALL * 0.5, 0.11), (0.07, -TALL - 0.03, 0.1), (0.1, -TALL - 0.14, 0.02), (0.1, -TALL - 0.3, -0.08)]
for i in range(len(ribbon) - 1):
    for k in range(6):
        smooth.append(Vector(ribbon[i]).lerp(Vector(ribbon[i + 1]), k / 6))
part(sweep(smooth, 0.075, 0.014, 2, Vector((0, 0.1, 1))), RED, (0.1, -0.9, 0.7), (0.8, 0, 0.3), 0.75, TILT, 0)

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
