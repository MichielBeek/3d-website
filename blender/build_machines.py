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
    ("MSZ", "MSZ-LN", "Red", (3117, 3111)),
    ("EHSE", "EHSE", "White", (34072,)),
    ("QAHV", "QAHV", "Black", (16962,)),
    ("ERST", "ERST", "White", (34801,)),
    ("VL", "VL-350", "Red", (13590,)),
]
SKIP = {33808, 33772,                         # labels
        16920, 16926, 16932}                  # flat grilles, replaced by real slats in details()
KIND = {3093: 1, 3057: 1, 3069: 2, 3075: 2, 3099: 1, 3105: 1}   # colour by hand: 0 casing, 1 dark, 2 accent
KEEP = {3099, 3105, 16902, 16914, 33880, 34573, 34723}                           # small, but worth showing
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
    "White": material("White", (0.85, 0.85, 0.85)),
    "Red": material("Red", (0.75, 0.0, 0.0)),
    "Black": material("Black", (0.012, 0.012, 0.014), 0.25),
    "Dark": material("Dark", (0.02, 0.02, 0.022), 0.5),
    "Steel": material("Steel", (0.55, 0.55, 0.57), 0.28, 1.0),
    "RedGloss": material("RedGloss", (0.75, 0.0, 0.0), 0.1),
    "Glow": material("Glow", (1.0, 0.02, 0.01), 0.4, 0.0, 2.0),
}
# In the piles one material does everything; the website reads the vertex colours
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
                attr.data[k].color_srgb = (*colors[poly.material_index], 1)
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
                (board(name + "_board", 0.3, 0.16), (0, -0.2, 0.68), None, (0, -0.5, 0.1))]
    if name == "QAHV":
        fins, pipe = coil(name, w * 0.84, 1.2, 0.07, 12)
        return [(fan(name, 0.36, 7, 0.14), (0, 0, 0.62), None, (0, 0, 0.42)), (fins, (0, 0.22, -0.1), None, (0, 0.42, 0)),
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
            for x, top in ((-0.2, 0.36), (-0.08, 0.2), (0.06, 0.3), (0.18, 0.1)):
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


# ---------- Details on the outside, modelled after the product photos ----------
# Colours: casing, line (dark; red on a black machine), accent, black, trim (casing; red on a black machine)
CASING, LINE, ACCENT, BLACK, TRIM = range(5)
KIND_COLORS = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (0, 0, 0), (1, 1, 0)]


def details(name, w, d, h):
    """Returns {side: function that adds the details of that side to a mesh}. Measured from the machine's middle."""
    f = -d / 2                                            # where the front is

    def front(x, z, wide, high, slot, y=None, deep=0.004):
        return lambda bm: box(bm, (x, (f if y is None else y) - deep / 4, z), (wide, deep, high), slot)

    def frame(x, z, wide, high, slot, y, line=0.004):
        def make(bm):
            for s in (-1, 1):
                box(bm, (x + s * wide / 2, y, z), (line, 0.005, high + line), slot)
                box(bm, (x, y, z + s * high / 2), (wide + line, 0.005, line), slot)
        return make

    def side_box(s, y, z, deep, high, slot, thick=0.004):
        return lambda bm: box(bm, (s * w / 2, y, z), (thick, deep, high), slot)

    def many(*parts):
        def make(bm):
            for p in parts:
                p(bm)
        return make

    if name == "QAHV":
        y = 0.019 - d / 2                                 # the front panel; only the pipes stick out further
        z = lambda mm: mm / 1000 - h / 2
        px = 0.122 - w / 2

        def slats(across, at, length, mid):
            """Black opening with slats and a wire guard. across: x for the back, y for the sides."""
            def make(bm):
                def b(u, v, out, lu, lv, thick, slot):
                    c = (u, at + out, v) if across == "x" else (at + (out if at > 0 else -out), u, v)
                    s = (lu, thick, lv) if across == "x" else (thick, lu, lv)
                    box(bm, c, s, slot)
                b(mid, z(803), 0.001, length, 1.2, 0.004, BLACK)
                for k in range(24):
                    b(mid, z(203) + 1.2 * (k + 0.5) / 24, 0.008, length, 0.024, 0.008, TRIM)
                for k in range(7):
                    b(mid + length * (k / 6 - 0.5), z(803), 0.017, 0.006, 1.2, 0.006, LINE)
                for k in (0, 1):
                    b(mid, z(203) + 1.2 * k, 0.012, length + 0.02, 0.02, 0.02, TRIM)
            return make

        def pipes(bm):
            for mm in (266, 540):
                ring(bm, (px, y - 0.006, z(mm)), 0.042, 0.014, 0.014, "y", BLACK, 24)
                ring(bm, (px, y - 0.012, z(mm)), 0.026, 0.008, 0.03, "y", ACCENT, 20)
            for mm in (310, 400, 490, 590):
                ring(bm, (px + 0.095, y - 0.001, z(mm)), 0.032, 0.005, 0.004, "y", LINE, 24)

        def guard(bm):
            cy = 0.399 - d / 2
            for r in (0.08, 0.155, 0.23, 0.305):
                ring(bm, (0, cy, h / 2 + 0.006), r, 0.007, 0.006, "z", TRIM, 36)
            for k in range(6):
                a = pi * k / 6
                q = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, cy, h / 2 + 0.004)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Diagonal((0.63, 0.008, 0.005, 1)))
                add(bm, {fc for v in q["verts"] for fc in v.link_faces}, TRIM)
        return {
            "front": many(front(0, z(860), 1.11, 0.008, LINE, y), front(0, z(1490), 1.11, 0.006, LINE, y), front(0, z(186), 1.11, 0.006, LINE, y),
                          front(-0.554, z(840), 0.005, 1.3, LINE, y), front(0.554, z(840), 0.005, 1.3, LINE, y),
                          front(0.26, z(1190), 0.085, 0.07, ACCENT, y), frame(px + 0.055, z(425), 0.23, 0.46, LINE, y), pipes),
            "back": slats("x", d / 2, 1.1, 0), "left": slats("y", -w / 2, 0.448, 0.0785), "right": slats("y", w / 2, 0.448, 0.0785), "top": guard,
        }
    if name == "ERST":
        z = lambda mm: mm / 1000 - h / 2
        x = lambda mm: mm / 1000 - w / 2

        def gauge(bm):
            ring(bm, (x(55.5), f - 0.002, z(1524)), 0.02, 0.005, 0.008, "y", BLACK, 24)
            cyl(bm, (x(55.5), f - 0.001, z(1524)), 0.015, 0.004, "y", CASING, 24)
            box(bm, (x(58), f - 0.004, z(1528)), (0.003, 0.003, 0.014), ACCENT)

        def rail(bm):
            cyl(bm, (0, f - 0.012, z(52)), 0.012, w * 0.8, "x", LINE, 12)
        seams = lambda s: many(side_box(s, f + 0.03, z(815), 0.004, 1.56, LINE), side_box(s, 0.015, z(1585), d * 0.9, 0.004, LINE), side_box(s, 0.015, z(60), d * 0.9, 0.004, LINE))
        return {"front": many(frame(x(90), z(1457), 0.125, 0.205, LINE, f), front(x(90), z(1450), 0.08, 0.046, BLACK), front(x(90), z(1450), 0.07, 0.036, ACCENT, f - 0.002), gauge,
                              front(0, z(1588), w * 0.98, 0.004, LINE), front(0, z(90), w * 0.98, 0.004, LINE), rail),
                "left": seams(-1), "right": seams(1)}
    if name == "EHSE":
        z = lambda mm: mm / 1000 - h / 2
        x = lambda mm: mm / 1000 - w / 2

        def gauge(bm):
            ring(bm, (x(503), f - 0.002, z(372)), 0.021, 0.005, 0.008, "y", BLACK, 24)
            cyl(bm, (x(503), f - 0.001, z(372)), 0.016, 0.004, "y", CASING, 24)
            box(bm, (x(506), f - 0.004, z(376)), (0.003, 0.003, 0.014), ACCENT)

        def flank(s):
            slots = [side_box(s, 0.075, z(1030 - 13 * k), 0.11, 0.005, BLACK) for k in range(5)] + [side_box(s, 0.075, z(200 - 13 * k), 0.11, 0.005, BLACK) for k in range(5)]
            return many(*slots, side_box(s, f + 0.03, z(575), 0.004, 0.93, LINE))
        return {"front": many(frame(x(476), z(430), 0.13, 0.17, LINE, f), front(x(476), z(473), 0.096, 0.05, BLACK), front(x(476), z(473), 0.084, 0.038, ACCENT, f - 0.002), gauge,
                              front(0, z(125), w * 0.97, 0.004, LINE, f + 0.002)),
                "left": flank(-1), "right": flank(1)}
    if name == "MSZ":
        def intake(bm):
            for k in range(6):
                box(bm, (-0.3 + k * 0.12, 0.0, h / 2), (0.1, 0.13, 0.003), BLACK)

        def outlet(bm):
            box(bm, (0, -0.045, 0.034 - h / 2), (w * 0.82, 0.075, 0.004), BLACK)
            box(bm, (0, -0.05, 0.03 - h / 2), (w * 0.8, 0.012, 0.006), LINE)
        return {"front": lambda bm: box(bm, (0, f + 0.012, 0.187 - h / 2), (w * 0.97, 0.014, 0.0085), BLACK), "top": intake, "bottom": outlet}
    return {}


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
    mid = (lo + hi) / 2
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
    for k, faces, lo, hi in loaded[name].values():
        for loops in faces:
            fill(bm, loops, k)
    soften(bm)
    for build in details(name, *sizes[name]).values():
        build(bm)
    o = finish(bm, f"Pile_{name}", [MATS["White"]] * 5, colors=KIND_COLORS)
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

    shell = MATS["RedGloss" if name == "MSZ" else casing]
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
        pieces.append((o, (0, 0, 0), None, Vector(MOVE[side]) * small, 0))

    # Everything else in the file travels with the nearest side, one layer further out
    accent = "Red" if casing == "Black" else "Dark"
    extra = {}
    for n, (k, fs, lo, hi) in loaded[name].items():
        if n in body or n in PILE_ONLY:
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
        o = finish(bm, f"{name}_{side}_extra{layer}", [MATS[casing], MATS[accent], MATS["Red" if casing != "Red" else "White"]])
        pieces.append((o, (0, 0, 0), None, Vector(MOVE[side]) * small * (1 + 0.45 * layer), 0))

    # Details move along with the panel they sit on
    line = MATS["Red" if casing == "Black" else "Dark"]
    for side, build in details(name, w, d, h).items():
        bm = bmesh.new()
        build(bm)
        o = finish(bm, f"{name}_{side}_detail", [shell, line, MATS["Red" if casing != "Red" else "White"], MATS["Dark"], MATS["Red"] if casing == "Black" else shell])
        pieces.append((o, (0, 0, 0), None, Vector(MOVE[side]) * small, 0))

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
