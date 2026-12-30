// SPDX-License-Identifier: Apache-2.0
// A horizontal, curved strip with a steady current and a shared flow map.
// The bed, moving boats and visible geometry of obstacles belong to the scene.
import { requireCount3D, requireFinite3D, World3DError } from './core3D.js';
import { Attribute3D, createIndexArray3D, Geometry3D } from './Geometry3D.js';
import type { Camera3D } from './Camera3D.js';
import type { Material3D } from './Material3D.js';
import { Mesh3D } from './Mesh3D.js';
import { Object3D, type Scene3D } from './Object3D.js';
import { Texture3D, TEXTURE3D_LIMITS } from './Texture3D.js';
import { PlanarReflection3D, type ReflectionRenderer3D, type WaterOptions3D } from './Water3D.js';
import { riverFlow3D } from './RiverFlow3D.js';
import { riverMaterial3D } from './RiverMaterial3D.js';

/** A centreline point in world metres, ordered upstream to downstream. */
export interface RiverPoint3D {
  readonly x: number;
  readonly z: number;
  /** Bank to bank, strictly positive. */
  readonly width: number;
  /** Depth and speed at the centre, tapering to zero at the banks. Defaults to 1 m and 1 m/s. */
  readonly depth?: number;
  readonly speed?: number;
}

/** A fixed circular obstruction in world metres. The caller supplies the visible rock or pier. */
export interface RiverObstacle3D {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** The steady flow and water surface in world units. An optional caller-owned sample can be reused. */
export interface RiverSample3D {
  /** Metres per second, suitable for integration with the simulation clock. */
  vx: number;
  vz: number;
  /** Distance along the tessellated centreline from the first point, in metres. */
  distance: number;
  /** Distance to the nearer bank along this cross section, in metres. */
  bankDistance: number;
  /** Still surface height and water depth, in metres. The depth is zero inside a rock. */
  height: number;
  depth: number;
  /** Static foam coverage from 0 to 1, before the animated breakup. */
  foam: number;
}

/** One non-crossing river with a flat surface. Leave room for both banks around bends. */
export interface RiverOptions3D {
  readonly points: readonly RiverPoint3D[];
  readonly height?: number;
  /** Target spacing along the centreline, in metres. Default 1. At most 4096 rows in total. */
  readonly step?: number;
  /** Cells across the river, from 1 to 128. Default 16. */
  readonly across?: number;
  /** Row intervals per mesh, from 1 to 4096. Default 64. End rows are shared. */
  readonly chunkRows?: number;
  /** Up to 64. Choose a grid fine enough to resolve the smallest obstacle. */
  readonly obstacles?: readonly RiverObstacle3D[];
  /** Surface shading. No planar reflection unless reflectionSize is positive. Zero foamWidth disables foam. */
  readonly water?: Pick<
    WaterOptions3D,
    | 'color'
    | 'deepColor'
    | 'clarity'
    | 'depthFade'
    | 'thickness'
    | 'roughness'
    | 'foamWidth'
    | 'rippleStrength'
    | 'rippleLength'
    | 'reflectionSize'
    | 'reflectionMask'
    | 'reflectionBlur'
    | 'refractionDepthTest'
  >;
}

/** Attach the root without transforming it. Geometry and the flow field are authored in world space. */
export interface River3D {
  readonly root: Object3D;
  readonly chunks: readonly Mesh3D[];
  readonly material: Material3D;
  readonly reflection: PlanarReflection3D | undefined;
  /** Length of the sampled centreline in metres. */
  readonly length: number;
  /** Visual time in seconds. The simulation velocity is independent of this clock. */
  time: number;
  update(deltaSeconds: number): void;
  /** Undefined outside the strip. The GPU interpolates a compact texture of this same steady field. */
  sample(x: number, z: number, out?: RiverSample3D): RiverSample3D | undefined;
  /** Call before the main draw. One optional mirror is shared by every chunk. */
  renderReflection(renderer: ReflectionRenderer3D, scene: Scene3D, camera: Camera3D): boolean;
  /** Detach the meshes and release owned geometry, material, flow texture and optional reflection. */
  dispose(): void;
}

function reach(flow: ReturnType<typeof riverFlow3D>, first: number, last: number): Geometry3D {
  const columns = flow.columns,
    count = (last - first + 1) * columns;
  const positions = flow.positions.subarray(first * columns * 3, (last + 1) * columns * 3);
  const normals = new Float32Array(count * 3),
    uv = new Float32Array(count * 2);
  const indices = createIndexArray3D(count, (last - first) * (columns - 1) * 6);
  for (let row = first, at = 0, index = 0; row <= last; row++) {
    for (let column = 0; column < columns; column++, at++) {
      normals[at * 3 + 1] = 1;
      uv[at * 2] = (column + 0.5) / columns;
      uv[at * 2 + 1] = (row + 0.5) / flow.rows;
      if (row === last || column === columns - 1) continue;
      indices[index++] = at;
      indices[index++] = at + columns;
      indices[index++] = at + 1;
      indices[index++] = at + 1;
      indices[index++] = at + columns;
      indices[index++] = at + columns + 1;
    }
  }
  const geometry = new Geometry3D();
  geometry.setAttribute('position', new Attribute3D(positions, 3));
  geometry.setAttribute('normal', new Attribute3D(normals, 3));
  geometry.setAttribute('uv', new Attribute3D(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** Make a curved river with shared two-phase surface ripples and camera-independent shoreline foam. */
export function createRiver3D(options: RiverOptions3D): River3D {
  if (!options) throw new World3DError('WORLD3D_INPUT_INVALID', 'river options');
  const chunkRows = requireCount3D(options.chunkRows ?? 64, 'chunkRows', 4096);
  if (!chunkRows) throw new World3DError('WORLD3D_INPUT_INVALID', 'chunkRows');
  const size = requireCount3D(options.water?.reflectionSize ?? 0, 'reflectionSize', TEXTURE3D_LIMITS.maxEdge);
  const flow = riverFlow3D(options);
  const field = new Texture3D(
    { width: flow.columns, height: flow.rows, data: flow.data },
    { name: 'river-flow', mipmaps: false, colorSpace: 'linear', wrapS: 'clamp', wrapT: 'clamp' }
  );
  const material = riverMaterial3D(options.water, field, flow.scale);
  const root = new Object3D(),
    chunks: Mesh3D[] = [],
    owned: Geometry3D[] = [];
  root.name = 'river';
  for (let i = 0; i < flow.rows - 1; i += chunkRows) {
    const geometry = reach(flow, i, Math.min(i + chunkRows, flow.rows - 1));
    owned.push(geometry);
    const chunk = new Mesh3D(geometry, material);
    chunk.castShadow = false;
    chunk.name = 'river-' + chunks.length;
    chunks.push(root.addChild(chunk));
  }
  const mirror = size ? new PlanarReflection3D({ width: size, height: size }) : undefined;
  if (mirror) material.reflectionMap = mirror.texture;
  const plane = [0, 1, 0, -flow.height],
    hidden = [root];
  const uniforms = material.shader!.uniforms;
  let time = 0,
    disposed = false;
  function live(): void {
    if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'river');
  }
  function setTime(seconds: number): void {
    live();
    time = requireFinite3D(seconds, 'time');
    // Send a bounded phase even after hours of simulation.
    uniforms[0] = time * 0.5 - Math.floor(time * 0.5);
  }
  return {
    root,
    chunks: Object.freeze(chunks),
    material,
    reflection: mirror,
    length: flow.length,
    get time() {
      return time;
    },
    set time(seconds) {
      setTime(seconds);
    },
    update(seconds) {
      setTime(time + requireFinite3D(seconds, 'deltaSeconds'));
    },
    sample(x, z, out) {
      live();
      return flow.sample(x, z, out);
    },
    renderReflection(renderer, scene, camera) {
      live();
      return mirror?.render(renderer, scene, camera, plane, hidden) ?? false;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      const errors: unknown[] = [];
      for (const chunk of chunks) chunk.removeFromParent();
      for (const resource of [...owned, material, field, mirror]) {
        try {
          resource?.dispose();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length === 1) throw errors[0];
      if (errors.length) throw new AggregateError(errors, 'WORLD3D_RESOURCE_FAILED');
    }
  };
}
