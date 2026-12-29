// SPDX-License-Identifier: Apache-2.0
// Stands in for the commands that a migration runs: `study`, `rewrite` and `review`. A test copies it into a folder of
// its own. What the old game holds stands there in `world.json`, and every call goes into `calls.jsonl`. The one that
// writes the folder `world.hang` begins and never ends, and `world.refuses` holds the last words of one that stops.
import fs from 'node:fs';
import path from 'node:path';

const [name, ...args] = process.argv.slice(2),
  beside = path.dirname(process.argv[1]),
  world = JSON.parse(fs.readFileSync(path.join(beside, 'world.json'), 'utf8')),
  log = path.join(beside, 'calls.jsonl'),
  calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').slice(0, -1).map(JSON.parse) : [],
  all = flag => args.flatMap((one, n) => (one === `--${flag}` ? [args[n + 1]] : [])),
  [out] = all('out'),
  hangs = world.hang === path.basename(out),
  ways = all('steps').map(one => path.basename(one, '.mjs')),
  write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    fs.writeFileSync(path.join(out, file), typeof content === 'string' ? content : JSON.stringify(content));
  },
  fail = (message, code) => {
    console.error(JSON.stringify({ diagnostic: { message, code } }));
    process.exit(1);
  };

const commands = {
  /** The exploration finds `world.ways`. `world.reaches` says which ways run the things of a file. */
  study() {
    const played = all('explore').length ? [...world.ways, ...ways] : ways,
      units = world.plan.files.map(({ source, kinds, classes, things }) => ({
        ...{ id: source, file: source, kind: kinds[0], class: classes[0], skins: [] },
        does: Array.from({ length: things }, (_, n) => {
          const by = played.filter(way => (world.reaches[source] ?? world.ways).includes(way));
          return { id: `${n + 1} rule`, what: 'does it', ran: by.length > 0, ...(by.length && { by }) };
        })
      })),
      things = units.flatMap(one => one.does),
      failures = played.filter(way => world.stops?.includes(way)).map(way => `${way}: Error: No "Buy" at 1,1`);
    if (all('explore').length)
      for (const way of world.ways) write(`steps/${way}.mjs`, 'export default async game => game.step(1);\n');
    for (const way of played) write(`pictures/${way}.png`, 'old');
    if (world.skins) write('skins.json', world.skins);
    write('ledger.json', {
      ...{ units, skins: [], page: { 'content-width': 720, 'content-height': 1280 } },
      ...(all('explore').length && { explored: world.explored }),
      play: { scenes: played.map(way => ({ name: `${way}: home`, picture: `pictures/${way}.png` })), errors: [], failures }
    });
    return {
      ...{ units: units.length, does: things.length, ran: things.filter(one => one.ran).length, skins: 0 },
      ...{ notes: world.notes ?? [], absent: world.absent ?? [], isScrambled: world.isScrambled, build: world.build },
      ...(all('explore').length && { explored: world.explored }),
      failures
    };
  },
  rewrite() {
    const entry = things => ({
      ...{ at: '', status: '', note: '' },
      does: Object.fromEntries(
        Array.from({ length: things }, (_, n) => [`${n + 1} rule`, { at: '', status: '', note: '' }])
      )
    });
    write('wing.project.json', { id: 'game', name: 'Game' });
    write('design/ledger.json', {
      ...{ about: '', differences: {} },
      units: Object.fromEntries(world.plan.files.map(({ source, things }) => [source, entry(things)]))
    });
    write('design.md', '# Game\n');
    write('.gitignore', 'types/\n');
    write('design/plan.json', { ...world.plan, kept: [] });
    return { id: 'game' };
  },
  /** `world.differs` says of a way how many comparisons find it the same, and how many after them find it different. */
  review() {
    const list = ways.map(way => {
        const before = calls.filter(one => one.name === 'review' && one.ways.includes(way)).length,
          [same, different] = world.differs?.[way] ?? [Infinity, 0];
        return {
          ...{ name: `${way}: home`, steps: way, file: `${way}-home`, share: 0.5 },
          status: before >= same && before < same + different ? 'different' : 'same'
        };
      }),
      count = status => list.filter(one => one.status === status).length;
    for (const { file } of list) for (const side of ['old', 'new']) write(`${side}-${file}.png`, side);
    write('review.txt', 'Result.\n');
    // One course for each way, and one more that tells which comparison this was.
    const course = { steps: path.basename(out), places: [] };
    write('courses.json', Object.fromEntries([...ways, path.basename(out)].map(way => [way, course])));
    write('review.json', {
      backend: all('backend')[0] === 'webgl2' ? 'WebGL 2' : 'WebGPU',
      screens: { same: count('same'), close: 0, different: count('different'), missing: 0, explained: 0, list },
      ...{ sounds: { status: 'same', notes: [] }, states: [], shaders: [], ledger: { unfinished: [] } },
      ...{ failures: { old: [], new: [] }, errors: { old: [], new: [] } }
    });
    return {};
  }
};

// Like the real ones, they write into a new folder alone, and `rewrite` into an empty one as well.
if (fs.existsSync(out) && (name !== 'rewrite' || fs.readdirSync(out).length))
  fail(`${name}: The output folder exists. Name a new one.`);
if (world.refuses?.[name]) fail(...world.refuses[name]);
if (hangs) write('half.txt', 'half');
fs.appendFileSync(
  log,
  `${JSON.stringify({
    ...{ name, ways, out: path.basename(out), shaders: !args.includes('--no-shaders') },
    ...{ view: all('view')[0], density: all('density')[0], backend: all('backend')[0] },
    ...(args.includes('--turned') && { turned: true })
  })}\n`
);
if (hangs) setInterval(() => {}, 1000);
else console.log(JSON.stringify(commands[name]()));
