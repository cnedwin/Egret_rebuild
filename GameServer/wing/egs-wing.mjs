// SPDX-License-Identifier: Apache-2.0
import { readCapabilities } from './capabilities.mjs';
import { readCapacity } from './capacity.mjs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { checkWingProject, creationSource, runEgs, verifyPublicBuild } from './health.mjs';
import { createWingPreview, launchPage } from './preview.mjs';

const usage = `node GameServer/wing/egs-wing.mjs [--egs <binary>] [--project <project>] <command>
  capabilities [--template buzzer|dribble|firefly|quest]  (local settings only, no project needed)
  capacity [--json]  (EGS_FLEET_PORT and EGS_ADMIN_KEY from the operator environment only)
  new <copy> [--template buzzer|dribble|firefly|quest | --description <text> | --design <json> | --brief <text>] [--players N] [--min-players M] [--teams 0|2]
  preview [--no-hold] [--record-dir <private-directory>] [--check] [--stdio]
  check [--record <private.egs>]
  compare <private.egs>
  build --output <new-directory>

Open the private launch page within two minutes. Use --no-hold to leave seats after p2 open.
请在两分钟内打开本机启动页，勿分享地址。可用 --no-hold 取消第 3 席起的本地代持。`;

async function preview(options, values) {
  const stopped = Promise.withResolvers();
  const stop = () => stopped.resolve();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  if (values.stdio) process.stdin.once('end', stop).resume();
  let session, launch;
  try {
    const health = values.check ? await checkWingProject(options) : undefined;
    session = await createWingPreview({
      ...options, recordDir: values['record-dir'], onlineChecks: health?.passed.length, holdSeats: !values['no-hold']
    });
    launch = await launchPage(session.url, Boolean(values['record-dir']));
    console.log(JSON.stringify({ url: launch.url, health }));
    const exit = await Promise.race([session.closed, stopped.promise]);
    if (exit && exit.code !== 0) throw new Error('EGS preview stopped unexpectedly');
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (values.stdio) process.stdin.off('end', stop).pause();
    launch?.dispose();
    await session?.dispose();
  }
}

async function main() {
  const string = { type: 'string' };
  const flag = { type: 'boolean' };
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      egs: string, project: string, template: string, description: string, design: string, brief: string, output: string,
      players: string, 'min-players': string, teams: string,
      record: string, 'record-dir': string, 'no-hold': flag, check: flag, stdio: flag, json: flag, help: flag
    }
  });
  if (values.help) return console.log(usage);
  if (positionals[0] === 'capacity') {
    if (positionals.length !== 1 || Object.keys(values).some(name => name !== 'json')) throw new Error(usage);
    return console.log(JSON.stringify(await readCapacity()));
  }
  const binary = values.egs ?? process.env.EGS_BIN ?? 'egs';
  if (positionals[0] === 'capabilities') {
    if (positionals.length !== 1 || Object.keys(values).some(name => !['egs', 'template'].includes(name))) throw new Error(usage);
    return console.log(JSON.stringify(await readCapabilities(binary, values.template)));
  }
  const options = {
    binary,
    project: values.project ?? fileURLToPath(new URL('../', import.meta.url))
  };
  const [command, path] = positionals;
  const accepted = {
    new: ['template', 'description', 'design', 'brief', 'players', 'min-players', 'teams'], preview: ['record-dir', 'check', 'stdio', 'no-hold'],
    check: ['record'], compare: [], build: ['output']
  };
  if (!Object.hasOwn(accepted, command)
      || Object.keys(values).some(name => !['egs', 'project', ...accepted[command]].includes(name))
      || positionals.length !== (['new', 'compare'].includes(command) ? 2 : 1)) throw new Error(usage);

  if (command === 'preview') return preview(options, values);
  let result;
  if (command === 'new') {
    const game = creationSource(values);
    if (!game) throw new Error(usage);
    for (const key of ['players', 'min-players', 'teams']) {
      if (values[key] === undefined) continue;
      if (!/^\d{1,2}$/.test(values[key])) throw new Error(usage);
      game.push('--' + key, values[key]);
    }
    result = await runEgs(options, ['new', path, ...game]);
  } else if (command === 'check') result = await checkWingProject({ ...options, record: values.record });
  else if (command === 'compare') result = await runEgs(options, ['replay', path, '--compare']);
  else {
    if (!values.output) throw new Error(usage);
    result = await runEgs(options, ['build', '--output', values.output]);
    verifyPublicBuild(values.output);
  }
  console.log(JSON.stringify(result));
}

try { await main(); }
catch (error) {
  // Argument parser errors can quote a rejected option or its value.
  const invalidArgs = typeof error.code === 'string' && error.code.startsWith('ERR_PARSE_ARGS_');
  console.error(JSON.stringify({ error: invalidArgs ? usage : error.message }));
  process.exitCode = 1;
}
