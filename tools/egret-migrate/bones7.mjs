// SPDX-License-Identifier: Apache-2.0
// Reuse Wing's strict importer. The legacy descriptor remains authoritative for
// clocks, overrides, slot presentation and files that Bones cannot represent.
import path from 'node:path';
import fs from 'node:fs';
import { importDragonBones } from '../../Wing/server/dragonbones-import.mjs';
import manifest from '../../Bones/manifest.json' with { type: 'json' };
import { createBonesRig } from '../../Wing/public/runtime/egret-bones.mjs';
import { bonesWorld, legacyWorld } from './legacy-bones.mjs';

export const playerVersion = manifest.version;
const playerFiles = ['egret-bones.mjs', 'motionforge/pose.mjs', 'motionforge/atlas.mjs'];

// The installed CLI is self-contained. Only copy playback modules into games
// with an eligible skeleton. Do not require Wing, npm access or a package loader.
export function bonesPlayerFiles() {
  const root = import.meta.url.endsWith('/cli.mjs') ? './bones7/' : '../../Wing/public/runtime/';
  return playerFiles.map(name => ({
    key: 'bones7/' + name,
    bytes: fs.readFileSync(new URL(root + name, import.meta.url))
  }));
}

// A binding depends on both legacy descriptors and its (possibly shared) PNG.
// Keep their identity even when different pairs take different playback paths.
export function bonesResourcePaths(bindings, plan) {
  const destinations = new Map(plan.files.map(f => [f.sourcePath, f.destinationPath]));
  return new Set(bindings.flatMap(b => [b.skeletonPath, b.atlasPath, b.texturePath].map(key => destinations.get(key))));
}

export function bonesRuntimePaths() {
  return playerFiles.map(name => 'bones7/' + name);
}

function compatible(reason) {
  return { mode: 'compat', reason };
}

function checkSamples(armature, rig) {
  let samples = 0;
  for (const clip of armature.clips) {
    const animation = rig.animations.find(a => a.name === clip.name);
    if (!animation || Math.abs(animation.duration - clip.duration / armature.frameRate) > 0.0001)
      return 'Clip duration differs: ' + clip.name;
    const wrap = clip.playTimes === 0;
    // Bound verification for long exports. These are admission samples, not
    // a claim of pixel equivalence across arbitrary games or custom renderers.
    const steps = Math.min(clip.duration * 2, 32);
    const frames = new Set(
      Array.from({ length: steps + 1 }, (_, n) =>
        n === steps && wrap ? clip.duration - 0.001 : (clip.duration * n) / steps
      )
    );
    // Uniform samples can miss a one-frame hold. Probe both sides of each jump.
    for (const track of clip.boneTracks) {
      for (const keys of [track.all, track.translate, track.rotate, track.scale]) {
        for (let i = 1; i < (keys?.length ?? 0); i++)
          if (keys[i - 1].mode === 'step' && keys[i].frame < clip.duration) {
            frames.add(keys[i].frame - 0.001);
            frames.add(keys[i].frame);
          }
      }
    }
    for (const frame of frames) {
      if (++samples * (armature.bones.length + armature.slots.length) > 150000)
        return 'Bone comparison budget exceeded';
      const old = legacyWorld(armature, clip, frame, wrap);
      const next = bonesWorld(armature, rig, clip, frame);
      if (old.some((matrix, i) => matrix.some((value, j) => !(Math.abs(value - next[i][j]) <= 0.001))))
        return 'Bone transform differs: ' + clip.name + ' at frame ' + frame;
    }
  }
  return samples;
}

export function planBones7({ skeleton, atlas, descriptor, page, index, occupied, assets }) {
  if (descriptor.armatures.length !== 1) return compatible('Multiple armatures require the compatibility factory');
  const [armature] = descriptor.armatures;
  if (!armature.clips.length) return compatible('No animation to sample');
  // The old clock handles repeat counts. Export a held last cycle for finite
  // clips. Earlier cycles still interpolate across the seam using the bridge.
  const [arm] = skeleton.armature;
  const input = {
    ...skeleton,
    armature: [{ ...arm, animation: arm.animation.map(c => (c.playTimes > 1 ? { ...c, playTimes: 1 } : c)) }]
  };
  const base = path.posix.join(path.posix.dirname(page), 'egret-bones-' + index);
  // Keep the atlas as raw UTF-8. The preview serves explicit binary assets only.
  const documentPath = base + '.json',
    atlasPath = base + '.atlas.bin';
  if ([documentPath, atlasPath].some(key => occupied.has(key.toLowerCase())))
    return compatible('Existing resource occupies the Bones output path');
  let converted, rig;
  try {
    converted = importDragonBones(input, atlas, { page: path.posix.basename(page) });
    rig = createBonesRig(converted.document, converted.atlasText);
  } catch (error) {
    // Conversion is an optional upgrade of an already validated legacy pair.
    // A rejection by the stricter importer or player must not remove that path.
    return compatible(error.message || 'Bones player rejected the converted rig');
  }
  const { document, atlasText } = converted;
  if (
    document.bones.length !== armature.bones.length ||
    document.slots.length !== armature.slots.length ||
    document.bones.some((b, i) => b.name !== armature.bones[i]?.name) ||
    document.slots.some((s, i) => s.name !== armature.slots[i]?.name)
  )
    return compatible('Authored bone or slot order differs');
  const samples = checkSamples(armature, rig);
  if (typeof samples === 'string') return compatible(samples);
  assets?.push(
    { key: documentPath, bytes: Buffer.from(JSON.stringify(document) + '\n') },
    { key: atlasPath, bytes: Buffer.from(atlasText) }
  );
  return {
    mode: 'bones7',
    version: playerVersion,
    document: documentPath,
    atlas: atlasPath,
    page,
    samples,
    clips: armature.clips.map(({ name, playTimes }) => ({ name, playTimes }))
  };
}
