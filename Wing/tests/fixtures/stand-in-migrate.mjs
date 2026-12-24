// SPDX-License-Identifier: Apache-2.0
/**
 * Stands in for Egret Migrate in Wing's tests: the commands Wing runs, with the flags, the files and the reports of the
 * real one, and no browser. `stand-in.json` in the old project says how it should go:
 *
 * - `stops`: what keeps the old game from being played, as `study` reports it, unless `--classic-modules` is given;
 * - `hang`: a command that never ends by itself;
 * - `fail`: a command that ends with an error, and with `times` only that often;
 * - `screens`: what `review` finds of a screen by its name, for one comparison after another; `same` where it says
 *   nothing. The screens are those that the steps files take, which are played with a player that only counts.
 *
 * `STAND_IN_MIGRATE_LOG` names a file that every call is added to.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const [command, ...rest] = process.argv.slice(2);
const flags = { steps: [] };
while (rest.length) {
  const [, name, given] = /^--([\w-]+)(?:=(.*))?$/s.exec(rest.shift()),
    value = given ?? rest.shift();
  if (name === 'steps') flags.steps.push(value);
  else flags[name] = value;
}
const log = entry =>
  process.env.STAND_IN_MIGRATE_LOG &&
  fs.appendFileSync(process.env.STAND_IN_MIGRATE_LOG, JSON.stringify({ command, ...entry }) + '\n');
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2));
};
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const say = line => process.stderr.write(line + '\n');
const report = (value, code = 0) => {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n', () => process.exit(code));
};
const refuse = (code, message) => {
  say(JSON.stringify({ status: 'failed', diagnostic: { code, message } }));
  process.exit(1);
};
const settings = folder => {
  try {
    return read(path.join(folder, 'stand-in.json'));
  } catch {
    return {};
  }
};

log({
  flags,
  cwd: process.cwd(),
  env: Object.keys(process.env).filter(name => /^(EGRET_MIGRATE_|NODE_TEST)/.test(name))
});
process.on('SIGTERM', () => {
  log({ closed: true });
  process.exit(143);
});
/** How often this command was called, this call among them. */
const called = () =>
  fs
    .readFileSync(process.env.STAND_IN_MIGRATE_LOG, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
    .filter(call => call.command === command && call.flags).length;
/** Does what the old project asks for in place of the command's work. */
async function asAsked({ hang, fail, times }) {
  if (times && called() > times) return;
  if (fail === command) refuse('STAND_IN_FAILED', 'The stand-in was told to fail.');
  if (fail === `${command} breaks off`) throw new TypeError('The stand-in broke off.');
  if (hang !== command) return;
  log({ hanging: true, pid: process.pid });
  await new Promise(resolve => setTimeout(resolve, 60_000));
}

/** A player for steps files that plays nothing: it answers every call, and notes the names of the pictures. */
function countingPlayer(name, shot, failures) {
  const player = {
    name,
    shot: async label => void shot(label),
    find: async () => ({ place: [10, 20], away: (x, y) => [10 + 2 * x, 20 + 2 * y] }),
    evaluate: async expression => (0, eval)(expression),
    state: async (_, expression) => (0, eval)(expression),
    async part(label, run) {
      await run().catch(error => failures[name].push(`${label}: ${error.message}`));
    }
  };
  for (const call of ['step', 'wait', 'targets', 'reload', 'resize', 'scene', 'shows', 'until', 'gone'])
    player[call] = async () => true;
  for (const call of ['tapOn', 'dragOn', 'tap', 'drag', 'press', 'down', 'move', 'up']) player[call] = async () => {};
  return player;
}

const UNITS = [
  { id: 'src/Main.ts', does: [{ id: '4 tap', what: 'adds a tap listener' }] },
  { id: 'src/Rules.ts', does: [] }
];

if (command === 'doctor') {
  const ready = { ready: true, needs: [] };
  report({ commands: { study: ready, rewrite: ready, review: ready } });
} else if (command === 'study') {
  const asked = settings(flags.source),
    stops = flags['classic-modules'] ? [] : [...(asked.stops ?? [])];
  if (fs.existsSync(flags.out)) refuse('STUDY_OUTPUT', `There is already a folder ${flags.out}.`);
  if (!fs.existsSync(flags.executable)) stops.push({ code: 'COMPARE_BROWSER', message: 'The browser did not start.' });
  const names = stops.length ? [] : ['000-start', '001-menu', ...flags.steps.map((_, index) => `steps-${index + 1}`)];
  if (names.length) say('Playing by itself (1 of 1)');
  for (const name of names) write(path.join(flags.out, 'pictures', name + '.png'), PIXEL);
  await asAsked(asked);
  write(path.join(flags.out, 'ledger.json'), {
    units: UNITS,
    play: { scenes: names.map(name => ({ name, picture: `pictures/${name}.png` })) }
  });
  write(path.join(flags.out, 'original/web/index.html'), '<script>oldGame()</script>');
  report(
    {
      status: stops.length ? 'incomplete' : 'studied',
      out: flags.out,
      stops,
      notes: [],
      ...{ units: UNITS.length, does: 1, ran: names.length ? 1 : 0, notRun: 0, skins: 1, resources: 1, outside: [] },
      failures: []
    },
    stops.length ? 1 : 0
  );
} else if (command === 'rewrite') {
  if (fs.existsSync(flags.out)) refuse('REWRITE_OUTPUT', `There is already a folder ${flags.out}.`);
  const { scenes } = read(path.join(flags.study, 'ledger.json')).play;
  await asAsked(settings(flags.source));
  const { id, title, out } = flags,
    empty = () => ({ at: '', status: '', note: '' }),
    size = { width: 720, height: 1280 };
  write(path.join(out, 'wing.project.json'), {
    ...{ id, title, subtitle: '', mode: '2d', aspect: '9:16', ...size, genre: 'casual', brief: '', controls: '' },
    ...{ engineVersion: '7.5.0', engine: '7.5.0', revision: 1 }
  });
  write(path.join(out, 'wing.game.json'), { title, subtitle: '', controls: '', genre: 'casual', slots: [] });
  write(path.join(out, 'slots.json'), { slots: [] });
  write(path.join(out, 'tuning.json'), { schemaVersion: 1, parameters: [] });
  write(path.join(out, 'game.mjs'), "import './src/main.ts';\n");
  write(
    path.join(out, 'src/main.ts'),
    "import { wingPlay } from '@egret/wing/runtime';\nawait wingPlay({ width: 720, height: 1280, setup() {} });\n"
  );
  write(path.join(out, 'design.md'), `# ${title}\n`);
  write(path.join(out, 'design/how.md'), '# How to rewrite the game\n');
  write(path.join(out, 'design/original/src/Main.ts'), 'class Main {}\n');
  for (const { name } of scenes) write(path.join(out, `design/original/screens/${name}.jpg`), PIXEL);
  write(path.join(out, 'design/ledger.json'), {
    schemaVersion: 1,
    differences: {},
    units: Object.fromEntries(
      UNITS.map(unit => [
        unit.id,
        { ...empty(), does: Object.fromEntries(unit.does.map(one => [one.id, { what: one.what, ...empty() }])) }
      ])
    )
  });
  report({
    ...{ out, id, title, stage: '720x1280', slots: 3, skins: 2, controls: 1, tables: 1, actors: [] },
    ...{ modules: { kept: ['src/Rules.ts'], anew: ['src/Main.ts'] }, libraries: [], left: [], problems: [] }
  });
} else if (command === 'review') {
  if (fs.existsSync(flags.out)) refuse('REVIEW_OUTPUT', `There is already a folder ${flags.out}.`);
  const { source } = read(path.join(flags.study, '../import.json')),
    asked = settings(source),
    turn = Number(path.basename(flags.out).split('-').at(-1)),
    failures = { old: [], new: [], again: [] },
    shots = new Set();
  await asAsked(asked);
  for (const [index, file] of flags.steps.entries()) {
    const steps = await import(pathToFileURL(file).href),
      name = path.basename(file, '.mjs');
    say(`Playing ${name} (${index + 1} of ${flags.steps.length})`);
    for (const side of ['old', 'new'])
      await steps
        .default(countingPlayer(side, label => shots.add(label), failures))
        .catch(error => failures[side].push(`${name}: ${error.message}`));
  }
  const found = asked.screens?.at(Math.min(turn, asked.screens.length) - 1) ?? {},
    list = [...shots].map(name => ({
      name,
      status: found[name] ?? 'same',
      file: name,
      mark: `diff-${name}.png`,
      words: []
    })),
    units = read(path.join(flags.project, 'design/ledger.json')).units,
    unfinished = UNITS.flatMap(({ id, does }) =>
      units[id]?.status === 'dropped'
        ? []
        : [[units[id], { unit: id }], ...does.map(one => [units[id]?.does[one.id], { unit: id, thing: one.id }])]
    ).flatMap(([entry, where]) =>
      !entry?.status ? [{ ...where, why: 'empty' }] : entry.at ? [] : [{ ...where, why: 'no place' }]
    ),
    open = unfinished.length,
    count = status => list.filter(one => one.status === status).length,
    bad = count('different') + count('missing') + failures.old.length + failures.new.length,
    status = !flags.steps.length ? 'not compared' : bad ? 'different' : count('close') ? 'close' : 'same',
    ledger = { status: open ? 'incomplete' : 'complete', units: UNITS.length, does: 1, unfinished };
  say(`Judging ${list.length} screens`);
  // As the tool does, a screen is also kept a little later, which its report does not show.
  for (const { name } of list)
    for (const file of ['old', 'new', 'diff'].map(kind => `${kind}-${name}`).concat(`old-${name}_9`, `new-${name}_9`))
      write(path.join(flags.out, `${file}.png`), PIXEL);
  const screens = Object.fromEntries(
    ['same', 'close', 'explained', 'different', 'missing'].map(one => [one, count(one)])
  );
  write(path.join(flags.out, 'review.json'), {
    ...{ status, ledger, screens: { ...screens, list }, failures },
    ...(flags.steps.length && { view: `${flags.view ?? '720x1280'}@${flags.density ?? 1}` }),
    ...{ errors: { old: [], new: [] }, sounds: { status: 'same', notes: [] }, states: [] }
  });
  write(path.join(flags.out, 'review.txt'), `status: ${status}\nledger: ${ledger.status}, ${open} open\n`);
  write(
    path.join(flags.out, 'index.html'),
    '<!doctype html><html lang="en"><script>document.title</script>report</html>'
  );
  report(
    { status, out: flags.out, screens, ledger: { ...ledger, open } },
    status === 'different' || status === 'not compared' || open ? 1 : 0
  );
} else refuse('CLI_COMMAND', `There is no command ${command}.`);
