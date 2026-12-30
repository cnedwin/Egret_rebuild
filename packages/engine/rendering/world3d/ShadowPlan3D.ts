// SPDX-License-Identifier: Apache-2.0
// Platform-neutral shadow atlas assignment and light-space fitting.
import { worldRenderSphere3D } from './AnimationTexture3D.js';
import type { Camera3D } from './Camera3D.js';
import { LIGHT3D_LIMITS } from './Light3D.js';
import type { Light3D } from './Light3D.js';
import { MassInstances3D, massSource3D } from './MassInstances3D.js';
import type { Mesh3D } from './Mesh3D.js';
import type { RenderList3D } from './RenderList3D.js';
import {
  frustumFromMatrix,
  frustumIntersectsSphere,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Orthographic,
  mat4Perspective,
  vec3TransformMat4
} from './math3D.js';

/** A single tile and its bias/filter parameters, independent of the graphics API. */
export interface ShadowAtlasTile3D {
  readonly light: Light3D;
  readonly slot: number;
  /** Tile origin and edge in atlas texels; the origin is the lower-left corner in GL conventions. */
  readonly x: number;
  readonly y: number;
  readonly tile: number;
  /** Light view-projection with OpenGL clip conventions (z in [-1, 1]). */
  readonly matrix: Float32Array;
  readonly bias: number;
  /** Surface-normal offset in world units, fitted to the cascade where applicable. */
  readonly normalBias: number;
  /** Filter radius in atlas texels, before backend UV normalization. */
  readonly radiusPixels: number;
  /** Casters whose bounds intersect this light's volume. */
  readonly casters: Mesh3D[];
}
/** Near-to-far split distances and blend policy of the selected directional light. */
export interface ShadowCascadePlan3D {
  readonly light: Light3D;
  /** Index in the render list's direct directional lights. */
  readonly index: number;
  readonly splits: readonly number[];
  readonly blend: number;
}
/** The selected direct point light and its consecutive tetrahedral atlas tiles. */
export interface ShadowPointPlan3D {
  readonly light: Light3D;
  /** Index in the render list's direct point lights. */
  readonly index: number;
  /** First of four tetrahedral shadow tiles. */
  readonly slot: number;
}
/** Complete frame-local shadow assignment shared by independent rendering backends. */
export interface ShadowAtlasPlan3D {
  readonly tiles: ShadowAtlasTile3D[];
  readonly slots: Map<Light3D, number>;
  readonly cascade?: ShadowCascadePlan3D;
  readonly point?: ShadowPointPlan3D;
}
const UP = [0, 1, 0],
  FORWARD_UP = [0, 0, 1],
  ORIGIN = [0, 0, 0];
const scratchWorld = new Float32Array(16),
  scratchView = new Float32Array(16),
  scratchProjection = new Float32Array(16),
  scratchFrustum = new Float32Array(24);
const scratchInverse = new Float32Array(16),
  scratchCorners = new Float32Array(24),
  scratchPoint = new Float32Array(3),
  scratchCenter = new Float32Array(3);
const NDC_CORNERS = [-1, -1, 1, -1, -1, 1, 1, 1];
const K = 1 / Math.sqrt(3);
/** Outward face directions of a regular tetrahedron; the shaders pick the face a direction is closest to. */
const TETRAHEDRON_FACES = [
  [K, K, K],
  [-K, -K, K],
  [-K, K, -K],
  [K, -K, -K]
];
// Each face's region reaches 70.53 degrees from its axis; a little more leaves room for filtering.
const TETRAHEDRON_FOV = (144 * Math.PI) / 180;

/** View-space far distance of each cascade, blending uniform and logarithmic spacing. */
export function cascadeSplits3D(near: number, far: number, count: number, lambda: number): number[] {
  const splits: number[] = [],
    blend = Math.min(Math.max(lambda, 0), 1);
  for (let i = 1; i <= count; i++) {
    const fraction = i / count,
      uniform = near + (far - near) * fraction,
      logarithmic = near * Math.pow(far / near, fraction);
    splits.push(uniform + (logarithmic - uniform) * blend);
  }
  return splits;
}

/**
 * The edge of a light's tile in an atlas: `mapSize` in whole texels, at most a quarter of the atlas (half its edge).
 * 0, a negative number or NaN takes the whole quarter.
 */
function tileEdge(mapSize: number, atlasSize: number, radius: number, cap: number): number {
  const quarter = atlasSize >> 1;
  if (mapSize > 0) return Math.min(quarter, Math.max(1, Math.floor(mapSize)));
  // Keep a large authored PCF kernel inside the tile. Never enlarge a small atlas.
  const limited = Math.min(quarter, cap);
  if (radius <= limited / 2) return limited;
  // A kernel that fits the medium cap must never expand to a larger tile at low detail.
  return cap < 512 && radius <= 256 ? Math.min(quarter, 512) : quarter;
}

/**
 * Assign shadow-casting lights to the quarters of a square atlas and fit their
 * projections to the already collected render list and camera. Each light draws
 * into a tile at its quarter's corner whose edge is its `shadow.mapSize`, capped
 * at the quarter; 0 fills the quarter. Coordinates and matrices use GL
 * conventions; texture origin conversion belongs to the backend. A caller may
 * supply a reusable light-to-slot map; it is cleared on every call. Every mesh a
 * tile draws is stamped with the list's build, as the list stamps what it draws.
 */
export function planShadowAtlas3D(
  list: RenderList3D,
  atlasSize: number,
  enabled: boolean,
  camera?: Camera3D,
  slots = new Map<Light3D, number>()
): ShadowAtlasPlan3D {
  return fitShadowAtlas3D(list, atlasSize, enabled, camera, slots, atlasSize >> 1);
}

// The browser can shrink individual default tiles while retaining the same backing texture.
// The native wire format instead requires full quarters of the selected atlas.
export function fitShadowAtlas3D(
  list: RenderList3D,
  atlasSize: number,
  enabled: boolean,
  camera: Camera3D | undefined,
  slots: Map<Light3D, number>,
  defaultTileLimit: number,
  protectedDepth = 0
): ShadowAtlasPlan3D {
  slots.clear();
  const plans: ShadowAtlasTile3D[] = [];
  let cascade: ShadowCascadePlan3D | undefined;
  if (!enabled || list.shadowCasters.length === 0) return { tiles: plans, slots };
  const quarter = atlasSize >> 1;
  let cascaded = false;
  // The same edge must drive snapping, caster culling, viewport and sampling. A distant
  // cascade can shrink independently. A single map covers near and far together.
  const edge = (light: Light3D, near = 0) =>
    tileEdge(
      light.shadow.mapSize,
      atlasSize,
      light.shadow.radius,
      protectedDepth > Math.max(0, near) ? quarter : defaultTileLimit
    );
  const emit = (light: Light3D, matrix: Float32Array, normalBiasScale: number, tile = edge(light)): void => {
    const slot = plans.length,
      shadow = light.shadow;
    frustumFromMatrix(scratchFrustum, matrix);
    const x = (slot & 1) * quarter,
      y = (slot >> 1) * quarter;
    const casters: Mesh3D[] = [];
    for (const mesh of list.shadowCasters) {
      if (mesh.frustumCulled) {
        const sphere = worldRenderSphere3D(mesh);
        if (sphere && sphere[3]! >= 0 && !frustumIntersectsSphere(scratchFrustum, sphere)) continue;
      }
      // Each tile has instances and levels of its own; one that sees none is left out.
      if (mesh instanceof MassInstances3D && massSource3D(mesh).collect(slot + 1, matrix).rangeCount === 0) continue;
      casters.push(mesh);
      list.stampDrawn(mesh);
    }
    plans.push({
      light,
      slot,
      x,
      y,
      tile,
      matrix,
      casters,
      bias: shadow.bias,
      normalBias: shadow.normalBias * normalBiasScale,
      radiusPixels: Math.max(shadow.radius, 0)
    });
  };
  const lights = [...list.directionalLights, ...list.spotLights].filter(light => light.castShadow);
  // One point light may cast shadows. It needs all four tiles: one per face of a
  // tetrahedron around it, which covers every direction with ordinary perspective maps.
  const point = list.pointLights.find(light => light.castShadow);
  if (point && lights.length === 0) {
    const m = point.matrixWorld,
      eye = [m[12]!, m[13]!, m[14]!],
      shadow = point.shadow,
      far = point.range > 0 ? Math.min(point.range, shadow.far) : shadow.far;
    slots.set(point, 0);
    mat4Perspective(scratchProjection, TETRAHEDRON_FOV, 1, shadow.near, far);
    for (const face of TETRAHEDRON_FACES) {
      mat4LookAt(
        scratchWorld,
        eye,
        [eye[0]! + face[0]!, eye[1]! + face[1]!, eye[2]! + face[2]!],
        Math.abs(face[1]!) > 0.9 ? FORWARD_UP : UP
      );
      mat4Invert(scratchView, scratchWorld);
      emit(point, mat4Multiply(new Float32Array(16), scratchProjection, scratchView) as Float32Array, 1);
    }
    return { tiles: plans, slots, point: { light: point, index: list.pointLights.indexOf(point), slot: 0 } };
  }
  for (const light of lights) {
    const remaining = LIGHT3D_LIMITS.maxShadows - plans.length;
    if (remaining <= 0) break;
    const shadow = light.shadow,
      m = light.matrixWorld;
    // Pick an up vector that is not parallel to the light direction.
    const up = Math.abs(m[9]!) > 0.99 * Math.hypot(m[8]!, m[9]!, m[10]!) ? FORWARD_UP : UP;
    const cascades = Math.min(Math.max(Math.floor(shadow.cascades) || 1, 1), remaining);
    if (
      light.lightType === 'directional' &&
      cascades > 1 &&
      !cascaded &&
      camera &&
      mat4Invert(scratchInverse, camera.viewProjectionMatrix)
    ) {
      cascaded = true;
      slots.set(light, plans.length);
      const length = Math.hypot(m[8]!, m[9]!, m[10]!) || 1,
        dx = -m[8]! / length,
        dy = -m[9]! / length,
        dz = -m[10]! / length;
      const near = camera.near,
        far = Math.max(Math.min(camera.far, shadow.cascadeDistance), near * 1.001);
      // Frustum corners on the near and far planes; any slice plane is a linear blend of the two.
      for (let i = 0; i < 4; i++) {
        for (let side = 0; side < 2; side++) {
          scratchPoint[0] = NDC_CORNERS[i * 2]!;
          scratchPoint[1] = NDC_CORNERS[i * 2 + 1]!;
          scratchPoint[2] = side === 0 ? -1 : 1;
          vec3TransformMat4(scratchPoint, scratchPoint, scratchInverse);
          scratchCorners.set(scratchPoint, (side * 4 + i) * 3);
        }
      }
      const splits =
        camera.projectionKind === 'orthographic'
          ? cascadeSplits3D(near, far, cascades, 0)
          : cascadeSplits3D(near, far, cascades, shadow.cascadeLambda);
      // Rotation-only light frame used to snap cascade centers to whole texels.
      mat4LookAt(scratchWorld, ORIGIN, [dx, dy, dz], up);
      mat4Invert(scratchView, scratchWorld);
      const rotation = scratchWorld.slice(),
        inverseRotation = scratchView.slice(),
        range = camera.far - near;
      let firstRadius = 0,
        sliceNear = near;
      splits.forEach((sliceFar, index) => {
        const slice: number[] = [];
        scratchCenter.fill(0);
        for (const distance of [sliceNear, sliceFar]) {
          const t = (distance - near) / range;
          for (let i = 0; i < 4; i++) {
            for (let axis = 0; axis < 3; axis++) {
              const a = scratchCorners[i * 3 + axis]!,
                b = scratchCorners[(4 + i) * 3 + axis]!,
                value = a + (b - a) * t;
              slice.push(value);
              scratchCenter[axis] = scratchCenter[axis]! + value / 8;
            }
          }
        }
        let radius = 0;
        for (let i = 0; i < 8; i++)
          radius = Math.max(
            radius,
            Math.hypot(
              slice[i * 3]! - scratchCenter[0]!,
              slice[i * 3 + 1]! - scratchCenter[1]!,
              slice[i * 3 + 2]! - scratchCenter[2]!
            )
          );
        // A bounding sphere keeps the volume size constant while the camera turns;
        // rounding its radius and snapping its center stop shadow edges from crawling.
        radius = Math.ceil(radius * 16) / 16;
        const tile = edge(light, sliceNear);
        const texel = (radius * 2) / tile;
        vec3TransformMat4(scratchCenter, scratchCenter, inverseRotation);
        scratchCenter[0] = Math.floor(scratchCenter[0]! / texel) * texel;
        scratchCenter[1] = Math.floor(scratchCenter[1]! / texel) * texel;
        vec3TransformMat4(scratchCenter, scratchCenter, rotation);
        // Pull the eye back so casters between the light and the slice are still drawn.
        const back = Math.max(shadow.far, radius) + radius;
        const eye = [scratchCenter[0]! - dx * back, scratchCenter[1]! - dy * back, scratchCenter[2]! - dz * back];
        mat4LookAt(scratchWorld, eye, scratchCenter, up);
        mat4Invert(scratchView, scratchWorld);
        mat4Orthographic(scratchProjection, -radius, radius, -radius, radius, 0, back + radius);
        if (index === 0) firstRadius = radius;
        emit(
          light,
          mat4Multiply(new Float32Array(16), scratchProjection, scratchView) as Float32Array,
          radius / firstRadius,
          tile
        );
        sliceNear = sliceFar;
      });
      // Fraction of each cascade's far end that blends into the next one.
      cascade = { light, index: list.directionalLights.indexOf(light), splits, blend: 0.1 };
      continue;
    }
    slots.set(light, plans.length);
    const eye = [m[12]!, m[13]!, m[14]!],
      target = [m[12]! - m[8]!, m[13]! - m[9]!, m[14]! - m[10]!];
    mat4LookAt(scratchWorld, eye, target, up);
    mat4Invert(scratchView, scratchWorld);
    if (light.lightType === 'spot') {
      const far = light.range > 0 ? Math.min(light.range, shadow.far) : shadow.far;
      mat4Perspective(scratchProjection, Math.min(light.angle * 2, Math.PI * 0.98), 1, shadow.near, far);
    } else
      mat4Orthographic(
        scratchProjection,
        -shadow.extent,
        shadow.extent,
        -shadow.extent,
        shadow.extent,
        shadow.near,
        shadow.far
      );
    emit(light, mat4Multiply(new Float32Array(16), scratchProjection, scratchView) as Float32Array, 1);
  }
  return cascade ? { tiles: plans, slots, cascade } : { tiles: plans, slots };
}
