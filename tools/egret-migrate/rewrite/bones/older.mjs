// SPDX-License-Identifier: Apache-2.0
/**
 * Skeletons of DragonBones 2 and 3 in the words of version 5.5, so that eval.mjs reads them as any other. What was called
 * otherwise gets its new name, and places that were written down from the origin of the armature (`isGlobal`, which holds
 * where nothing is said) become places in the space of the parent bone.
 *
 * Such a file has no list of slots beside its skins: they stand in the skin with their bone and their depth. One line of
 * a clip moves a bone and turns the pictures of the slot of the same name, and pictures hang by a point in pixels.
 */
import { apply, invert, num, poseAt, readDragonBones, readTransform, toMatrix, wrapAngle, yes } from './eval.mjs';

const DEG = 180 / Math.PI;
const isOlder = ske => parseInt(String(ske?.version ?? ske?.compatibleVersion ?? '5.5'), 10) < 4;

/** Any skeleton as one of version 5.5. From version 4 on it stands as it is: those files are local whatever they say. */
export function renewed(ske) {
  if (!isOlder(ske) || !Array.isArray(ske.armature)) return ske;
  const fromOrigin = yes(ske.isGlobal, true);
  return { ...ske, version: '5.5', armature: ske.armature.map(one => renewArmature(one, fromOrigin)) };
}

/** A transform with angles in radians as it stands in a file. Its slant stays within half a turn. */
const written = t => {
  const turn = wrapAngle(t.rotation) * DEG;
  return { x: t.x, y: t.y, skX: turn + wrapAngle(t.skew) * DEG, skY: turn, scX: t.sx, scY: t.sy };
};
/** The place that `t`, counted from the origin, has in the space of a bone: what worldPose in eval.mjs turns back. */
function within(parent, t) {
  const [x, y] = apply(invert(parent), t.x, t.y),
    above = Math.atan2(parent[1], parent[0]),
    mirrored = parent[0] * parent[3] - parent[1] * parent[2] < 0;
  return {
    ...{ x, y, sx: t.sx, sy: t.sy },
    rotation: mirrored ? above - t.rotation : t.rotation - above,
    skew: mirrored ? t.skew - Math.PI : t.skew
  };
}
/** What a key adds to the bone at rest. */
const beyond = (t, rest) => ({
  x: t.x - rest.x,
  y: t.y - rest.y,
  rotation: t.rotation - rest.rotation,
  skew: t.skew - rest.skew,
  sx: t.sx / (rest.sx || 1),
  sy: t.sy / (rest.sy || 1)
});

function renewArmature(old, fromOrigin) {
  const slots = [],
    clips = old.animation ?? [],
    bones = old.bone ?? [];
  for (const one of [...(old.slot ?? []), ...(old.skin ?? []).flatMap(skin => skin.slot ?? [])])
    if (one.parent && !slots.some(slot => slot.name === one.name)) slots.push(one);
  const depth = new Map(slots.map((slot, i) => [slot, num(slot.z, i)]));
  slots.sort((a, b) => depth.get(a) - depth.get(b));

  const made = {
    ...{ name: old.name, type: 'Armature', frameRate: old.frameRate },
    bone: bones.map(({ name, parent, length, transform, ...more }) => ({
      ...{ name, parent: parent || undefined, length, transform },
      // These bones never took over the size of their parents.
      ...{ inheritScale: false, inheritRotation: more.inheritRotation, inheritTranslation: more.inheritTranslation }
    })),
    slot: slots.map(slot => ({
      ...{ name: slot.name, parent: slot.parent, displayIndex: slot.displayIndex, blendMode: slot.blendMode },
      color: slot.color ?? slot.colorTransform
    })),
    skin: (old.skin ?? []).map(skin => ({
      name: skin.name,
      slot: (skin.slot ?? []).map(({ name, display }) => ({ name, display: (display ?? []).map(renewDisplay) }))
    })),
    animation: clips.map(clip => ({
      ...{
        name: clip.name,
        duration: clip.duration,
        scale: clip.scale,
        fadeInTime: clip.fadeInTime,
        frame: clip.frame
      },
      ...{ playTimes: num(clip.loop, num(clip.playTimes, 1)), bone: [], slot: [] }
    }))
  };
  clips.forEach((clip, i) => {
    for (const line of clip.timeline ?? []) {
      const own = slots.filter(slot => slot.name === line.name),
        { name, scale, offset } = line;
      for (const slot of own.length ? own : slots.filter(one => one.parent === name))
        made.animation[i].slot.push({
          ...{ name: slot.name, scale, offset },
          frame: (line.frame ?? []).map(key => ({
            ...{ duration: key.duration, displayIndex: yes(key.hide, false) ? -1 : num(key.displayIndex, 0) },
            ...{ ...easingOf(key, line, clip), color: key.color ?? key.colorTransform }
          }))
        });
    }
  });

  // Bones by their depth: where a parent stands at a time is known once its own line is there.
  const level = name => {
    const bone = bones.find(one => one.name === name);
    return bone?.parent ? level(bone.parent) + 1 : 0;
  };
  const levels = [];
  for (const bone of bones) (levels[level(bone.name)] ??= []).push(bone.name);
  for (const names of levels.filter(Boolean)) {
    const [armature] = readDragonBones({ version: '5.5', armature: [made] }).armatures,
      at = name => made.bone.find(bone => bone.name === name),
      parentOf = name => armature.bones.findIndex(bone => bone.name === at(name).parent),
      placed = (t, name, clip, frame) => {
        const parent = parentOf(name);
        return fromOrigin && parent >= 0 ? within(poseAt(armature, clip, frame).world[parent], t) : t;
      };
    const rests = new Map(names.map(name => [name, placed(readTransform(at(name).transform), name, null, 0)]));
    clips.forEach((clip, i) => {
      for (const line of clip.timeline ?? []) {
        if (!rests.has(line.name)) continue;
        let start = 0;
        const frame = (line.frame ?? []).map(key => {
          const t = readTransform(key.transform),
            [dx, dy] = ['pX', 'pY'].map(p => num(line[p], 0) + num(key.transform?.[p], 0)),
            [x, y] = apply(toMatrix(t), dx, dy),
            now = placed({ ...t, x, y }, line.name, armature.clips[i], start);
          start += num(key.duration, 1);
          return {
            ...{ duration: key.duration, tweenRotate: key.tweenRotate, ...easingOf(key, line, clip) },
            transform: written(fromOrigin ? beyond(now, rests.get(line.name)) : now),
            ...{ event: key.event, sound: key.sound, action: key.action }
          };
        });
        made.animation[i].bone.push({ name: line.name, scale: line.scale, offset: line.offset, frame });
      }
    });
    for (const [name, rest] of rests) at(name).transform = written(rest);
  }
  return { ...made, ik: old.ik };
}

const renewDisplay = one =>
  one && {
    ...one,
    // A point in pixels, from the upper left corner where nothing is said.
    ...(one.pivot ? {} : { pin: { x: num(one.transform?.pX, 0), y: num(one.transform?.pY, 0) } })
  };

/** Which easing leads to the next key: its own, or that of the clip where it has none. Keys of one frame do not move. */
function easingOf(key, line, clip) {
  const short = num(clip.scale, 1) === 1 && num(line.scale, 1) === 1 && num(key.duration, 1) < 2,
    said =
      'tweenEasing' in key ? num(key.tweenEasing, null) : yes(clip.autoTween, true) ? num(clip.tweenEasing, 0) : null;
  if (short || said === null) return key.curve && !short ? { curve: key.curve } : {};
  // Flash wrote 10 where it left the choice to the runtime, which took an even pace.
  return { tweenEasing: said === 10 ? 0 : said, ...(key.curve && { curve: key.curve }) };
}
