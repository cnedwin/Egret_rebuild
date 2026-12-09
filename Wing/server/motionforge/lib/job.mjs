// SPDX-License-Identifier: Apache-2.0
// A MotionForge job: a folder with the source art, the brief and the editable plans, built into a candidate folder
// with runtime files, editor files, layered art, a preview and QA evidence. A candidate is released only after review.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cutParts } from './cut.mjs';
import { widthProbes } from './forearm.mjs';
import { exportLayered } from './layered.mjs';
import { checkWithOfficialRuntime, loadOfficialRuntime } from './official.mjs';
import { auditKeyframes, compileMotion } from './motion.mjs';
import { decodePng, encodePng } from './png.mjs';
import { previewHtml } from './preview.mjs';
import { inspectGeometry } from './qa.mjs';
import { alphaBBox } from './raster.mjs';
import { ATLAS_LIMIT, BORDER, buildRig } from './rig.mjs';
import { verifyParts } from './verify.mjs';
import { readZip } from './zip.mjs';

export const VERSION = '0.4.0';
export const VISUAL_CHECKS = {
  silhouette: 'Silhouette and style hold in the rest pose and at every extreme',
  joins: 'Shoulders, elbows, knees, hips and neck open no gap and show no doubled part',
  overlap: 'Hair, limbs and clothing overlap in the right order with no visible crossing',
  timing: 'Anticipation, action, follow-through and settle read clearly; secondary motion trails',
  continuity: 'Loops and returns to idle run without a jump; planted contacts stay planted'
};
// Trims of the cuff's forearm-facing end and the blend as fractions of the cuff length, tried in turn.
const FOREARM_FITS = [
  [0.15, 0.11, 0.37],
  [0.18, 0.1, 0.34],
  [0.21, 0.09, 0.31]
];
const ID = /^[a-z][a-z0-9_-]{0,63}$/;
// Where an installed official Spine runtime is looked for besides the job and the working folder: beside the tool.
const TOOL_FOLDER = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
/** A path the job names, which must stay inside the job folder. */
export function within(folder, reference) {
  if (typeof reference !== 'string' || path.isAbsolute(reference))
    throw new Error('Job paths are relative: ' + reference);
  const resolved = path.resolve(folder, reference);
  const relative = path.relative(path.resolve(folder), resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative))
    throw new Error('Job paths must stay inside the job: ' + reference);
  return resolved;
}
const readPng = file => decodePng(fs.readFileSync(file));

/** The text of a brief: Markdown or plain text as it is, Word as its paragraphs. */
export function briefText(file) {
  const bytes = fs.readFileSync(file);
  if (!file.toLowerCase().endsWith('.docx')) return bytes.toString('utf8').replace(/^﻿/, '');
  const xml = Buffer.from(readZip(bytes).get('word/document.xml') ?? []).toString('utf8');
  if (!xml) throw new Error('The Word brief has no document body');
  const decode = text =>
    text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  const paragraphs = [];
  for (const paragraph of xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []) {
    const text = [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
      .map(match => decode(match[1]))
      .join('')
      .trim();
    if (text) paragraphs.push(text);
  }
  return paragraphs.join('\n\n') + '\n';
}

/** Creates a job folder from source art and an optional brief. Fails if the folder exists. */
export function newJob({ name, art, brief, output, idle = 'idle', spine = '4.3' }) {
  if (!ID.test(name)) throw new Error('A character id starts with a lowercase letter and uses a–z, 0–9, - and _');
  if (fs.existsSync(output)) throw new Error('Job already exists: ' + output);
  if (spine !== '4.3' && spine !== '4.1') throw new Error('Spine target is 4.3 or 4.1');
  fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  const stage = fs.mkdtempSync(path.join(path.dirname(path.resolve(output)), '.motionforge-job-'));
  try {
    const source = readPng(art);
    const box = alphaBBox(source);
    if (!box) throw new Error('The source image has no visible pixels');
    fs.mkdirSync(path.join(stage, 'source'));
    fs.writeFileSync(path.join(stage, 'source/character.png'), encodePng(source));
    if (brief) {
      const kind = path.extname(brief).toLowerCase();
      if (!['.md', '.txt', '.docx'].includes(kind)) throw new Error('A brief is .md, .txt or .docx');
      fs.copyFileSync(brief, path.join(stage, 'source/brief' + kind));
      fs.writeFileSync(path.join(stage, 'requirements.md'), briefText(brief));
    }
    let transparent = false;
    for (let i = 3; i < source.data.length; i += 4) if (source.data[i] < 255) transparent = true;
    const scale = Math.min(1, (ATLAS_LIMIT - 2 * BORDER) / Math.max(source.width, source.height));
    writeJson(path.join(stage, 'job.json'), {
      version: 2,
      name,
      art: 'source/character.png',
      cutPlan: 'cut-plan.json',
      motion: 'motion-brief.json',
      idle,
      scale,
      spine,
      artHasTransparency: transparent
    });
    writeJson(path.join(stage, 'cut-plan.json'), { size: [source.width, source.height], parts: [], drawOrder: [] });
    writeJson(path.join(stage, 'motion-brief.json'), { clips: [] });
    fs.renameSync(stage, output);
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
  return path.resolve(output);
}

/** A first draft of a joint: the centre of the pixels a part and its parent both cover. */
function overlapJoint(part, parent, readPart) {
  const left = Math.max(part.left, parent.left),
    top = Math.max(part.top, parent.top);
  const right = Math.min(part.left + part.width, parent.left + parent.width),
    bottom = Math.min(part.top + part.height, parent.top + parent.height);
  if (left >= right || top >= bottom)
    throw new Error('No overlap between ' + part.name + ' and its parent; give its pivot');
  const a = readPart(part.file),
    b = readPart(parent.file);
  let sx = 0,
    sy = 0,
    n = 0;
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const pa = a.data[((y - part.top) * a.width + x - part.left) * 4 + 3],
        pb = b.data[((y - parent.top) * b.width + x - parent.left) * 4 + 3];
      if (Math.min(pa, pb) >= 128) {
        sx += x;
        sy += y;
        n++;
      }
    }
  if (!n) throw new Error('No shared visible pixels between ' + part.name + ' and its parent; give its pivot');
  return [Math.round((sx / n + 0.5) * 1000) / 1000, Math.round((sy / n + 0.5) * 1000) / 1000];
}

/** Converts the cues of a version 1 job — roles and preset kinds — into a motion brief. */
function cuesToBrief(cues) {
  return {
    roles: cues.roles,
    ...(cues.facing !== undefined ? { facing: cues.facing } : {}),
    ...(cues.worldHeight !== undefined ? { height: cues.worldHeight } : {}),
    clips: cues.clips.map(clip => ({
      name: clip.name,
      preset: clip.kind,
      ...(clip.duration !== undefined ? { duration: clip.duration } : {}),
      ...(clip.intensity !== undefined ? { intensity: clip.intensity } : {})
    }))
  };
}

function fitForearm(part, [trim, fixed, moving]) {
  const anchor = part.joint_anchor,
    wrist = part.mesh_joint;
  let [start, end] = [anchor.start, anchor.end];
  if (
    Math.hypot(start[0] - wrist.pivot[0], start[1] - wrist.pivot[1]) <
    Math.hypot(end[0] - wrist.pivot[0], end[1] - wrist.pivot[1])
  )
    [start, end] = [end, start];
  const cuff = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const r = value => Math.round(value * 1000) / 1000;
  anchor.start = start;
  anchor.end = [r(end[0] + trim * (start[0] - end[0])), r(end[1] + trim * (start[1] - end[1]))];
  anchor.fade = [r(cuff * fixed), r(cuff * moving)];
  const elbow = part.pivot,
    length = Math.hypot(wrist.pivot[0] - elbow[0], wrist.pivot[1] - elbow[1]);
  wrist.towards = [0, 1].map(d => r(wrist.pivot[d] + (cuff * (wrist.pivot[d] - elbow[d])) / length));
  wrist.grid = Math.min(wrist.grid, Math.max(1, Math.round(length / 15)));
}

/**
 * Builds a candidate from a job into `output` (which must not exist).
 * @returns {object} the build report.
 */
export async function buildJob(job, output, { spine, spineRuntime } = {}) {
  job = path.resolve(job);
  output = path.resolve(output);
  const settings = readJson(path.join(job, 'job.json'));
  if (settings.version !== 1 && settings.version !== 2) throw new Error('Expected a MotionForge job of version 1 or 2');
  const name = settings.name,
    idle = settings.idle ?? 'idle';
  if (!ID.test(name)) throw new Error('Invalid character id ' + name);
  const target = spine ?? settings.spine ?? (settings.version === 1 ? '4.1' : '4.3');
  if (fs.existsSync(output)) throw new Error('Build destination already exists: ' + output);
  const source = readPng(within(job, settings.art));
  // Parts: cut from the source by the plan, or given already separated.
  let manifest, images;
  if (settings.partsManifest) {
    const manifestFile = within(job, settings.partsManifest);
    const folder = path.dirname(manifestFile);
    manifest = readJson(manifestFile);
    images = new Map();
    for (const part of manifest.parts)
      for (const entry of [part, ...Object.values(part.variants ?? {})]) {
        if (!/^[A-Za-z0-9_.-]+\.png$/.test(entry.file))
          throw new Error('Part images are PNGs beside the manifest: ' + entry.file);
        images.set(entry.file, readPng(within(folder, entry.file)));
      }
    const byName = new Map(manifest.parts.map(part => [part.name, part]));
    for (const part of manifest.parts)
      if (!part.pivot) {
        const parent = byName.get(part.parent);
        if (!parent) throw new Error('Give the pivot of the root or unparented part ' + part.name);
        part.pivot = overlapJoint(part, parent, file => images.get(file));
        part.pivotSource = 'alpha-overlap';
      }
    verifyParts(source, manifest, file => images.get(file));
  } else {
    const planFile = within(job, settings.cutPlan);
    const plan = readJson(planFile);
    if (!plan.parts?.length) throw new Error('The cut plan has no parts yet');
    const folder = path.dirname(planFile);
    const asImage = file => readPng(within(folder, file));
    const asMask = file => {
      const image = asImage(file);
      const mask = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height) };
      for (let i = 0; i < mask.data.length; i++) {
        const value = image.data[i * 4];
        if (value !== 0 && value !== 255) throw new Error('A mask is black and white only: ' + file);
        mask.data[i] = value === 255 ? 1 : 0;
      }
      return mask;
    };
    ({ manifest, images } = cutParts(source, plan, { readImage: asImage, readMask: asMask }));
  }
  const readPart = file => {
    const image = images.get(file);
    if (!image) throw new Error('Missing part image ' + file);
    return image;
  };
  // Motion: a brief compiled against this rig, or a plan of Spine timelines written by hand.
  const bones = [
    'root',
    ...manifest.parts.map(part => part.name),
    ...manifest.parts.filter(part => part.mesh_joint).map(part => part.mesh_joint.name)
  ];
  const slots = Object.fromEntries(
    manifest.parts.map(part => [part.name, [part.name, ...Object.keys(part.variants ?? {})]])
  );
  const box = alphaBBox(source);
  const height = (box[3] - box[1]) * settings.scale;
  let facing = 1;
  let motion, motionSource, brief;
  const motionFile = settings.motion ?? settings.motions;
  const authored = motionFile && fs.existsSync(within(job, motionFile)) ? readJson(within(job, motionFile)) : undefined;
  if (authored?.animations && Object.keys(authored.animations).length) {
    motion = authored;
    motionSource = 'authored';
  } else {
    brief = authored?.clips?.length
      ? authored
      : settings.motionCues
        ? cuesToBrief(readJson(within(job, settings.motionCues)))
        : undefined;
    if (!brief) throw new Error('Write the clips the game needs in ' + (motionFile ?? 'motion-brief.json'));
    const arm = manifest.parts.find(part => part.name === brief.roles?.arm);
    if (arm?.mesh_joint) facing = arm.mesh_joint.pivot[0] < arm.pivot[0] ? -1 : 1;
    motion = {
      ...compileMotion(brief, { bones, slots, height, facing }),
      ...(brief.headYaw ? { headYaw: brief.headYaw } : {})
    };
    motionSource = 'brief';
  }
  if (!motion.animations[idle]) throw new Error('The motion must have its idle clip ' + idle);
  const keys = auditKeyframes(motion);
  // Clips that must begin and end at the idle's first pose: by default all, less what the brief says holds or loops.
  const clipNames = Object.keys(motion.animations);
  const endAtRest = brief
    ? clipNames.filter(clip => brief.clips.find(item => item.name === clip)?.settle !== false)
    : clipNames;
  const startAtRest = brief
    ? clipNames.filter(clip => brief.clips.find(item => item.name === clip)?.startsAtRest !== false)
    : clipNames;
  const rules =
    settings.forearmWidthChecks ??
    manifest.parts.filter(part => part.role === 'forearm').map(part => ({ part: part.name, maxRelativeChange: 0.08 }));
  const build = parts => {
    const rig = buildRig({ ...manifest, parts }, readPart, motion, {
      scale: settings.scale,
      stem: name,
      spine: target
    });
    const probes = rules.length ? widthProbes(parts, readPart, rules) : [];
    const geometry = inspectGeometry(rig.skeleton, rig.files.get('runtime/' + name + '.atlas'), {
      idle,
      widthChecks: probes,
      startAtRest,
      endAtRest
    });
    return { rig, probes, geometry };
  };
  let parts = manifest.parts,
    result = build(parts);
  const trials = [];
  if (rules.length) {
    const faults = geometry =>
      geometry.clips.flatMap(clip =>
        Object.entries(clip.samples).flatMap(([hz, sample]) =>
          ['firstInversion', 'firstCollapse']
            .filter(kind => sample[kind])
            .map(kind => ({ clip: clip.name, hz: Number(hz), kind, ...sample[kind] }))
        )
      );
    trials.push({
      profile: 'authored',
      passed: result.geometry.passed,
      meshFaults: faults(result.geometry),
      widthChecks: result.geometry.widthChecks
    });
    const adjustable = new Set(rules.filter(rule => rule.autoFit !== false).map(rule => rule.part));
    for (const [index, profile] of FOREARM_FITS.entries()) {
      if (result.geometry.passed) break;
      const failed = new Set([
        ...(result.geometry.widthChecks?.checks ?? []).filter(check => !check.passed).map(check => check.slot),
        ...faults(result.geometry).map(fault => fault.slot)
      ]);
      const candidate = structuredClone(manifest.parts);
      const changed = candidate.filter(
        part => failed.has(part.name) && adjustable.has(part.name) && part.joint_anchor && part.mesh_joint
      );
      if (!changed.length) break;
      for (const part of changed) fitForearm(part, profile);
      parts = candidate;
      result = build(parts);
      trials.push({
        profile: 'fitted-' + (index + 1),
        passed: result.geometry.passed,
        meshFaults: faults(result.geometry),
        widthChecks: result.geometry.widthChecks
      });
    }
  }
  if (!result.geometry.passed)
    throw new Error(
      'Geometry checks failed.\n' +
        JSON.stringify(
          { trials, clips: result.geometry.clips.map(clip => ({ name: clip.name, endpoints: clip.endpoints })) },
          null,
          2
        )
    );
  // The official Spine runtime of the target version is the reference: the output must load and play in it. Without
  // one the build is kept as a candidate, and release-check refuses it until it has been checked.
  const official = await loadOfficialRuntime({
    target,
    runtime: spineRuntime ?? process.env.MOTIONFORGE_SPINE_RUNTIME,
    searchFrom: [job, process.cwd(), TOOL_FOLDER]
  });
  const runtimeCheck = official.missing
    ? { status: 'pending', target, reason: official.missing }
    : checkWithOfficialRuntime(official, result.rig.skeleton, result.rig.files.get('runtime/' + name + '.atlas'));
  if (runtimeCheck.status === 'failed')
    throw new Error(
      'The official Spine runtime ' +
        runtimeCheck.version +
        ' refused the output.\n' +
        JSON.stringify(
          runtimeCheck.clips.filter(clip => !clip.passed),
          null,
          2
        )
    );
  // Everything is written to a staging folder and moved into place at the end.
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const stage = fs.mkdtempSync(path.join(path.dirname(output), '.motionforge-build-'));
  try {
    const write = (relative, data) => {
      const file = path.join(stage, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    };
    for (const [relative, data] of result.rig.files) write(relative, data);
    writeJson(path.join(stage, 'art/parts/manifest.json'), { ...manifest, parts });
    for (const [file, image] of images) write('art/parts/' + file, encodePng(image));
    write('art/' + name + '.ora', exportLayered(source, manifest, readPart, name));
    const pages = new Map();
    for (const [relative, data] of result.rig.files)
      if (relative.startsWith('runtime/') && relative.endsWith('.png')) pages.set(relative.slice(8), data);
    write(
      'preview/index.html',
      previewHtml({
        title: name,
        skeleton: result.rig.skeleton,
        atlas: result.rig.files.get('runtime/' + name + '.atlas'),
        pages,
        idle,
        labels: settings.labels ?? {},
        loops: brief ? brief.clips.filter(clip => clip.loop).map(clip => clip.name) : [idle]
      })
    );
    write('motion-plan.json', JSON.stringify(motion, null, 2) + '\n');
    if (result.probes.length) writeJson(path.join(stage, 'qa/width-probes.json'), result.probes);
    if (trials.length)
      writeJson(path.join(stage, 'qa/forearm-width.json'), { selected: trials.at(-1).profile, trials });
    writeJson(path.join(stage, 'qa/geometry.json'), result.geometry);
    writeJson(path.join(stage, 'qa/runtime.json'), runtimeCheck);
    writeJson(path.join(stage, 'qa/keyframes.json'), keys);
    const runtime = {};
    for (const file of fs.readdirSync(path.join(stage, 'runtime')).sort())
      runtime[file] = sha256(fs.readFileSync(path.join(stage, 'runtime', file)));
    writeJson(path.join(stage, 'qa/visual-review.json'), {
      status: 'pending',
      captures: [],
      runtimeSha256: runtime,
      checks: Object.fromEntries(
        Object.entries(VISUAL_CHECKS).map(([check, criterion]) => [check, { criterion, status: 'pending' }])
      )
    });
    const report = {
      tool: 'MotionForge ' + VERSION,
      character: name,
      spine: result.rig.skeleton.skeleton.spine,
      bones: result.rig.bones,
      clips: result.rig.clips,
      motionSource,
      runtimeSha256: runtime,
      proposedJoints: Object.fromEntries(
        parts.filter(part => part.pivotSource === 'alpha-overlap').map(part => [part.name, part.pivot])
      ),
      technical: {
        status: 'passed',
        restComposite: 'pixel-exact',
        geometry: 'qa/geometry.json',
        denseKeyframeTracks: keys.denseTracks,
        ...(trials.length ? { forearmWidth: 'qa/forearm-width.json' } : {})
      },
      officialRuntime: {
        status: runtimeCheck.status,
        target,
        ...(runtimeCheck.version ? { runtime: runtimeCheck.runtime, version: runtimeCheck.version } : {}),
        ...(runtimeCheck.reason ? { reason: runtimeCheck.reason } : {}),
        report: 'qa/runtime.json'
      },
      visual: { status: 'pending', report: 'qa/visual-review.json' },
      preview: 'preview/index.html'
    };
    writeJson(path.join(stage, 'build-report.json'), report);
    fs.renameSync(stage, output);
    return report;
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}

/** A candidate may be released when its runtime files are unchanged and every visual check passed with captures. */
export function checkRelease(candidate) {
  candidate = path.resolve(candidate);
  const report = readJson(path.join(candidate, 'build-report.json'));
  if (report.technical?.status !== 'passed') throw new Error('The candidate needs a passing technical build report');
  const target = report.spine?.startsWith('4.1.') ? '4.1' : '4.3';
  if (report.officialRuntime?.status !== 'passed' || !report.officialRuntime.version?.startsWith(target + '.'))
    throw new Error(
      'The output has not passed the official Spine runtime ' +
        target +
        ' check; build again with --spine-runtime pointing at it'
    );
  const runtime = {};
  for (const file of fs.readdirSync(path.join(candidate, 'runtime')).sort())
    runtime[file] = sha256(fs.readFileSync(path.join(candidate, 'runtime', file)));
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());
  if (!Object.keys(runtime).length || !same(runtime, report.runtimeSha256))
    throw new Error('Runtime files changed after the build was checked');
  const visual = readJson(within(candidate, report.visual.report));
  const open = Object.keys(VISUAL_CHECKS).filter(check => visual.checks?.[check]?.status !== 'pass');
  if (visual.status !== 'pass' || open.length)
    throw new Error('Visual review is unfinished or has findings: ' + (open.join(', ') || visual.status));
  if (!same(visual.runtimeSha256 ?? {}, runtime)) throw new Error('The visual review must name the same runtime files');
  const captures = visual.captures ?? [];
  if (!captures.length || captures.some(item => !fs.existsSync(within(candidate, item.file))))
    throw new Error('The visual review needs capture files inside the candidate');
  return { status: 'passed', character: report.character, runtimeSha256: runtime };
}
