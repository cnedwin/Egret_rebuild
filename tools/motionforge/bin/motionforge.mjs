#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// MotionForge: character art and a plan in, a reviewed Spine-format skeleton out. Needs only Node 20 or newer.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildJob, checkRelease, newJob, VERSION } from '../lib/job.mjs';
import { listPresets } from '../lib/motion.mjs';

const usage = `MotionForge ${VERSION}

  motionforge new --name <id> --art <character.png> [--brief <brief.md|.txt|.docx>] --output <job> [--idle idle] [--spine 4.3|4.1]
  motionforge build <job> [--output <candidate>] [--spine 4.3|4.1] [--spine-runtime <spine-core folder | runtime .js>]
  motionforge release-check <candidate>
  motionforge presets

Spine 4.3 is the default output; 4.1 is kept for runtimes that need it. Every build is checked with the official
Spine runtime of its version: the installed @esotericsoftware/spine-core, or the one --spine-runtime (or the
MOTIONFORGE_SPINE_RUNTIME variable) names. release-check refuses a candidate that has not passed it.`;

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      art: { type: 'string' },
      brief: { type: 'string' },
      output: { type: 'string' },
      idle: { type: 'string' },
      spine: { type: 'string' },
      'spine-runtime': { type: 'string' },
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
  if (command === 'new') {
    if (!values.name || !values.art || !values.output) throw new Error('new needs --name, --art and --output');
    console.log(
      newJob({
        name: values.name,
        art: path.resolve(values.art),
        brief: values.brief && path.resolve(values.brief),
        output: path.resolve(values.output),
        idle: values.idle ?? 'idle',
        spine: values.spine ?? '4.3'
      })
    );
  } else if (command === 'build') {
    if (!target) throw new Error('build needs a job folder');
    const output = path.resolve(values.output ?? path.join(target, 'build'));
    const report = await buildJob(path.resolve(target), output, {
      spine: values.spine,
      spineRuntime: values['spine-runtime'] && path.resolve(values['spine-runtime'])
    });
    console.log(JSON.stringify({ candidate: output, ...report }, null, 2));
  } else if (command === 'release-check') {
    if (!target) throw new Error('release-check needs a candidate folder');
    console.log(JSON.stringify(checkRelease(path.resolve(target))));
  } else if (command === 'presets') {
    console.log(listPresets().join('\n'));
  } else throw new Error('Unknown command ' + command + '\n\n' + usage);
  return 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error('MotionForge: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
