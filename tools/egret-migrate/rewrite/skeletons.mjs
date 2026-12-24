// SPDX-License-Identifier: Apache-2.0
/** Brings the armatures of a classic project over: each becomes a skeleton of Egret 7 that Wing's editor opens. */
import fs from 'node:fs';
import path from 'node:path';
import { convertFiles } from './bones/convert.mjs';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/** Which atlas belongs to a skeleton: the one of the same name, or else the only one beside it. */
function atlasOf(one, resources, owner) {
  const atlases = [...resources.items.values()].filter(other => other.holds === 'bones-atlas' && !other.missing),
    folder = path.posix.dirname(one.file),
    stem = path.posix.basename(one.file).replace(/_ske\.json$|\.json$/i, ''),
    named = atlases.find(
      other =>
        path.posix.dirname(other.file) === folder &&
        path.posix.basename(other.file).replace(/_tex\.json$|\.json$/i, '') === stem
    );
  if (named) return named;
  const near = atlases.filter(other => path.posix.dirname(other.file) === folder),
    said = near.find(
      other => readJson(path.join(owner, other.file)).name === readJson(path.join(owner, one.file)).name
    );
  return said ?? (near.length === 1 ? near[0] : undefined);
}

/**
 * Converts every armature. Files go beside the other assets; `assets` is what `takeAssets` made, whose slots are added
 * to. Gives back the actors: the slot of each, its clips with their length in seconds, and what differs from before.
 */
export function takeSkeletons({ owner, resources, assets, projectId, say, problems }) {
  const actors = [],
    ids = new Set(assets.slots.map(one => one.id)),
    taken = new Set();
  for (const one of assets.armatures) {
    const atlas = atlasOf(one, resources, owner);
    if (!atlas) {
      problems.push(say(`${one.file}: no atlas was found for this skeleton.`, `${one.file}：没有找到这份骨架的图集。`));
      continue;
    }
    taken.add(atlas.file);
    const tex = readJson(path.join(owner, atlas.file)),
      picture = path.posix.join(
        path.posix.dirname(atlas.file),
        tex.imagePath ?? path.posix.basename(atlas.file).replace(/\.json$/i, '.png')
      ),
      stem = path.posix.basename(one.file).replace(/_ske\.json$|\.json$/i, ''),
      home = assets.homeOf(one.file),
      folder = assets.names.folder(home);
    if (!fs.existsSync(path.join(owner, picture))) {
      problems.push(
        say(
          `${atlas.file} asks for ${picture}, which the project does not have.`,
          `${atlas.file} 要用的 ${picture} 不在工程里。`
        )
      );
      continue;
    }
    const name = path.posix.basename(assets.names(home, stem, '.png')).replace(/\.png$/, ''),
      ske = readJson(path.join(owner, one.file)),
      make = prefix =>
        convertFiles(ske, tex, fs.readFileSync(path.join(owner, picture)), {
          name,
          project: projectId,
          prefix,
          folder,
          say
        });
    let made;
    try {
      made = make('actor-');
      // Skeletons of two files may hold armatures of one name.
      if (made.actors.some(actor => ids.has(actor.id))) made = make(`actor-${name}-`);
    } catch (error) {
      problems.push(`${one.file}: ${error.message}`);
      continue;
    }
    for (const [file, content] of made.files) {
      const at = path.join(assets.folder, folder + file);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, content);
    }
    for (const slot of made.slots) {
      ids.add(slot.id);
      assets.slots.push({ ...slot, file: `assets/${folder}${made.actors.find(actor => actor.id === slot.id).file}` });
      assets.origins[slot.id] = {
        from: `${one.file}#${made.actors.find(actor => actor.id === slot.id).armature}`,
        made: 'converted'
      };
    }
    for (const file of [one.file, atlas.file, picture]) assets.carried.add(file);
    for (const text of made.remarks) problems.push(`${picture}: ${text}`);
    for (const actor of made.actors) {
      const { animations, _wingBonesMeta } = JSON.parse(made.files.get(actor.file)),
        { clips, displays, cues = {} } = _wingBonesMeta.dragonBones,
        shows = Object.entries(displays).filter(([, list]) => list.length > 1),
        marks = Object.entries(animations)
          .map(([clip, { events = [] }]) => [
            clip,
            [...new Set(events.map(event => event.name))].filter(name => !cues[name])
          ])
          .filter(([, names]) => names.length),
        sounds = [...new Set(Object.values(cues).flatMap(({ sound }) => sound ?? []))];
      actors.push({
        ...{ id: actor.id, armature: actor.armature, from: one.file, resource: one.name, height: actor.height },
        sums: {
          ...{
            slot: actor.id,
            clips: Object.fromEntries(Object.entries(clips).map(([clip, { plays }]) => [clip, plays]))
          },
          ...(shows.length && { shows: Object.fromEntries(shows) }),
          ...(marks.length && { marks: Object.fromEntries(marks) }),
          ...(sounds.length && { sounds })
        },
        notes: Object.fromEntries(Object.entries(actor.notes).map(([kind, list]) => [kind, [...list]]))
      });
    }
  }
  const spare = [...resources.items.values()]
    .filter(one => one.holds === 'bones-atlas' && !taken.has(one.file))
    .map(one => one.file);
  if (spare.length) {
    const names = spare.slice(0, 5).join(', ') + (spare.length > 5 ? ' …' : '');
    problems.push(
      say(
        `${spare.length} atlases of armatures have no skeleton that could be read, and neither they nor their pictures came along: ${names}. What is read is JSON from the resource list, a skeleton with one atlas. Export those that are binary, packed or use several atlases anew.`,
        `有 ${spare.length} 份龙骨图集没有找到能读的骨架，图集和图片都没有带来：${names}。能读的是资源清单里的 JSON 骨架，一份配一张图集；二进制的、打在压缩包里的、用了几张图集的，请重新导出。`
      )
    );
  }
  return actors;
}
