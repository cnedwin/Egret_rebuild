// SPDX-License-Identifier: Apache-2.0
// MotionForge produces the artwork. Validate the native document through the same entry as the game.
import { creature } from './rig-subject.mjs';
import { compileExpressions, createBonesRig } from './motionforge/lib/pose.mjs';
import { forgeCharacter, publishCharacter } from './motionforge-character.mjs';
export { motionforgePreviewPage, WING_ACTIONS, wingClip } from './motionforge-character.mjs';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function checkPlayback(rig, clip, expected, steps) {
  const { name, duration } = clip;
  check(duration > 0 && duration <= 3600, '动作时长无效。');
  const events = rig.events({ animation: name, from: -1, to: duration });
  check(
    events.length === expected.length &&
      events.every((event, i) => event.name === expected[i].name && event.time === Math.fround(expected[i].time ?? 0)),
    '动作事件与播放结果不一致。'
  );
  for (let frame = 0; frame <= steps; frame++) {
    const { bones, draws } = rig.pose({ animation: name, time: (duration * frame) / steps });
    check(
      draws.length &&
        draws.every(draw => draw.positions.every(Number.isFinite)) &&
        bones.every(bone => [bone.a, bone.b, bone.c, bone.d, bone.worldX, bone.worldY].every(Number.isFinite)),
      '目标角色没有可见图层，或动作产生了无效的姿态。'
    );
  }
  return { passed: true, frames: steps + 1, events: events.length };
}

/** Same inputs as Wing's existing character generator. The result is ready for the asset library. */
export async function generateAgentBonesCharacter(options) {
  if (options.artworkDir !== undefined) {
    const { generateLocalArtwork } = await import('./bones-artwork.mjs');
    return generateLocalArtwork(options);
  }
  // This entry can only paint a human. Let an explicit creature request reach
  // the character designer rather than publishing an unrelated placeholder.
  if (creature(options.prompt))
    throw new Error(
      '当前快捷骨架仅支持人形。请在「骨骼动画 → 生成角色」选择对应物种或使用 AI 设计，也可以传入分层原画。'
    );
  return publishCharacter(options.projectDir, await prepareNativeCharacter(options));
}

export function prepareNativeCharacter(options, artwork) {
  return forgeCharacter(options, {
    artwork,
    native: true,
    check(document, atlasText) {
      const rig = createBonesRig(document, atlasText);
      check(
        rig.pages.every(page => Object.hasOwn(document._wingBonesMeta.pageUrls, page.name)),
        '角色图集缺少贴图页。'
      );
      for (const clip of rig.animations) checkPlayback(rig, clip, document.animations[clip.name].events ?? [], 2);
      return 'Egret Bones 1';
    }
  });
}

const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const validName = value =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 80 &&
  value.trim() === value &&
  !/[\u0000-\u001f\u007f]/.test(value) &&
  !Object.hasOwn(Object.prototype, value) &&
  value !== 'prototype';

function resolveBones(sourceBones, targetBones, boneMap, animated) {
  check(isRecord(boneMap), '请检查骨骼映射。');
  const source = new Map(sourceBones.map(b => [b.name, b]));
  const target = new Map(targetBones.map(b => [b.name, b]));
  const mapped = new Map(),
    taken = new Set();
  const to = key => (Object.hasOwn(boneMap, key) ? boneMap[key] : key);
  // Local coordinates are meaningful only when the same chain leads up to the root.
  for (const key of [...Object.keys(boneMap), ...animated]) {
    let current = key;
    while (current !== null && !mapped.has(current)) {
      const name = to(current);
      const from = source.get(current),
        dest = target.get(name);
      check(validName(current) && validName(name) && from && dest, '缺少对应骨骼：' + current);
      check(!taken.has(name), '不能把多个骨骼映射到同一骨骼：' + name);
      check((from.parent === null ? null : to(from.parent)) === (dest.parent ?? null), '骨骼层级不兼容：' + current);
      mapped.set(current, name);
      taken.add(name);
      current = from.parent;
    }
  }
  return mapped;
}

function scaleTranslation(tracks, ratio) {
  // In a Bézier handle the even entries are absolute times. Only values use the new character's units.
  for (const channel of ['translate', 'translatex', 'translatey']) {
    for (const key of tracks[channel] ?? []) {
      for (const field of channel === 'translate' ? ['x', 'y'] : ['value'])
        if (Object.hasOwn(key, field)) key[field] *= ratio;
      if (Array.isArray(key.curve)) for (let i = 1; i < key.curve.length; i += 2) key.curve[i] *= ratio;
    }
  }
  return tracks;
}

function copyEvents(source, document, events) {
  for (const { name } of events) {
    check(validName(name) && Object.hasOwn(source.events ?? {}, name), '缺少动作事件定义。');
    const original = source.events[name];
    document.events ??= {};
    if (Object.hasOwn(document.events, name)) {
      const existing = document.events[name];
      check(
        (original.int ?? 0) === (existing.int ?? 0) &&
          (original.float ?? 0) === (existing.float ?? 0) &&
          (original.string ?? '') === (existing.string ?? ''),
        '同名事件定义冲突：' + name
      );
    } else document.events[name] = structuredClone(original);
  }
}

/**
 * Copy one local-pose clip, never artwork or skin-dependent tracks. A mapping goes from source to target;
 * unlisted names must match. The target atlas is mandatory. The source and target stay untouched.
 */
export function retargetBonesAnimation({
  source,
  target,
  animation,
  name = animation,
  boneMap = {},
  atlasText,
  overwrite = false
}) {
  check(source?.format === 'egret.bones/1' && target?.format === 'egret.bones/1', '请选择两个白鹭龙骨角色。');
  check(
    validName(animation) && validName(name) && Object.hasOwn(source.animations ?? {}, animation),
    '请检查动作名称。'
  );
  check(
    isRecord(target.animations) && (overwrite === true || !Object.hasOwn(target.animations, name)),
    '目标动作已存在。'
  );
  check(typeof atlasText === 'string' && atlasText.trim(), '缺少目标角色图集。');
  const clip = source.animations[animation];
  check(isRecord(clip) && isRecord(clip.bones) && Object.keys(clip.bones).length, '动作没有可重定向的骨骼轨道。');
  for (const key of Object.keys(clip)) {
    if (key === 'bones' || key === 'events') continue;
    check(
      ['slots', 'attachments', 'drawOrder'].includes(key) && clip[key] && Object.keys(clip[key]).length === 0,
      '动作含插槽、网格或绘制顺序等角色专属轨道，无法安全重定向。'
    );
  }
  // Check expressions against their original slots, then validate the selected
  // bone curves without pulling the source wardrobe into the target atlas.
  if (source.expressions !== undefined) compileExpressions(source);
  const sourceRig = createBonesRig(
    { ...source, slots: [], skins: [], expressions: {}, animations: { [animation]: clip } },
    atlasText
  );
  const from = sourceRig.skeleton.height,
    to = target.skeleton?.height;
  check(from > 0 && Number.isFinite(to) && to > 0 && Number.isFinite(to / from), '请检查两个角色的骨架高度。');
  const mapped = resolveBones(sourceRig.bones, target.bones, boneMap, Object.keys(clip.bones));
  const document = structuredClone(target);
  const copy = structuredClone(clip);
  copy.bones = Object.fromEntries(
    Object.entries(copy.bones).map(([bone, tracks]) => [mapped.get(bone), scaleTranslation(tracks, to / from)])
  );
  copyEvents(source, document, copy.events ?? []);
  document.animations[name] = copy;
  if (document._wingBonesMeta) document._wingBonesMeta.clips = Object.keys(document.animations);
  const rig = createBonesRig(document, atlasText);
  const action = rig.animations.find(c => c.name === name);
  const qa = checkPlayback(rig, action, copy.events ?? [], Math.min(240, Math.ceil(action.duration * 60)));
  return { document, animation: name, mappedBones: Object.fromEntries(mapped), qa };
}
