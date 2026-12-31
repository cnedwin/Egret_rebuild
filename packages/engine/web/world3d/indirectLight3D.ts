// SPDX-License-Identifier: Apache-2.0
// Draws a scene with its IndirectLight3D for WebGPU: keeps the probes' light on the graphics card in step with the
// scene, and takes the pictures of its reflection probes a side at a time. Everything here belongs to one renderer.
import { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { type IndirectLight3D, usesIndirectLight3D } from '../../rendering/world3d/IndirectLight3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import { ReflectionCaptures3D } from '../../rendering/world3d/ReflectionCaptures3D.js';
import { RenderTarget3D } from '../../rendering/world3d/Texture3D.js';
import { FRAME_EXT_OFFSETS_3D } from './frameExt3D.js';
import { IndirectLightBuffer3D } from './indirectBuffer3D.js';
import { CUBE_VIEWS_3D } from './probe3D.js';
import { INDIRECT_LIGHT_EXTENSION_3D, writeIndirectFrame3D } from './probeShader3D.js';
import { ReflectionPictures3D } from './reflectionPictures3D.js';
import type { DrawOwnView3D, SceneExtension3D, SceneView3D } from './sceneExtension3D.js';
import type { ShaderExtension3D } from './shaderExtensions3D.js';
import type { WebGPUMemoryTracker3D } from './webgpuMemory3D.js';
import type { ShaderFeatures3D } from './wgsl3D.js';

/** Views drawn without a light before its objects are released; half a minute of a game that draws one a frame. */
const KEPT_VIEWS = 1800,
  /** Cameras that draw one frame between them before the next is taken to have begun. */
  MAX_CAMERAS = 8,
  /** Room for pictures grows by this many at a time. */
  PICTURE_STEP = 4;

/** What a renderer keeps for one scene's light. */
class LightOnDevice3D {
  readonly buffer: IndirectLightBuffer3D;
  readonly captures = new ReflectionCaptures3D();
  pictures: ReflectionPictures3D | undefined;
  target: RenderTarget3D | undefined;
  /** The cameras that drew since the light was brought up to date. */
  readonly cameras: Camera3D[] = [];
  /** Counts frames, and the last of them that took sides of pictures. */
  frame = 0;
  takenAt = 0;
  /** The view that used it last. */
  usedAt = 0;
  readonly device: GPUDevice;
  readonly memory: WebGPUMemoryTracker3D;

  constructor(device: GPUDevice, memory: WebGPUMemoryTracker3D) {
    this.device = device;
    this.memory = memory;
    this.buffer = new IndirectLightBuffer3D(device, memory);
  }
  /** Make room for the pictures of this many probes, keeping the ones there are. */
  room(slots: number, size: number): ReflectionPictures3D {
    const old = this.pictures;
    if (old && old.size === size && old.count >= slots) return old;
    const next = new ReflectionPictures3D(
      this.device,
      this.memory,
      Math.ceil(slots / PICTURE_STEP) * PICTURE_STEP,
      size
    );
    if (old?.size === size) {
      const encoder = this.device.createCommandEncoder();
      next.copyFrom(encoder, old);
      this.device.queue.submit([encoder.finish()]);
    }
    this.releasePictures();
    return (this.pictures = next);
  }
  releasePictures(): void {
    this.pictures?.dispose();
    this.target?.dispose();
    this.pictures = this.target = undefined;
  }
  dispose(): void {
    this.buffer.dispose();
    this.releasePictures();
  }
}

export class IndirectLightPass3D implements SceneExtension3D {
  readonly key = 'indirectLight';
  readonly extension: ShaderExtension3D = INDIRECT_LIGHT_EXTENSION_3D;
  readonly #lights = new Map<IndirectLight3D, LightOnDevice3D>();
  readonly #camera = new Camera3D('perspective');
  /** What sides are drawn into, for its format alone: nothing is ever drawn into this one. */
  readonly #sample = new RenderTarget3D(1, 1, { format: 'rgba16f' });
  #current: LightOnDevice3D | undefined;
  #views = 0;
  /** True while a side of a picture is drawn: it shows no pictures itself, which would add up from one to the next. */
  #taking = false;

  constructor() {
    this.#camera.fov = 90;
    this.#camera.aspect = 1;
    this.#camera.choosesLevels = false;
  }

  active(scene: Scene3D): boolean {
    this.#views++;
    if (this.#lights.size > 0) this.release();
    return scene.indirectLight !== undefined;
  }
  /** Switched off or empty, it draws with the same shaders, so that switching compiles nothing. */
  adds(scene: Scene3D): boolean {
    return usesIndirectLight3D(scene);
  }
  /** Let go of what has not been drawn with for long: a light that was taken out of its scene has no other end. */
  private release(): void {
    for (const [light, own] of this.#lights) {
      if (this.#views - own.usedAt <= KEPT_VIEWS) continue;
      own.dispose();
      this.#lights.delete(light);
    }
  }
  /** A light map holds what probes would add, and an unlit surface takes no light. */
  applies(features: ShaderFeatures3D): boolean {
    return features.shading !== 'unlit' && features.shading !== 'matcap' && !features.lightMap;
  }

  prepare({ device, memory, scene, camera, lights, frameExt }: SceneView3D): void {
    const light = scene.indirectLight!;
    let own = this.#lights.get(light);
    if (own) own.usedAt = this.#views;
    if (!usesIndirectLight3D(scene)) {
      // The block says 0 volumes and 0 pictures by itself, and surfaces are then lit as without any.
      this.#current = own;
      return;
    }
    if (!own) this.#lights.set(light, (own = new LightOnDevice3D(device, memory)));
    this.#current = own;
    own.usedAt = this.#views;
    if (!this.#taking) this.follow(own, light, scene, camera, lights);
    const pictures = this.#taking || !own.pictures ? 0 : own.captures.count;
    writeIndirectFrame3D(
      frameExt,
      FRAME_EXT_OFFSETS_3D.skyIrradiance,
      FRAME_EXT_OFFSETS_3D.probeGrid,
      light,
      pictures,
      (own.pictures?.levels ?? 1) - 1
    );
  }
  /** Bring the light up to date once a frame, however many views it has: a camera that comes round again begins one. */
  private follow(
    own: LightOnDevice3D,
    light: IndirectLight3D,
    scene: Scene3D,
    camera: Camera3D,
    lights: SceneView3D['lights']
  ): void {
    const { cameras } = own;
    if (own.frame > 0 && cameras.length < MAX_CAMERAS && !cameras.includes(camera)) {
      cameras.push(camera);
      return;
    }
    cameras.length = 0;
    cameras.push(camera);
    own.frame++;
    light.update(scene, lights);
    if (own.pictures && own.pictures.size !== light.pictureSize) {
      own.releasePictures();
      own.captures.forget();
    }
    own.captures.update(light);
    own.buffer.upload(light, own.captures.table);
  }

  ownView(scene: Scene3D): { camera: Camera3D; target: RenderTarget3D } | undefined {
    const probes = usesIndirectLight3D(scene) ? scene.indirectLight!.reflectionProbes : [];
    if (probes.length === 0) return undefined;
    this.#camera.layerMask = probes.reduce((mask, probe) => mask | probe.layerMask, 0) >>> 0;
    return { camera: this.#camera, target: this.#sample };
  }
  /** Takes the next sides of reflection pictures, by what the last frame found missing. */
  before(scene: Scene3D, draw: DrawOwnView3D): void {
    const light = scene.indirectLight;
    if (!light || !usesIndirectLight3D(scene)) return;
    const own = this.#lights.get(light);
    if (!own || own.takenAt === own.frame) return;
    own.takenAt = own.frame;
    const { captures } = own;
    for (let side = Math.max(Math.floor(light.facesPerFrame) || 1, 1); side > 0; side--) {
      const turn = captures.next(light);
      if (!turn) return;
      const { probe, slot, face } = turn,
        pictures = own.room(captures.slots, light.pictureSize),
        { size } = pictures,
        [dx, dy, dz, ux, uy, uz] = CUBE_VIEWS_3D[face]!,
        [x, y, z] = probe.position as unknown as [number, number, number],
        camera = this.#camera,
        target = (own.target ??= new RenderTarget3D(size, size, { name: 'world3d.reflection', format: 'rgba16f' }));
      camera.near = probe.near;
      camera.far = probe.far;
      camera.layerMask = probe.layerMask;
      camera.setPosition(x, y, z).lookAt(x + dx, y + dy, z + dz, [ux, uy, uz]);
      camera.updateWorldMatrices();
      let image: GPUTextureView | undefined;
      this.#taking = true;
      try {
        image = draw(scene, camera, target);
      } finally {
        this.#taking = false;
      }
      if (!image) return;
      const encoder = own.device.createCommandEncoder();
      pictures.takeFace(encoder, face, image);
      if (captures.taken()) pictures.finish(encoder, slot);
      own.device.queue.submit([encoder.finish()]);
    }
  }

  storage(): GPUBuffer | undefined {
    return this.#current?.buffer.buffer;
  }
  cubeArray(): GPUTextureView | undefined {
    return this.#current?.pictures?.view;
  }
  forgetDevice(): void {
    this.#lights.clear();
    this.#current = undefined;
  }
  dispose(): void {
    for (const own of this.#lights.values()) own.dispose();
    this.forgetDevice();
  }
}
