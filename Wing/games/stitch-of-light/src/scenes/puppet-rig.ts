import { Bitmap } from '@egret/2d';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

import { puppetTextureUrl } from './curtain-art.ts';

export interface CutBone {
  name: string;
  parent: string;
  pivot: [number, number]; // Percentage of the actor's uncut drawing, from its top left.
  offset: [number, number]; // Trim offset in the original drawing at artScale.
  frame: [number, number, number, number];
}

export interface Rig {
  id: string;
  sourceSignature: string; // Size and FNV-1a of the portrait that these plates were cut from.
  style: 'sew' | 'sweep' | 'weight' | 'guard' | 'cast' | 'hound';
  width: number;
  height: number;
  artScale: number;
  breathSeconds: number;
  breathPixels: number;
  hip: [number, number];
  motion: {
    run: {stride: number; thigh: number; knee: number; arm: number};
    jump: {tuck: number; fold: number};
    attack: {lean: number; shoulder: number; elbow: number; wrist: number};
    hurt: {stagger: number; snap: number};
  };
  bones: CutBone[];
  flashOffset: number;
}

type AtlasLease = Awaited<ReturnType<PlayGame['browser']['loadTexture']>>;
const atlasByScope = new WeakMap<PlayGame['scope'], Map<string, Promise<AtlasLease>>>();
const signaturesByScope = new WeakMap<PlayGame['scope'], Map<string, Promise<string>>>();

function sharedAtlas(game: PlayGame, url: string) {
  let files = atlasByScope.get(game.scope);
  if (!files) { files = new Map(); atlasByScope.set(game.scope, files); }
  let atlas = files.get(url);
  if (!atlas) {
    atlas = game.browser.loadTexture(url).then(lease => game.scope.use(lease));
    files.set(url, atlas);
    atlas.catch(() => files.delete(url));
  }
  return atlas;
}

// A picture and its carved plates are a pair. Check bytes, including standalone data URLs,
// so a creator replacing one portrait under the same filename immediately gets their own art.
function portraitSignature(game: PlayGame, url: string, refresh: boolean) {
  let files = signaturesByScope.get(game.scope);
  if (!files) { files = new Map(); signaturesByScope.set(game.scope, files); }
  let result = files.get(url);
  if (!result || refresh) {
    result = fetch(url, {cache: 'no-cache'}).then(async response => {
      if (!response.ok) throw new Error('读取皮影角色原画失败，状态码 ' + response.status);
      const bytes = new Uint8Array(await response.arrayBuffer());
      let hash = 2166136261;
      for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
      return bytes.length + '-' + (hash >>> 0).toString(16).padStart(8, '0');
    });
    files.set(url, result);
    result.catch(() => files.delete(url));
  }
  return result;
}

/** Egret Bitmap.sourceRect borrows one small region of a shared texture. The lower
 * bank contains the identical paper shapes in ivory. A hit changes UVs twice,
 * without rerasterizing a filtered subtree for every moving joint. */
export function rigActor(game: PlayGame, wing: WingContext, slot: Sprite, rig: Rig) {
  const tree = game.sprite(undefined, slot);
  tree.y = rig.height / 2;
  const joints: Record<string, Sprite> = {};
  const origin = (pivot: [number, number]) => ({
    x: (pivot[0] / 100 - .5) * rig.width,
    y: (pivot[1] / 100 - 1) * rig.height
  });
  const hip = origin(rig.hip);
  joints.hip = game.sprite(undefined, tree);
  joints.hip.x = hip.x;
  joints.hip.y = hip.y;
  const byName = new Map(rig.bones.map(bone => [bone.name, bone]));
  const makeJoint = (bone: CutBone): Sprite => {
    if (joints[bone.name]) return joints[bone.name];
    const parent = byName.get(bone.parent);
    const node = game.sprite(undefined, parent ? makeJoint(parent) : joints.hip);
    const pivot = origin(bone.pivot);
    const base = parent ? origin(parent.pivot) : hip;
    node.x = pivot.x - base.x;
    node.y = pivot.y - base.y;
    joints[bone.name] = node;
    return node;
  };
  // Both hips articulate under the coat. The fourth leg pair exists only on the hound.
  for (const name of ['rearThigh','farThigh','frontThigh','nearThigh','torso','head','arm']) {
    const bone = byName.get(name);
    if (bone) makeJoint(bone);
  }
  for (const bone of rig.bones) makeJoint(bone);

  type Region = {x: number; y: number; width: number; height: number};
  const plates: {bitmap: Bitmap; normal: Region; flash: Region}[] = [];
  let hit = false;
  let fitted = false, revision = 0, nextWatch = 0;
  let portraitUrl: string | null | undefined, atlasUrl: string | null | undefined;
  let portraitChild: ReturnType<Sprite['getChildAt']> | undefined;
  let seenChildren = -1;
  const hidden = new Set<ReturnType<Sprite['getChildAt']>>();
  tree.visible = false;

  function display(fit: boolean) {
    if (fitted === fit && seenChildren === slot.numChildren) return;
    fitted = tree.visible = fit;
    if (fit) {
      for (let i = 0; i < slot.numChildren; i++) {
        const child = slot.getChildAt(i);
        if (child !== tree && child.visible) { child.visible = false; hidden.add(child); }
      }
    } else {
      for (const child of hidden) if (!child.isDisposed) child.visible = true;
      hidden.clear();
    }
    seenChildren = slot.numChildren;
  }

  function mount(lease: AtlasLease) {
    if (plates.length) {
      for (const p of plates) p.bitmap.textureLease = lease;
    } else {
      for (const bone of rig.bones) {
        const bitmap = new Bitmap(lease);
        const [x, y, width, height] = bone.frame;
        const normal = {x, y, width, height};
        const flash = {...normal, y: y + rig.flashOffset};
        bitmap.sourceRect = hit ? flash : normal;
        bitmap.scaleX = bitmap.scaleY = 1 / rig.artScale;
        bitmap.x = bone.offset[0] / rig.artScale - bone.pivot[0] * rig.width / 100;
        bitmap.y = bone.offset[1] / rig.artScale - bone.pivot[1] * rig.height / 100;
        joints[bone.name].addChildAt(bitmap, 0);
        plates.push({bitmap, normal, flash});
      }
    }
    display(true);
  }

  function update(time: number) {
    display(fitted);
    if (time < nextWatch) return;
    nextWatch = time + .3;
    const portrait = puppetTextureUrl(wing, rig.id), atlas = wing.asset('rig-parts');
    let nativeChild;
    for (let i = 0; i < slot.numChildren; i++) {
      const child = slot.getChildAt(i);
      if (child !== tree) { nativeChild = child; break; }
    }
    const replaced = !!portraitChild && !!nativeChild && portraitChild !== nativeChild;
    portraitChild = nativeChild;
    if (portrait === portraitUrl && atlas === atlasUrl && !replaced) return;
    portraitUrl = portrait;
    atlasUrl = atlas;
    const request = ++revision;
    display(false);
    if (!portrait || !atlas) return;
    portraitSignature(game, portrait, replaced).then(async signature => {
      if (request !== revision || signature !== rig.sourceSignature) return;
      const lease = await sharedAtlas(game, atlas);
      if (request === revision && !slot.isDisposed && !tree.isDisposed && slot.parent) mount(lease);
    }).catch(() => { /* The native slot keeps displaying the creator's current portrait. */ });
  }
  update(0);
  function flash(on: boolean) {
    if (on === hit) return;
    hit = on;
    for (const p of plates) p.bitmap.sourceRect = on ? p.flash : p.normal;
  }
  return {joints, hip, flash, update, get active() {return fitted;}};
}
