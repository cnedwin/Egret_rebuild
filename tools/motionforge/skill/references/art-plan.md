# Art and binding

## Rest pose and coordinates

`source/character.png` is the rest pose on a transparent ground and the reference every check compares with; `new` refuses art with no transparent pixels. Coordinates are image pixels from the top left, x right, y down. The built skeleton uses Spine's units: y up, the root at the bottom centre of the canvas.

## Cut plan

`cut-plan.json` gives every visible pixel to one part, with pivots and the draw order. `parts` apply in order; the first part takes every pixel no later part claims, so it has no selection of its own. `drawOrder` runs back to front and lists each part once.

```json
{
  "size": [320, 420],
  "parts": [
    { "name": "torso", "parent": null, "pivot": [160, 322] },
    { "name": "head", "parent": "torso", "pivot": [160, 218], "polygon": [[96, 92], [224, 92], [226, 222], [94, 222]] },
    { "name": "arm_front", "parent": "torso", "pivot": [192, 240], "rectangles": [[176, 226, 224, 326]],
      "role": "forearm", "mesh_joint": { "name": "front_hand", "pivot": [206, 300], "towards": [209, 318], "transition": 12, "grid": 8 } }
  ],
  "drawOrder": ["torso", "head", "arm_front"],
  "underlaps": [{ "name": "torso", "coveredBy": ["arm_front"], "area": [180, 230, 200, 300], "pixels": 6 }]
}
```

| Field | Use |
| --- | --- |
| `name`, `parent`, `pivot` | Lowercase ASCII names. `parent` is another part, another part's end bone, or `null` for the root. The pivot is in source pixels. |
| `polygon`, `rectangles`, `mask` | What a later part claims; they add up. `mask` is a full-canvas black-and-white PNG beside the plan, white selected. Polygon points are `[x, y]` pixel centres; a list of polygons serves a part in several pieces. A polygon or rectangle claims every pixel inside it, whatever its colour: where parts touch, select by colour with `traces` and `reject`. |
| `excludeRectangles`, `within` | Take pixels back out, or keep the claim inside pixels an earlier part already owns. |
| `traces` | Pixels of a colour connected to a seed, small gaps closed. A trace adds its pixels to what the part already claims and never clears them; `excludeRectangles` take pixels out after every other selection, traces included: `{"area": [l, t, r, b], "seed": [x, y], "color": {...}, "close": 5, "rightLimit": [[y, x], …]}`. |
| `reject` | Pixels of a colour taken out of the claim: `{"area"?: [...], "color": {...}}`. |
| colour rules | `{"r": [min, max], "g": …, "b": …, "a": …, "r-g": [min, max], …}`, inclusive ranges on 0–255 channels or channel differences. Every range must hold. |
| `joint_radius` | Source pixels over which a joint blends to the parent bone. Fit it to the joint's size and bend. |
| `binding` | `"rigid"` for shells, armour plates and mechanical links: the whole piece follows one bone. Default weighted mesh. |
| `joint_anchor` | Seam weighting: `start`, `end` of the seam line and `fade: [fixed, free]` distances in pixels. Near the seam follows the parent, far follows the part. |
| `mesh_joint` | An end bone inside a continuous picture, such as a wrist: `name`, `pivot`, `towards` (a point further along), `transition` and `grid` in source pixels. Other parts may hang from it. `maskTransition: {"axis": "y", "start": …, "end": …}` fades its influence in along an axis for folded limbs. |
| `ground_pin` | `[startY, pinnedY]` on the root part: below `pinnedY` the root holds still, blending up to `startY`. |
| `underlaps` | Hidden art for a part, under parts drawn over it (`coveredBy`). `pixels` grows its edge into the hidden area; `donorColor` grows only pixels of a colour; `preserveSource` keeps covered source pixels; `patch` places a painted RGBA image of the area's size. |
| `anchoredEdges` | Opaque pixels of a moving part next to its anchor stay on the anchor: `{"moving", "anchor", "area", "pixels", "color"?}`. |
| `fadeJoin` | Softens the alpha of a part's edge where it meets another: `{"name", "area", "pixels"}`. |
| `variants` | Whole replacement pictures — expressions, hand shapes, angles: `{"grin": {"file": "paint/grin.png", "left": 140, "top": 150}}`. |
| `cropBounds` | A fixed crop that must contain every visible pixel of the part. |
| `exclusiveRegions` | At the top level: `[{"part", "area"}]` areas only that part may draw into, hidden pixels included. |

### Seams and moving outlines

Keep bare skin and continuous material in one moving picture. Cut along cover — a cuff, a collar, a hem — and lock the seam with `joint_anchor`; keep fills on the inner side of the seam. Try both ends of every motion, zoom into cuffs, elbows and hair, and look at single layers when something ghosts.

A continuous forearm marked `role: "forearm"` gets at least three cross-sections measured on its alpha between the elbow pivot and the wrist end bone. The build checks their width through every clip at 30 and 60 Hz (8 % by default; `forearmWidthChecks` in `job.json`, `"autoFit": false` to check the authored weights as they are) and, when they fail, tries fitted cuff weights before giving up.

Jointed meshes keep only cells with pixels near them, so the checks cover what is drawn.

### Seeing the cut

`motionforge cut job` cuts the parts without building any motion and writes `job/cut/`: the part images and manifest, `ownership.png` with each part tinted in its own colour over the art, and `cut-report.json`. Its `islands` are groups of pixels a part holds apart from its main body, with their size and a position; most belong to a neighbour and show as specks or strands once the part moves. Fix the plan and cut again until the overlay is clean.

## Already separated parts

`new --parts <manifest>` copies a manifest and the PNGs it names into `job/parts/` and points `job.json` at it with `partsManifest`. Its `parts` run back to front, each with `name`, `file`, `left`, `top`, `width`, `height`, `pivot` and `parent`, optionally `joint_radius`, `joint_anchor`, `mesh_joint`, `ground_pin`, `binding`, `role` and `variants`. Its `width` and `height` are the rest pose's. Parts must rebuild the rest pose exactly: export each layer without blend modes or layer effects, and give its `left` and `top` as its offset on the canvas, for example by exporting every layer at canvas size and recording each crop. A mismatch names how many pixels differ, the first of them and the parts over it. A part with a known parent may leave out `pivot`: the centre of the pixels it shares with its parent is proposed and listed in `build-report.json` as `proposedJoints` — check shoulders, elbows and hips by playing them.

`job.json` sets `scale` so the largest part fits a 2048-pixel atlas page; raise it for more detail when parts are small. The layered OpenRaster file and the part images keep full resolution.
