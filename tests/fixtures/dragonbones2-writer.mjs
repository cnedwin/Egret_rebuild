// SPDX-License-Identifier: Apache-2.0
// Writes the JSON form of a DragonBones 5.5 skeleton as a file of version 2.3, for the tests of the reader in
// tools/egret-migrate/rewrite/bones/older.mjs: every place from the origin of the armature, the slots in the skins, and
// one line for a bone and the slot of its name, whose keys have to stand at the same frames. Bones keep their own size.
import { poseAt, readDragonBones } from '../../tools/egret-migrate/rewrite/bones/eval.mjs';

const DEG = 180 / Math.PI,
  round = v => Math.round(v * 1e6) / 1e6;

/** A bone as it stands from the origin. Its sizes are its own, for it takes none over. */
function placeOf([a, b, c, d, x, y], { sx, sy }) {
  const [wide, high] = [Math.sign(sx) || 1, Math.sign(sy) || 1];
  return {
    ...{ x: round(x), y: round(y), scX: round(sx), scY: round(sy) },
    ...{ skX: round(Math.atan2(-c * high, d * high) * DEG), skY: round(Math.atan2(b * wide, a * wide) * DEG) }
  };
}

export function writeOlder(skeleton, { SubTexture }) {
  const read = readDragonBones(skeleton).armatures;
  const armature = skeleton.armature.map((one, at) => {
    const pose = (clip, frame) => {
        const { locals, world } = poseAt(read[at], read[at].clips[clip] ?? null, frame);
        return name => {
          const i = read[at].bones.findIndex(bone => bone.name === name);
          return placeOf(world[i], locals[i]);
        };
      },
      rest = pose(-1, 0);
    return {
      name: one.name,
      bone: one.bone.map(({ name, parent, length }) => ({ name, parent, length, transform: rest(name) })),
      skin: one.skin.map(skin => ({
        name: skin.name ?? '',
        // The depth says which slot lies in front, not the order in the file.
        slot: one.slot
          .map((slot, z) => ({
            ...{ name: slot.name, parent: slot.parent, z, displayIndex: slot.displayIndex, blendMode: slot.blendMode },
            colorTransform: slot.color,
            display: skin.slot
              .find(({ name }) => name === slot.name)
              .display.map(({ pivot = { x: 0.5, y: 0.5 }, transform, ...display }) => {
                const { width = 0, height = 0 } = SubTexture.find(({ name }) => name === display.name) ?? {};
                return { ...display, transform: { ...transform, pX: pivot.x * width, pY: pivot.y * height } };
              })
          }))
          .reverse()
      })),
      animation: one.animation.map(({ playTimes = 1, bone = [], slot = [], ...clip }, i) => ({
        ...clip,
        loop: playTimes,
        timeline: [...new Set([...bone, ...slot].map(line => line.name))].map(name => {
          const [moves, shows] = [bone, slot].map(lines => lines.find(line => line.name === name)?.frame),
            // A line without a word on the slot would give it the first picture and no colour.
            still = one.slot.find(slot => slot.name === name) ?? {};
          let start = 0;
          return {
            name,
            frame: (moves ?? shows).map((key, k) => {
              const transform = pose(i, start)(name),
                { displayIndex = 0, color } = shows?.[k] ?? still,
                { duration, tweenEasing = null, tweenRotate, event, sound, action } = key;
              start += duration;
              return {
                ...{ duration, tweenEasing, tweenRotate, event, sound, action, transform },
                ...(displayIndex < 0 ? { hide: 1 } : { displayIndex }),
                ...(color && { colorTransform: color })
              };
            })
          };
        })
      }))
    };
  });
  const { name, frameRate } = skeleton;
  return { name, version: '2.3', isGlobal: 1, frameRate, armature };
}
