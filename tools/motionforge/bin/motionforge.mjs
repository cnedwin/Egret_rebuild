#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// MotionForge: character art and a plan in, a reviewed Spine-format skeleton out. Needs only Node 20 or newer.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildJob, checkCandidate, checkRelease, cutJob, frameCandidate, newJob, VERSION } from '../lib/job.mjs';
import { listPresets, readPreset } from '../lib/motion.mjs';

const usage = `MotionForge ${VERSION}

  motionforge new --name <id> --art <character.png> --output <job> [--brief <brief.md|.txt|.docx>]
                  [--parts <layers/manifest.json>] [--idle <rest clip>] [--spine 4.3|4.1]
  motionforge cut <job> [--output <folder>]
  motionforge build <job> [--output <candidate>] [--spine 4.3|4.1] [--spine-runtime <official runtime>]
  motionforge runtime-check <candidate> [--spine-runtime <official runtime>]
  motionforge frames <candidate> [--clip <name>] [--frames 5] [--mesh] [--output <file in the candidate>]
  motionforge release-check <candidate>
  motionforge presets

The art is a PNG with a transparent background. Keep jobs in your project, and run this script by its full path.

Spine 4.3 is the default output; 4.1 is kept for runtimes that need it. Every build is checked with the official
Spine runtime of its version: the @esotericsoftware/spine-core package installed in the job's folder, the folder you
run from or beside this tool (npm install @esotericsoftware/spine-core@4.3.13), or the one --spine-runtime (or the
MOTIONFORGE_SPINE_RUNTIME variable) names: a spine-core package folder, or a Spine Web Player script from a licensed
Spine distribution named with its version, such as spine-player-4.1.56.min.js. release-check refuses a candidate
that has not passed it; runtime-check checks one later without building it again.`;

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      art: { type: 'string' },
      brief: { type: 'string' },
      parts: { type: 'string' },
      output: { type: 'string' },
      idle: { type: 'string' },
      spine: { type: 'string' },
      'spine-runtime': { type: 'string' },
      clip: { type: 'string', multiple: true },
      frames: { type: 'string' },
      mesh: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  });
  const [command, target, ...rest] = positionals;
  if (values.help || !command) {
    console.log(usage);
    return 0;
  }
  if (rest.length) throw new Error('Unexpected arguments: ' + rest.join(' '));
  if (values.spine !== undefined && values.spine !== '4.3' && values.spine !== '4.1')
    throw new Error('--spine is 4.3 or 4.1');
  const runtime = values['spine-runtime'] && path.resolve(values['spine-runtime']);
  if (command === 'new') {
    if (!values.name || !values.art || !values.output) throw new Error('new needs --name, --art and --output');
    const job = newJob({
      name: values.name,
      art: path.resolve(values.art),
      brief: values.brief && path.resolve(values.brief),
      parts: values.parts && path.resolve(values.parts),
      output: path.resolve(values.output),
      idle: values.idle ?? 'idle',
      spine: values.spine ?? '4.3'
    });
    console.log(job);
    console.log(
      'Next: ' +
        (values.parts ? 'check the layers' : 'write cut-plan.json') +
        ', see them with "motionforge cut ' +
        values.output +
        '", write motion-brief.json, then build.'
    );
  } else if (command === 'cut') {
    if (!target) throw new Error('cut needs a job folder');
    const result = cutJob(path.resolve(target), path.resolve(values.output ?? path.join(target, 'cut')));
    console.log(JSON.stringify(result, null, 2));
    console.log(
      'Look at ownership.png: each part is tinted in its own colour.' +
        (result.islands.length
          ? ' Islands are pixels a part holds apart from its body; most belong to a neighbour.'
          : '')
    );
  } else if (command === 'build') {
    if (!target) throw new Error('build needs a job folder');
    const output = path.resolve(values.output ?? path.join(target, 'build'));
    const report = await buildJob(path.resolve(target), output, { spine: values.spine, spineRuntime: runtime });
    console.log(JSON.stringify({ candidate: output, ...report }, null, 2));
    console.log(
      report.officialRuntime.status === 'passed'
        ? 'Next: review the clips in ' +
            path.join(output, 'preview/official.html') +
            ' (the official runtime) and preview/index.html (mesh, frame by frame), or make captures with ' +
            '"motionforge frames"; record what you saw in qa/visual-review.json, then run release-check.'
        : 'Not yet checked with the official Spine runtime (' +
            report.officialRuntime.reason +
            '). Check it with "motionforge runtime-check ' +
            output +
            ' --spine-runtime <runtime>".'
    );
  } else if (command === 'runtime-check') {
    if (!target) throw new Error('runtime-check needs a candidate folder');
    const report = await checkCandidate(path.resolve(target), { spineRuntime: runtime });
    console.log(
      JSON.stringify({ officialRuntime: report.officialRuntime, officialPreview: report.officialPreview }, null, 2)
    );
  } else if (command === 'frames') {
    if (!target) throw new Error('frames needs a candidate folder');
    const frames = values.frames === undefined ? 5 : Number(values.frames);
    if (!Number.isInteger(frames) || frames < 1 || frames > 24) throw new Error('--frames is 1 to 24');
    console.log(
      JSON.stringify(
        frameCandidate(path.resolve(target), { clips: values.clip, frames, mesh: values.mesh, file: values.output }),
        null,
        2
      )
    );
  } else if (command === 'release-check') {
    if (!target) throw new Error('release-check needs a candidate folder');
    console.log(JSON.stringify(checkRelease(path.resolve(target))));
  } else if (command === 'presets') {
    for (const name of listPresets()) console.log(name.padEnd(10) + readPreset(name).description);
  } else throw new Error('Unknown command ' + command + '\n\n' + usage);
  return 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error('MotionForge: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
