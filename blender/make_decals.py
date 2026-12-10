"""Cuts the displays and logos out of the product photos (models/photos) and saves them in models/decals.
Run it with:  npm run decals"""
import bpy, os
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
OUT = os.path.join(ROOT, "models", "decals")
os.makedirs(OUT, exist_ok=True)


def photo(path):
    im = bpy.data.images.load(os.path.join(ROOT, "models", "photos", path))
    w, h = im.size
    a = np.empty(w * h * 4, "f")
    im.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[::-1].copy()     # row 0 is the top
    bpy.data.images.remove(im)
    return a


def save(name, a, width):
    """Shrinks by averaging, so small text stays readable."""
    k = max(1, a.shape[1] // width)
    h, w = a.shape[0] // k, a.shape[1] // k
    a = a[:h * k, :w * k].reshape(h, k, w, k, 4).mean((1, 3))
    im = bpy.data.images.new(name, w, h, alpha=True)
    im.pixels.foreach_set(a[::-1].astype("f").ravel())
    im.filepath_raw, im.file_format = os.path.join(OUT, name + ".png"), "PNG"
    im.save()
    print("RESULT", name, w, h)


def cut_out(a, color=None, soft=0.3):
    """Makes the white background see-through."""
    low = a[..., :3].min(2)
    bg = np.median(low)
    alpha = np.clip((bg - 0.025 - low) / soft, 0, 1)
    out = a.copy()
    k = np.maximum(alpha, 0.05)[..., None]
    out[..., :3] = np.clip((a[..., :3] - (1 - k) * bg) / k, 0, 1) if color is None else color
    out[..., 3] = alpha
    return out


e = photo("ehse/RS47785_Large(W600xH950)_hydro_hi.jpg")
logo = e[4297:5283, 3273:4337]
save("ecodan", cut_out(logo), 512)
save("ehse_panel", e[6545:7588, 3494:4380], 512)
save("screen", e[6656:7026, 3590:4256], 512)
save("gauge", e[7164:7464, 3920:4222], 128)
mark = e[4930:5086, 3880:4310]
save("mark_light", cut_out(mark, (0.55, 0.55, 0.58)), 256)
v = photo("vl-350/RS12100_VL_350_A_hi.jpg")
save("vl_panel", v[1794:2066, 2274:2550], 256)
save("mark", cut_out(v[2000:2064, 1708:1872], None, 0.25), 192)
