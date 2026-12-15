// SPDX-License-Identifier: Apache-2.0
// The compatibility player only sees the original file. It accepts no replacement
// document, commands or edited timelines. This module is never loaded for Egret Bones.
import type { Draw, Playback, RigSource } from './retro-rig-view';

type Batch = {
  numIndices: number;
  numVertices: number;
  indices: Uint16Array;
  positions: Float32Array;
  uvs: Float32Array;
  colors: Uint32Array;
  darkColors: Uint32Array;
  blendMode: number;
  texture: { index: number };
  next: Batch | null;
};

export async function legacyPreview(source: RigSource): Promise<Playback> {
  const url = '/vendor/spine/spine-core-4.3.13.min.mjs';
  const spine = await import(/* @vite-ignore */ url);
  const atlas = new spine.TextureAtlas(source.atlasText);
  const modes = spine.BlendMode;
  const renderer = new spine.SkeletonRendererCore();
  let skeleton: any;
  const animations: Playback['animations'] = [];
  return {
    pages: atlas.pages.map((page: { name: string; minFilter: number; pma: boolean }) => ({
      name: page.name,
      filter: [page.minFilter === spine.TextureFilter.Nearest ? 'Nearest' : 'Linear'],
      pma: page.pma
    })),
    animations,
    attach(images) {
      for (const [index, image] of images.entries()) {
        const page = new spine.Texture(image);
        Object.assign(page, { index, setWraps() {}, setFilters() {}, dispose() {} });
        atlas.pages[index].setTexture(page);
      }
      const loader = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas));
      skeleton = new spine.Skeleton(loader.readSkeletonData(source.document));
      animations.push(...skeleton.data.animations);
    },
    pose({ animation, time, skin } = {}) {
      skeleton.setSkin(skin ? skeleton.data.findSkin(skin) : null);
      skeleton.setupPose();
      if (animation !== undefined) {
        skeleton.data
          .findAnimation(animation)
          .apply(skeleton, -1, time, false, [], 1, spine.MixFrom.setup, false, false, false);
      }
      skeleton.updateWorldTransform(animation === undefined ? spine.Physics.reset : spine.Physics.none);
      const bones = source.document.bones.map((_, i) => {
        const { pose, appliedPose } = skeleton.bones[i];
        const { x, y, rotation, scaleX, scaleY } = pose;
        const { a, b, c, d, worldX, worldY } = appliedPose;
        return { x, y, rotation, scaleX, scaleY, a, b, c, d, worldX, worldY };
      });
      const draws: Draw[] = [];
      for (let cmd: Batch | null = renderer.render(skeleton, false, undefined, 2); cmd; cmd = cmd.next) {
        const mode = cmd.blendMode;
        draws.push({
          page: cmd.texture.index,
          triangles: cmd.indices.subarray(0, cmd.numIndices),
          positions: cmd.positions.subarray(0, cmd.numVertices * 2),
          uvs: cmd.uvs.subarray(0, cmd.numVertices * 2),
          colors: cmd.colors.subarray(0, cmd.numVertices),
          darkColors: cmd.darkColors.subarray(0, cmd.numVertices),
          blend:
            mode === modes.Additive
              ? 'additive'
              : mode === modes.Screen
                ? 'screen'
                : mode === modes.Multiply
                  ? 'multiply'
                  : 'normal'
        });
      }
      return { bones, draws };
    }
  };
}
