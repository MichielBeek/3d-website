---
name: product-to-3d
description: Turn a product's IFC model file and photos into a web-ready 3D machine for the Alklima 3D website, with real colours, displays and logos cut from photos, and an exploded view. Use this whenever the user wants to add, replace, swap, rebuild or improve a machine or product on the site (air conditioner, heat pump, boiler, ventilation unit), mentions an .ifc file or product photos, says a 3D model doesn't look like the real thing, or wants a product to come apart, even if they don't say "3D model" or name this skill.
---

# Product to 3D

Builds a machine from `models/*.ifc` (exact shape and size, few details) plus photos (what it really looks like). The IFC gives proportions; nearly everything that makes it look real is added from the photos.

The user is a beginner with Git and code but can model in Blender. Explain simply.

## Before building

1. **Check the inputs.** Needed: one `.ifc` in `models/`, and photos in `models/photos/<product code>/`. Useful photos: straight from the front, a three-quarter view, the sides, the top, and one open. Ask for what's missing; offer to continue with assumptions.
2. **Protect hand-made work.** `npm run machines` replaces `models/film.blend`, and `models/` is not in Git, so edits made in Blender cannot be recovered. Copy it to `models/film-backup-<date>.blend` first, and ask the user whether they changed it by hand. If so, put their changes into the script or don't rebuild.
3. **Suggest a branch**, give a short plan and wait for the OK. Ask only what the files don't answer, at most four questions: which machine it replaces or whether it's an extra one, which colour variant, whether brand names may be shown, which photo is leading when photos differ.

Never push to `main` without the user's OK: that can publish the site.

## Step 1: Read the model and the photos

```bash
"$LOCALAPPDATA/Programs/Blender-5.2.5/blender.exe" -b --factory-startup -P .claude/skills/product-to-3d/scripts/inspect_ifc.py -- <part of the file name> <output folder>
```

This prints every part (id, size, position, colour, faces), warns about trouble, and draws the machine from four sides as `ifc_<n>.png`. Look at the pictures and at every photo. Use the scratchpad as output folder.

From the table, choose:
- **body**: the id(s) of the big casing. It gets split into front/back/left/right/top/bottom panels by the direction of its faces.
- **skip**: labels, flat grilles and dummy displays that you'll replace with something better.
- **colour by hand**: parts whose IFC colour is wrong (0 casing, 1 dark, 2 grey, 3 copper).

In the IFC, x runs left to right, the front faces -y and z is up. Check this against the front photo before measuring; a model that's turned the wrong way ruins every number that follows.

## Step 2: Measure the photos

Write all details in mm in the IFC's own coordinates. Pick two edges you know in both (say the casing's left and right), compute mm per pixel, and convert. Use the most frontal photo and don't measure depth from it. Wide photos have perspective: check against a second known length, such as the height.

## Step 3: Add it to `blender/build_machines.py`

Read the existing code of the most similar machine first: QAHV (outdoor unit, grilles, fan), ERST (tall cabinet with a tank), EHSE (wall unit), VL (ventilation), MSZ (air conditioner).

| Where | What |
|---|---|
| `MACHINES` | short name, unique part of the file name, casing colour, body ids. The order is left to right on screen |
| `SKIP`, `KIND`, `KEEP`, `REBUILT`, `PILE_ONLY` | part ids. Shared by all machines, so an id can hit a different machine by accident; the inspector warns |
| `MATS`, `LOOK` | a new casing colour goes in both: the film uses `MATS`, the pile `LOOK` |
| `details(name)` | outside details per side; each group moves along with its panel |
| `insides(name, ...)` | what you see when it's open. The last block is the MSZ, reached without an `if`, so a new name must return before it |
| `DECALS` | pictures on the front, in mm. Logos that need a see-through background also go in the list in `decal_material` |
| `boxes` | collision boxes for the pile. The default box is fine unless something sticks out |

Details that gave the most realism: seams between panels, screws, a grille with fins *behind* a wire guard, pipe stubs, feet, vent slots, a thin bright rim, and slightly rounded edges so they catch light. A plain box with a good logo looks fake.

Lay details 1–6 mm in front of the surface; at exactly the same depth they flicker. Make the insides fit within the casing minus about 2 cm, or they poke through when closed. Check moving parts as well: a fan has to fit in its funnel.

**Displays and logos:** add crops to `blender/make_decals.py` (`npm run decals`). Crop from the sharpest straight-on photo. `cut_out` removes a white background; light logos on dark casings need a colour passed in. Find crop coordinates by viewing the photo in pieces, and look at the resulting png before using it. Without a suitable photo, leave the decal out rather than drawing a fake logo.

## Step 4: Add it to the site

- **Replacing** a machine under the same short name: the rest keeps working. Check only the sizes.
- **A new name**: also change `src/products.js` (same order as `MACHINES`) and the `PILE` list in `src/machines.js`.
- **A different number of machines**: the timing is tuned for five.
  - The last machine must have risen by `START` (47) in `src/film.js`: `RISE + RISE_STEP*(n-1) + RISE_LEN`.
  - It must be closed by `END` (299) there: `CLOSE + CLOSE_STEP*(n-1) + 7 + CLOSE_LEN`.
  - The row gets wider, so check the camera (`far`, the positions) and the zoom in `fit()`, mainly on a phone.

```bash
npm run machines && npm run build
```

Python errors can hide in the long output. Look for the `RESULT` lines; without `RESULT film.glb` it failed. Guide: film about 60,000 triangles, `film.glb` about 2 MB. A repeated detail (grille, fins) is usually what makes it explode.

## Step 5: Check, don't assume

Draw close-ups in neutral light and compare each with its photo:

```bash
"$LOCALAPPDATA/Programs/Blender-5.2.5/blender.exe" -b --factory-startup models/film.blend -P .claude/skills/product-to-3d/scripts/closeups.py -- <output folder> <NAME> [<NAME> ...]
```

Read `close_<NAME>.png` (front, other side, back). Name the differences you see, fix the biggest, repeat. Expect two or three rounds.

Then on the page (`preview_start` "site"), because light and distance change everything:
- closed, exploded and closed again. In the page, define this and call `await f(65)`, `f(170)`, `f(385)`:
  ```js
  window.f=async n=>{const e=document.querySelector('#finale'),h=innerHeight,a=e.offsetTop-h*.6,b=e.offsetTop+e.offsetHeight-h;scrollTo(0,a+(b-a)*n/390);await new Promise(k=>setTimeout(k,2200));return __site.film.pose.frame}
  ```
- hover: the frame and tooltip sit on the right machine
- the pile at the bottom: right colours
- phone size (375x812), then reset the size
- console errors and frames per second

Red looks orange in screenshots of the page; it's real red, don't "fix" it.

## Common problems

| You see | Cause and fix |
|---|---|
| Dark machine disappears | Background is nearly black: make the casing lighter than in real life (Graphite is 0.15, not 0.03) |
| White machine looks pink | Too much red light on it: film and pile use the whiter `daylight` studio in `main.js` |
| Machine 1000× too big or small | The IFC isn't in mm; the script assumes mm |
| Parts missing | Smaller than `SMALL` (60 mm): add the id to `KEEP`. Or the inspector reports unread shapes |
| Panels missing or in the wrong place | Wrong body id, or the body's faces point inwards |
| Dots or slivers through a surface | An inside part is too big |

## Finish

Commit on the branch and show the commands. Tell the user in plain words: what changed, which numbers were measured and which were guessed (hidden insides are invented: say so), what's untested, and ask whether the result is right before going further.
