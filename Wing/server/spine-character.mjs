// SPDX-License-Identifier: Apache-2.0
// A game's hero, rigged for skeletal animation by MotionForge: an original character drawn in the colours the brief
// suggests, weighted meshes, the clips the game's runtime plays, and checks before anything is written. The output is
// Spine 4.3 JSON, which Wing's games play with the official Spine runtime (Spine Core 4.3.13), so the hero is checked
// with that runtime too. Only the workbench shows it with MotionForge's own player, as a preview.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from './motionforge/lib/job.mjs';
import { compileMotion } from './motionforge/lib/motion.mjs';
import { checkWithOfficialRuntime, loadOfficialRuntime } from './motionforge/lib/official.mjs';
import { encodePng } from './motionforge/lib/png.mjs';
import { previewHtml } from './motionforge/lib/preview.mjs';
import { drawCharacter } from './motionforge/lib/procedural.mjs';
import { inspectGeometry } from './motionforge/lib/qa.mjs';
import { thumbnail } from './motionforge/lib/raster.mjs';
import { buildRig } from './motionforge/lib/rig.mjs';
import { SPINE_CORE_FILE, SPINE_RUNTIME_VERSION } from './spine-runtime.mjs';

/** The official runtime file Wing's games play with, loaded once to check every hero. */
let officialRuntime;
function wingSpineRuntime() {
  officialRuntime ??= loadOfficialRuntime({
    target: '4.3',
    runtime: fileURLToPath(new URL('../public/' + SPINE_CORE_FILE, import.meta.url))
  });
  return officialRuntime;
}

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
  cheer: {
    duration: 1,
    keys: [
      { at: 0.3, pose: { body: { y: 0.05 }, arm: { rotate: 120 }, back_arm: { rotate: -120 } }, ease: 'out' },
      { at: 0.6, pose: { body: { y: 0 }, arm: { rotate: 110 }, back_arm: { rotate: -110 } } }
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
async function styleFor(prompt, byok) {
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
  if (byok && typeof byok.pickAvailableLlm === 'function' && byok.pickAvailableLlm()) {
    try {
      const reply = await byok.generateMultimodalText({
        systemPrompt:
          'Output ONLY JSON: {"coat":"#RRGGBB","trim":"#RRGGBB","cape":"#RRGGBB","hair":"#RRGGBB","skin":"#RRGGBB","item":"#RRGGBB","held":"blade|staff|shield|lantern|none"}',
        userPrompt: 'Design a palette for a 2D game character: ' + prompt
      });
      const match = /\{[\s\S]*\}/.exec(reply?.text || '');
      if (match) {
        const parsed = JSON.parse(match[0]);
        for (const key of ['coat', 'trim', 'cape', 'hair', 'skin', 'item'])
          if (typeof parsed[key] === 'string' && /^#[0-9a-f]{6}$/i.test(parsed[key])) style[key] = parsed[key];
        if (['blade', 'staff', 'shield', 'lantern', 'none'].includes(parsed.held)) style.held = parsed.held;
      }
    } catch {}
  }
  return style;
}

/**
 * Rigs and animates a hero and writes it into the project's assets.
 * @param {{projectId: string, projectDir: string, slotId: string, prompt?: string, byok?: object,
 *   actions?: string[]}} options - `actions` are the clip names the game plays; Wing's own four by default.
 */
export async function generateAgentSpineCharacter({
  projectId,
  projectDir,
  slotId,
  prompt = '',
  byok = null,
  actions
}) {
  const assetsDir = path.join(projectDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const words = String(prompt || slotId || '');
  const character = drawCharacter(await styleFor(words, byok));
  const names = [...new Set(['idle', ...(Array.isArray(actions) && actions.length ? actions : WING_ACTIONS)])].filter(
    name => /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(name)
  );
  const parts = character.manifest.parts;
  const bones = [
    'root',
    ...parts.map(part => part.name),
    ...parts.filter(part => part.mesh_joint).map(part => part.mesh_joint.name)
  ];
  const slots = Object.fromEntries(parts.map(part => [part.name, [part.name]]));
  const brief = { roles: character.roles, events: { hit: {} }, clips: names.map(wingClip) };
  const motion = compileMotion(brief, { bones, slots, height: character.source.height * SCALE, facing: 1 });
  const stamp = Date.now().toString(36);
  const stem =
    (
      'c-' +
      String(slotId)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
    ).slice(0, 48) +
    '-' +
    stamp;
  const rig = buildRig(character.manifest, file => character.images.get(file), motion, {
    scale: SCALE,
    stem,
    spine: '4.3'
  });
  const atlasText = rig.files.get('runtime/' + stem + '.atlas');
  // Nothing is written unless every clip passes the geometry checks.
  const settle = brief.clips.filter(clip => clip.settle !== false).map(clip => clip.name);
  const report = inspectGeometry(rig.skeleton, atlasText, { idle: 'idle', endAtRest: settle });
  if (!report.passed) throw new Error('MotionForge geometry checks failed for ' + slotId);
  // The game plays it with the official runtime: every clip must load and play there as MotionForge's checks saw it.
  const runtime = await wingSpineRuntime();
  if (!runtime.spine) throw new Error('The official Spine runtime is missing: ' + runtime.missing);
  const official = checkWithOfficialRuntime(runtime, rig.skeleton, atlasText);
  if (official.status !== 'passed') {
    const failed = (official.clips ?? [])
      .filter(clip => !clip.passed)
      .map(clip => clip.name + ' ' + JSON.stringify(clip.reasons ?? clip))
      .join('; ');
    throw new Error(
      'The official Spine runtime ' +
        SPINE_RUNTIME_VERSION +
        ' refused the hero for ' +
        slotId +
        ': ' +
        (official.error ?? failed)
    );
  }
  const base = '/games-live/' + projectId + '/assets/';
  const pageUrls = {};
  for (const [file, bytes] of rig.files)
    if (file.startsWith('runtime/') && file.endsWith('.png')) {
      const name = file.slice('runtime/'.length);
      fs.writeFileSync(path.join(assetsDir, name), bytes);
      pageUrls[name] = base + name;
    }
  fs.writeFileSync(path.join(assetsDir, stem + '.atlas'), atlasText, 'utf8');
  fs.writeFileSync(path.join(assetsDir, stem + '-preview.png'), encodePng(thumbnail(character.source, 160)));
  const spineFile = stem + '.spine.json';
  const doc = {
    ...rig.skeleton,
    _wingSpineMeta: {
      generator: 'motionforge',
      version: VERSION,
      atlasUrl: base + stem + '.atlas',
      pageUrls,
      textureUrl: Object.values(pageUrls)[0],
      previewUrl: base + stem + '-preview.png',
      clips: names
    }
  };
  fs.writeFileSync(path.join(assetsDir, spineFile), JSON.stringify(doc, null, 2) + '\n', 'utf8');
  return {
    ok: true,
    format: 'spine-4.3',
    url: base + spineFile,
    previewUrl: base + stem + '-preview.png',
    atlasUrl: base + stem + '.atlas',
    textureUrl: Object.values(pageUrls)[0],
    animations: names,
    boneCount: rig.bones,
    provider: 'MotionForge ' + VERSION,
    runtime: 'Spine Core ' + official.version,
    // MotionForge's own player shows it in the workbench; this page is not in the game's assets.
    motionforgePreview: '/games-live/' + projectId + '/motionforge/' + stem + '.html'
  };
}

/**
 * The workbench's preview of a MotionForge hero: MotionForge's own player in a page made from the hero's export.
 * Undefined for anything else.
 */
export function motionforgePreviewPage(projectDir, stem) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(stem)) return undefined;
  const assets = path.join(projectDir, 'assets');
  const asset = name => {
    const file = path.basename(String(name ?? ''));
    return file && fs.existsSync(path.join(assets, file)) ? path.join(assets, file) : undefined;
  };
  const json = asset(stem + '.spine.json');
  if (!json) return undefined;
  const { _wingSpineMeta: meta, ...skeleton } = JSON.parse(fs.readFileSync(json, 'utf8'));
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
