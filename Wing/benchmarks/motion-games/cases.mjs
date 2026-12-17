// SPDX-License-Identifier: Apache-2.0
// Offline fixtures. Never run code from the optional game checkout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintFile } from '../../../tools/lib/file-identity.mjs';
import { createBonesRig } from '../../server/motionforge/lib/pose.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stable = v => Math.round(v * 1e6) / 1e6;
// Action notes describe the in-game beat, never the defect or its location.
// A key number selects an existing key. A fractional time selects a short
// excursion on a previously unanimated axis of an attached item.
const keeper = [
  ['keeper', 'idle', '阿照原地呼吸，衣摆与灯穗自然错拍。', 'head', 2, 32],
  ['keeper', 'block', '阿照抬腕架灯格挡，然后回到守势。', 'staff', 0.57, 1],
  ['keeper', 'attack', '阿照蓄力后点灯，在高处停住，再收势。保留灯穗的惯性。', 'lantern', 0.73, -1],
  ['keeper', 'hurt', '短暂后仰受击，灯穗稍晚回摆。', 'head', 2, -32],
  ['keeper', 'cheer', '连续两次举灯庆祝，中途小幅回落。', 'head', 2, -32],
  ['keeper', 'die', '阿照耗尽体力逐渐垂下头和手臂，末帧停住。', 'wrist', 0.37, 1]
];
const shadow = [
  ['spearman', 'attack', '侧身快速出枪后收回，枪随前手，盔缨随后摆动。', 'weapon', 0.64, 1],
  ['spearman', 'walk', '纸偶交替迈步，头部随身体平稳起伏。', 'head', 0.38, 32],
  ['archer', 'attack', '松弦放箭后放低手臂，弓保持握持。', 'weapon', 0.58, -1],
  ['guard', 'block', '盾卫接招，护盾随手臂短促回弹。', 'shield', 0.51, 1],
  ['guard', 'open', '盾卫被打破防御，大幅张开盾臂后恢复。', 'weapon', 0.66, -1],
  ['crane', 'fly', '仙鹤在空中扇动双翅，长颈和头部随飞行起伏。', 'head', 0.34, 32],
  ['hawk', 'fly', '鹰在空中振翅，远近两翼略有先后。', 'head', 0.73, -32],
  ['fanner', 'attack', '扇兵猛扇后停顿，再收扇。扇柄始终握在手中。', 'weapon', 0.72, 1],
  ['alchemist', 'attack', '掷出时前倾，保留手臂和头盔的夸张回摆。', 'weapon', 0.39, -1]
];

function bundle(dir, paths, checks) {
  const fingerprints = [];
  const files = paths.map((p, i) => {
    const { sha256 } = fingerprintFile(dir, p);
    const bytes = readFileSync(join(dir, p));
    assert.equal(sha(bytes), sha256);
    if (checks) assert.equal(sha256, checks[i], p);
    fingerprints.push({ path: p, sha256 });
    return bytes;
  });
  const [json, atlas, ...images] = files;
  const document = JSON.parse(json);
  const atlasText = atlas.toString('utf8');
  const rig = createBonesRig(document, atlasText);
  assert.equal(rig.pages.length, images.length);
  const pages = Object.fromEntries(
    rig.pages.map(({ name }, i) => [name, 'data:image/png;base64,' + images[i].toString('base64')])
  );
  return { document, atlasText, pages, rig, fingerprints };
}

function load(role, games) {
  if (role === 'keeper')
    return bundle(
      root,
      ['actor-keeper.bones.json', 'keeper.atlas', 'actor-joints.png'].map(f => 'Wing/games/five-lanterns/assets/' + f)
    );
  const base = 'LanternShadows/assets/';
  const manifest = JSON.parse(readFileSync(join(games, base, 'manifest.json')));
  const ids = ['', '_atlas', '_page'].map(s => 'e_' + role + s);
  const entries = ids.map(id => manifest.entries.find(e => e.id === id));
  const paths = ['json', 'atlas', 'png'].map((ext, i) => {
    const p = 'files/' + role + '.' + ext;
    assert.equal(entries[i].artifact.path, p);
    if (i < 2) assert.equal(entries[i].dependencies[0], ids[i + 1]);
    return base + p;
  });
  return bundle(
    games,
    paths,
    entries.map(e => e.artifact.sha256)
  );
}

export function pair(asset, recipe) {
  const [role, clip, prompt, bone, keyOrTime, amount] = recipe;
  const { document, atlasText, pages, rig, fingerprints } = asset;
  const duration = rig.animations.find(a => a.name === clip).duration;
  const ys = rig.pose().draws.flatMap(d => Array.from(d.positions).filter((_, i) => i % 2));
  const height = document.skeleton.height ?? Math.max(...ys) - Math.min(...ys);
  assert.ok(height > 0 && duration >= 0.2);
  const original = document.animations[clip];
  const clean = structuredClone(original);
  const channel = Math.abs(amount) > 1 ? 'rotate' : 'translatex';
  const kind = channel === 'rotate' ? 'timing' : 'disconnect';
  const offset = kind === 'timing' ? amount : Math.trunc(height * 0.058) * amount;
  const channels = (clean.bones[bone] ??= {});
  let key = keyOrTime;
  if (!Number.isInteger(key)) {
    assert.ok(!channels[channel] && (channel === 'rotate' || !channels.translate));
    const t = duration * keyOrTime;
    const gap = Math.min(0.065, duration * 0.13);
    channels[channel] = [0, t - gap, t, t + gap, duration].map(time => ({ time: stable(time), value: 0 }));
    key = 2;
  }
  const track = channels[channel];
  assert.ok(track[key - 1] && track[key + 1] && !track[key - 1].curve && !track[key].curve);
  const peak = track[key].time;
  const half = 0.5 * Math.min(peak - (track[key - 1].time ?? 0), track[key + 1].time - peak);
  const truth = { kind, bone, channel, key, peak, start: peak - half, end: peak + half, delta: -offset };
  return [false, true].map(changed => {
    const take = structuredClone(changed ? clean : original);
    if (changed) {
      const target = take.bones[bone][channel][key];
      target.value = stable((target.value ?? 0) + offset);
    }
    const id = sha(JSON.stringify([role, clip, changed])).slice(0, 12);
    const source = {
      slotId: 'actor',
      version: 'v1',
      document: { ...document, animations: { take } },
      atlasText,
      pages
    };
    const request = {
      slotId: 'actor',
      version: 'v1',
      mode: 'ai',
      duration,
      bone: document.bones[0].name,
      name: 'reviewed',
      reference: 'take',
      prompt,
      visual: 'preview',
      inspect: true
    };
    return {
      id,
      role,
      clip,
      fingerprints,
      source,
      request,
      height,
      original,
      clean: changed ? clean : original,
      truth: changed ? [truth] : []
    };
  });
}
// A local export of the game's assembled wardrobe. The loader consumes only
// the data files and checks their identities against the extraction record.
const wardrobe = [
  ['hero-hoodie', 'walk', '自然迈步，保持上半身稳定，脚步和衣摆错拍。', 'head', 11, 31],
  ['qingge-casual', 'greet', '轻点头招手，眨眼后回到待机，保留发梢的延迟。', 'head', 23, -30],
  ['linxia', 'pose', '试衣展示，侧转重心后回正，保留眨眼。', 'head', 12, 30],
  ['bailu', 'idle', '站立呼吸，轻微环顾和眨眼，衣摆缓慢起伏。', 'head', 19, -29],
  ['hero', 'greet', '点头示意，视线和手势有先后。', 'head', 9, 31],
  ['xinglan-casual', 'walk', '匀速自然行走，手臂随步伐交替摆动。', 'head', 17, -32],
  ['zhiwei', 'idle', '安静呼吸和眨眼，重心小幅变化。', 'head', 28, 32],
  ['tangmi', 'pose', '换装后侧身展示服装，再恢复站姿。', 'head', 22, -31]
];
export function loveCases(dir) {
  return wardrobe.flatMap(recipe => {
    const [name] = recipe;
    const record = JSON.parse(readFileSync(join(dir, name, 'source.json')));
    const pages = record.outputs.length - 2;
    assert.ok(pages >= 1 && pages <= 8);
    const paths = [
      'character.bones.json',
      'character.atlas',
      ...Array.from({ length: pages }, (_, i) => 'p' + i + '.png')
    ].map(f => name + '/' + f);
    assert.deepEqual(
      record.outputs.map(f => f.path),
      paths
    );
    const asset = bundle(
      dir,
      paths,
      record.outputs.map(f => f.sha256)
    );
    return pair(asset, recipe).map(c => ({ ...c, group: 'love' }));
  });
}

export function cases(games, love) {
  const assets = new Map();
  return [...keeper, ...(games ? shadow : [])]
    .flatMap(recipe => {
      const [role] = recipe;
      if (!assets.has(role)) assets.set(role, load(role, games));
      return pair(assets.get(role), recipe);
    })
    .concat(love ? loveCases(love) : [])
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
