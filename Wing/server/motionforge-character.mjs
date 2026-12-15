// SPDX-License-Identifier: Apache-2.0
// Both project formats share MotionForge's character art, part hierarchy, weighting, authored poses and atlas.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VERSION } from './motionforge/lib/version.mjs';
import { compileMotion, readPreset } from './motionforge/lib/motion.mjs';
import { encodePng } from './motionforge/lib/png.mjs';
import { previewHtml } from './motionforge/lib/preview.mjs';
import { drawCharacter } from './motionforge/lib/procedural.mjs';
import { inspectGeometry } from './motionforge/lib/qa.mjs';
import { thumbnail } from './motionforge/lib/raster.mjs';
import { buildRig } from './motionforge/lib/rig.mjs';
/** What Wing's runtime plays by default: it picks these names, and their synonyms, from what the hero is doing. */
export const WING_ACTIONS = ['idle', 'move', 'attack', 'hit'];
const SCALE = 0.6;

// Key poses on the character's roles, per kind of action. A clip takes the name the game asked for.
const KINDS = {
  idle: { preset: 'idle', loop: true, keys: [{ at: 0.5, pose: { cape: { rotate: 2 } } }] },
  move: {
    duration: 0.6,
    loop: true,
    keys: [
      {
        at: 0.25,
        pose: {
          front_leg: { rotate: 26 },
          back_leg: { rotate: -26 },
          arm: { rotate: -22 },
          back_arm: { rotate: 22 },
          body: { y: 0.035 },
          cape: { rotate: -10 }
        }
      },
      { at: 0.5, pose: { body: { y: -0.01 } } },
      {
        at: 0.75,
        pose: {
          front_leg: { rotate: -26 },
          back_leg: { rotate: 26 },
          arm: { rotate: 22 },
          back_arm: { rotate: -22 },
          body: { y: 0.035 },
          cape: { rotate: -10 }
        }
      }
    ]
  },
  attack: {
    duration: 0.6,
    keys: [
      // Facing right, a positive rotation swings an arm forward: the weapon rises behind the shoulder and comes down
      // in front. The held item is aimed by its own bone, which bends no mesh.
      {
        at: 0.35,
        pose: { body: { rotate: 4, x: -0.02 }, arm: { rotate: 130 }, item: { rotate: 20 }, head: { rotate: 4 } },
        ease: 'out'
      },
      {
        at: 0.5,
        pose: {
          body: { rotate: -6, x: 0.03 },
          arm: { rotate: 30 },
          wrist: { rotate: -10 },
          item: { rotate: -110 },
          cape: { rotate: 6 }
        },
        ease: 'sharp',
        events: ['hit']
      },
      { at: 0.78, pose: { arm: { rotate: 15 }, item: { rotate: -60 } } }
    ]
  },
  hit: {
    duration: 0.4,
    keys: [
      // Struck from the front: the body is knocked back, leaning away.
      { at: 0.18, pose: { body: { rotate: 9, x: -0.035 }, head: { rotate: 12 }, cape: { rotate: 8 } }, ease: 'sharp' }
    ]
  },
  jump: {
    duration: 0.7,
    keys: [
      { at: 0.15, pose: { body: { y: -0.03 }, front_leg: { rotate: 10 }, back_leg: { rotate: -10 } }, ease: 'out' },
      {
        at: 0.45,
        pose: {
          body: { y: 0.12 },
          front_leg: { rotate: -20 },
          back_leg: { rotate: 20 },
          arm: { rotate: -60 },
          back_arm: { rotate: 60 }
        },
        ease: 'sharp'
      },
      { at: 0.85, pose: { body: { y: -0.02 } } }
    ]
  },
  die: {
    duration: 1,
    settle: false,
    keys: [
      { at: 0.25, pose: { body: { rotate: -8 }, head: { rotate: 12 } }, ease: 'out' },
      {
        at: 0.85,
        pose: {
          root: { rotate: 86 },
          body: { rotate: 4 },
          head: { rotate: -10 },
          arm: { rotate: 40 },
          back_arm: { rotate: 25 }
        },
        ease: 'in'
      },
      { at: 1, pose: { root: { rotate: 82 }, head: { rotate: -6 } }, ease: 'out' }
    ]
  },
  // The rear sleeve shares shoulder weights. Past a right angle its inner seam starts to fold.
  cheer: {
    duration: 1,
    keys: [
      { at: 0.3, pose: { body: { y: 0.05 }, arm: { rotate: 120 }, back_arm: { rotate: -90 } }, ease: 'out' },
      { at: 0.6, pose: { body: { y: 0 }, arm: { rotate: 110 }, back_arm: { rotate: -80 } } }
    ]
  },
  gesture: {
    duration: 0.9,
    keys: [
      { at: 0.3, pose: { arm: { rotate: 70 }, head: { rotate: 4 } }, ease: 'out' },
      { at: 0.5, pose: { wrist: { rotate: 25 } } },
      { at: 0.7, pose: { wrist: { rotate: -20 } } }
    ]
  }
};
const SYNONYMS = [
  [/^(idle|stand|wait|rest)/i, 'idle'],
  [/^(move|run|walk|dash|sprint)/i, 'move'],
  [/^(attack|slash|strike|skill|action|shoot|cast|hit_out)/i, 'attack'],
  [/^(hit|hurt|damage|stagger)/i, 'hit'],
  [/^(jump|leap|hop)/i, 'jump'],
  [/^(die|death|dead|defeat|faint)/i, 'die'],
  [/^(cheer|victory|win|celebrate)/i, 'cheer']
];
/** The clip for a name the game uses: its own kind when the name says one, a gesture otherwise. */
export function wingClip(name) {
  const clean = String(name ?? '').trim();
  const kind = SYNONYMS.find(([pattern]) => pattern.test(clean))?.[1] ?? 'gesture';
  return { name, ...structuredClone(KINDS[kind]) };
}

/** Colours and the held item from the prompt's words; an AI palette replaces them when one is configured. */
async function styleFor(prompt, byok, directMotion) {
  let style = {
    coat: '#2F8F83',
    trim: '#F4C95D',
    cape: '#7A3B69',
    hair: '#3B2A4D',
    item: '#E8E2D0',
    held: /法杖|巫|魔|星|staff|mage/i.test(prompt)
      ? 'staff'
      : /盾|坦|卫|shield/i.test(prompt)
        ? 'shield'
        : /灯|lantern/i.test(prompt)
          ? 'lantern'
          : 'blade'
  };
  if (/火|焰|红|赤|烈|fire|flame/i.test(prompt))
    style = { ...style, coat: '#C2410C', trim: '#FDE047', cape: '#7F1D1D', item: '#FDBA74' };
  else if (/暗|影|紫|冥|shadow|void/i.test(prompt))
    style = { ...style, coat: '#5B21B6', trim: '#65DCD1', cape: '#2E1065', item: '#C4B5FD' };
  else if (/金|圣|光|皇|paladin|gold/i.test(prompt))
    style = { ...style, coat: '#E5B300', trim: '#FFFFFF', cape: '#0F766E', item: '#65DCD1' };

  if (/空手|徒手|unarmed|empty.handed/i.test(prompt)) style.held = 'none';
  let directions;
  try {
    if (byok?.pickAvailableLlm?.()) {
      const reply = await byok.generateMultimodalText({
        systemPrompt:
          'Output ONLY JSON: {"coat":"#RRGGBB","trim":"#RRGGBB","cape":"#RRGGBB","hair":"#RRGGBB","skin":"#RRGGBB","item":"#RRGGBB","held":"blade|staff|shield|lantern|none"' +
          (directMotion
            ? ',"motion":{"clipName":{"kind":"gesture|jump|move|cheer","tempo":1,"intensity":1}}}. Choose roles for custom clips and adjust timing and amplitude for the character. Use only the supplied clip names. Tempo 0.75 to 1.5 and intensity 0.7 to 1.'
            : '}'),
        userPrompt:
          'Design a palette for a 2D game character: ' +
          prompt +
          (directMotion ? '\nRequested clips: ' + directMotion.join(', ') : '')
      });
      const match = /\{[\s\S]*\}/.exec(reply?.text?.slice(0, 16384) ?? '');
      if (match) {
        const parsed = JSON.parse(match[0]);
        for (const key of ['coat', 'trim', 'cape', 'hair', 'skin', 'item'])
          if (typeof parsed[key] === 'string' && /^#[0-9a-f]{6}$/i.test(parsed[key])) style[key] = parsed[key];
        if (['blade', 'staff', 'shield', 'lantern', 'none'].includes(parsed.held)) style.held = parsed.held;
        if (directMotion) directions = parsed.motion;
      }
    }
  } catch {
    // Local direction and a complete palette are always available offline.
  }
  return { style, directions };
}

// Keep game-defined events, loops and terminal poses. A model can only tune approved controls on authored poses.
function directedClip(name, roles, directions) {
  const hint = directions && Object.hasOwn(directions, name) ? directions[name] : null;
  const kind = SYNONYMS.find(([pattern]) => pattern.test(name))?.[1];
  const selected = !kind && ['gesture', 'jump', 'move', 'cheer'].includes(hint?.kind) ? hint.kind : name;
  const clip = { ...wingClip(selected), name };
  // A role with no corresponding layer (e.g. a held item on an empty hand) cannot be posed.
  for (const key of clip.keys)
    for (const role of Object.keys(key.pose)) if (role !== 'root' && !Object.hasOwn(roles, role)) delete key.pose[role];
  if (Number.isFinite(hint?.tempo) && hint.tempo >= 0.75 && hint.tempo <= 1.5)
    clip.duration = (clip.duration ?? readPreset(clip.preset).duration) / hint.tempo;
  if (Number.isFinite(hint?.intensity) && hint.intensity >= 0.7 && hint.intensity <= 1 && clip.settle !== false)
    clip.intensity = hint.intensity;
  return clip;
}

/** Finish geometry and target playback checks before publishing any part of a bundle. */
export async function forgeCharacter(
  { projectId, slotId, prompt = '', byok = null, actions },
  { native, check, artwork }
) {
  const requested = [
    ...new Set(['idle', ...(Array.isArray(actions) && actions.length ? actions : WING_ACTIONS)])
  ].filter(
    name =>
      typeof name === 'string' &&
      /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(name) &&
      !Object.hasOwn(Object.prototype, name) &&
      name !== 'prototype'
  );
  if (requested.length > 256) throw new Error('MotionForge accepts at most 256 clips.');
  const { style, directions } = artwork
    ? {}
    : await styleFor(String(prompt || slotId || ''), byok, native ? requested : null);
  const character = artwork ?? drawCharacter(style);
  const scale = artwork?.scale ?? SCALE;
  const parts = character.manifest.parts;
  const bones = [
    'root',
    ...parts.map(part => part.name),
    ...parts.filter(part => part.mesh_joint).map(part => part.mesh_joint.name)
  ];
  const slots = Object.fromEntries(parts.map(part => [part.name, [part.name, ...Object.keys(part.variants ?? {})]]));
  const brief = artwork?.brief ?? {
    roles: character.roles,
    events: { hit: {} },
    clips: requested.map(name => directedClip(name, character.roles, directions))
  };
  const motion = compileMotion(brief, {
    bones,
    slots,
    height: (artwork?.height ?? character.source.height) * scale,
    facing: artwork?.facing ?? 1
  });
  const names = Object.keys(motion.animations);
  const stamp = randomUUID().slice(0, 18);
  const stem =
    (
      'c-' +
      String(slotId)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
    ).slice(0, 45) +
    '-' +
    stamp;
  const rig = buildRig(character.manifest, file => character.images.get(file), motion, {
    scale,
    stem,
    native
  });
  const atlasText = rig.files.get('runtime/' + stem + '.atlas');

  const document = rig.skeleton;
  const base = '/games-live/' + projectId + '/assets/';
  const files = new Map();
  const pageUrls = {};
  for (const [file, bytes] of rig.files) {
    if (file.startsWith('runtime/') && file.endsWith('.png')) {
      const name = file.slice('runtime/'.length);
      files.set(name, bytes);
      pageUrls[name] = base + name;
    }
  }
  const meta = {
    generator: 'motionforge',
    version: VERSION,
    atlasUrl: base + stem + '.atlas',
    pageUrls,
    textureUrl: Object.values(pageUrls)[0],
    previewUrl: base + stem + '-preview.png',
    ...(native && artwork?.report?.input === 'silhouette' ? { profile: 'front-standing' } : {}),
    clips: names
  };
  if (native) document._wingBonesMeta = meta;
  const settle = brief.clips.filter(clip => clip.settle !== false).map(clip => clip.name);
  const qa = inspectGeometry(document, atlasText, {
    idle: artwork?.idle ?? 'idle',
    endAtRest: settle,
    startAtRest: brief.clips.filter(clip => clip.startsAtRest !== false).map(clip => clip.name),
    widthChecks: artwork?.widthChecks
  });
  if (artwork) qa.artwork = artwork.report;
  if (!qa.passed) {
    if (native) {
      const problem = qa.clips.find(clip =>
        Object.values(clip.samples).some(
          sample => sample.invertedTriangleSamples || sample.collapsedTriangleSamples || sample.nonFiniteVertexSamples
        )
      );
      const sample =
        problem && Object.values(problem.samples).find(value => value.firstInversion || value.firstCollapse);
      const fault = sample?.firstInversion ?? sample?.firstCollapse;
      if (fault)
        throw new Error(
          '动作「' +
            problem.name +
            '」在 ' +
            fault.timeSeconds.toFixed(2) +
            ' 秒造成「' +
            fault.slot +
            '」图层网格翻转或塌缩，请调整关节位置、权重或动作幅度。'
        );
    }
    throw new Error('MotionForge geometry checks failed for ' + slotId);
  }
  const runtime = await check(document, atlasText);
  if (!native) document._wingSpineMeta = meta;
  const file = stem + (native ? '.bones.json' : '.spine.json');
  files.set(stem + '.atlas', atlasText);
  files.set(stem + '-preview.png', encodePng(thumbnail(character.source, 160)));
  const text = JSON.stringify(document, null, 2) + '\n';
  if (native && Buffer.byteLength(text) > 8 * 1024 * 1024) throw new Error('骨骼文件超过 8 MiB，请减少网格或关键帧。');
  files.set(file, text);
  const result = {
    ok: true,
    format: native ? document.format : 'spine-4.3',
    url: base + file,
    previewUrl: meta.previewUrl,
    atlasUrl: meta.atlasUrl,
    textureUrl: meta.textureUrl,
    animations: names,
    boneCount: rig.bones,
    provider: 'MotionForge ' + VERSION,
    runtime,
    ...(native ? { qa } : {}),
    motionforgePreview: '/games-live/' + projectId + '/motionforge/' + stem + '.html'
  };
  return { files, result };
}

/** No caller-provided file names reach the output directory. Publish the document last. */
export function publishCharacter(projectDir, { files, result }) {
  const assets = path.join(projectDir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  if (!fs.lstatSync(assets).isDirectory()) throw new Error('Expected a local assets directory.');
  const created = [];
  try {
    for (const [name, bytes] of files) {
      const dest = path.join(assets, name);
      const fd = fs.openSync(dest, 'wx');
      created.push(dest);
      try {
        fs.writeFileSync(fd, bytes);
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch (error) {
    for (const dest of created) fs.rmSync(dest, { force: true });
    throw error;
  }

  return result;
}

/**
 * The workbench's preview of a MotionForge hero: MotionForge's own player in a page made from the hero's export.
 * Undefined for anything else.
 */
export function motionforgePreviewPage(projectDir, stem) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(stem)) return undefined;
  const assets = path.join(projectDir, 'assets');
  if (!fs.lstatSync(assets, { throwIfNoEntry: false })?.isDirectory()) return undefined;
  const asset = name => {
    const file = path.basename(String(name ?? ''));
    return file && fs.lstatSync(path.join(assets, file), { throwIfNoEntry: false })?.isFile()
      ? path.join(assets, file)
      : undefined;
  };
  const native = asset(stem + '.bones.json');
  const json = native ?? asset(stem + '.spine.json');
  if (!json) return undefined;
  const { _wingSpineMeta, _wingBonesMeta, ...skeleton } = JSON.parse(fs.readFileSync(json, 'utf8'));
  const meta = native ? _wingBonesMeta : _wingSpineMeta;
  if (meta?.generator !== 'motionforge') return undefined;
  const atlas = asset(new URL(meta.atlasUrl, 'http://wing/').pathname);
  if (!atlas) return undefined;
  const pages = new Map();
  for (const [name, url] of Object.entries(meta.pageUrls ?? {})) {
    const file = asset(new URL(url, 'http://wing/').pathname);
    if (!file) return undefined;
    pages.set(name, fs.readFileSync(file));
  }
  const clips = Object.keys(skeleton.animations ?? {});
  return previewHtml({
    title: stem,
    skeleton,
    atlas: fs.readFileSync(atlas, 'utf8'),
    pages,
    loops: clips.filter(name => wingClip(name).loop)
  });
}
