"""Reads the simple .ifc files in the models folder into Blender, and saves models/machines.blend.
Each device becomes one object, in metres, standing on the floor. Only flat-faced shapes are read."""
import bpy, bmesh, glob, os, re
from collections import Counter
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
TOKEN = re.compile(r"'(?:[^']|'')*'|#\d+|[(),]|\$|\*|\.[A-Z0-9_]+\.|[A-Z][A-Z0-9_]*(?=\()|[-+0-9.Ee]+")


class Ref(int):
    pass


def parse(text):
    stack = [[]]
    for t in TOKEN.findall(text):
        if t == "(":
            stack.append([])
        elif t == ")":
            done = stack.pop()
            stack[-1].append(done)
        elif t == ",":
            pass
        elif t[0] == "#":
            stack[-1].append(Ref(t[1:]))
        elif t[0] == "'":
            stack[-1].append(t[1:-1])
        elif t in "$*":
            stack[-1].append(None)
        elif t[0] == "." and t[-1] == "." and not t[1:2].isdigit():
            stack[-1].append(t)
        elif t[0].isalpha():
            pass
        else:
            stack[-1].append(float(t))
    return stack[0]


class Ifc:
    def __init__(self, path):
        raw = open(path, encoding="utf-8", errors="replace").read()
        self.kind, self.text, self.args = {}, {}, {}
        for m in re.finditer(r"#(\d+)\s*=\s*([A-Z0-9_]+)\s*\((.*?)\);\s*(?=#\d+\s*=|ENDSEC)", raw, re.S):
            n = int(m[1])
            self.kind[n], self.text[n] = m[2], m[3]
        self.unknown = Counter()
        self.color = {}
        for n in self.all("IFCSTYLEDITEM"):
            item, styles = self[n][0], self[n][1]
            c = self.find_color(styles)
            if item is not None and c:
                self.color[item] = c

    def all(self, kind):
        return [n for n, k in self.kind.items() if k == kind]

    def __getitem__(self, n):
        if n not in self.args:
            self.args[n] = parse(self.text[n])
        return self.args[n]

    def find_color(self, x, depth=0):
        if depth > 16:
            return None
        if isinstance(x, list):
            for y in x:
                c = self.find_color(y, depth + 1)
                if c:
                    return c
        elif isinstance(x, Ref) and x in self.kind:
            if self.kind[x] == "IFCCOLOURRGB":
                return tuple(self[x][1:4])
            return self.find_color(self[x], depth + 1)
        return None

    def vec(self, n):
        v = self[n][0]
        return Vector((list(v) + [0, 0, 0])[:3])

    def axis(self, n):
        if n is None:
            return Matrix()
        a = self[n] + [None, None, None]
        z = self.vec(a[1]).normalized() if a[1] is not None else Vector((0, 0, 1))
        x = self.vec(a[2]) if a[2] is not None else Vector((1, 0, 0))
        x = (x - z * x.dot(z)).normalized()
        y = z.cross(x)
        o = self.vec(a[0])
        return Matrix(((x.x, y.x, z.x, o.x), (x.y, y.y, z.y, o.y), (x.z, y.z, z.z, o.z), (0, 0, 0, 1)))

    def place(self, n):
        if n is None:
            return Matrix()
        parent, rel = self[n][:2]
        return self.place(parent) @ self.axis(rel)

    def operator(self, n):
        a = self[n] + [None] * 5
        x = self.vec(a[0]).normalized() if a[0] is not None else Vector((1, 0, 0))
        y = self.vec(a[1]).normalized() if a[1] is not None else Vector((0, 1, 0))
        z = self.vec(a[4]).normalized() if a[4] is not None else x.cross(y)
        o, s = self.vec(a[2]), a[3] or 1
        return Matrix(((x.x * s, y.x * s, z.x * s, o.x), (x.y * s, y.y * s, z.y * s, o.y), (x.z * s, y.z * s, z.z * s, o.z), (0, 0, 0, 1)))

    def items(self, n, matrix, color, out):
        k, a = self.kind[n], self[n]
        color = self.color.get(n, color)
        if k == "IFCMAPPEDITEM":
            origin, rep = self[a[0]][:2]
            m = matrix @ self.operator(a[1]) @ self.axis(origin)
            for i in self[rep][3]:
                self.items(i, m, color, out)
        elif k in ("IFCFACETEDBREP", "IFCFACETEDBREPWITHVOIDS", "IFCSHELLBASEDSURFACEMODEL", "IFCFACEBASEDSURFACEMODEL"):
            shells = a[0] if isinstance(a[0], list) else [a[0]]
            for shell in shells:
                for face in self[shell][0]:
                    bounds = sorted(self[face][0], key=lambda b: self.kind[b] != "IFCFACEOUTERBOUND")
                    out.append(([[matrix @ self.vec(p) for p in self[self[b][0]][0]] for b in bounds], color, n))
        elif k == "IFCPOLYGONALFACESET":
            pts = [matrix @ Vector(p) for p in self[a[0]][0]]
            for f in a[2]:
                fa = self[f]
                loops = [fa[0]] + (fa[1] if len(fa) > 1 and fa[1] else [])
                out.append(([[pts[int(i) - 1] for i in loop] for loop in loops], color, n))
        elif k == "IFCTRIANGULATEDFACESET":
            pts = [matrix @ Vector(p) for p in self[a[0]][0]]
            for tri in next(x for x in a[2:] if isinstance(x, list)):
                out.append(([[pts[int(i) - 1] for i in tri]], color, n))
        else:
            self.unknown[k] += 1

    def faces(self):
        out = []
        for n in list(self.kind):
            a = self.text[n]
            refs = [int(r) for r in re.findall(r"#(\d+)", a)]
            shape = next((r for r in refs if self.kind.get(r) == "IFCPRODUCTDEFINITIONSHAPE"), None)
            if shape is None:
                continue
            where = next((r for r in refs if self.kind.get(r) == "IFCLOCALPLACEMENT"), None)
            for rep in self[shape][2]:
                if self[rep][1] == "Body":
                    for i in self[rep][3]:
                        self.items(i, self.place(where), None, out)
        return out


def linear(c):
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def load(path):
    ifc = Ifc(path)
    name = os.path.basename(path).split("Corporation_")[1].replace("Ecodan_", "").split("_")[0]
    bm = bmesh.new()
    mats, slots = [], {}
    bad = 0
    for loops, color, _ in ifc.faces():
        color = color or (0.8, 0.8, 0.8)
        if color not in slots:
            m = bpy.data.materials.new(f"{name} {len(slots) + 1}")
            m.use_nodes = True
            b = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
            b.inputs["Base Color"].default_value = linear(color)
            b.inputs["Roughness"].default_value = 0.4
            m.diffuse_color = linear(color)
            slots[color] = len(mats)
            mats.append(m)
        pts = [p for loop in loops for p in loop]
        polys = [range(len(pts))] if len(loops) == 1 else tessellate_polygon(loops)
        vs = [bm.verts.new(p) for p in pts]
        for poly in polys:
            try:
                bm.faces.new([vs[i] for i in poly]).material_index = slots[color]
            except ValueError:
                bad += 1
    size = [max(v.co[k] for v in bm.verts) - min(v.co[k] for v in bm.verts) for k in range(3)]
    unit = 0.001 if max(size) > 20 else 1
    mid = [(max(v.co[k] for v in bm.verts) + min(v.co[k] for v in bm.verts)) / 2 for k in range(3)]
    low = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co = Vector((v.co.x - mid[0], v.co.y - mid[1], v.co.z - low)) * unit
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    open_edges = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    # Round parts look round, sharp corners stay sharp
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=0.6)
    mesh.calc_loop_triangles()
    print("RESULT", name, "metres", [round(s * unit, 3) for s in size], "faces", len(mesh.polygons), "triangles", len(mesh.loop_triangles),
          "colours", len(mats), "open edges", open_edges, "bad", bad, "unread", dict(ifc.unknown))
    return obj


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    x = 0
    for path in sorted(glob.glob(os.path.join(ROOT, "models", "*.ifc"))):
        o = load(path)
        o.location.x = x + o.dimensions.x / 2
        x += o.dimensions.x + 0.5
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "models", "machines.blend"))
