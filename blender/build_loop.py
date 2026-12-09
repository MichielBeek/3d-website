"""Builds the glossy twisted loop. Runs inside Blender, in an empty scene."""
import bpy
from math import sin, cos, pi, atan2, copysign
from mathutils import Vector, Quaternion

# ---- Settings you can play with ----
RINGS = 240        # smoothness along the loop
SIDES = 32         # smoothness around the band
WIDTH = 0.62       # half-width of the band
THICKNESS = 0.36   # half-thickness of the band
ROUNDNESS = 2.6    # 2 = oval, higher = boxier
TWISTS = 1         # full turns the band makes around the loop
SIZE = 2.4         # final width of the whole object
BLUE = (0.004, 0.06, 0.80)
AQUA = (0.12, 0.90, 0.88)
ROUGHNESS = 0.16   # 0 = mirror, 1 = matte
# ------------------------------------

if bpy.data.objects:
    raise RuntimeError("Scene is not empty, stopping so nothing gets overwritten")


def path(t):
    # A trefoil: one closed loop that passes over and under itself
    return Vector((sin(t) + 2 * sin(2 * t), -1.15 * sin(3 * t), cos(t) - 2 * cos(2 * t)))


pts = [path(2 * pi * i / RINGS) for i in range(RINGS)]
tangents = [(pts[(i + 1) % RINGS] - pts[i - 1]).normalized() for i in range(RINGS)]

# Carry a "sideways" direction along the loop without sudden spins
side = [tangents[0].orthogonal().normalized()]
for i in range(1, RINGS + 1):
    turn = tangents[i - 1].rotation_difference(tangents[i % RINGS])
    side.append((turn @ side[-1]).normalized())
# Spread out the mismatch where the loop closes, and add the twist
a, b, axis = side[RINGS], side[0], tangents[0]
gap = atan2(axis.dot(a.cross(b)), a.dot(b))


def power(v):
    return copysign(abs(v) ** (2 / ROUNDNESS), v)


verts, colors, faces = [], [], []
for i in range(RINGS):
    f = i / RINGS
    q = Quaternion(tangents[i], (gap + TWISTS * 2 * pi) * f)
    u = q @ side[i]
    v = tangents[i].cross(u)
    mix = 0.5 - 0.5 * cos(2 * pi * f)   # blue -> aqua -> blue, so there is no seam
    col = [BLUE[k] + (AQUA[k] - BLUE[k]) * mix for k in range(3)] + [1.0]
    for j in range(SIDES):
        ang = 2 * pi * j / SIDES
        verts.append(pts[i] + u * (WIDTH * power(cos(ang))) + v * (THICKNESS * power(sin(ang))))
        colors.append(col)
        n = ((i + 1) % RINGS) * SIDES
        k = (j + 1) % SIDES
        faces.append((i * SIDES + j, i * SIDES + k, n + k, n + j))

lo = Vector([min(p[k] for p in verts) for k in range(3)])
hi = Vector([max(p[k] for p in verts) for k in range(3)])
mid, scale = (lo + hi) / 2, SIZE / max(hi - lo)
verts = [(p - mid) * scale for p in verts]

mesh = bpy.data.meshes.new("Loop")
mesh.from_pydata(verts, [], faces)
attr = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
for i, c in enumerate(colors):
    attr.data[i].color = c
mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
mesh.validate()
mesh.update()

obj = bpy.data.objects.new("Loop", mesh)
bpy.context.scene.collection.objects.link(obj)

mat = bpy.data.materials.new("Loop Glossy")
mat.use_nodes = True
nodes, links = mat.node_tree.nodes, mat.node_tree.links
bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Roughness"].default_value = ROUGHNESS
bsdf.inputs["Metallic"].default_value = 0.0
vc = nodes.new("ShaderNodeVertexColor")
vc.layer_name = "Color"
vc.location = (-300, 300)
links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
mesh.materials.append(mat)

# Preview only: camera, lights and background (not exported to the website)
scene = bpy.context.scene


def aim(o, loc):
    o.location = loc
    o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


cam = bpy.data.objects.new("Preview Camera", bpy.data.cameras.new("Preview Camera"))
cam.data.lens = 60
aim(cam, (0, -6.2, 0.6))
scene.camera = cam
for name, loc, watts, size in (
    ("Key Light", (-3, -4, 4), 350, 2.5),
    ("Fill Light", (4, -3, 0), 120, 3),
    ("Rim Light", (2, 4, 3), 300, 2),
):
    light = bpy.data.lights.new(name, "AREA")
    light.energy, light.size = watts, size
    aim(bpy.data.objects.new(name, light), loc)

world = scene.world or bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
if bg:
    bg.inputs["Color"].default_value = (0.86, 0.87, 0.95, 1)
    bg.inputs["Strength"].default_value = 0.8
scene.view_settings.view_transform = "Standard"
scene.render.resolution_x = scene.render.resolution_y = 700

bpy.ops.object.select_all(action="DESELECT")
obj.select_set(True)
bpy.context.view_layer.objects.active = obj

# Show it in colour in the 3D view
for win in bpy.context.window_manager.windows:
    for area in win.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.shading.type = "MATERIAL"
            area.spaces.active.region_3d.view_perspective = "CAMERA"

# Does the band bump into itself? Compare ring centres that are far apart along the loop
s = scale
closest = min(
    (pts[i] - pts[j]).length for i in range(0, RINGS, 2) for j in range(0, RINGS, 2)
    if 30 < (i - j) % RINGS < RINGS - 30
)
mesh.calc_loop_triangles()
result = {
    "triangles": len(mesh.loop_triangles),
    "dimensions": [round(d, 2) for d in (hi - lo) * s],
    "closest_strands": round(closest, 2),
    "widest_band": 2 * WIDTH,
}
