"""Exports models/film.blend for the website: machines.glb for the piles, film.glb for the film."""
import bpy, os
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models")
bpy.context.scene.frame_set(0)
pile = [o for o in bpy.data.objects if o.name.startswith("Pile_")]
film = [o for o in bpy.data.objects if not o.name.startswith("Pile_") and o.type in {"MESH", "EMPTY", "CAMERA"}]
for o in pile:
    o.location = (0, 0, 0)
common = dict(export_format="GLB", use_selection=True, export_apply=True, export_yup=True)


def export(objects, name, **extra):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    path = os.path.join(out, name)
    bpy.ops.export_scene.gltf(filepath=path, **common, **extra)
    print("RESULT", name, len(objects), "objects", os.path.getsize(path) // 1024, "KB")


export(pile, "machines.glb", export_texcoords=False, export_animations=False, export_extras=True)
export(film, "film.glb", export_texcoords=True, export_image_format="WEBP", export_image_quality=88, export_cameras=True, export_animations=True, export_animation_mode="SCENE", export_anim_scene_split_object=False,
       export_force_sampling=True, export_frame_step=2, export_optimize_animation_size=True)
