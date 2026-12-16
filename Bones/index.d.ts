// SPDX-License-Identifier: Apache-2.0
/** One masked bone overlay on an Egret Bones actor. Clocks are in seconds. */
export interface BonesLayer {
  readonly animation: string;
  /** Omit to affect all bones. Named roots include descendants unless explicitly disabled. */
  readonly mask?: readonly string[];
  readonly descendants?: boolean;
  readonly weight?: number;
  readonly additive?: boolean;
  readonly loop?: boolean;
  readonly speed?: number;
  readonly time?: number;
}

export type BonesPoint = readonly [number, number];
/** Skeleton coordinates have Y up. Angles are degrees and weights are in [0, 1]. */
export type BonesConstraint = Readonly<{ bone: string; weight?: number }> &
  (
    | Readonly<{ type: 'offset'; x?: number; y?: number; rotate?: number; scaleX?: number; scaleY?: number }>
    | Readonly<{ type: 'limit'; min: number; max: number }>
    | Readonly<{ type: 'spring'; frequency?: number; damping?: number; strength?: number; limit?: number }>
    | (Readonly<{ type: 'ik'; child: string; x: number; y: number; bend?: -1 | 1 }> &
        (
          | Readonly<{ tip: string; length?: never; axis?: never }>
          | Readonly<{ tip?: never; length?: number; axis?: number }>
        ))
    | Readonly<{
        type: 'follow';
        target: string;
        x?: number;
        y?: number;
        rotate?: number;
        position?: boolean;
        orient?: boolean;
        scale?: boolean;
      }>
    | Readonly<{ type: 'path'; points: readonly BonesPoint[]; t: number; orient?: boolean; rotate?: number }>
    | Readonly<{
        type: 'surface';
        points: readonly [BonesPoint, BonesPoint, BonesPoint, BonesPoint];
        u: number;
        v: number;
        orient?: boolean;
        rotate?: number;
      }>
  );

/** Pose sampling has no DOM or Egret dependency. Time values are in seconds. */
export interface BonesPoseOptions {
  animation?: string;
  time?: number;
  skin?: string;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  expression?: string;
  attachments?: Record<string, string | null>;
  layers?: readonly BonesLayer[];
  constraints?: readonly Exclude<BonesConstraint, { type: 'spring' }>[];
  mix?: { animation: string; time?: number; alpha: number };
}
export interface BonesTransform {
  name: string;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  shearX: number;
  shearY: number;
}
/** Immutable identity for one compiled attachment. Each buffers() call returns private copies. */
export interface BonesBinding {
  readonly bytes: number;
  buffers(): { influences: Float32Array; uvs: Float32Array; triangles: Uint16Array };
}
export interface BonesPose {
  bones: (BonesTransform & { a: number; b: number; c: number; d: number; worldX: number; worldY: number })[];
  draws: {
    slot: string;
    attachment: string;
    type: 'region' | 'mesh';
    page: number;
    vertexCount: number;
    /** Available on eligible renderPose draws. Always allow CPU fallback. */
    readonly binding?: BonesBinding;
    /** Skeleton coordinates are y-up. Atlas UVs are v-down. */
    positions: Float32Array;
    uvs: Float32Array;
    triangles: Uint16Array;
    color: [number, number, number, number];
    blend: 'normal' | 'additive' | 'multiply' | 'screen';
  }[];
}
export interface BonesMarker {
  name: string;
  int?: number;
  float?: number;
  string?: string;
}
export interface BonesEvent extends BonesTimedMarker {
  clip: string;
}
export interface BonesRig {
  readonly pages: readonly {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly pma: boolean;
  }[];
  readonly bones: readonly Readonly<BonesTransform & { parent: string | null; length: number }>[];
  readonly slots: readonly {
    readonly name: string;
    readonly bone: string;
    readonly attachment: string | null;
    readonly blend: string;
    readonly color: readonly number[];
  }[];
  readonly animations: readonly { readonly name: string; readonly duration: number }[];
  readonly skins: readonly string[];
  readonly initialSkin: string;
  readonly expressions: readonly string[];
  readonly eventDefinitions: readonly BonesMarker[];
  events(): readonly BonesMarker[];
  events(query: { animation: string; from: number; to: number; loop?: boolean }): BonesTimedMarker[];
  canSetAttachment(slot: string, key?: string | null, skin?: string): boolean;
  pose(options?: BonesPoseOptions): BonesPose;
  /** Request optional single-bone region bindings. Reading positions expands the CPU vertices. */
  renderPose(options?: BonesPoseOptions, upload?: { regionBindings?: boolean }): BonesPose;
}
export interface BonesTimedMarker extends BonesMarker {
  time: number;
}
export interface BonesControls {
  readonly clips: readonly string[];
  readonly clip: string | null;
  readonly complete: boolean;
  play(name: string, options?: { loop?: boolean; mix?: number; restart?: boolean }): void;
  setSkin(name: string): void;
  setAttachment(slot: string, key?: string | null): boolean;
  setExpression(name: string | null, seconds?: number): boolean;
  setLayers(list: readonly BonesLayer[] | null): boolean;
  setConstraints(list: readonly BonesConstraint[] | null): boolean;
  update(seconds: number): BonesEvent[];
  dispose(): void;
}
export interface BonesPlayer extends BonesControls {
  readonly time: number;
  pose(): BonesPose;
}
export function createBonesRig(skeleton: unknown, atlasText: string): BonesRig;
export function createBonesPlayer(rig: BonesRig): BonesPlayer;

/** For players of one compiled rig. Geometry must be immutable and independent of the actor. */
export interface BonesPoseCache<T> {
  sample(actor: BonesPlayer): T;
  stats(): { hits: number; misses: number; bypasses: number; size: number };
  clear(): void;
}
/** Use a pure builder returning frozen shared geometry. Capacity is an integer from 1 to 32. */
export function createBonesPoseCache<T extends { readonly logicalByteLength: number }>(
  rig: BonesRig,
  build: (pose: BonesPose) => T,
  options?: { capacity?: number }
): BonesPoseCache<T>;
