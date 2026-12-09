// SPDX-License-Identifier: Apache-2.0
// The official Spine runtime is the reference for every rig MotionForge builds: the output must load and play in it.
// This loads the runtime the user supplies — the `@esotericsoftware/spine-core` package of the target version, or a
// self-contained Spine runtime script such as the Spine Web Player's — and checks a built rig with it, clip by clip.
// MotionForge's own evaluator is compared with it only as a consistency check of MotionForge's preview.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parseAtlas } from './atlas.mjs';
import { createRig } from './pose.mjs';

const SAMPLE_HZ = 30;
const MINIMUM_DOUBLE_AREA = 0.02;

const minor = version => /^(\d+\.\d+)\./.exec(String(version ?? ''))?.[1];

/**
 * Finds an official Spine runtime of the target version (`'4.3'` or `'4.1'`).
 * @param {{target: string, runtime?: string, searchFrom?: string[]}} options - `runtime` is a spine-core package
 *   folder, or a runtime file whose name carries its version: a self-contained script (e.g. spine-player-4.1.56.min.js)
 *   or an ES module build (e.g. spine-core-4.3.13.min.mjs). Without it, `@esotericsoftware/spine-core` is resolved
 *   from `searchFrom`.
 * @returns {Promise<{spine: object, version: string, source: string, kind: 'package'|'script'|'module', file: string}
 *   | {missing: string}>} `kind` and `file` say where a page can load the same runtime from.
 */
export async function loadOfficialRuntime({ target, runtime, searchFrom = [process.cwd()] }) {
  let folder;
  if (runtime) {
    const resolved = path.resolve(runtime);
    if (!fs.existsSync(resolved)) return { missing: 'no Spine runtime at ' + resolved };
    if (fs.statSync(resolved).isFile()) {
      const version = /(\d+\.\d+\.\d+)/.exec(path.basename(resolved))?.[1];
      if (!version) return { missing: 'name the runtime script with its version, e.g. spine-player-4.1.56.min.js' };
      if (minor(version) !== target) return { missing: 'the Spine runtime ' + version + ' is not ' + target };
      // An ES module build, such as spine-core's own dist/esm/spine-core.min.mjs, is imported as it is.
      if (/\.mjs$/i.test(resolved)) {
        const spine = await import(pathToFileURL(resolved).href);
        if (!spine.SkeletonJson || !spine.TextureAtlas)
          return { missing: 'the module does not export the Spine runtime' };
        return { spine, version, source: path.basename(resolved), kind: 'module', file: resolved };
      }
      const context = {};
      runInNewContext(fs.readFileSync(resolved, 'utf8'), context, { filename: resolved });
      if (!context.spine?.SkeletonJson || !context.spine?.TextureAtlas)
        return { missing: 'the script does not define a self-contained Spine runtime' };
      return { spine: context.spine, version, source: path.basename(resolved), kind: 'script', file: resolved };
    }
    folder = resolved;
  } else {
    for (const from of searchFrom) {
      try {
        const entry = createRequire(path.join(path.resolve(from), 'index.js')).resolve('@esotericsoftware/spine-core');
        folder = path.resolve(path.dirname(entry), '..');
        break;
      } catch {}
    }
    if (!folder) return { missing: 'no @esotericsoftware/spine-core ' + target + ' found; pass --spine-runtime' };
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  if (manifest.name !== '@esotericsoftware/spine-core')
    return { missing: folder + ' is not @esotericsoftware/spine-core' };
  if (minor(manifest.version) !== target) return { missing: 'spine-core ' + manifest.version + ' is not ' + target };
  const spine = await import(
    pathToFileURL(path.join(folder, manifest.module ?? manifest.main ?? 'dist/index.js')).href
  );
  return {
    spine,
    version: manifest.version,
    source: '@esotericsoftware/spine-core ' + manifest.version,
    kind: 'package',
    file: folder
  };
}

/** The runtime's own calls, which differ between 4.1 and 4.3. */
function api(spine) {
  const modern = typeof spine.Skeleton.prototype.setupPose === 'function';
  const apply = (animation, skeleton, last, time, events) =>
    modern
      ? animation.apply(skeleton, last, time, false, events, 1, spine.MixFrom.setup, false, false, false)
      : animation.apply(skeleton, last, time, false, events, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
  return {
    setup: skeleton => (modern ? skeleton.setupPose() : skeleton.setToSetupPose()),
    apply,
    world: skeleton => (modern ? skeleton.updateWorldTransform(spine.Physics.none) : skeleton.updateWorldTransform()),
    attachment: slot => (modern ? slot.appliedPose.attachment : slot.getAttachment()),
    alpha: (skeleton, slot, attachment) =>
      skeleton.color.a * (modern ? slot.appliedPose.color.a : slot.color.a) * (attachment.color?.a ?? 1),
    vertices(skeleton, slot, attachment) {
      if (attachment instanceof spine.RegionAttachment) {
        const out = new Float32Array(8);
        if (modern) attachment.computeWorldVertices(slot, attachment.getOffsets(slot.appliedPose), out, 0, 2);
        else attachment.computeWorldVertices(slot, out, 0, 2);
        return out;
      }
      const out = new Float32Array(attachment.worldVerticesLength);
      if (modern) attachment.computeWorldVertices(skeleton, slot, 0, out.length, out, 0, 2);
      else attachment.computeWorldVertices(slot, 0, out.length, out, 0, 2);
      return out;
    }
  };
}
function doubleArea(p, t, o) {
  const a = t[o] * 2,
    b = t[o + 1] * 2,
    c = t[o + 2] * 2;
  return (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
}

/**
 * Loads and plays a built rig with the official runtime. Fails on a load error, a non-finite or turned-over weighted
 * triangle, events that differ from the rig's, or a pose that MotionForge's preview would show differently.
 * @returns {object} the report written to qa/runtime.json.
 */
export function checkWithOfficialRuntime({ spine, version, source }, skeletonJson, atlasText) {
  const calls = api(spine);
  const atlas = new spine.TextureAtlas(atlasText);
  for (const page of atlas.pages) page.setTexture(new spine.FakeTexture({ width: page.width, height: page.height }));
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(
    JSON.stringify(skeletonJson)
  );
  const ours = createRig(skeletonJson, parseAtlas(atlasText));
  const size = Math.max(1, skeletonJson.skeleton?.width ?? 1, skeletonJson.skeleton?.height ?? 1);
  // MotionForge's preview solves curves exactly where the runtime approximates them: they agree within 1 % of the size.
  const tolerance = size * 0.01;
  const setupAreas = new Map();
  for (const draw of ours.pose({}).draws) {
    const areas = [];
    for (let o = 0; o < draw.triangles.length; o += 3) areas.push(doubleArea(draw.positions, draw.triangles, o));
    setupAreas.set(draw.slot + '\u0000' + draw.attachment, areas);
  }
  const clips = [];
  let passed = true;
  for (const animation of data.animations) {
    const times = [];
    for (let frame = 0; frame / SAMPLE_HZ < animation.duration - 1e-6; frame++) times.push(frame / SAMPLE_HZ);
    times.push(animation.duration);
    const row = {
      name: animation.name,
      duration: animation.duration,
      frames: times.length,
      nonFinite: 0,
      inverted: 0,
      attachmentDifferences: 0,
      worstPreviewDifference: 0
    };
    for (const time of times) {
      const skeleton = new spine.Skeleton(data);
      calls.setup(skeleton);
      calls.apply(animation, skeleton, time, time, null);
      calls.world(skeleton);
      const preview = new Map(ours.pose({ animation: animation.name, time }).draws.map(draw => [draw.slot, draw]));
      for (const slot of skeleton.slots) {
        const attachment = calls.attachment(slot);
        const mine = preview.get(slot.data.name);
        if (!(attachment instanceof spine.RegionAttachment || attachment instanceof spine.MeshAttachment)) {
          if (mine) row.attachmentDifferences++;
          continue;
        }
        const vertices = calls.vertices(skeleton, slot, attachment);
        if (!vertices.every(Number.isFinite)) row.nonFinite++;
        // The preview leaves out a slot at zero alpha; one the runtime shows is a difference.
        if (!mine) {
          if (calls.alpha(skeleton, slot, attachment) > 0) row.attachmentDifferences++;
          continue;
        }
        if (mine.attachment !== attachment.name) row.attachmentDifferences++;
        for (let i = 0; i < vertices.length; i++)
          row.worstPreviewDifference = Math.max(row.worstPreviewDifference, Math.abs(vertices[i] - mine.positions[i]));
        const areas = setupAreas.get(slot.data.name + '\u0000' + mine.attachment);
        if (areas && attachment instanceof spine.MeshAttachment)
          for (let t = 0, o = 0; o < mine.triangles.length; o += 3, t++) {
            const now = doubleArea(vertices, mine.triangles, o);
            if (Math.abs(areas[t]) > MINIMUM_DOUBLE_AREA && now / areas[t] < 0 && Math.abs(now) > MINIMUM_DOUBLE_AREA)
              row.inverted++;
          }
      }
    }
    const events = [];
    const skeleton = new spine.Skeleton(data);
    calls.setup(skeleton);
    calls.apply(animation, skeleton, -1, animation.duration, events);
    row.events = events.map(event => ({ name: event.data.name, time: Math.round(event.time * 1e4) / 1e4 }));
    const expected = ours
      .events({ animation: animation.name, from: -1, to: animation.duration })
      .map(event => event.name);
    row.eventsMatch = JSON.stringify(row.events.map(event => event.name)) === JSON.stringify(expected);
    row.passed =
      !row.nonFinite &&
      !row.inverted &&
      !row.attachmentDifferences &&
      row.eventsMatch &&
      row.worstPreviewDifference <= tolerance;
    if (!row.passed) passed = false;
    clips.push(row);
  }
  return {
    status: passed ? 'passed' : 'failed',
    runtime: source,
    version,
    spineHeader: skeletonJson.skeleton?.spine,
    sampleHz: SAMPLE_HZ,
    previewTolerance: tolerance,
    scope:
      'Loaded and posed by the official Spine runtime with placeholder textures: data, geometry and events. Pixels and the Spine Editor are checked separately.',
    bones: data.bones.length,
    slots: data.slots.length,
    clips
  };
}
