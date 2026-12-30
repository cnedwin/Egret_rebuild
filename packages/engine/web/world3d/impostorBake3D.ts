// SPDX-License-Identifier: Apache-2.0
// Takes the pictures of an impostor with an ordinary renderer: the model from every direction of the grid, once for
// its colours without light, once for its normals and once for height, coverage and roughness. It reads pixels back
// from the GPU many times, so it is meant for a build step or a loading screen, not for a running game.
import { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError, requireCount3D } from '../../rendering/world3d/core3D.js';
import {
  IMPOSTOR3D_LIMITS,
  impostorAxes3D,
  impostorDirection3D,
  placeImpostorTile3D
} from '../../rendering/world3d/Impostor3D.js';
import type { ImpostorData3D } from '../../rendering/world3d/Impostor3D.js';
import { MassInstances3D } from '../../rendering/world3d/MassInstances3D.js';
import { Material3D, createCustomShader3D } from '../../rendering/world3d/Material3D.js';
import type { CustomShader3D } from '../../rendering/world3d/Material3D.js';
import { mat4Invert, mat4Multiply } from '../../rendering/world3d/math3D.js';
import { InstancedMesh3D, Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import { Object3D, Scene3D } from '../../rendering/world3d/Object3D.js';
import { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';
import type { TexturePixels3D } from '../../rendering/world3d/Texture3D.js';
import type { Renderer3D } from './frame3D.js';
import { suspendProbePost3D } from './probe3D.js';

/** How an impostor is baked. */
export interface ImpostorBakeOptions3D {
  /** Pictures along each edge of the atlas, 2 to 16. 8 by default: 64 directions of the upper half sphere. */
  readonly grid?: number;
  /** Edge of each picture in texels, a power of two. 128 by default. */
  readonly tile?: number;
  /** Each picture is drawn this many times too large and averaged: 1, 2, 4 or 8. 4 by default. */
  readonly supersample?: number;
  /** Called after each picture with the share done, from 0 to 1. */
  readonly onProgress?: (share: number) => void;
  readonly signal?: AbortSignal;
}
/** The pictures of a model as bytes, to give to `createImpostor3D` or to save. */
export interface BakedImpostor3D extends ImpostorData3D {
  readonly color: TexturePixels3D;
  readonly normalDepth: TexturePixels3D;
}

const invalid = (what: string) => new World3DError('WORLD3D_INPUT_INVALID', what);

// The target stores what it is given in the sRGB encoding; undoing that first leaves the plain numbers in its bytes.
const PLAIN = {
  wgsl: 'let v = clamp(value, vec3f(0.0), vec3f(1.0)); return vec4f(mix(v / 12.92, pow((v + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), v)), color.a);',
  glsl: 'vec3 v = clamp(value, vec3(0.0), vec3(1.0)); return vec4(mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v)), color.a);'
};
/** Uniforms: which way normals point for this side; or the view direction, centre and radius, and the roughness. */
function normalHook(side: number): CustomShader3D {
  return createCustomShader3D({
    key: 'impostor-normal',
    uniforms: [side],
    glsl: `vec4 customFragment(vec4 color, vec3 world, vec3 normal, vec2 uv) { vec3 value = normal * uCustom[0].x * 0.5 + 0.5; ${PLAIN.glsl} }`,
    wgsl: `fn customFragment(color: vec4f, world: vec3f, normal: vec3f, uv: vec2f) -> vec4f { let value = normal * material.custom[0].x * 0.5 + 0.5; ${PLAIN.wgsl} }`
  });
}
function surfaceHook(uniforms: Float32Array): CustomShader3D {
  return createCustomShader3D({
    key: 'impostor-surface',
    uniforms,
    glsl: `vec4 customFragment(vec4 color, vec3 world, vec3 normal, vec2 uv) { vec3 value = vec3(dot(world - uCustom[1].xyz, uCustom[0].xyz) * uCustom[1].w * 0.5 + 0.5, 1.0, uCustom[0].w); ${PLAIN.glsl} }`,
    wgsl: `fn customFragment(color: vec4f, world: vec3f, normal: vec3f, uv: vec2f) -> vec4f { let value = vec3f(dot(world - material.custom[1].xyz, material.custom[0].xyz) * material.custom[1].w * 0.5 + 0.5, 1.0, material.custom[0].w); ${PLAIN.wgsl} }`
  });
}

function plainMaterial(from: Material3D, side: 'front' | 'back', shader: CustomShader3D | undefined): Material3D {
  const material = new Material3D('unlit', {
    color: [from.color[0]!, from.color[1]!, from.color[2]!],
    side,
    alphaMode: from.alphaMode === 'mask' ? 'mask' : 'opaque',
    alphaCutoff: from.alphaCutoff,
    vertexColors: from.vertexColors,
    fog: false,
    toneMapped: false,
    ...(from.map ? { map: from.map } : {})
  });
  material.opacity = from.opacity;
  material.shader = shader;
  return material;
}

/**
 * Bake a model into the pictures of an impostor. `source` is the model as it stands at its own origin, normally the
 * finest level; its meshes keep their places under it, and what `source` itself is moved by is left out. Colours come
 * from colour, map and vertex colours, normals from the geometry: normal maps, custom shaders, skinning and blended
 * materials are not taken in. The atlas holds bytes that can be saved, as PNG for example.
 */
export async function bakeImpostor3D(
  renderer: Renderer3D,
  source: Object3D,
  options: ImpostorBakeOptions3D = {}
): Promise<BakedImpostor3D> {
  if (!renderer || typeof renderer.readRenderTargetPixels !== 'function') throw invalid('impostor renderer');
  if (!(source instanceof Object3D)) throw invalid('impostor source: a mesh or a group of meshes');
  const grid = requireCount3D(options.grid ?? 8, 'impostor grid', IMPOSTOR3D_LIMITS.maxGrid),
    tile = requireCount3D(options.tile ?? 128, 'impostor tile', IMPOSTOR3D_LIMITS.maxTile),
    supersample = options.supersample ?? 4;
  if (grid < 2) throw invalid('impostor grid: at least 2');
  if (tile < 8 || (tile & (tile - 1)) !== 0) throw invalid('impostor tile: a power of two from 8 to 512');
  if (![1, 2, 4, 8].includes(supersample)) throw invalid('impostor supersample: 1, 2, 4 or 8');
  if (grid * tile > IMPOSTOR3D_LIMITS.maxAtlas) throw new World3DError('WORLD3D_BUDGET', 'impostor atlas edge');

  source.updateWorldMatrices();
  const meshes: Mesh3D[] = [];
  source.traverse(node => {
    if (!node.visible) return false;
    if (!(node instanceof Mesh3D)) return true;
    if (
      node.skeleton ||
      node instanceof InstancedMesh3D ||
      node instanceof MassInstances3D ||
      node.geometry.morphTargets.length > 0
    )
      throw invalid('impostor source: skinned, instanced and morphing meshes cannot be baked');
    meshes.push(node);
    return true;
  });
  if (meshes.length === 0) throw invalid('impostor source: it has no mesh to draw');

  // Three scenes of the same meshes. A two-sided surface is drawn as two one-sided ones, so that the side seen from
  // behind can turn its normal round, as it does when it is lit.
  const colors = new Scene3D(),
    normals = new Scene3D(),
    surfaces = new Scene3D();
  const made: Material3D[] = [],
    views: Float32Array[] = [];
  const inverse = new Float32Array(16);
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  const places: Float32Array[] = [];
  if (!mat4Invert(inverse, source.matrixWorld)) throw invalid('impostor source transform is singular');
  for (const mesh of meshes) {
    const place = new Float32Array(16);
    mat4Multiply(place, inverse, mesh.matrixWorld);
    places.push(place);
    const position = mesh.geometry.getAttribute('position');
    if (!position) throw invalid('impostor source: a mesh without positions');
    for (let i = 0; i < position.count; i++) {
      const o = i * position.itemSize,
        a = position.data[o]!,
        b = position.data[o + 1]!,
        c = position.data[o + 2]!;
      const x = place[0]! * a + place[4]! * b + place[8]! * c + place[12]!,
        y = place[1]! * a + place[5]! * b + place[9]! * c + place[13]!,
        z = place[2]! * a + place[6]! * b + place[10]! * c + place[14]!;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
  }
  const center: [number, number, number] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  let reach = 0;
  meshes.forEach((mesh, index) => {
    const place = places[index]!,
      { data, count, itemSize } = mesh.geometry.getAttribute('position')!;
    for (let i = 0; i < count; i++) {
      const o = i * itemSize,
        a = data[o]!,
        b = data[o + 1]!,
        c = data[o + 2]!;
      reach = Math.max(
        reach,
        Math.hypot(
          place[0]! * a + place[4]! * b + place[8]! * c + place[12]! - center[0],
          place[1]! * a + place[5]! * b + place[9]! * c + place[13]! - center[1],
          place[2]! * a + place[6]! * b + place[10]! * c + place[14]! - center[2]
        )
      );
    }
  });
  if (!(reach > 0)) throw invalid('impostor source: it has no size');
  // Two empty texels around each picture keep its neighbours out of a filtered sample.
  const radius = reach / (1 - 4 / tile);

  meshes.forEach((mesh, index) => {
    const add = (scene: Scene3D, make: (from: Material3D, side: 'front' | 'back') => Material3D): void => {
      for (const side of ['front', 'back'] as const) {
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const materials = list.map(from => {
          const material = make(from, side);
          material.visible =
            from.visible && from.alphaMode !== 'blend' && (from.side === side || from.side === 'double');
          made.push(material);
          return material;
        });
        if (!materials.some(material => material.visible)) continue;
        const copy = new Mesh3D(mesh.geometry, Array.isArray(mesh.material) ? materials : materials[0]!);
        copy.setMatrix(places[index]!);
        copy.frustumCulled = false;
        scene.addChild(copy);
      }
    };
    add(colors, (from, side) => plainMaterial(from, side, undefined));
    // Only a surface that shows both sides turns round; a material for the back alone is lit by its normals as they are.
    add(normals, (from, side) =>
      plainMaterial(from, side, normalHook(side === 'back' && from.side === 'double' ? -1 : 1))
    );
    add(surfaces, (from, side) => {
      const shader = surfaceHook(new Float32Array([0, 0, 0, from.roughness, ...center, 1 / radius]));
      views.push(shader.uniforms);
      return plainMaterial(from, side, shader);
    });
  });

  const wide = tile * supersample,
    target = new RenderTarget3D(wide, wide, { name: 'world3d.impostor' }),
    camera = new Camera3D('orthographic');
  camera.orthographicHeight = radius * 2;
  camera.near = 0.01 * radius;
  camera.far = 4 * radius;
  const edge = grid * tile,
    color = new Uint8Array(edge * edge * 4),
    normalDepth = new Uint8Array(edge * edge * 4),
    direction = [0, 0, 0],
    axes = [0, 0, 0, 0, 0, 0];
  let roughness = 0,
    covered = 0;
  const post = renderer.postProcess.enabled,
    { viewport, autoClear, toneMapping, exposure } = renderer;
  const resumePost = suspendProbePost3D.get(renderer)?.();
  if (!resumePost) renderer.postProcess.enabled = false;
  renderer.viewport = undefined;
  renderer.autoClear = true;
  renderer.toneMapping = 'none';
  renderer.exposure = 1;
  const take = async (scene: Scene3D): Promise<Uint8Array> => {
    options.signal?.throwIfAborted();
    if (!renderer.render(scene, camera, target)) throw new World3DError('WORLD3D_CONTEXT_LOST', 'impostor bake');
    return renderer.readRenderTargetPixels(target);
  };
  try {
    for (let row = 0; row < grid; row++)
      for (let column = 0; column < grid; column++) {
        impostorDirection3D(direction, column, row, grid);
        impostorAxes3D(axes, direction);
        const [x, y, z] = direction as [number, number, number];
        camera.setMatrix([
          axes[0]!,
          axes[1]!,
          axes[2]!,
          0,
          axes[3]!,
          axes[4]!,
          axes[5]!,
          0,
          x,
          y,
          z,
          0,
          center[0] + x * radius * 2,
          center[1] + y * radius * 2,
          center[2] + z * radius * 2,
          1
        ]);
        for (const view of views) {
          view[0] = x;
          view[1] = y;
          view[2] = z;
        }
        const [rough, seen] = placeImpostorTile3D(
          color,
          normalDepth,
          grid,
          tile,
          column,
          row,
          supersample,
          await take(colors),
          await take(normals),
          await take(surfaces)
        );
        roughness += rough;
        covered += seen;
        options.onProgress?.((row * grid + column + 1) / (grid * grid));
      }
  } finally {
    if (resumePost) resumePost();
    else renderer.postProcess.enabled = post;
    renderer.viewport = viewport;
    renderer.autoClear = autoClear;
    renderer.toneMapping = toneMapping;
    renderer.exposure = exposure;
    target.dispose();
    for (const material of made) material.dispose();
  }
  if (covered === 0) throw invalid('impostor source: nothing of it was drawn; check its materials and their sides');
  return {
    grid,
    center,
    radius,
    roughness: roughness / covered / 255,
    color: { width: edge, height: edge, data: color },
    normalDepth: { width: edge, height: edge, data: normalDepth }
  };
}
