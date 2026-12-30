# Rocks in World3D

English | [简体中文](../../Cns/docs/world3d-rocks.md)

Use `createRockGeometry3D` for the shape and `createRockMaterial3D` for the surface. Place a rock at a known point with `fitRock3D` or scatter a field with `createRockPlan3D`. All four come from [World3D](world3d.md). The CPU builds the prototype and finds placements. The GPU draws the instances and shades each visible surface.

## Share one shape along a bank

This example places sandstone on a slope in a 16 × 16 m region. Draw the ground and [water](world3d-water.md) separately. For a matching ground, raise it by 8 cm per metre along +Z. Keep the instance batch at the scene origin with no rotation or scaling.

```js
import {
  Scene3D, InstancedMesh3D, createAmbientLight3D, createDirectionalLight3D,
  createRockGeometry3D, createRockMaterial3D, createRockPlan3D
} from '@egret/engine/world3d';

const scene = new Scene3D();
scene.addChild(createAmbientLight3D({ intensity: 0.35 }));
scene.addChild(createDirectionalLight3D({ intensity: 1.6 }));

const size = [1.2, 0.7, 0.9];
const plan = createRockPlan3D({
  seed: 81, version: 'v1', layer: 'bank', cellCm: 120,
  rocks: [{ kind: 'sandstone', size, weight: 1, spacingCm: 175 }],
  sample: (xCm, zCm) => ({ heightCm: Math.round(zCm * 0.08), density: 650 })
});
const points = plan.region(-8, -8, 16, 16);
const geometry = createRockGeometry3D({ kind: 'sandstone', seed: 147, detail: 2 });
const material = createRockMaterial3D({
  kind: 'sandstone', color: 0xc2a17c, waterLevel: 0, wetBand: 0.23, moss: 0.2
});
const box = geometry.boundingBox;
const scale = size.map((length, i) => length / (box[i + 3] - box[i]));
const rocks = scene.addChild(new InstancedMesh3D(geometry, material, points.length));
points.forEach((point, i) => {
  rocks.setTransformAt(i, point.position, point.rotation, scale.map(s => s * point.scale));
  rocks.setColorAt(i, ...point.tint);
});

function releaseBank() {
  rocks.removeFromParent();
  geometry.dispose();
  material.dispose();
}
```

`size` gives full local width, height and depth in metres. The geometry is centred on its bounding box and the farthest vertex is one unit from the origin. Its three spans can each be smaller than two. Dividing by the actual spans makes the model match the footprint used by the plan. Apply `point.scale` once. Multiplying half the nominal dimensions by the unit-radius model alone can leave a gap above the ground at low burial.

Each factory call makes a new resource. Reuse it across batches and call `releaseBank()` only when nothing else needs the geometry or material. For multiple kinds, group by kind, prototype and detail. Use `point.variant` to select from a small fixed set of seeds, for example `seeds[point.variant % seeds.length]`.

## Choose geometry and surface detail

| `kind` | Shape | Triangles per instance at `detail` 0 / 1 / 2 / 3 |
| --- | --- | --- |
| `basalt` | Six-sided column with tilted ends and chipped shoulders | 36 / 144 / 576 / 2304 |
| `sandstone` | Sloping beds and recessed softer layers | 48 / 192 / 768 / 3072 |
| `cobble` | Rounded pebble with smooth normals | 48 / 192 / 768 / 3072 |
| `granite` | Fractured block with mineral veins | 48 / 192 / 768 / 3072 |

Geometry defaults to `granite`, unsigned 32-bit `seed: 1` and `detail: 2`. The closed indexed mesh carries positions, area-weighted normals and linear RGB multipliers. Keep the same seed across detail levels. Coarse silhouettes can still change, especially from 0 to 1. Choose switching distances in the target camera and check the outline and shadow. For large areas, see [distance-based instances](world3d-mass-instances.md).

The standard rock material enables vertex colours by default. Its own unsigned 32-bit `seed` defaults to 0. The pattern follows object space, including when instances move or turn. `scale` controls pattern density per local unit (0.0001–1000, default 1). `strength`, `bump` and `moss` range from 0 to 1 and default to 0.8, 0.55 and 0. Moss favours upward faces. Optional `waterLevel` is a fixed world Y. The damp margin `wetBand` defaults to 0.22 m. It does not track individual waves. The shader needs no UVs for these effects. Supply UVs separately for any maps that require them.

## Set a known position on terrain

```js
import { fitRock3D } from '@egret/engine/world3d';

const pose = fitRock3D({
  x: -2, z: 3, size: [1.2, 0.7, 0.9], yaw: Math.PI / 5,
  maxTilt: Math.PI / 8, burial: 0.32,
  heightAt: (x, z) => z * 0.08
});
```

Use `pose.position` and `pose.rotation` (quaternion in XYZW order) with `setTransformAt`. `heightAt` takes and returns metres. Four samples estimate the slope along the rotated footprint. Five more seat the tilted model. `yaw` is in radians and defaults to 0. Both placement APIs accept `maxTilt` from 0 to π/2 (default π/6) and `burial` from 0 to 1 (default 0.3 of the full height on level ground). Check ledges, hollows and stacked rocks separately. The fit samples a height field and does not solve mesh collisions.

## Query stable placements

- Supply one to four distinct rock kinds. `cellCm` is 10–100000 cm. Each positive integer `spacingCm` must fit within four cells and stay at or below 100000 cm. Two anchors keep the greater of their two spacings. Choose enough room for the largest scaled footprint.
- `sample(xCm, zCm)` receives integer centimetres. Return integer `heightCm` and `density` from 0 to 1000 per thousand. Each rule has an integer `weight` from 1 to 10000. An optional `habitat` maps integer channels in each sample to `[low, peak, high]` suitability bands.
- Return `null` to exclude ground. A rejected support leaves a gap. Return `undefined` when data is missing. This raises `RockTerrainUnavailable3D` with coordinates in metres, as does a missing `heightAt` sample. Load the missing terrain and retry. Allow for neighbours and supports beyond the requested area.
- `region(x, z, width, depth)` excludes its upper edges. `tile(i, j, size)` uses tile indices and a default side of 128 m. `query(x, z, radius)` includes its circle boundary. These distances are in metres, rounded to centimetres. Each query may cover 262144 cells including neighbours.
- Keep the sampler deterministic. `at(id)` looks up an accepted anchor or returns `undefined` for an invalid or absent ID. Save changes against `rock:seed:version:layer:i:j:0`. Use a new `version` when the terrain, rules or grid change. Both `version` and `layer` use 1–48 ASCII letters, digits, hyphens or underscores.

## Compare the rocky cove

Open `/examples/open-world/lab.html?name=rock-cove&backend=webgpu&time=2&on=ledge`. Toggle `rocks` or add `&off=rocks` for the original shapes. Keep the camera and time fixed. Repeat with `backend=webgl2`. The example keeps the original horizontal anchors, uses `fitRock3D` and picks detail for fixed views. The switch changes placement height, shape, shading and shadows together. Measure those costs separately before choosing a budget.
