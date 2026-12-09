"""Exports finale.blend for the website: the band, the finished knot, the camera and the paths of the small knots."""
import bpy, os
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models", "finale.glb")
keep = [o for o in bpy.data.objects if o.name in ("Band", "Loop", "Rig", "Camera") or (o.name.startswith("Knot") and o.type == "EMPTY")]
bpy.context.scene.frame_set(0)
# The website decides itself what is visible, and hidden objects can't be exported
for o in keep:
    if o.type == "MESH":
        o.animation_data_clear()
        o.hide_viewport = False
bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
for o in keep:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=out, export_format="GLB", use_selection=True, export_texcoords=False, export_cameras=True,
    export_animations=True, export_animation_mode="SCENE", export_anim_scene_split_object=False,
    export_force_sampling=True, export_frame_step=2, export_optimize_animation_size=True,
    export_apply=False, export_yup=True)
print("RESULT", len(keep), "objects,", os.path.getsize(out) // 1024, "KB, frames", bpy.context.scene.frame_end)
