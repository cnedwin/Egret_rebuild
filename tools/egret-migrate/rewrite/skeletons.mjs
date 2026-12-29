// SPDX-License-Identifier: Apache-2.0
/** Brings the armatures of a classic project over: each becomes a skeleton of Egret 7 that Wing's editor opens. */
import fs from 'node:fs';
import path from 'node:path';
import { convertFiles } from './bones/convert.mjs';
import { isPacked, unpack } from './bones/dbbin.mjs';
import { words } from './bones/eval.mjs';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
/** A skeleton as data, from JSON or from the binary form that the DragonBones editor writes as well. */
function readSkeleton(file) {
  const bytes = fs.readFileSync(file);
  return isPacked(bytes) ? unpack(bytes) : readJson(file);
}
/** The colours of a skeleton as Cocos Creator takes them: it multiplies with them, and adds none. */
const withoutLight = value => {
  if (Array.isArray(value)) return value.map(withoutLight);
  if (!value || typeof value !== 'object') return value;
  const kept = Object.entries(value).filter(([key]) => !/^[argb]O$/.test(key));
  return Object.fromEntries(kept.map(([key, one]) => [key, withoutLight(one)]));
};
const stemOf = file => path.posix.basename(file).replace(/(?:_ske)?\.(?:json|dbbin|bin)$/i, '');
/** What two files of one skeleton have in common, whichever form each is in. */
const contentOf = ske =>
  JSON.stringify([ske.name, ske.armature?.map(a => [a.name, a.animation?.map(clip => [clip.name, clip.duration])])]);

const folderOf = file => path.posix.dirname(file);
/** The atlases of the resource list with what each holds. `hero_tex_0.json` is one of `hero`, like `hero_tex.json`. */
const readAtlases = (resources, owner, problems, say) =>
  [...resources.items.values()]
    .filter(one => one.holds === 'bones-atlas' && !one.missing)
    .flatMap(({ file }) => {
      let tex;
      // An old file that nobody uses any more must not keep a whole game from coming over.
      try {
        tex = readJson(path.join(owner, file));
        if (!Array.isArray(tex?.SubTexture)) throw new Error(say('it has no `SubTexture`.', '里面没有 `SubTexture`。'));
      } catch (error) {
        problems.push(
          say(`${file} is no atlas that can be read: ${error.message}`, `${file} 不是读得了的图集：${error.message}`)
        );
        return [];
      }
      return {
        ...{ file, tex, parts: new Set(tex.SubTexture.map(part => part.name)) },
        stem: path.posix.basename(file).replace(/(?:_tex(?:[_-]?\d+)?)?\.json$/i, ''),
        picture: path.posix.join(folderOf(file), tex.imagePath ?? path.posix.basename(file).replace(/\.json$/i, '.png'))
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file, 'en', { numeric: true }));
/** The pictures that a skeleton asks for. */
const picturesOf = ske =>
  new Set(
    (ske.armature ?? [])
      .flatMap(armature => armature.skin ?? [])
      .flatMap(skin => skin.slot ?? [])
      .flatMap(slot => slot.display ?? [])
      .filter(one => one && ['image', 'mesh'].includes(String(one.type ?? 'image').toLowerCase()))
      .map(one => one.path ?? one.name)
  );
/** Takes atlases out of `pool`, the one that holds most of the `asked` pictures first, until all are there or none helps. */
function gatherAtlases(pool, asked) {
  const lacking = new Set(asked),
    found = [],
    count = one => [...lacking].filter(name => one.parts.has(name)).length;
  while (lacking.size) {
    const [best] = pool.filter(count).sort((a, b) => count(b) - count(a));
    if (!best) break;
    found.push(best);
    for (const name of best.parts) lacking.delete(name);
  }
  return { found, lacking };
}
/**
 * Which atlases belong to a skeleton: those that the game gives it, if that is known, or those with its name, or the only
 * one beside it, or else those that hold what it shows. Pictures that its own ones lack are looked for beside them, in
 * atlases that carry no other skeleton's name.
 */
function atlasesOf(one, ske, atlases, stems) {
  const isNear = other => folderOf(other.file) === folderOf(one.file),
    near = atlases.filter(isNear),
    free = atlases.filter(other => !stems.has(`${folderOf(other.file)}/${other.stem}`)),
    given = atlases.filter(other => one.atlases?.includes(other.file)),
    named = given.length ? given : near.filter(other => other.stem === stemOf(one.file)),
    said = named.length ? named : near.filter(other => other.tex.name === ske.name),
    own = said.length ? said : near.length === 1 ? near : [],
    asked = picturesOf(ske);
  if (own.length) {
    const lacking = [...asked].filter(name => !own.some(other => other.parts.has(name)));
    return [...own, ...gatherAtlases(free.filter(isNear), lacking).found];
  }
  // What stands beside the skeleton comes before what lies elsewhere.
  const nearFirst = pool => [...pool].sort((a, b) => isNear(b) - isNear(a)),
    alone = gatherAtlases(nearFirst(free), asked),
    all = gatherAtlases(nearFirst(new Set([...free, ...near])), asked),
    { found, lacking } = all.lacking.size < alone.lacking.size ? all : alone;
  // A few pictures of one name do not make an atlas that of a skeleton.
  return lacking.size * 2 <= asked.size ? found : [];
}

/**
 * Whether the game ran on DragonBones 5.6 or before, which had other rules for IK, clips of one frame and some turns.
 * Its own copy of that runtime says so, or else its version of Egret: 5.7 came with Egret 5.3.
 */
function ranBefore57(owner, engine) {
  const copy = ['dragonBones.js', 'dragonBones.min.js']
      .map(name => path.join(owner, 'libs/modules/dragonBones', name))
      .find(file => fs.existsSync(file)),
    version = copy && /\bVERSION\s*=\s*["'](\d+\.\d+)/.exec(fs.readFileSync(copy, 'utf8'));
  return version ? Number(version[1]) < 5.7 : /^(?:[1-4]|5\.[0-2])\./.test(engine ?? '');
}

/**
 * Converts every armature. Files go beside the other assets; `assets` is what `takeAssets` made, whose slots are added
 * to. `engine` is the version of Egret that the game ran on. A game `ofCocos` has DragonBones 5.6 in its engine, and no
 * list of its resources: whoever asks for its skeletons knows what stays behind. Gives back the actors: the slot of each,
 * its clips with their length in seconds, and what differs from before.
 */
export function takeSkeletons({ owner, resources, assets, projectId, say, problems, engine = null, ofCocos = false }) {
  words.say = say;
  const runtime56 = ofCocos || ranBefore57(owner, engine),
    actors = [],
    ids = new Set(assets.slots.map(one => one.id.toLowerCase())),
    taken = new Set(),
    known = new Set(),
    redrawn = [],
    left = [],
    atlases = readAtlases(resources, owner, problems, say),
    stems = new Set(assets.armatures.map(one => `${folderOf(one.file)}/${stemOf(one.file)}`));
  // JSON goes first: the binary form of the same skeleton says sizes with two digits after the point.
  const isJson = one => /\.json$/i.test(one.file);
  for (const one of [...assets.armatures].sort((a, b) => isJson(b) - isJson(a))) {
    let ske;
    try {
      ske = readSkeleton(path.join(owner, one.file));
      if (ofCocos) ske = withoutLight(ske);
    } catch (error) {
      problems.push(`${one.file}: ${error.message}`);
      continue;
    }
    const print = [folderOf(one.file), stemOf(one.file), contentOf(ske), one.atlases].join();
    if (!isJson(one) && known.has(print)) {
      assets.carried.add(one.file);
      continue;
    }
    known.add(print);
    const found = atlasesOf(one, ske, atlases, stems);
    if (!found.length) {
      problems.push(say(`${one.file}: no atlas was found for this skeleton.`, `${one.file}：没有找到这份骨架的图集。`));
      continue;
    }
    for (const { file } of found) taken.add(file);
    const sheets = found.filter(({ file, picture }) => {
      const there = fs.existsSync(path.join(owner, picture));
      if (!there)
        problems.push(
          say(`${file} asks for ${picture}, which the project does not have.`, `${file} 要用的 ${picture} 不在工程里。`)
        );
      return there;
    });
    if (!sheets.length) continue;
    const elsewhere = assets.armatures
        .filter(other => other !== one && other.file === one.file)
        .flatMap(other => other.shown ?? [])
        .filter(name => !one.shown?.includes(name)),
      home = assets.homeOf(one.file),
      folder = assets.names.folder(home),
      name = path.posix.basename(assets.names(home, stemOf(one.file), '.png')).replace(/\.png$/, ''),
      pictures = sheets.map(({ picture }) => fs.readFileSync(path.join(owner, picture))),
      make = prefix =>
        convertFiles(
          ske,
          sheets.map(({ tex }) => tex),
          pictures,
          { name, project: projectId, prefix, folder, say, runtime56, ofCocos, shown: one.shown, elsewhere }
        );
    let made,
      prefix = 'actor-';
    try {
      made = make(prefix);
      // Skeletons of two files may hold armatures of one name, and so may two files of one name. What stands after the prefix
      // is the same with every one, so a free one is found before all is converted anew.
      const ends = made.actors.map(actor => actor.id.slice(prefix.length)),
        isTaken = () => ends.some(end => ids.has((prefix + end).toLowerCase()));
      if (isTaken()) prefix = `actor-${name}-`;
      for (let i = 2; isTaken(); i++) prefix = `actor-${name}-${i}-`;
      if (prefix !== 'actor-') made = make(prefix);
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
      ids.add(slot.id.toLowerCase());
      assets.slots.push({ ...slot, file: `assets/${folder}${made.actors.find(actor => actor.id === slot.id).file}` });
      assets.origins[slot.id] = {
        from: `${one.file}#${made.actors.find(actor => actor.id === slot.id).armature}`,
        made: 'converted'
      };
    }
    for (const file of [one.file, ...sheets.flatMap(({ file, picture }) => [file, picture])]) assets.carried.add(file);
    left.push(...made.left.map(lost => ({ file: one.file, atlases: one.atlases, ...lost })));
    for (const [at, text] of made.remarks) problems.push(`${sheets[at].picture}: ${text}`);
    redrawn.push(...made.redrawn.map(({ at, ...bytes }) => ({ ...bytes, picture: sheets[at].picture })));
    for (const actor of made.actors) {
      const { animations, bones, _wingBonesMeta } = JSON.parse(made.files.get(actor.file)),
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
        ...{ atlases: one.atlases, bones: bones.map(bone => bone.name) },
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
  // It may have come over with the atlas of another node. Those that show it with this one have nothing of that.
  const isHere = ({ file, name }) => actors.some(one => one.from === file && one.armature === name),
    lost = left.filter(one => one.isShown || !isHere(one)),
    keyOf = one => `${one.file}#${one.name}${isHere(one) ? ` (${one.atlases.join(', ')})` : ''}`;
  for (const [key, all] of Map.groupBy(lost, keyOf)) {
    const [{ why }] = all;
    problems.push(
      all.some(one => one.isShown)
        ? say(`${key} did not come over: ${why}`, `没有带来 ${key}：${why}`)
        : say(`${key} did not come over, and no scene shows it: ${why}`, `没有带来 ${key}，场景里也没有用到它：${why}`)
    );
  }
  const firstOf = names => names.slice(0, 5).join(', ') + (names.length > 5 ? ' …' : '');
  // A game may have hundreds of them, and there is nothing to do about any.
  if (redrawn.length) {
    const names = firstOf(redrawn.map(one => one.picture)),
      [before, after] = ['before', 'after'].map(key =>
        Math.ceil(redrawn.reduce((sum, one) => sum + one[key], 0) / 1024)
      );
    problems.push(
      say(
        `${redrawn.length} pictures of armatures had a palette or carried other data, and are written anew as 8-bit RGBA: they look the same, and take ${after} KB instead of ${before} KB. ${names}`,
        `有 ${redrawn.length} 张龙骨图集是压缩过的调色板图片（或带了别的附加数据），白鹭 7 不直接读，已经重写成 8 位 RGBA：画面不变，一共从 ${before} KB 变成 ${after} KB。${names}`
      )
    );
  }
  const spare = [...(ofCocos ? [] : resources.items.values())]
    .filter(one => one.holds === 'bones-atlas' && !taken.has(one.file))
    .map(one => one.file);
  if (spare.length) {
    const names = firstOf(spare);
    problems.push(
      say(
        `${spare.length} atlases of armatures have no skeleton that could be read, and neither they nor their pictures came along: ${names}. What is read is JSON and .dbbin from the resource list. Put a skeleton that lies elsewhere beside its atlas and name it in the list, export those that are packed in an archive anew, and begin again.`,
        `有 ${spare.length} 份龙骨图集没有找到能读的骨架，图集和图片都没有带来：${names}。能读的是资源清单里的 JSON 和 .dbbin 骨架。骨架放在别处的，请放到图集旁边并写进资源清单；打在压缩包里的，请重新导出。然后重新开始。`
      )
    );
  }
  return actors;
}
