// SPDX-License-Identifier: Apache-2.0
/**
 * Stands in for Egret Migrate in Wing's tests: the commands Wing runs, with the flags, the files and the reports of the
 * real one, and no browser. `stand-in.json` in the old project says how it should go:
 *
 * - `stops`: what keeps the old game from being played, as `study` reports it, unless `--classic-modules` is given;
 * - `hang`: a command that never ends by itself;
 * - `fail`: a command that ends with an error;
 * - `screens`: what `review` finds, by the name of each screen, for one comparison after another.
 *
 * `STAND_IN_MIGRATE_LOG` names a file that every call is added to.
 */
import fs from 'node:fs';
import path from 'node:path';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const [command, ...rest] = process.argv.slice(2);
const flags = { steps: [] };
for (let index = 0; index < rest.length; index += 2) {
  const name = rest[index].replace(/^--/, '');
  if (name === 'steps') flags.steps.push(rest[index + 1]);
  else flags[name] = rest[index + 1];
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
/** Does what the old project asks for in place of the command's work. */
async function asAsked({ hang, fail }) {
  if (fail === command) refuse('STAND_IN_FAILED', 'The stand-in was told to fail.');
  if (hang !== command) return;
  log({ hanging: true });
  await new Promise(resolve => setTimeout(resolve, 60_000));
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
  read(path.join(flags.study, 'ledger.json'));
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
    found = flags.steps.length
      ? (asked.screens?.at(Math.min(turn, asked.screens.length) - 1) ?? { start: 'same' })
      : {},
    list = Object.entries(found).map(([name, status]) => ({
      name,
      status,
      file: name,
      mark: `diff-${name}.png`,
      words: []
    })),
    units = Object.values(read(path.join(flags.project, 'design/ledger.json')).units),
    entries = units.flatMap(unit => [unit, ...Object.values(unit.does)]),
    open = entries.filter(entry => !entry.status).length,
    count = status => list.filter(one => one.status === status).length,
    bad = count('different') + count('missing'),
    status = !list.length ? 'not compared' : bad ? 'different' : count('close') ? 'close' : 'same',
    ledger = { status: open ? 'incomplete' : 'complete', units: units.length, does: 1, unfinished: [] };
  await asAsked(asked);
  say(`Judging ${list.length} screens`);
  for (const { name } of list)
    for (const kind of ['old', 'new', 'diff']) write(path.join(flags.out, `${kind}-${name}.png`), PIXEL);
  const screens = Object.fromEntries(
    ['same', 'close', 'explained', 'different', 'missing'].map(one => [one, count(one)])
  );
  write(path.join(flags.out, 'review.json'), {
    ...{ status, ledger, screens: { ...screens, list }, failures: { old: [], new: [], again: [] } },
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
