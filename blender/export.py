"""Exports the object named "Loop" twice: in full detail, and a light copy for the cluster."""
import bpy, os
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models")
o = bpy.data.objects["Loop"]
bpy.ops.object.select_all(action="DESELECT")
o.select_set(True)
bpy.context.view_layer.objects.active = o


def export(name):
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name), export_format="GLB",
                              use_selection=True, export_apply=True, export_texcoords=False)


export("loop.glb")
tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
mod = o.modifiers.new("Light", "DECIMATE")
mod.ratio = min(1, 3840 / tris)
o.data.materials.clear()
for a in list(o.data.color_attributes):
    o.data.color_attributes.remove(a)
export("loop-light.glb")
