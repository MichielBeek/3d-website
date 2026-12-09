"""Exports the object named "Loop" twice: in full detail, and a light copy for the cluster.
The light copy also stores how much light reaches each spot in its folds (ambient occlusion)."""
import bpy, os, random
from math import sqrt, sin, cos, pi
from mathutils import Vector
from mathutils.bvhtree import BVHTree

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models")
o = bpy.data.objects["Loop"]


def export(obj, name, **extra):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name), export_format="GLB",
                              use_selection=True, export_apply=True, export_texcoords=False, **extra)


export(o, "loop.glb")

tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
o.modifiers.new("Light", "DECIMATE").ratio = min(1, 3840 / tris)
mesh = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
mesh.materials.clear()
for a in list(mesh.color_attributes):
    mesh.color_attributes.remove(a)

tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [list(p.vertices) for p in mesh.polygons])
random.seed(1)
RAYS, REACH = 128, 1.3
ao = mesh.attributes.new("_AO", "FLOAT", "POINT")
for v in mesh.vertices:
    n = v.normal
    tangent = n.orthogonal().normalized()
    side = n.cross(tangent)
    blocked = 0
    for _ in range(RAYS):
        r, a = sqrt(random.random()), 2 * pi * random.random()
        d = tangent * (r * cos(a)) + side * (r * sin(a)) + n * sqrt(1 - r * r)
        hit = tree.ray_cast(v.co + n * 0.01, d, REACH)
        if hit[0] is not None:
            blocked += 1 - 0.5 * hit[3] / REACH
    ao.data[v.index].value = 1 - blocked / RAYS

light = bpy.data.objects.new("Loop Light", mesh)
bpy.context.scene.collection.objects.link(light)
export(light, "loop-light.glb", export_attributes=True)
print("RESULT light triangles", sum(len(p.vertices) - 2 for p in mesh.polygons),
      "ao min", round(min(d.value for d in ao.data), 2))
