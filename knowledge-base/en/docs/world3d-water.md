# Water, rivers and boat wakes in World3D

English | [简体中文](../../Cns/docs/world3d-water.md)

Use `createWater3D` for a rectangular surface with waves and `createRiver3D` for a channel with a current. Add `createWake3D` to draw foam behind a moving hull. All three come from [World3D](world3d.md). Distances are in metres and time is in seconds.

## Match the grid to the waves

On a 40 × 512 m surface, `segments: 96` spaces vertices about 0.42 m apart across the water and 5.33 m apart along it. Increase `segmentsZ` to resolve waves along the long axis. Each axis accepts 1–1024 cells and falls back to `segments` (default 96). A grid of X by Z cells uses (X + 1) × (Z + 1) vertices and 2 × X × Z triangles.

`filterWaves` defaults on when you set either axis explicitly. With just `segments`, it stays off for compatibility. Each of the four waves keeps its full displacement at four or more samples per wavelength, fades between four and two, and stops moving vertices at two or fewer. The more sparsely sampled axis in the wave's direction sets this limit. Fine detail stays in the shading normal.

```js
import { Scene3D, createWater3D, createWake3D } from '@egret/engine/world3d';

const scene = new Scene3D();
const water = scene.addChild(createWater3D({
  width: 52, depth: 34, segmentsX: 128, segmentsZ: 88, filterWaves: true,
  wavelength: 3.6, amplitude: 0.037, reflectionSize: 256,
  reflectionMask: true, reflectionBlur: true, refractionDepthTest: true
}));
water.setPosition(0, -1.65, 0).updateWorldMatrix();

const wake = scene.addChild(createWake3D({
  width: 1.35, capacity: 52, lifetime: 5, heightAt: (x, z) => water.heightAt(x, z)
}));
function advance(dt, x, z, velocityX, velocityZ, immersion) {
  water.update(dt);
  wake.update(dt, { x, z, velocityX, velocityZ, immersion }, -0.5, 0);
}
function draw(renderer, camera) {
  water.renderReflection(renderer, scene, camera);
  renderer.render(scene, camera);
}
```

Keep the surface horizontal, unrotated and at unit scale. After moving it, call `updateWorldMatrix()` before querying it. At world coordinates (x, z), `heightAt(x, z)` returns world Y. Use `waveHeightAt(x, z)` for a crest threshold relative to still water, including when the harbour is at −1.65 m.

The filtered query reconstructs displaced triangles on the CPU. Outside the grid or when its bounded search misses a folded triangle, it evaluates the filtered waves directly. The original unfiltered query ignores sideways motion. Query only the points you need.

## Choose what the water reflects and refracts

Call `renderReflection` before the main view. A planar reflection can draw the scene again. Set `reflectionSize: 0` to skip it. The three switches below default off and can select new shader variants.

| Switch | Effect and cost |
| --- | --- |
| `reflectionMask` | Multiplies the final planar reflection by the fragment hook's alpha. Foam reduces the reflection without another texture lookup. |
| `reflectionBlur` | Spreads five samples of the mirror image according to roughness. The default takes one sample. |
| `refractionDepthTest` | With transmission and scene depth, checks four depth texels for each of 12 displaced colour samples. A nearer object, such as a pier, makes that sample use the original pixel. |

## Leave foam in the water

Attach the wake directly to the scene at its identity transform. Call `advance` once per simulation step with the bow's world position, world velocity in m/s and immersion from 0 to 1. The last two arguments of `wake.update` give the current in m/s. Here it runs west at 0.5 m/s.

A drifting boat matching the current leaves no new foam. A stopped hull in moving water still can. Turning leaves earlier fronts travelling with the current. Call `wake.update(dt, undefined, -0.5, 0)` after the hull leaves the water. Use `wake.ripple(x, z)` for a splash and `wake.clear()` after a teleport.

The wake applies one uniform current to its entire history. It draws a transparent layer without changing buoyancy. An empty wake submits no draw. The default capacity is 96 fronts, including ripples. Lower it to reduce buffer space and height queries. The oldest front drops out first. Remove the wake and water from the scene and call `dispose()` on each when finished.

## Follow a river bend

Give `createRiver3D` points from upstream to downstream. Leave enough room around bends for the banks to stay apart. Keep `river.root` at its identity transform. The game supplies the bed and visible rocks or piers.

```js
import { Scene3D, createRiver3D } from '@egret/engine/world3d';

const scene = new Scene3D();
const river = createRiver3D({
  points: [
    { x: 0, z: -24, width: 6, speed: 1.2 },
    { x: 3, z: 0, width: 8, depth: 1.5 },
    { x: 0, z: 24, width: 6, speed: 0.8 }
  ],
  step: 0.25, across: 32, chunkRows: 64,
  obstacles: [{ x: 4, z: 0, radius: 0.75 }]
});
scene.addChild(river.root);
const leaf = { x: 1, z: -18 };
const scratch = river.sample(leaf.x, leaf.z);
function advance(dt) {
  river.update(dt);
  const s = river.sample(leaf.x, leaf.z, scratch);
  if (!s || s.depth <= 0) return;
  leaf.x += s.vx * dt;
  leaf.z += s.vz * dt;
}
```

`step` sets the target spacing along the centreline. `across` sets the number of cells between banks. Use enough samples to resolve the smallest obstacle. `chunkRows` splits the strip into meshes with matching end rows. Changing it preserves the current. All chunks share a material and a flow texture. For a shared planar reflection, set a positive `water.reflectionSize` and call `river.renderReflection(renderer, scene, camera)` once before the main view.

`river.sample` returns `undefined` outside the strip. Inside, it supplies velocity, still surface height, depth, distance downstream, distance across the section to the nearer bank and foam coverage. Depth is zero inside an obstacle. Move the leaf by integrating velocity with small time steps. The two alternating ripple patterns affect shading only. The GPU interpolates a quantized flow texture. Call `river.dispose()` to detach the river and release its resources.

## Turn the wind without rotating the swell

`waterPreset3D(kind)` returns a fresh set of options for `creek`, `river`, `lake`, `coast` or `ocean`. Override the dimensions for the scene. The first two describe rectangular water. Use `createRiver3D` for changing widths or a bend.

```js
import { createWater3D, waterPreset3D } from '@egret/engine/world3d';

const sea = createWater3D({ ...waterPreset3D('ocean'), windDirection: [1, -0.017455] });
sea.turnWind([1, 0], 2);
sea.update(1);
```

`windDirection` enables eight fixed directions of fine surface waves. A turn changes their weights along the shorter arc over simulation seconds. Calling `turnWind` again starts from the current direction. Zero seconds applies the direction immediately. Supply a nonzero vector at construction to use this feature. The wind leaves the four longer waves and buoy heights alone. Fine normal detail fades with its screen footprint. The wind shader requires the browser or desktop WebGPU path or WebGL2. It is outside the native WAT1 profile. The analytical surface does not run a Fourier transform or fetch simulation data from the GPU.

In `wind-sea.mjs`, compare the same camera at 2, 4.5, 6.5, 8.5 and 10 seconds. The wind goes from 359° to 0° and then to 90°. Watch the same buoys while switching to the high view.

## Run the scenes

From a checkout with dependencies installed, run `node tools/build.mjs`, then `node tools/serve-example.mjs`. Open either path on the local server. Repeat with `backend=webgpu` and `backend=webgl2` at the same simulation time and resolution.

```text
/examples/open-world/lab.html?name=river-bend&backend=webgpu&time=3&on=above
/examples/open-world/lab.html?name=harbor-wake&backend=webgl2&time=4.5
/examples/open-world/lab.html?name=wind-sea&backend=webgpu&time=8.5
```

On the river, switch `above`, `flow` and `mirror` to compare the banks and floating leaves. In the harbour, compare the turn at 4.5 s, the stop at 8.5 s and the drift at 10 s. Try `on=high` and `off=wake` separately.

The desktop WebGPU host uses the engine's WebGPU renderer. With esbuild 0.28.2 and a compatible Windows player, prepare a fresh directory for each scene. Replace `harbor-wake.mjs` with `river-bend.mjs` for the river. Select `vulkan` to compare with `dx12` where both are available.

```text
node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild-dir> --example examples/open-world/harbor-wake.mjs --out <new-dir>
<player> --scene <new-dir> --backend dx12 --headless --fixed-step --frames 270 --screenshot harbor.png
```

The older [native WAT1 profile](rsdk-native-composable-water.md) accepts the original built-in water shader under its own material and host requirements. Filtered grids, the three optical switches and the river shader fall outside that profile. Check each host separately.

## Compare the seabed and successive breakers

Open `/examples/open-world/lab.html?name=tidal-surf&backend=webgpu&time=2&on=near`. Keep the same time and camera, switch `clear` to inspect the submerged pebbles and grass, then toggle `breakers`. Turn off `near` and enable `high` to see several crests from above. Repeat with `backend=webgl2`.

The example combines water displacement, refraction and procedural foam. Whitewash stays at the shore when the moving crests are off. The sample material suggests foam and backwash without solving fluid dynamics or changing buoyancy. Use `tidal-surf.mjs` in the desktop preparation command above to check the same example.

The separate experiment in `tests/world3d/water-fft-probe.mjs` compares analytic waves with a fast Fourier transform. It requires WebGPU compute pipelines. It runs outside all water presets. Keep using analytic waves when compute is unavailable.
