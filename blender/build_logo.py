"""Builds models/logo.blend and public/models/logo.glb from public/logo.svg:
  - the emblem, cut into rounded blocks (Block_...), with a glowing Core behind them
  - the letters (Letter_...) and the line below it (Tag)

Run it with:  npm run logo"""
import bpy, bmesh, os, re
import numpy as np
from math import atan2, cos, hypot, pi, sin
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SIZE = 0.1                  # one unit in the svg is this many metres
CX, CY, R = 39.3, 10.657, 10.657   # the emblem's circle
HOLE_W, HOLE_H = 3.81, 6.6  # the diamond: half its width and height
WEDGES = 48                 # the circle is cut this fine; blocks are made of several wedges
OUTER, INNER = 3, 4         # wedges per block in the outer and the inner row, like bricks
DEPTH, ROUND, GAP = 1.5, 0.17, 0.1

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def loops_of(d, steps=8):
    loops, at = [], None
    for cmd, nums in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        n = [float(v) for v in nums.split()]
        if cmd == "M":
            loops.append([(n[0], n[1])])
        elif cmd == "L":
            loops[-1].append((n[0], n[1]))
        elif cmd == "C":
            a = loops[-1][-1]
            b, c, e = (n[0], n[1]), (n[2], n[3]), (n[4], n[5])
            for k in range(1, steps + 1):
                t = k / steps
                loops[-1].append(tuple((1 - t) ** 3 * a[i] + 3 * (1 - t) ** 2 * t * b[i] + 3 * (1 - t) * t * t * c[i] + t ** 3 * e[i] for i in (0, 1)))
    out = []
    for loop in loops:
        clean = []
        for p in loop:
            if not clean or hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 0.01:
                clean.append(p)
        while len(clean) > 2 and hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) < 0.01:
            clean.pop()
        if len(clean) > 2:
            out.append(clean)
    return out


def distance(loop, X, Y):
    """For every grid point: how far it is from the outline. Negative is inside."""
    d, inside = np.full(X.shape, 1e9), np.zeros(X.shape, bool)
    for (ax, ay), (bx, by) in zip(loop, loop[1:] + loop[:1]):
        ex, ey = bx - ax, by - ay
        t = np.clip(((X - ax) * ex + (Y - ay) * ey) / (ex * ex + ey * ey + 1e-12), 0, 1)
        d = np.minimum(d, np.hypot(X - ax - t * ex, Y - ay - t * ey))
        with np.errstate(divide="ignore", invalid="ignore"):
            inside ^= ((ay > Y) != (by > Y)) & (X < ex * (Y - ay) / (by - ay) + ax)
    return np.where(inside, -d, d)


def contour(F, X, Y):
    """The longest outline along which F is zero."""
    links = {}

    def cross(a, b):
        t = F[a] / (F[a] - F[b])
        return (round(X[a] + t * (X[b] - X[a]), 5), round(Y[a] + t * (Y[b] - Y[a]), 5))
    for i in range(F.shape[0] - 1):
        for j in range(F.shape[1] - 1):
            c = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
            neg = [F[k] < 0 for k in c]
            if any(neg) and not all(neg):
                hits = [(cross(c[k], c[(k + 1) % 4]), neg[k]) for k in range(4) if neg[k] != neg[(k + 1) % 4]]
                for k in range(0, len(hits) - 1, 2):
                    links.setdefault(hits[k][0], []).append(hits[k + 1][0])
                    links.setdefault(hits[k + 1][0], []).append(hits[k][0])
    best = []
    while links:
        at = next(iter(links))
        chain = []
        while at is not None:
            chain.append(at)
            near = links.pop(at)
            at = next((q for q in near if q in links), None)
        best = max(best, chain, key=len)
    return best


def rounded(loop, shrink, r):
    """Makes an outline smaller and rounds its corners."""
    g = 0.04
    xs, ys = [p[0] for p in loop], [p[1] for p in loop]
    X, Y = np.meshgrid(np.arange(min(xs) - 0.3, max(xs) + 0.3, g), np.arange(min(ys) - 0.3, max(ys) + 0.3, g))
    core = contour(distance(list(loop), X, Y) + shrink + r, X, Y)
    out = contour(distance(core, X, Y) - r, X, Y)
    # Keep only the points that matter
    keep = [out[0]]
    for i in range(1, len(out)):
        p, a = Vector(out[i]), Vector(keep[-1])
        if (p - a).length > 0.08:
            keep.append(out[i])
    slim = []
    for i, p in enumerate(keep):
        a, b = Vector(p) - Vector(slim[-1] if slim else keep[-1]), Vector(keep[(i + 1) % len(keep)]) - Vector(p)
        if a.length > 2 or abs(a.angle_signed(b, 0)) > 0.06:
            slim.append(p)
    return slim


def solid(name, loops, depth, bevel, shrink, mat, steps=3):
    """A flat outline becomes a thick shape with round edges. Its middle becomes its origin."""
    xs, ys = [p[0] for p in loops[0]], [p[1] for p in loops[0]]
    mid = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2)
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.fill_mode = "2D", "BOTH"
    cu.extrude, cu.bevel_depth, cu.bevel_resolution, cu.offset = (depth - bevel) * SIZE, bevel * SIZE, steps, -shrink * SIZE
    for loop in loops:
        s = cu.splines.new("POLY")
        s.points.add(len(loop) - 1)
        for pt, p in zip(s.points, loop):
            pt.co = ((p[0] - mid[0]) * SIZE, (mid[1] - p[1]) * SIZE, 0, 1)
        s.use_cyclic_u = True
    tmp = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(tmp)
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.clear()
    mesh.materials.append(mat)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=0.9)
    o = bpy.data.objects.new(name, mesh)
    w = o.modifiers.new("Normals", "WEIGHTED_NORMAL")
    w.keep_sharp = True
    o.location = ((mid[0] - CX) * SIZE, (CY - mid[1]) * SIZE, 0)
    scene.collection.objects.link(o)
    return o


def mat(name, color):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (*color, 1)
    return m


RED, WHITE, GLOW = mat("Block", (0.8, 0, 0)), mat("Letter", (0.9, 0.9, 0.9)), mat("Core", (1, 0.2, 0.1))
paths = re.findall(r'class="(\w+)"[^>]* d="([^"]+)"', open(os.path.join(ROOT, "public", "logo.svg")).read())


# ---- The emblem: four pieces, cut into blocks ----
def edge(a):
    """How far the line between the outer and the inner row is from the middle, in direction a."""
    hole = 1 / (abs(cos(a)) / HOLE_W + abs(sin(a)) / HOLE_H)
    return (hole + R) / 2


step = 2 * pi / WEDGES
wedge = lambda x, y: int((atan2(y, x) % (2 * pi)) / step) % WEDGES
number = 0
for piece, (_, d) in enumerate(p for p in paths if p[0] == "emblem"):
    loop = [(x - CX, y - CY) for x, y in loops_of(d, 10)[0]]
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, 0)) for x, y in loop]
    for tri in tessellate_polygon([[v.co for v in vs]]):
        bm.faces.new([vs[i] for i in tri])
    cut = lambda faces, co, no: bmesh.ops.bisect_plane(bm, geom=[*{v for f in faces for v in f.verts}, *{e for f in faces for e in f.edges}, *faces], dist=1e-5, plane_co=co, plane_no=no)
    for k in range(WEDGES // 2):
        cut(list(bm.faces), (0, 0, 0), (-sin(k * step), cos(k * step), 0))
    for k in range(WEDGES):
        faces = [f for f in bm.faces if wedge(*f.calc_center_median().xy) == k]
        a, b = k * step, (k + 1) * step
        p, q = Vector((cos(a), sin(a), 0)) * edge(a), Vector((cos(b), sin(b), 0)) * edge(b)
        if faces:
            cut(faces, p, (q - p).cross(Vector((0, 0, 1))))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)

    def cell(f):
        c = f.calc_center_median()
        k = wedge(c.x, c.y)
        a, b = k * step, (k + 1) * step
        p, q = Vector((cos(a), sin(a))) * edge(a), Vector((cos(b), sin(b))) * edge(b)
        out = (q - p).cross(c.xy - p) < 0
        return ("o", k // OUTER) if out else ("i", ((k + 2) % WEDGES) // INNER)
    group = {}
    for f in bm.faces:
        group.setdefault(cell(f), set()).add(f)
    # Slivers join the neighbour they share the longest edge with
    area = lambda s: sum(f.calc_area() for f in s)
    while len(group) > 1:
        small = min(group, key=lambda c: area(group[c]))
        if area(group[small]) > 3.2:
            break
        shared = {}
        for c, s in group.items():
            if c != small:
                shared[c] = sum(e.calc_length() for f in s for e in f.edges if any(g in group[small] for g in e.link_faces))
        group[max(shared, key=shared.get)] |= group.pop(small)
    for faces in group.values():
        nxt = {}
        for f in faces:
            for l in f.loops:
                if not any(g in faces for g in l.edge.link_faces if g != f):
                    nxt[l.vert] = l.link_loop_next.vert
        chain = [next(iter(nxt))]
        while nxt.get(chain[-1]) and nxt[chain[-1]] != chain[0] and len(chain) < 999:
            chain.append(nxt[chain[-1]])
        pts = [v.co.xy for v in chain]
        # Points halfway a straight line aren't needed
        pts = [p for i, p in enumerate(pts) if (p - pts[i - 1]).length > 0.02]
        pts = [p for i, p in enumerate(pts) if abs((p - pts[i - 1]).angle_signed(pts[(i + 1) % len(pts)] - p, 0)) > 0.01]
        o = solid(f"Block_{number:02d}", [rounded([(p.x + CX, p.y + CY) for p in pts], ROUND + GAP / 2, 0.07)], DEPTH, ROUND, 0, RED)
        o["piece"] = piece
        o["inner"] = int(o.location.xy.length < 0.78)
        number += 1
    bm.free()
ring = [(CX + cos(2 * pi * k / 64) * (R - 0.75), CY + sin(2 * pi * k / 64) * (R - 0.75)) for k in range(64)]
hole = [(CX, CY - HOLE_H * 1.17), (CX + HOLE_W * 1.17, CY), (CX, CY + HOLE_H * 1.17), (CX - HOLE_W * 1.17, CY)]
solid("Core", [ring, hole], 0.9, 0.1, 0, GLOW, 1)

# ---- The letters ----
for i, (_, d) in enumerate(p for p in paths if p[0] == "word"):
    loops = sorted(loops_of(d), key=lambda l: -(max(p[0] for p in l) - min(p[0] for p in l)))
    solid(f"Letter_{i}", loops, 1.1, 0.16, 0.16, WHITE, 2)
for i, (_, d) in enumerate(p for p in paths if p[0] == "tag"):
    loops = sorted(loops_of(d, 5), key=lambda l: -(max(p[0] for p in l) - min(p[0] for p in l)))
    solid(f"Tag_{i:02d}", loops, 0.3, 0.05, 0, WHITE, 1)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "models", "logo.blend"))
path = os.path.join(ROOT, "public", "models", "logo.glb")
bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_texcoords=False, export_apply=True, export_yup=False, export_extras=True)
print("RESULT", number, "blocks", sum(len(o.data.loop_triangles) or len(o.data.polygons) for o in scene.objects), "faces", os.path.getsize(path) // 1024, "KB")
