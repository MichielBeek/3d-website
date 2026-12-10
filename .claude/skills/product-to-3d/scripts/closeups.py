"""Draws machines from models/film.blend close up, closed and in neutral light: front, other side, back.
blender -b --factory-startup models/film.blend -P closeups.py -- <output folder> <NAME> [<NAME> ...]"""
import bpy, os, sys
import numpy as np
from mathutils import Vector

out, *names = sys.argv[sys.argv.index("--") + 1:]
os.makedirs(out, exist_ok=True)
scene = bpy.context.scene
scene.frame_set(scene.frame_end)      # everything is closed again
known = [o.name[8:] for o in bpy.data.objects if o.name.startswith("Machine_")]
wrong = [n for n in names if n not in known]
if wrong or not names:
    sys.exit(f"Unknown machine {wrong}. Choose from {known}")

for o in bpy.data.objects:
    if o.type == "LIGHT":
        o.hide_render = True
for turn, power in (((0.7, 0.3, -0.5), 1.6), ((0.9, -0.4, 0.6), 0.7), ((-0.9, 0.3, 2.8), 1.0)):
    data = bpy.data.lights.new("s", "SUN")
    data.energy = power
    sun = bpy.data.objects.new("s", data)
    sun.rotation_euler = turn
    scene.collection.objects.link(sun)
next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND").inputs["Color"].default_value = (0.25, 0.25, 0.25, 1)
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
cam.data.angle = 0.5
scene.collection.objects.link(cam)
scene.camera = cam
S = 800
scene.render.resolution_x = scene.render.resolution_y = S


def top(o):
    while o.parent:
        o = o.parent
    return o.name


for name in names:
    pts = []
    for o in bpy.data.objects:
        if o.type == "MESH":
            mine = top(o) == f"Machine_{name}"
            o.hide_render = not mine
            if mine:
                pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo, hi = [Vector([f(p[k] for p in pts) for k in range(3)]) for f in (min, max)]
    mid, far = (lo + hi) / 2, (hi - lo).length * 2.1
    sheet = np.zeros((S, S * 3, 4), "f")
    for k, way in enumerate(((0.45, -1, 0.3), (-0.6, -1, 0.3), (0.6, 1, 0.4))):
        cam.location = mid + Vector(way).normalized() * far
        cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
        path = scene.render.filepath = os.path.join(out, f"_{name}_{k}.png")
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(path)
        sheet[:, k * S:(k + 1) * S] = np.array(im.pixels[:]).reshape(S, S, 4)
        bpy.data.images.remove(im)
        os.remove(path)
    im = bpy.data.images.new(name, S * 3, S)
    im.pixels.foreach_set(sheet.ravel())
    im.filepath_raw, im.file_format = os.path.join(out, f"close_{name}.png"), "PNG"
    im.save()
    print("RESULT", im.filepath_raw)
