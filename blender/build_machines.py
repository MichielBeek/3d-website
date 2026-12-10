"""Builds models/film.blend from the .ifc files in the models folder:
  - five clean machines for the two piles (objects called Pile_...)
  - the film in which all five machines come apart and close again

Run it with:  npm run machines
That REPLACES models/film.blend, so changes made by hand in Blender are lost."""
import bpy, bmesh, glob, os, sys
from math import sin, cos, pi
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, HERE)
import import_ifc
from mathutils.geometry import tessellate_polygon

# ---- Timing, in frames (30 per second) ----
END = 310
RISE, RISE_STEP, RISE_LEN = 0, 2, 38          # the machines float up
OPEN, OPEN_STEP, OPEN_LEN = 48, 12, 36        # they open, left to right
CLOSE, CLOSE_STEP, CLOSE_LEN = 228, 8, 30     # they close again
GAP = 0.85                                    # metres between machines

# name, file, colour of the casing, big part that gets split into panels
MACHINES = [
    ("MSZ", "MSZ-LN", "Graphite", (3117, 3111)),
    ("EHSE", "EHSE", "White", (34072,)),
    ("QAHV", "QAHV", "Cream", (16962,)),
    ("ERST", "ERST", "White", (34801,)),
    ("VL", "VL-350", "White", (13590,)),
]
SKIP = {33808, 33772,                         # labels
        34060, 33844, 33856,                  # EHSE: plain bow, display and gauge; replaced by details and decals
        34789, 34561, 34579, 34573,           # ERST: the same
        13578, 16920, 16926, 16932}                  # flat grilles, replaced by real slats in details()
KIND = {3093: 1, 3057: 1, 3069: 1, 3075: 1, 3081: 1, 3087: 1, 3099: 1, 3105: 1,    # colour by hand: 0 casing, 1 dark, 2 grey, 3 copper
        34489: 3, 34501: 3, 34507: 3, 34513: 3, 34519: 3, 34525: 3}
KEEP = {3099, 3105, 16902, 16914}                           # small, but worth showing
REBUILT = {16830, 16818}                      # the fan funnel: details() makes a rounder one
PILE_ONLY = {3093}                            # a solid core that would hide the insides in the film
SMALL = 60                                    # parts smaller than this (mm) are lettering and screws: left out
# How far each side moves out, in metres
MOVE = {"front": (0, -1.0, 0), "back": (0, 0.8, 0), "left": (-0.3, 0, 0), "right": (0.3, 0, 0), "top": (0, 0, 0.5), "bottom": (0, 0, -0.45)}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 0, END
scene.render.fps = 30
scene.render.resolution_x, scene.render.resolution_y = 1280, 720


def material(name, color, rough=0.35, metal=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if glow:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = glow
    m.diffuse_color = (*color, 1)
    return m


MATS = {
    "White": material("White", (0.8, 0.81, 0.82), 0.32),
    "Cream": material("Cream", (0.64, 0.61, 0.53), 0.42),
    "Graphite": material("Graphite", (0.15, 0.15, 0.17), 0.3, 0.4),
    "Seam": material("Seam", (0.16, 0.16, 0.165), 0.5),
    "Fin": material("Fin", (0.34, 0.5, 0.56), 0.3, 0.7),
    "Copper": material("Copper", (0.62, 0.3, 0.13), 0.3, 0.9),
    "Red": material("Red", (0.75, 0.0, 0.0)),
    "Black": material("Black", (0.012, 0.012, 0.014), 0.25),
    "Dark": material("Dark", (0.02, 0.02, 0.022), 0.5),
    "Steel": material("Steel", (0.55, 0.55, 0.57), 0.28, 1.0),
    "RedGloss": material("RedGloss", (0.75, 0.0, 0.0), 0.1),
    "Glow": material("Glow", (1.0, 0.02, 0.01), 0.4, 0.0, 2.0),
}
# In the pile one material does everything; the vertex colours are the real colours
paint = material("Paint", (1, 1, 1))
node = paint.node_tree.nodes.new("ShaderNodeVertexColor")
node.layer_name = "Color"
paint.node_tree.links.new(node.outputs["Color"], next(n for n in paint.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])


def finish(bm, name, mats, sheet=0.0, colors=None):
    """Turns a bmesh into a tidy object."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00015)
    if not sheet:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=bm.verts, edges=bm.edges, delimit={"MATERIAL"})
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    if colors:
        attr = mesh.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
        for poly in mesh.polygons:
            for k in poly.loop_indices:
                attr.data[k].color = (*colors[poly.material_index], 1)
            poly.material_index = 0
        mesh.materials.clear()
        mesh.materials.append(paint)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=0.6)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    if sheet:
        s = obj.modifiers.new("Thickness", "SOLIDIFY")
        s.thickness, s.offset = sheet, -1
    w = obj.modifiers.new("Normals", "WEIGHTED_NORMAL")
    w.keep_sharp = True
    return obj


def fill(bm, loops, slot):
    pts = [p for loop in loops for p in loop]
    polys = [range(len(pts))] if len(loops) == 1 else tessellate_polygon(loops)
    vs = [bm.verts.new(p) for p in pts]
    for poly in polys:
        try:
            bm.faces.new([vs[i] for i in poly]).material_index = slot
        except ValueError:
            pass


def kind(color):
    c = color or (0.8, 0.8, 0.8)
    if max(c) - min(c) > 0.2 and c[0] < 0.7:
        return 2          # coloured accents become red
    return 0 if min(c) > 0.6 else 1


def bounds(pts):
    return (Vector([min(p[k] for p in pts) for k in range(3)]), Vector([max(p[k] for p in pts) for k in range(3)]))


# ---------- Small building blocks for the insides ----------
def add(bm, piece, slot):
    for f in piece:
        f.material_index = slot


def box(bm, c, s, slot):
    r = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*s, 1)))
    add(bm, {f for v in r["verts"] for f in v.link_faces}, slot)


AXIS = {"x": Matrix.Rotation(pi / 2, 4, "Y"), "y": Matrix.Rotation(pi / 2, 4, "X"), "z": Matrix()}


def cyl(bm, c, r, h, axis, slot, seg=32, r2=None):
    m = Matrix.Translation(c) @ AXIS[axis]
    q = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h, matrix=m)
    add(bm, {f for v in q["verts"] for f in v.link_faces}, slot)


def ring(bm, c, r, wall, h, axis, slot, seg=40):
    m = Matrix.Translation(c) @ AXIS[axis]
    rows = []
    for rad, z in ((r, -h / 2), (r, h / 2), (r - wall, h / 2), (r - wall, -h / 2)):
        rows.append([bm.verts.new(m @ Vector((rad * cos(2 * pi * k / seg), rad * sin(2 * pi * k / seg), z))) for k in range(seg)])
    for a in range(4):
        for k in range(seg):
            f = bm.faces.new((rows[a][k], rows[a][(k + 1) % seg], rows[(a + 1) % 4][(k + 1) % seg], rows[(a + 1) % 4][k]))
            f.material_index = slot


def tube(bm, pts, r, slot, seg=10):
    pts = [Vector(p) for p in pts]
    last, up = None, None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = t.orthogonal().normalized() if up is None else (up - t * up.dot(t)).normalized()
        side = t.cross(up)
        row = [bm.verts.new(p + (up * cos(2 * pi * k / seg) + side * sin(2 * pi * k / seg)) * r) for k in range(seg)]
        if last:
            for k in range(seg):
                bm.faces.new((last[k], last[(k + 1) % seg], row[(k + 1) % seg], row[k])).material_index = slot
        last = row


def snake(w, h, rows, y):
    """A pipe that winds up and down: left, turn, right, turn."""
    pts, gap = [], h / rows
    for n in range(rows + 1):
        z = -h / 2 + n * gap
        d = 1 if n % 2 == 0 else -1
        pts += [(-d * w / 2, y, z), (0, y, z), (d * w / 2, y, z)]
        if n < rows:
            pts += [(d * (w / 2 + sin(pi * k / 8) * gap / 2), y, z + gap / 2 - cos(pi * k / 8) * gap / 2) for k in range(1, 8)]
    return pts


def blades(bm, r0, r1, n, height, slot):
    """Fan blades around the z axis."""
    for b in range(n):
        rows = []
        for i in range(6):
            f = i / 5
            r = r0 + (r1 - r0) * f
            mid = 2 * pi * b / n + f * 0.5
            half = (1.15 - 0.35 * f) * pi / n * 0.8
            rows.append([(r * cos(mid + half * e), r * sin(mid + half * e), e * height / 2 * (1 - 0.35 * f)) for e in (-1, -0.33, 0.33, 1)])
        for side in (0, 0.006):
            vs = [[bm.verts.new((x, y, z + side)) for x, y, z in row] for row in rows]
            for i in range(5):
                for k in range(3):
                    q = (vs[i][k], vs[i + 1][k], vs[i + 1][k + 1], vs[i][k + 1])
                    bm.faces.new(q if side else q[::-1]).material_index = slot


I_MATS = [MATS[k] for k in ("White", "Red", "Dark", "Steel", "Glow")]
W, R, D, S, G = range(5)


def inside(name, build):
    bm = bmesh.new()
    build(bm)
    return finish(bm, name, I_MATS)


def fan(prefix, r, n, height, hub=0.28, color=R):
    def make(bm):
        blades(bm, r * hub * 0.8, r * 0.96, n, height, color)
        cyl(bm, (0, 0, 0), r * hub, height * 1.1, "z", D)
        cyl(bm, (0, 0, height * 0.62), r * hub * 0.6, 0.012, "z", G)
    return inside(f"Spin_{prefix}", make)


def coil(name, w, h, deep, rows):
    """Cooling fins with a glowing pipe in front."""
    def fins(bm):
        n = int(w / 0.022)
        for k in range(n):
            box(bm, (-w / 2 + w * (k + 0.5) / n, 0, 0), (0.004, deep, h), S)
        for x in (-w / 2, w / 2):
            box(bm, (x, 0, 0), (0.012, deep * 1.15, h * 1.02), D)

    def pipe(bm):
        tube(bm, snake(w * 0.92, h * 0.88, rows, 0), 0.011, G)
    return inside(name + "_fins", fins), inside(name + "_pipe", pipe)


def compressor(name, r, h):
    def make(bm):
        cyl(bm, (0, 0, 0), r, h, "z", D)
        cyl(bm, (0, 0, h / 2 + r * 0.2), r, r * 0.4, "z", D, r2=r * 0.55)
        cyl(bm, (0, 0, -h / 2 - 0.01), r * 1.25, 0.02, "z", S)
        ring(bm, (0, 0, h * 0.18), r + 0.006, 0.012, h * 0.16, "z", R)
        tube(bm, [(r * 0.5, 0, h / 2), (r * 0.5, 0, h / 2 + r * 0.9), (r * 0.7, 0, h / 2 + r * 1.2), (r * 1.3, 0, h / 2 + r * 1.3)], 0.012, S)
    return inside(name, make)


def board(name, w, h):
    def make(bm):
        box(bm, (0, 0, 0), (w, 0.008, h), D)
        for k in range(7):
            x, z = w * (((k * 37) % 10) / 10 - 0.42), h * (((k * 53) % 10) / 10 - 0.42)
            box(bm, (x, -0.014, z), (w * 0.16, 0.02, h * 0.09), G if k % 3 == 0 else S)
    return inside(name, make)


def insides(name, w, d, h):
    """Returns (object, place, turn, how far it moves out)."""
    flat = Matrix.Rotation(pi / 2, 4, "X")
    if name == "ERST":
        def tank(bm):
            cyl(bm, (0, 0, 0), 0.22, 0.9, "z", W, 40)
            for z, r1, r2 in ((0.48, 0.22, 0.12), (-0.48, 0.12, 0.22)):
                cyl(bm, (0, 0, z), r1, 0.06, "z", W, 40, r2=r2)
            for z in (-0.32, 0, 0.32):
                ring(bm, (0, 0, z), 0.228, 0.02, 0.03, "z", D)
            cyl(bm, (0, 0, 0.55), 0.03, 0.1, "z", S, 16)

        def spiral(bm):
            tube(bm, [(0.262 * cos(2 * pi * k / 24), 0.262 * sin(2 * pi * k / 24), -0.4 + 0.8 * k / 216) for k in range(217)], 0.012, G)

        def plates(bm):
            for k in range(14):
                box(bm, (0, -0.075 + k * 0.0115, 0), (0.12, 0.006, 0.28), S)
            for x in (-0.035, 0.035):
                for z in (-0.1, 0.1):
                    cyl(bm, (x, -0.1, z), 0.016, 0.05, "y", R, 16)

        def pump(bm):
            cyl(bm, (0, -0.05, 0), 0.06, 0.1, "y", D)
            cyl(bm, (0, -0.105, 0), 0.04, 0.02, "y", G)
            cyl(bm, (0, 0.01, 0), 0.035, 0.2, "z", S)
        return [(inside(name + "_tank", tank), (0, 0.03, -0.28), None, (0, 0.05, 0)), (inside(name + "_spiral", spiral), (0, 0.03, -0.28), None, (0, 0, 0.78)),
                (inside(name + "_plates", plates), (-0.13, 0, 0.52), None, (-0.06, -0.42, -0.1)), (inside(name + "_pump", pump), (0.13, 0, 0.5), None, (0.06, -0.5, -0.3)),
                (board(name + "_board", 0.3, 0.16), (0, -0.2, 0.58), None, (0, -0.5, 0.1))]
    if name == "QAHV":
        fins, pipe = coil(name, w * 0.84, 1.2, 0.07, 12)
        return [(fan(name, 0.29, 7, 0.14), (0, 0, 0.62), None, (0, 0, 0.42)), (fins, (0, 0.22, -0.1), None, (0, 0.42, 0)),
                (pipe, (0, 0.14, -0.1), None, (0, 0.1, 0)), (compressor(name + "_comp1", 0.13, 0.5), (-0.3, -0.1, -0.45), None, (-0.04, -0.42, -0.08)),
                (compressor(name + "_comp2", 0.13, 0.5), (0.1, -0.1, -0.45), None, (0.02, -0.42, -0.08)),
                (board(name + "_board", 0.34, 0.44), (0.3, -0.2, 0.2), None, (0.06, -0.5, 0.12))]
    if name == "EHSE":
        def plates(bm):
            for k in range(14):
                box(bm, (0, -0.08 + k * 0.0115, 0), (0.13, 0.006, 0.36), S)
            for x in (-0.04, 0.04):
                for z in (-0.14, 0.14):
                    cyl(bm, (x, -0.11, z), 0.016, 0.06, "y", R, 16)

        def vessel(bm):
            cyl(bm, (0, -0.035, 0), 0.17, 0.07, "y", R, 40)
            cyl(bm, (0, 0.035, 0), 0.17, 0.07, "y", R, 40)
            ring(bm, (0, 0, 0), 0.178, 0.02, 0.025, "y", S)
            cyl(bm, (0, -0.08, 0), 0.02, 0.03, "y", S, 16)

        def pump(bm):
            cyl(bm, (0, -0.05, 0), 0.06, 0.1, "y", D)
            cyl(bm, (0, -0.105, 0), 0.04, 0.02, "y", G)
            cyl(bm, (0, 0.01, 0), 0.035, 0.22, "z", S)

        def pipes(bm):
            for x, top in ((-0.2, 0.36), (-0.08, 0.2), (0.06, 0.3), (0.1, 0.1)):
                tube(bm, [(x, 0, -0.46), (x, 0, top - 0.08), (x + 0.02, 0, top - 0.02), (x + 0.08, 0, top), (x + 0.16, 0, top)], 0.012, G)
        return [(inside(name + "_vessel", vessel), (-0.06, -0.02, 0.28), None, (0, -0.45, 0.1)), (inside(name + "_plates", plates), (0.15, 0, -0.1), None, (0.05, -0.28, 0)),
                (inside(name + "_pump", pump), (-0.16, 0, -0.16), None, (-0.06, -0.5, -0.05)), (inside(name + "_pipes", pipes), (0, 0.09, 0), None, (0, 0.3, 0)),
                (board(name + "_board", 0.22, 0.16), (0.12, -0.1, 0.16), None, (0.05, -0.6, 0.12))]
    if name == "VL":
        def core(bm):
            for k in range(18):
                cyl(bm, (0, -0.16 + k * 0.019, 0), 0.19, 0.008, "y", W if k % 3 else D, 6)

        def halo(bm):
            tube(bm, [(0.21 * cos(2 * pi * k / 48), 0, 0.21 * sin(2 * pi * k / 48)) for k in range(48)] + [(0.21, 0, 0.001)], 0.01, G)

        def filters(bm):
            for x in (-0.17, 0.17):
                box(bm, (x, 0, 0), (0.24, 0.3, 0.012), W)
                for k in range(8):
                    box(bm, (x - 0.105 + k * 0.03, 0, 0.018), (0.006, 0.29, 0.024), S)
        return [(inside(name + "_core", core), (0, 0, -0.08), None, (0, -0.1, 0)), (inside(name + "_halo", halo), (0, -0.16, -0.08), None, (0, -0.42, 0)),
                (fan(name + "a", 0.11, 9, 0.07, 0.4), (-0.18, 0, 0.18), flat, (-0.05, -0.55, 0.12)), (fan(name + "b", 0.11, 9, 0.07, 0.4), (0.18, 0, 0.18), flat, (0.05, -0.55, 0.12)),
                (inside(name + "_filters", filters), (0, 0, 0.24), None, (0, 0.1, 0.28))]

    def roller(bm):
        for k in range(18):
            a = 2 * pi * k / 18
            box(bm, (0.048 * cos(a), 0.048 * sin(a), 0), (0.012, 0.005, 0.62), R)
        for z in (-0.31, -0.1, 0.1, 0.31):
            cyl(bm, (0, 0, z), 0.052, 0.008, "z", D)
    fins, pipe = coil(name, 0.62, 0.16, 0.03, 4)
    return [(inside("Spin_" + name, roller), (-0.04, -0.01, -0.06), AXIS["x"], (0, -0.35, -0.06)), (fins, (-0.04, 0.04, 0.02), None, (0, 0.3, 0.1)),
            (pipe, (-0.04, 0.01, 0.02), None, (0, 0.02, 0.06)), (board(name + "_board", 0.09, 0.16), (0.35, 0, 0), None, (0.08, -0.4, 0.1))]


# ---------- Details on the outside, measured from the product photos ----------
CASING, LINE, STEEL, BLACK, FIN, BRASS = range(6)
PALETTE = lambda casing: [casing, "Seam", "Steel", "Black", "Fin", "Copper"]
LOOK = {"White": (0.84, 0.85, 0.86), "Cream": (0.64, 0.61, 0.53), "Graphite": (0.1, 0.1, 0.115), "Seam": (0.1, 0.1, 0.1), "Steel": (0.45, 0.45, 0.46),
        "Black": (0.012, 0.012, 0.013), "Fin": (0.16, 0.27, 0.31), "Copper": (0.5, 0.25, 0.1)}
MID = {}                                                  # the middle of every machine, in mm


def details(name):
    """Returns {side: function that adds the details of that side to a mesh}. All numbers are mm, as in the .ifc file."""
    at = lambda x, y, z: (Vector((x, y, z)) - MID[name]) / 1000

    def block(x0, x1, y0, y1, z0, z1, slot):
        return lambda bm: box(bm, at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0) / 1000, abs(y1 - y0) / 1000, abs(z1 - z0) / 1000), slot)

    def round_(x, y, z, r, h, axis, slot, seg=12):
        return lambda bm: cyl(bm, at(x, y, z), r / 1000, h / 1000, axis, slot, seg)

    def hoop(x, y, z, r, wall, h, axis, slot, seg=28):
        return lambda bm: ring(bm, at(x, y, z), r / 1000, wall / 1000, h / 1000, axis, slot, seg)

    def slab(x0, x1, z0, z1, y, out, r, slot):
        """A flat panel with round corners on the front."""
        def make(bm):
            q = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at((x0 + x1) / 2, y - out / 2, (z0 + z1) / 2)) @ Matrix.Diagonal(((x1 - x0) / 1000, out / 1000, (z1 - z0) / 1000, 1)))
            add(bm, {fc for v in q["verts"] for fc in v.link_faces}, slot)
            edges = [e for e in {e for v in q["verts"] for e in v.link_edges} if abs((e.verts[0].co - e.verts[1].co).y) > out / 2000]
            bmesh.ops.bevel(bm, geom=edges, offset=r / 1000, segments=3, profile=0.5, affect="EDGES")
        return make

    def many(*parts):
        def make(bm):
            for part in parts:
                part(bm)
        return make

    if name == "QAHV":
        y = -760
        screws = [round_(x, y - 2, z, 7, 6, "y", STEEL, 8) for x in (-560, 0, 560) for z in (1475, 872, 848, 200)]
        pipe = [p for z in (266, 540) for p in (round_(-470, y - 2, z, 48, 6, "y", BLACK, 24), round_(-470, y - 18, z, 27, 36, "y", BRASS, 6),
                                                 round_(-470, y - 42, z, 19, 20, "y", BRASS, 16), round_(-470, y - 53, z, 11, 3, "y", BLACK, 12))]
        knock = [hoop(-385, y - 1, z, r, 4, 4, "y", LINE) for z, r in ((630, 42), (520, 27), (420, 27), (320, 27))]
        front = many(block(-590, 590, y - 3, y, 856, 866, LINE), block(-590, 590, y - 3, y, 1486, 1491, LINE), block(-590, 590, y - 3, y, 184, 189, LINE),
                     block(-560, -556, y - 3, y, 187, 1488, LINE), block(556, 560, y - 3, y, 187, 1488, LINE),
                     block(-340, -336, y - 3, y, 187, 690, LINE), block(-556, -338, y - 3, y, 688, 692, LINE),
                     slab(160, 235, 1130, 1215, y, 4, 4, STEEL), *screws, *pipe, *knock)

        def coil_face(axis, wall, sign, a0, a1, bars):
            """The opening with blue-grey fins behind a wire guard, like in the photos. a0..a1 runs along the wall."""
            def b(u0, u1, o0, o1, z0, z1, slot):
                o0, o1 = wall + sign * o0, wall + sign * o1
                return block(u0, u1, o0, o1, z0, z1, slot) if axis == "x" else block(o0, o1, u0, u1, z0, z1, slot)
            z0, z1 = 215, 1440
            out = [b(a0, a1, -2, 2, z0, z1, BLACK)]
            n = 46
            out += [b(a0 + 6, a1 - 6, 2, 7, z0 + (z1 - z0) * (k + 0.2) / n, z0 + (z1 - z0) * (k + 0.8) / n, FIN) for k in range(n)]
            # A frame, and thin wires in front
            out += [b(a0 - 14, a0, 0, 16, z0 - 14, z1 + 14, CASING), b(a1, a1 + 14, 0, 16, z0 - 14, z1 + 14, CASING), b(a0, a1, 0, 16, z0 - 14, z0, CASING), b(a0, a1, 0, 16, z1, z1 + 14, CASING)]
            out += [b(a0 + (a1 - a0) * k / bars - 2.5, a0 + (a1 - a0) * k / bars + 2.5, 22, 27, z0 - 8, z1 + 8, CASING) for k in range(bars + 1)]
            out += [b(a0 - 8, a1 + 8, 18, 22, z0 + (z1 - z0) * k / 8 - 2.5, z0 + (z1 - z0) * k / 8 + 2.5, CASING) for k in range(9)]
            return out
        holes = [p for k in range(30) for p in (block(609, 612, -628, -604, 225 + k * 41, 252 + k * 41, BLACK),)]

        def guard(bm):
            for r in (80, 145, 210, 275, 338):
                hoop(0, -380, 1842, r, 7, 6, "z", CASING, 40)(bm)
            for k in range(4):
                q = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at(0, -380, 1840)) @ Matrix.Rotation(pi * k / 4, 4, "Z") @ Matrix.Diagonal((0.69, 0.008, 0.005, 1)))
                add(bm, {fc for v in q["verts"] for fc in v.link_faces}, CASING)
            # The funnel itself: (radius, height) from the bottom outside, over the rim, to the fan inside
            shape = [(418, 1530), (412, 1545), (392, 1566), (372, 1600), (362, 1650), (362, 1695), (372, 1735), (392, 1770), (421, 1800), (424, 1803), (424, 1834),
                     (420, 1838), (394, 1838), (390, 1832), (374, 1790), (352, 1740), (345, 1690)]
            seg, rows = 64, []
            for rad, z in shape:
                rad *= 0.89
                rows.append([bm.verts.new(at(rad * cos(2 * pi * k / seg), -380 + rad * sin(2 * pi * k / seg), z)) for k in range(seg)])
            for i in range(len(rows) - 1):
                for k in range(seg):
                    bm.faces.new((rows[i][k], rows[i][(k + 1) % seg], rows[i + 1][(k + 1) % seg], rows[i + 1][k])).material_index = CASING
            round_(0, -380, 1692, 310, 6, "z", BLACK, 48)(bm)
            for k in range(8):
                round_(364 * cos(2 * pi * k / 8), -380 + 364 * sin(2 * pi * k / 8), 1839, 7, 5, "z", STEEL, 8)(bm)
        return {"front": front, "back": many(*coil_face("x", 0, 1, -520, 520, 10)), "left": many(*coil_face("y", -610, -1, -560, -90, 4)),
                "right": many(*coil_face("y", 610, 1, -560, -90, 4), *holes), "top": guard}
    if name == "ERST":
        y = -680
        feet = [p for x in (-285, 285) for p in (block(x - 14, x + 14, y - 2, y + 40, 12, 32, BLACK), round_(x, y - 3, 22, 6, 5, "y", STEEL, 8))]
        seams = lambda x: block(x - 1.5, x + 1.5, y + 18, y + 24, 30, 1600, BLACK)
        return {"front": many(slab(-298, 298, 32, 1600, y, 2, 4, CASING), slab(-271, -133, 1380, 1545, y - 2, 7, 8, CASING),
                              block(-205, 235, y - 8, y + 14, 16, 28, STEEL), *feet),
                "left": seams(-298), "right": seams(298), "top": block(-298, 298, y + 18, y + 24, 1599, 1602, BLACK)}
    if name == "EHSE":
        y = -357

        def flank(x):
            # Rows of little ventilation slots, as in the photo
            rows = [block(x - 1.5, x + 1.5, -290 + k * 26, -272 + k * 26, z, z + 6, BLACK) for z in (915, 895, 190, 170, 150, 130, 110) for k in range(9)]
            screw = [round_(x, -14, z, 5, 5, "x", STEEL, 8) for z in (700, 360, 90)]
            return many(*rows, *screw, block(x - 1.2, x + 1.2, y + 26, y + 30, 0, 950, LINE))
        return {"front": many(slab(-300, 300, 19, 950, y, 2, 4, CASING), slab(126, 279, 22, 199, y - 2, 6, 10, CASING), block(-299, 299, y - 1.5, y + 2, 15, 19, LINE),
                              *[round_(x, y - 2, 8, 5.5, 5, "y", STEEL, 10) for x in (-264, 264)]),
                "left": flank(-300), "right": flank(300)}
    if name == "VL":
        lip = block(-329, 329, -455, -440, 0, 5, LINE)
        side = lambda x: many(*[round_(x, yy, z, 5, 5, "x", STEEL, 8) for yy in (-400, -60) for z in (590, 330, 60)], block(x - 1, x + 1, -424, -421, 0, 623, LINE))
        return {"front": many(slab(-293, -185, 25, 135, -452, 5, 6, CASING), lip, *[round_(x, -453, 310, 6, 5, "y", STEEL, 10) for x in (-315, 315)]),
                "left": side(-329), "right": side(329),
                "bottom": many(*[round_(x, yy, -8, 14, 20, "z", BLACK, 14) for x in (-250, 250) for yy in (-400, -80)])}
    if name == "MSZ":
        def bottom(bm):
            block(-400, 400, -205, -70, -309, -306, BLACK)(bm)
            block(300, 415, -228, -90, -316, -306, BLACK)(bm)          # the corner with the eye that looks around the room
            # Two air flaps, a little open
            for x0, x1 in ((-385, -62), (-52, 272)):
                for yy, tilt, deep in ((-176, -0.42, 74), (-112, -0.5, 60)):
                    m = Matrix.Translation(at((x0 + x1) / 2, yy, -322)) @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Diagonal(((x1 - x0) / 1000, deep / 1000, 0.005, 1))
                    q = bmesh.ops.create_cube(bm, size=1, matrix=m)
                    add(bm, {fc for v in q["verts"] for fc in v.link_faces}, BLACK)

        def eye(bm):
            round_(385, -205, -322, 17, 16, "z", BLACK, 24)(bm)
            q = bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=0.017, matrix=Matrix.Translation(at(385, -205, -330)))
            add(bm, {fc for v in q["verts"] for fc in v.link_faces}, BLACK)
            round_(385, -220, -331, 6, 6, "y", STEEL, 14)(bm)
        # The thin bright rim around both front panels
        rims = [block(-444, 444, -234, -231, z - 1, z + 1, STEEL) for z in (-145.5, -162.5, -305.5, -1.5)]
        back = lambda x: many(block(x - 1.5, x + 1.5, -62, -2, -307, 0, BLACK), block(x - 1, x + 1, -233, -60, -158, -150, BLACK))
        return {"front": many(block(-440, 440, -234.5, -216, -161, -147, BLACK), *rims), "bottom": many(bottom, eye),
                "top": many(*[block(-360 + k * 122, -250 + k * 122, -170, -40, -1, 1.5, BLACK) for k in range(6)]), "left": back(-445), "right": back(445)}
    return {}


# Pictures stuck on the front: picture, left, right, bottom, top, how far in front (mm)
DECALS = {
    "EHSE": [("ecodan", 91, 270, 408, 574, -360), ("ehse_panel", 128, 277, 24, 197, -366)],
    "ERST": [("ecodan", 72, 251, 1122, 1288, -683), ("screen", -262, -142, 1390, 1457, -690), ("gauge", -262, -214, 1476, 1524, -690)],
    "VL": [("vl_panel", -291, -187, 27, 133, -458), ("mark", -45, 15, 20, 43, -453)],
    "MSZ": [("mark_light", -430, -372, -296, -275, -234)],
}


def decal_material(pic):
    name = f"Decal_{pic}"
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = material(name, (1, 1, 1), 0.4)
    t = m.node_tree
    b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    n = t.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(os.path.join(ROOT, "models", "decals", pic + ".png"))
    n.image.pack()
    t.links.new(n.outputs["Color"], b.inputs["Base Color"])
    if pic in ("ecodan", "mark", "mark_light"):
        t.links.new(n.outputs["Alpha"], b.inputs["Alpha"])
    return m


def decal(machine, pic, x0, x1, z0, z1, y):
    at = lambda x, z: (Vector((x, y, z)) - MID[machine]) / 1000
    mesh = bpy.data.meshes.new(f"{machine}_{pic}")
    mesh.from_pydata([at(x0, z0), at(x1, z0), at(x1, z1), at(x0, z1)], [], [(0, 1, 2, 3)])
    uv = mesh.uv_layers.new(name="UVMap")
    for k, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[k].uv = c
    mesh.materials.append(decal_material(pic))
    o = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(o)
    return o


# ---------- Animation helpers ----------
def key(obj, prop, frame, value):
    setattr(obj, prop, value)
    obj.keyframe_insert(prop, frame=frame)


def empty(name, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.1
    scene.collection.objects.link(e)
    e.parent = parent
    return e


SIDES = {"left": (0, -1), "right": (0, 1), "front": (1, -1), "back": (1, 1), "bottom": (2, -1), "top": (2, 1)}


def side_of(v):
    k = max(range(3), key=lambda a: abs(v[a]))
    return next(s for s, (axis, sign) in SIDES.items() if axis == k and sign == (1 if v[k] > 0 else -1))


sizes, loaded = {}, {}
for name, pattern, casing, body in MACHINES:
    path = next(p for p in glob.glob(os.path.join(ROOT, "models", "*.ifc")) if pattern in p)
    parts = {}
    for loops, color, n in import_ifc.Ifc(path).faces():
        parts.setdefault(n, (kind(color), []))[1].append(loops)
    keep = {}
    for n, (k, faces) in parts.items():
        lo, hi = bounds([p for ls in faces for l in ls for p in l])
        if n not in SKIP and (n in KEEP or max(hi - lo) >= SMALL):
            keep[n] = (KIND.get(n, k), faces, lo, hi)
    lo = Vector([min(v[2][a] for v in keep.values()) for a in range(3)])
    hi = Vector([max(v[3][a] for v in keep.values()) for a in range(3)])
    mid = MID[name] = (lo + hi) / 2
    move = lambda p: (Vector(p) - mid) / 1000
    loaded[name] = {n: (k, [[[move(p) for p in l] for l in ls] for ls in f], move(a), move(b)) for n, (k, f, a, b) in keep.items()}
    sizes[name] = (hi - lo) / 1000

def soften(bm):
    """Rounds the long, sharp edges a little, so they catch the light."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00015)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=bm.verts, edges=bm.edges, delimit={"MATERIAL"})
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_length() > 0.2 and e.calc_face_angle() > 1
             and all(fc.calc_area() > 0.02 for fc in e.link_faces)]
    bmesh.ops.bevel(bm, geom=edges, offset=0.007, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)


# ---------- The machines for the piles ----------
for i, (name, _, casing, body) in enumerate(MACHINES):
    bm = bmesh.new()
    for n, (k, faces, lo, hi) in loaded[name].items():
        if n in REBUILT:
            continue
        for loops in faces:
            fill(bm, loops, (CASING, BLACK, LINE, BRASS)[k])
    soften(bm)
    for build in details(name).values():
        build(bm)
    o = finish(bm, f"Pile_{name}", [MATS["White"]] * 6, colors=[LOOK[c] for c in PALETTE(casing)])
    o.location = (i * 3 - 6, 0, -30)
    # Simple boxes for the collisions: middle and half size, in website axes
    lo, hi = loaded[name][body[0]][2:]
    s = sizes[name] / 2
    boxes = [(-s, s)]
    if name == "QAHV":
        base = Vector((s.x, s.y, loaded[name][16830][2].z))
        boxes = [(-s, base), tuple(loaded[name][16830][2:])]
    if name == "ERST":
        pipes = lambda *ids: bounds([p for n in ids for p in loaded[name][n][2:]])
        boxes = [(-s, Vector((s.x, s.y, hi.z))), pipes(34507, 34513, 34519, 34525), pipes(34489, 34501)]
    if name == "VL":
        boxes = [(Vector((lo.x, lo.y, -s.z)), hi), (Vector((lo.x + 0.03, lo.y + 0.03, hi.z)), Vector((hi.x - 0.03, hi.y - 0.04, s.z)))]
    out = []
    for a, b in boxes:
        c, e = (a + b) / 2, (b - a) / 2
        out += [c.x, c.z, -c.y, e.x, e.z, e.y]
    o["boxes"] = [round(v, 4) for v in out]
    o.data.calc_loop_triangles()
    print("RESULT", name, "pile triangles", len(o.data.loop_triangles), [round(v, 2) for v in sizes[name]])

# ---------- The film ----------
width = sum(sizes[m[0]].x for m in MACHINES) + GAP * (len(MACHINES) - 1)
x = -width / 2
count = 0
for i, (name, _, casing, body) in enumerate(MACHINES):
    w, d, h = sizes[name]
    x += w / 2
    root = empty(f"Machine_{name}")
    rise = RISE + RISE_STEP * i
    key(root, "location", rise, (x, 0, -4.5))
    key(root, "location", rise + RISE_LEN, (x, 0, 0))
    key(root, "rotation_euler", rise, (0, 0, -2.2))
    key(root, "rotation_euler", rise + RISE_LEN, (0, 0, 0))
    key(root, "rotation_euler", OPEN + OPEN_STEP * i, (0, 0, 0))
    x += w / 2 + GAP
    small = 0.6 if name == "MSZ" else 1
    pieces = []   # (object, place, turn, move, delay)

    shell = MATS[casing]
    # The casing, split into panels
    faces = [f for n in body for f in loaded[name][n][1]]
    panels = {}
    for loops in faces:
        normal = Vector()
        for a, b in zip(loops[0], loops[0][1:] + loops[0][:1]):
            normal += a.cross(b)
        side = side_of(normal)
        # Where two casing parts meet, the seam isn't a panel
        if len(body) > 1 and side in ("top", "bottom") and abs(sum(p.z for p in loops[0]) / len(loops[0])) < h * 0.25:
            continue
        panels.setdefault(side, []).append(loops)
    for side, fs in panels.items():
        bm = bmesh.new()
        for loops in fs:
            fill(bm, loops, 0)
        o = finish(bm, f"{name}_{side}", [shell], sheet=0.008)
        # Round edges catch the light
        soft = o.modifiers.new("Round", "BEVEL")
        soft.width, soft.segments, soft.limit_method, soft.angle_limit = 0.0025, 2, "ANGLE", 0.9
        o.modifiers.move(len(o.modifiers) - 1, 1)
        pieces.append((o, (0, 0, 0), None, Vector(MOVE[side]) * small, 0))

    # Everything else in the file travels with the nearest side, one layer further out
    extra = {}
    for n, (k, fs, lo, hi) in loaded[name].items():
        if n in body or n in PILE_ONLY or n in REBUILT:
            continue
        c, half = (lo + hi) / 2, Vector((w, d, h)) / 2
        side = side_of(Vector([c[a] / half[a] for a in range(3)]))
        layer = 2 if n in (16818,) else 1
        extra.setdefault((side, layer), []).append((k, fs))
    for (side, layer), group in extra.items():
        bm = bmesh.new()
        for k, fs in group:
            for loops in fs:
                fill(bm, loops, k)
        o = finish(bm, f"{name}_{side}_extra{layer}", [MATS[casing], MATS["Black"], MATS["Seam"], MATS["Copper"]])
        pieces.append((o, (0, 0, 0), None, Vector(MOVE[side]) * small * (1 + 0.45 * layer), 0))

    # Details move along with the panel they sit on
    for side, build in details(name).items():
        bm = bmesh.new()
        build(bm)
        o = finish(bm, f"{name}_{side}_detail", [MATS[c] for c in PALETTE(casing)])
        pieces.append((o, (0, 0, 0), None, Vector(MOVE[side]) * small, 0))
    for spot in DECALS.get(name, []):
        pieces.append((decal(name, *spot), (0, 0, 0), None, Vector(MOVE["front"]) * small, 0))

    for o, place, turn, mv in insides(name, w, d, h):
        pieces.append((o, place, turn, Vector(mv), 7))

    t0, t1 = OPEN + OPEN_STEP * i, CLOSE + CLOSE_STEP * i
    for o, place, turn, mv, late in pieces:
        e = empty(f"Move_{o.name}", root)
        if turn:
            o.matrix_world = turn
        # The turn sits on a holder, so the website can spin the fan around its own axis
        holder = e
        if turn and o.name.startswith("Spin"):
            o.matrix_world = Matrix()
            holder = empty(f"Turn_{o.name}", e)
            holder.matrix_local = turn
        o.parent = holder
        p = Vector(place)
        key(e, "location", t0 + late, p)
        key(e, "location", t0 + late + OPEN_LEN, p + mv)
        key(e, "location", t1 + (7 - late), p + mv)
        key(e, "location", t1 + (7 - late) + CLOSE_LEN, p)
        count += 1

# ---------- Camera ----------
cam_data = bpy.data.cameras.new("Camera")
cam_data.sensor_fit = "VERTICAL"
cam_data.angle_y = 35 * pi / 180
cam_data.clip_start = 0.05
cam = bpy.data.objects.new("Camera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
aim = empty("Aim")
t = cam.constraints.new("TRACK_TO")
t.target, t.track_axis, t.up_axis = aim, "TRACK_NEGATIVE_Z", "UP_Y"
far = -7.95
for f, pos, look in (
    (0, (0, far * 1.15, 0.4), (0, 0, -0.5)), (48, (0.3, far, 0.6), (0, 0, 0)), (92, (-2.4, far * 0.92, 2.0), (-0.5, 0, 0.1)),
    (122, (-5.2, -4.2, 1.5), (-2.4, -0.2, 0)), (146, (-5.0, -1.25, 0.25), (0, -0.75, 0)), (198, (2.2, -1.25, 0.15), (4.6, -0.35, 0)),
    (224, (6.2, -3.6, 1.7), (1.6, 0, 0)), (246, (4.0, far * 0.8, 1.7), (0.4, 0, 0)), (278, (0.4, far, 0.6), (0, 0, 0)), (END, (0, far * 0.96, 0.2), (0, 0, 0)),
):
    key(cam, "location", f, pos)
    key(aim, "location", f, look)

# ---------- Preview lights (the website has its own) ----------
for lname, loc, color, watts, size in (("Key", (-5, -8, 6), (1, 1, 1), 900, 4), ("Red rim", (6, 5, 4), (1, 0.02, 0.01), 2500, 5), ("Red low", (-5, 2, -4), (1, 0.02, 0.01), 900, 5)):
    ld = bpy.data.lights.new(lname, "AREA")
    ld.energy, ld.size, ld.color = watts, size, color
    o = bpy.data.objects.new(lname, ld)
    o.location = loc
    o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)
world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (0.012, 0.002, 0.002, 1)
scene.view_settings.view_transform = "Standard"
for f, label in ((OPEN, "Open"), (146, "Fly through"), (CLOSE, "Close")):
    scene.timeline_markers.new(label, frame=f)
scene.frame_set(0)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "models", "film.blend"))
tris = 0
for o in scene.objects:
    if o.type == "MESH" and not o.name.startswith("Pile_"):
        m = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        m.calc_loop_triangles()
        tris += len(m.loop_triangles)
print("RESULT film pieces", count, "triangles", tris, "row width", round(width, 2))
