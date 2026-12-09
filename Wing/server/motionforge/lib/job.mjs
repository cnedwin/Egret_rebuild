// SPDX-License-Identifier: Apache-2.0
// A MotionForge job: a folder with the source art, the brief and the editable plans, built into a candidate folder
// with runtime files, editor files, layered art, a preview and QA evidence. A candidate is released only after review.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cutParts } from './cut.mjs';
import { widthProbes } from './forearm.mjs';
import { cutOverlay, renderFrames } from './inspect.mjs';
import { exportLayered } from './layered.mjs';
import { checkWithOfficialRuntime, loadOfficialRuntime } from './official.mjs';
import { officialViewer, viewerFiles } from './official-viewer.mjs';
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
// A file path, decoded, so a folder whose name has spaces or characters beyond ASCII is found as it is.
const TOOL_FOLDER = fileURLToPath(new URL('..', import.meta.url));

const readJson = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(file + ': ' + error.message);
  }
};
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
/** Character art: a PNG whose background is transparent, so every visible pixel belongs to the character. */
function readArt(file) {
  let art;
  try {
    art = readPng(file);
  } catch (error) {
    throw new Error(
      'MotionForge reads PNG art only, with a transparent background: ' + file + ' (' + error.message + ')'
    );
  }
  let transparent = false;
  for (let i = 3; i < art.data.length && !transparent; i += 4) transparent = art.data[i] === 0;
  if (!transparent)
    throw new Error(
      'The art has no transparent pixels, so its background would become part of the character. ' +
        'Remove the background and save it as a PNG with transparency: ' +
        file
    );
  return art;
}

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
export function newJob({ name, art, brief, parts, output, idle = 'idle', spine = '4.3' }) {
  if (!ID.test(name)) throw new Error('A character id starts with a lowercase letter and uses a–z, 0–9, - and _');
  if (fs.existsSync(output)) throw new Error('Job already exists: ' + output);
  if (spine !== '4.3' && spine !== '4.1') throw new Error('Spine target is 4.3 or 4.1');
  fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  const stage = fs.mkdtempSync(path.join(path.dirname(path.resolve(output)), '.motionforge-job-'));
  try {
    const source = readArt(art);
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
    // Separated layers come into the job beside their manifest, which names each by its file.
    if (parts) {
      const manifest = readJson(parts);
      if (!Array.isArray(manifest.parts)) throw new Error('A parts manifest lists its "parts": ' + parts);
      fs.mkdirSync(path.join(stage, 'parts'));
      for (const part of manifest.parts)
        for (const entry of [part, ...Object.values(part.variants ?? {})]) {
          if (typeof entry.file !== 'string' || !/^[A-Za-z0-9_.-]+\.png$/.test(entry.file))
            throw new Error('Part images are PNGs named beside the manifest: ' + entry.file);
          fs.copyFileSync(path.join(path.dirname(parts), entry.file), path.join(stage, 'parts', entry.file));
        }
      writeJson(path.join(stage, 'parts/manifest.json'), manifest);
    }
    const scale = Math.min(1, (ATLAS_LIMIT - 2 * BORDER) / Math.max(source.width, source.height));
    writeJson(path.join(stage, 'job.json'), {
      version: 2,
      name,
      art: 'source/character.png',
      ...(parts ? { partsManifest: 'parts/manifest.json' } : { cutPlan: 'cut-plan.json' }),
      motion: 'motion-brief.json',
      idle,
      scale,
      spine
    });
    if (!parts)
      writeJson(path.join(stage, 'cut-plan.json'), { size: [source.width, source.height], parts: [], drawOrder: [] });
    writeJson(path.join(stage, 'motion-brief.json'), { clips: [] });
    fs.renameSync(stage, output);
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
  return path.resolve(output);
}

/** What failed in the geometry checks, a line each, worst first: where to look before the details. */
function geometrySummary(geometry) {
  const lines = [];
  for (const clip of geometry.clips) {
    for (const [label, endpoint] of Object.entries(clip.endpoints))
      if (
        endpoint.required &&
        (endpoint.unmatchedWeightedSlots > 0 ||
          endpoint.peakDisplacement.distance > geometry.tolerances.endpointTolerance)
      )
        lines.push(
          clip.name +
            ' does not ' +
            (label === 'start' ? 'start' : 'end') +
            ' at rest (' +
            (endpoint.unmatchedWeightedSlots > 0
              ? endpoint.unmatchedWeightedSlots + ' slots show other attachments'
              : Math.round(endpoint.peakDisplacement.distance * 100) / 100 + ' units off') +
            '); key it back to rest, or mark it settle: false or startsAtRest: false'
        );
    const fault = Object.values(clip.samples)
      .flatMap(sample => [sample.firstInversion, sample.firstCollapse].filter(Boolean))
      .sort((a, b) => a.timeSeconds - b.timeSeconds)[0];
    if (fault)
      lines.push(
        clip.name +
          ' at ' +
          Math.round(fault.timeSeconds * 1000) / 1000 +
          ' s: triangle ' +
          fault.triangle +
          ' of ' +
          fault.slot +
          ' turns over or collapses; that joint bends too far there, so ease the rotation or move it to ' +
          'the bone of the held item'
      );
  }
  for (const check of geometry.widthChecks?.checks ?? [])
    if (!check.passed)
      lines.push(
        check.slot +
          ' changes width by ' +
          Math.round(check.peak.relativeChange * 1000) / 10 +
          ' %, above ' +
          Math.round(check.maxRelativeChange * 1000) / 10 +
          ' %'
      );
  return lines.length ? lines.slice(0, 8) : ['see the details below'];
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

/** A job's parts: cut from its art by the plan, or given already separated, and checked to rebuild the art. */
function loadParts(job, settings, source) {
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
  return { manifest, images };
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
  if (fs.existsSync(output))
    throw new Error(
      'Build destination already exists: ' +
        output +
        '; give another with --output (e.g. ' +
        path.join(path.basename(job), 'build-2') +
        ') to keep it, or remove it'
    );
  // The official runtime is found first: one the user named must be usable, so a bad path stops before any work.
  const named = spineRuntime ?? process.env.MOTIONFORGE_SPINE_RUNTIME;
  const official = await loadOfficialRuntime({ target, runtime: named, searchFrom: [job, process.cwd(), TOOL_FOLDER] });
  if (named && official.missing)
    throw new Error('The Spine runtime given cannot check a ' + target + ' build: ' + official.missing);
  const source = readPng(within(job, settings.art));
  const { manifest, images } = loadParts(job, settings, source);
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
  // Hand-written Spine timelines in motion-plan.json are used as written; otherwise the brief is compiled.
  const motionFile = settings.motion ?? settings.motions;
  const planFile = path.join(job, 'motion-plan.json');
  const plan = fs.existsSync(planFile) ? readJson(planFile) : undefined;
  const authored =
    plan?.animations && Object.keys(plan.animations).length
      ? plan
      : motionFile && fs.existsSync(within(job, motionFile))
        ? readJson(within(job, motionFile))
        : undefined;
  let holds = [],
    startsAway = [];
  if (authored?.animations && Object.keys(authored.animations).length) {
    // `holds` names clips that keep their last pose, `startsAway` clips that begin away from rest.
    ({ holds = [], startsAway = [], ...motion } = authored);
    for (const clip of [...holds, ...startsAway])
      if (!motion.animations[clip])
        throw new Error('motion-plan.json holds or starts away a clip it does not have: ' + clip);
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
  if (!motion.animations[idle])
    throw new Error(
      'The motion has no clip named ' +
        idle +
        ', the rest pose the game returns to. Name one so, or name ' +
        'the job\'s rest clip with new --idle <name> ("idle" in job.json)'
    );
  const keys = auditKeyframes(motion);
  // Clips that must begin and end at the idle's first pose: by default all, less what the brief says holds or loops.
  const clipNames = Object.keys(motion.animations);
  const endAtRest = brief
    ? clipNames.filter(clip => brief.clips.find(item => item.name === clip)?.settle !== false)
    : clipNames.filter(clip => !holds.includes(clip));
  const startAtRest = brief
    ? clipNames.filter(clip => brief.clips.find(item => item.name === clip)?.startsAtRest !== false)
    : clipNames.filter(clip => !startsAway.includes(clip));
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
      'Geometry checks failed:\n' +
        geometrySummary(result.geometry)
          .map(line => '  - ' + line)
          .join('\n') +
        '\nDetails:\n' +
        JSON.stringify(
          { trials, clips: result.geometry.clips.map(clip => ({ name: clip.name, endpoints: clip.endpoints })) },
          null,
          2
        )
    );
  // The official Spine runtime of the target version is the reference: the output must load and play in it. Without
  // one the build is kept as a candidate, and release-check refuses it until it has been checked.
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
    const loops = brief ? brief.clips.filter(clip => clip.loop).map(clip => clip.name) : [idle];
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
        loops
      })
    );
    // The visual review looks at the rig as the official runtime that checked it plays it.
    const viewer = runtimeCheck.status === 'passed' ? viewerFiles(official) : { missing: 'not checked yet' };
    if (viewer.kind)
      for (const [relative, data] of officialViewer({
        title: name,
        version: runtimeCheck.version,
        skeleton: result.rig.skeleton,
        atlas: result.rig.files.get('runtime/' + name + '.atlas'),
        pages,
        idle,
        loops,
        viewer
      }))
        write('preview/' + relative, data);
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
      idle,
      loops,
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
      preview: 'preview/index.html',
      officialPreview: viewer.kind ? 'preview/official.html' : { missing: viewer.missing }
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
        ' check; check it with: motionforge runtime-check ' +
        candidate +
        ' --spine-runtime <the official runtime>'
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
  if (!captures.length)
    throw new Error('The visual review lists no captures; save frames into the candidate (e.g. qa/)');
  for (const item of captures) {
    if (typeof item.file !== 'string' || path.isAbsolute(item.file))
      throw new Error('A capture is named by its path inside the candidate, such as qa/slash.png: ' + item.file);
    if (!fs.existsSync(within(candidate, item.file)))
      throw new Error('A capture the review names is missing: ' + item.file);
  }
  return { status: 'passed', character: report.character, runtimeSha256: runtime };
}

/**
 * Checks a candidate with the official Spine runtime of its version, without building it again: for a candidate
 * built before a runtime was at hand. The runtime files must be those the build wrote. Writes qa/runtime.json, the
 * official runtime page and the build report's verdict.
 */
export async function checkCandidate(candidate, { spineRuntime } = {}) {
  candidate = path.resolve(candidate);
  const reportFile = path.join(candidate, 'build-report.json');
  const report = readJson(reportFile);
  const name = report.character;
  if (!ID.test(name ?? '')) throw new Error('Not a MotionForge candidate: ' + candidate);
  const target = report.spine?.startsWith('4.1.') ? '4.1' : '4.3';
  const folder = path.join(candidate, 'runtime');
  const runtime = {};
  for (const file of fs.readdirSync(folder).sort()) runtime[file] = sha256(fs.readFileSync(path.join(folder, file)));
  if (
    JSON.stringify(Object.entries(runtime).sort()) !== JSON.stringify(Object.entries(report.runtimeSha256 ?? {}).sort())
  )
    throw new Error('Runtime files changed after the build; build again');
  const official = await loadOfficialRuntime({
    target,
    runtime: spineRuntime ?? process.env.MOTIONFORGE_SPINE_RUNTIME,
    searchFrom: [candidate, process.cwd(), TOOL_FOLDER]
  });
  if (official.missing) throw new Error('No official Spine runtime ' + target + ' to check with: ' + official.missing);
  const skeleton = readJson(path.join(folder, name + '.json'));
  const atlas = fs.readFileSync(path.join(folder, name + '.atlas'), 'utf8');
  const check = checkWithOfficialRuntime(official, skeleton, atlas);
  writeJson(path.join(candidate, 'qa/runtime.json'), check);
  report.officialRuntime = {
    status: check.status,
    target,
    runtime: check.runtime,
    version: check.version,
    report: 'qa/runtime.json'
  };
  let viewer = { missing: 'the check failed' };
  if (check.status === 'passed') {
    viewer = viewerFiles(official);
    if (viewer.kind) {
      const pages = new Map(
        fs
          .readdirSync(folder)
          .filter(file => file.endsWith('.png'))
          .map(file => [file, fs.readFileSync(path.join(folder, file))])
      );
      for (const [relative, data] of officialViewer({
        title: name,
        version: check.version,
        skeleton,
        atlas,
        pages,
        idle: report.idle ?? 'idle',
        loops: report.loops ?? [],
        viewer
      })) {
        fs.mkdirSync(path.dirname(path.join(candidate, 'preview', relative)), { recursive: true });
        fs.writeFileSync(path.join(candidate, 'preview', relative), data);
      }
    }
  }
  report.officialPreview = viewer.kind ? 'preview/official.html' : { missing: viewer.missing };
  writeJson(reportFile, report);
  if (check.status !== 'passed')
    throw new Error(
      'The official Spine runtime ' +
        check.version +
        ' refused the output.\n' +
        JSON.stringify(
          check.clips.filter(clip => !clip.passed),
          null,
          2
        )
    );
  return report;
}

/**
 * The job's parts without motion: the cut (or the given layers) checked to rebuild the art, written to `output` with
 * an overlay that tints each part in its own colour, and the pixel islands a part holds apart from its body.
 * @returns {{output: string, parts: string[], islands: {part: string, pixels: number, at: number[]}[]}}
 */
export function cutJob(job, output) {
  job = path.resolve(job);
  output = path.resolve(output);
  if (fs.existsSync(output)) throw new Error('Cut destination already exists: ' + output);
  const settings = readJson(path.join(job, 'job.json'));
  const source = readPng(within(job, settings.art));
  const { manifest, images } = loadParts(job, settings, source);
  const { image, islands } = cutOverlay(source, manifest, images);
  fs.mkdirSync(path.join(output, 'parts'), { recursive: true });
  for (const [file, picture] of images) fs.writeFileSync(path.join(output, 'parts', file), encodePng(picture));
  writeJson(path.join(output, 'parts/manifest.json'), manifest);
  fs.writeFileSync(path.join(output, 'ownership.png'), encodePng(image));
  const report = { parts: manifest.parts.map(part => part.name), drawOrder: manifest.drawOrder, islands };
  writeJson(path.join(output, 'cut-report.json'), report);
  return { output, ...report };
}

/**
 * Frames of a candidate's clips drawn by MotionForge's evaluator, which poses a rig as the official runtime does,
 * written into its qa/ folder: captures for the visual review where no browser is at hand.
 * @returns {{file: string, poses: {clip: string, time: number}[]}}
 */
export function frameCandidate(candidate, { clips, frames = 5, mesh = false, file } = {}) {
  candidate = path.resolve(candidate);
  const report = readJson(path.join(candidate, 'build-report.json'));
  const folder = path.join(candidate, 'runtime');
  const skeleton = readJson(path.join(folder, report.character + '.json'));
  const atlas = fs.readFileSync(path.join(folder, report.character + '.atlas'), 'utf8');
  const pages = new Map(
    fs
      .readdirSync(folder)
      .filter(name => name.endsWith('.png'))
      .map(name => [name, readPng(path.join(folder, name))])
  );
  const names = clips?.length ? clips : Object.keys(skeleton.animations ?? {});
  const { image, poses } = renderFrames({ skeleton, atlas, pages }, { clips: names, frames, mesh });
  const relative = file ?? 'qa/frames' + (clips?.length === 1 ? '-' + clips[0] : '') + (mesh ? '-mesh' : '') + '.png';
  fs.mkdirSync(path.dirname(within(candidate, relative)), { recursive: true });
  fs.writeFileSync(within(candidate, relative), encodePng(image));
  return { file: relative, poses };
}
