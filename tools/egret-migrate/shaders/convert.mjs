// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the shaders of a classic game as files of the new project. The source stays as it was: `CustomFilter` of
 * `@egret/engine/shader2d` runs it, so the picture is the one of the original. A comment in each file shows the same
 * shader begun with `createShader2D`, for whoever wants to go on from there.
 */
import { takesShader } from './compiler.mjs';
import { judgeShader } from './verdict.mjs';
import { evidenceOf } from './evidence.mjs';

/** The module of the engine that runs shaders of the game. */
export const SHADER_ENTRY = '@egret/engine/shader2d';

const words = text =>
  text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z\d]+/)
    .filter(Boolean)
    .map(one => one.toLowerCase());
const DULL = new Set([
    'new',
    'create',
    'make',
    'get',
    'build',
    'add',
    'set',
    'filter',
    'filters',
    'shader',
    'custom',
    'my',
    'this'
  ]),
  DULL_NAMES =
    /^(?:constructor|on\w*|init\w*|open|start|show|update|main|run|childrenCreated|createChildren|createGameScene|run\w*|partAdded)$/i;

/** A short name for a filter: what its function or its class is called, without the words that say nothing. */
function nameFor(about) {
  const telling = text => words(text ?? '').filter(one => !DULL.has(one) && !/^\d+$/.test(one));
  if (!about) return 'effect';
  const method = about.method && !DULL_NAMES.test(about.method) ? telling(about.method) : [],
    holder = telling(about.holder?.replace(/\d+$/, '')),
    owner = telling(about.extended ?? about.class ?? '').filter(
      (one, i, all) => all.length < 2 || !/^(?:view|panel|scene|utils?)$/.test(one)
    );
  const found = about.extended ? owner : method.length ? method : [...owner, ...holder];
  return (found.length ? found : ['effect']).slice(0, 4).join('-').replace(/^(\d)/, 'n$1');
}

const sameText = text => text.replaceAll('\r\n', '\n').trim();

/**
 * One entry for every source: what stands in several places of the code, or is worn by several objects, is one shader.
 * `found` are the filters of `findFilters`, `seen` those of `gatherShaders`; either may be empty.
 */
export function combineShaders(found, seen = []) {
  const entries = [],
    left = new Set(seen),
    byText = new Map();
  const keyOf = (vertex, fragment) => `${sameText(vertex)}\0${sameText(fragment)}`;
  const add = (about, vertex, fragment, run) => {
    const key = vertex && fragment && keyOf(vertex.text, fragment.text),
      held = key && byText.get(key);
    if (held) {
      if (about) held.places.push(about);
      held.run ??= run;
      return;
    }
    const entry = { places: about ? [about] : [], vertex, fragment, run };
    entries.push(entry);
    if (key) byText.set(key, entry);
  };
  const open = [];
  for (const about of found) {
    const { vertex, fragment } = about;
    if (vertex.why || fragment.why) {
      open.push(about);
      continue;
    }
    const run = seen.find(one => keyOf(one.vertex, one.fragment) === keyOf(vertex.text, fragment.text));
    if (run) left.delete(run);
    add(about, vertex, fragment, run);
  }
  // What the code did not tell, the run does: a source with the same uniforms, which no other filter explains.
  for (const about of open) {
    const names = Object.keys(about.uniforms),
      own = [...left].filter(one => {
        const given = Object.keys(one.samples[0]?.values ?? {});
        return names.every(name => given.includes(name)) && (names.length > 0 || given.length === 0);
      }),
      matching = own.filter(one =>
        ['vertex', 'fragment'].every(side => about[side].why || sameText(about[side].text) === sameText(one[side]))
      );
    if (!matching.length) add(about, undefined, undefined, undefined);
    for (const run of matching) {
      left.delete(run);
      const textOf = side => (about[side].why ? { text: run[side], marks: [] } : about[side]);
      add(about, textOf('vertex'), textOf('fragment'), run);
    }
  }
  for (const run of left) add(undefined, { text: run.vertex, marks: [] }, { text: run.fragment, marks: [] }, run);
  const taken = new Set();
  return entries.map(({ places, vertex, fragment, run }) => {
    const [about] = places,
      evidence = run && evidenceOf(run),
      base = nameFor(about);
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
    taken.add(name);
    const uniforms = Object.assign({}, ...places.map(one => one.uniforms).reverse()),
      {
        status,
        notes,
        uniforms: types,
        vertex: corner,
        still
      } = judgeShader({
        ...{ about, run: evidence, vertex, fragment },
        // Several places may begin with other numbers; the first one gives those that nobody names.
        uniforms: Object.fromEntries(Object.entries(uniforms).filter(([, value]) => value !== null))
      });
    return {
      ...{ name, status, notes },
      places: places.map(({ vertex: _, fragment: __, inner, startsAt, ...one }) => one),
      ...{ uniforms: types, corner, ...(still && { still }) },
      ...{ vertex: vertex?.text, fragment: fragment?.text },
      ...(evidence && { run: evidence }),
      ...(run?.png && { png: run.png })
    };
  });
}

const PARTS = ['x', 'y', 'z', 'w'],
  sizeOf = type => Number(/vec(\d)/.exec(type)?.[1] ?? 1);
/** What the code of the game writes for a uniform of a type. */
function typeText(type) {
  if (/^mat/.test(type)) return 'number[]';
  if (type === 'bool') return 'boolean';
  if (sizeOf(type) > 1)
    return `{ ${PARTS.slice(0, sizeOf(type))
      .map(one => `${one}: number`)
      .join('; ')} }`;
  return 'number';
}
function usualValue(type, given) {
  if (/^mat(\d)/.test(type)) {
    const size = Number(type[3]);
    return Array.isArray(given) && given.length === size * size
      ? given
      : Array.from({ length: size * size }, (_, i) => Number(i % (size + 1) === 0));
  }
  if (type === 'bool') return Boolean(given);
  const size = sizeOf(type);
  if (size > 1) return Object.fromEntries(PARTS.slice(0, size).map(one => [one, given?.[one] ?? 0]));
  return typeof given === 'number' ? given : 0;
}
const OWN_NAMES = new Set([
  'time',
  'source',
  'screen',
  'pixelSize',
  'localPosition',
  'screenUv',
  'uv',
  'color',
  'position'
]);
const NAME = /^[A-Za-z_$][\w$]*$/,
  keyText = name => (NAME.test(name) ? name : JSON.stringify(name));
const valueText = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? `{ ${Object.entries(value)
        .map(([name, one]) => `${keyText(name)}: ${one}`)
        .join(', ')} }`
    : JSON.stringify(value);
const inTemplate = text => text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
const tidy = value => Number(value.toPrecision(6));

/** The steps of a number that goes on by a fixed one, with where it begins again, or nothing for all else. */
export function stepsOf(entry, frameRate) {
  const steps = [],
    changes = entry.places[0]?.changes ?? [];
  for (const one of changes) {
    if (!/^[+-]=$/.test(one.how) || one.by === undefined || one.loose) continue;
    const name = one.member ? `${one.name}.${one.member}` : one.name;
    // One that goes there and back has more to it than a step.
    if (steps.some(two => two.name === name)) {
      steps.find(two => two.name === name).isMore = true;
      continue;
    }
    const by = one.how === '-=' ? -one.by : one.by,
      move = entry.run?.moves[name],
      // Two steps in one frame, or a step in every second frame: the run knows better how fast it went.
      isTimed = one.clock === 'time' || move?.clock === 'time',
      perSecond = move?.by && move.ms ? (move.by / move.ms) * 1000 : by * frameRate;
    if (isTimed || one.clock === 'timer') continue;
    steps.push({
      ...{ name, by, perSecond: tidy(perSecond), at: `${one.file}:${one.line}` },
      ...(one.limit && { limit: one.limit })
    });
  }
  return steps.filter(one => !one.isMore);
}

const camel = name => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase()),
  pascal = name => camel(name).replace(/^\w/, letter => letter.toUpperCase());

/** The body of `main` as `createShader2D` takes it, where the source is simple enough to be shown so. */
function newerText(entry, values) {
  const uniforms = Object.entries(entry.uniforms).filter(([, type]) => /^(?:float|vec[234])$/.test(type)),
    body = /\bvoid\s+main\s*\(\s*(?:void)?\s*\)\s*\{([^]*)\}\s*$/.exec(entry.fragment.trim())?.[1];
  if (uniforms.length !== Object.keys(entry.uniforms).length || body === undefined) return undefined;
  // `createShader2D` has some names for itself, such as `time`.
  const renamed = new Map(uniforms.filter(([name]) => OWN_NAMES.has(name)).map(([name]) => [name, `${name}Now`]));
  const lines = [...renamed]
    .reduce((text, [from, to]) => text.replace(new RegExp(`(?<![.\\w])${from}\\b`, 'g'), to), body)
    .replace(/\btexture2D\s*\(\s*uSampler\b/g, 'texture(source')
    .replace(/\bvTextureCoord\b/g, 'uv')
    .replace(/\buTextureSize\b/g, '(1.0 / pixelSize)')
    .replace(/\s*\*\s*vColor\b(?!\.)/g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !/^vec2\s+uv\s*=\s*uv(?:\.xy)?\s*;$/.test(line));
  const text = lines.join('\n');
  if (/\bvColor\b|\bgl_FragCoord\b|\breturn\b/.test(text)) return undefined;
  const newer = {
    uniforms: uniforms.map(([name, type]) => {
      const value = values.find(([one]) => one === name)[1];
      return [renamed.get(name) ?? name, { type, value: typeof value === 'object' ? Object.values(value) : value }];
    }),
    lines: ['vec4 result = vec4(0.0);', ...text.replace(/\bgl_FragColor\b/g, 'result').split('\n'), 'return result;']
  };
  // Only what the engine takes is shown.
  const fragment = `vec4 customFragment(vec4 color, vec2 uv) {\n${newer.lines.join('\n')}\n}`;
  return takesShader({
    name: entry.name,
    alpha: 'premultiplied',
    uniforms: Object.fromEntries(newer.uniforms),
    fragment
  })
    ? newer
    : undefined;
}

/**
 * A file of the new project for one shader, or nothing where its source is not known.
 * @param entry one of `combineShaders`. @param say `(english, chinese) => text`.
 */
export function shaderFile(entry, { frameRate = 60, say = english => english } = {}) {
  if (!entry.fragment) return undefined;
  const Name = pascal(entry.name),
    isKept = Boolean(entry.corner?.kept) || entry.corner?.kind === 'refused',
    begins = Object.assign({}, ...entry.places.map(one => one.uniforms).reverse()),
    types = Object.entries(entry.uniforms),
    values = types.map(([name, type]) => [name, usualValue(type, begins[name] ?? entry.run?.begins[name])]),
    steps = stepsOf(entry, frameRate),
    padding = entry.run?.padding || (typeof entry.places[0]?.padding === 'number' && entry.places[0].padding) || 0,
    places = entry.places.map(one => `${one.file}:${one.line}`),
    worn = [
      ...new Set([
        ...(entry.run?.worn ?? []).map(one => one.name ?? one.class),
        ...entry.places.flatMap(one => one.worn.map(two => two.on))
      ])
    ];
  const drawn = entry.run && Object.keys(entry.run.ways);
  const head = [
    say(
      places.length
        ? `The shader of \`${places.join('`, `')}\` in the original, with its source as it was.`
        : 'A shader that the original put together while it ran, with its source as it was.',
      places.length
        ? `原作 \`${places.join('`、`')}\` 的着色器，源码保持原样。`
        : '原作运行时拼出来的着色器，源码保持原样。'
    ),
    ...(worn.length
      ? [
          say(
            `The original put it on \`${worn.slice(0, 4).join('`, `')}\`.`,
            `原作把它用在 \`${worn.slice(0, 4).join('`、`')}\` 上。`
          )
        ]
      : []),
    ...(drawn?.length
      ? [
          say(
            drawn.includes('direct')
              ? 'Egret 5 drew the object straight with it.'
              : 'Egret 5 painted the object as one picture first, and drew that with it.',
            drawn.includes('direct') ? '白鹭 5 直接用它画对象。' : '白鹭 5 先把对象画成一张图，再用它画这张图。'
          )
        ]
      : []),
    ...entry.notes
      .filter(one => one.level !== 'info')
      .map(one => {
        const at = one.file ? `${one.file}:${one.line}` : '',
          inside = one.shaderLine ? say(`line ${one.shaderLine} of the shader`, `着色器第 ${one.shaderLine} 行`) : '',
          where = [at, inside].filter(Boolean).join(say(', ', '，'));
        return `${one.level === 'manual' ? say('TO DO', '要改写') : say('LOOK', '留意')} ${one.code}${where ? ` (${where})` : ''}: ${say(one.reason.en, one.reason.zh)} ${say(one.next.en, one.next.zh)}`;
      })
  ];
  const lines = [
    '/**',
    ...head.map(one => ` * ${one.replaceAll('*/', '* /')}`),
    ' */',
    `import { CustomFilter } from '${SHADER_ENTRY}';`,
    ''
  ];
  if (isKept) lines.push(`const VERTEX = \`${inTemplate(entry.vertex)}\`;`, '');
  lines.push(`const FRAGMENT = \`${inTemplate(entry.fragment)}\`;`, '');
  if (types.length) {
    lines.push(
      `/** ${say('Set these at any time; the next frame shows them.', '随时可以改，下一帧生效。')} */`,
      `export type ${Name}Uniforms = {`,
      ...types.map(([name, type]) => `  ${keyText(name)}: ${typeText(type)};`),
      '};',
      '',
      `/** ${say('What the original begins with.', '原作的初始值。')} */`,
      `const begins = (): ${Name}Uniforms => ({`,
      ...values.map(([name, value], i) => `  ${keyText(name)}: ${valueText(value)}${i < values.length - 1 ? ',' : ''}`),
      '});',
      ''
    );
  } else lines.push(`export type ${Name}Uniforms = Record<string, never>;`, '');
  lines.push(
    `export type ${Name}Filter = CustomFilter & { readonly uniforms: ${Name}Uniforms };`,
    '',
    `/** ${say('A filter for `node.filters`. Every object that is to move by itself takes one of its own.', '放进 `node.filters` 的滤镜。要各自变化的对象，每个用一份。')} */`,
    `export function create${Name}Filter(${types.length ? `given: Partial<${Name}Uniforms> = {}` : ''}): ${Name}Filter {`,
    `  const filter = new CustomFilter(${isKept ? 'VERTEX' : "''"}, FRAGMENT, ${types.length ? '{ ...begins(), ...given }' : '{}'}) as ${Name}Filter;`,
    ...(padding ? [`  filter.padding = ${padding};`] : []),
    '  return filter;',
    '}'
  );
  if (steps.length) {
    const about = steps.map(({ name, by, perSecond, at, limit }) => {
      const again = limit && (limit.above ?? limit.below);
      return say(
        `\`${name}\`: the original adds ${by} at a time (\`${at}\`), ${perSecond} in a second${limit ? `, and begins again at ${limit.to} past ${tidy(again)}` : ''}.`,
        `\`${name}\`：原作每次加 ${by}（\`${at}\`），折合每秒 ${perSecond}${limit ? `，超过 ${tidy(again)} 就回到 ${limit.to}` : ''}。`
      );
    });
    lines.push(
      '',
      '/**',
      ` * ${say('Moves the numbers on as the original does. Call it in every frame with the seconds that went by.', '按原作的速度推进参数。每帧用经过的秒数调用一次。')}`,
      ...about.map(one => ` * ${one}`),
      ' */',
      `export function advance${Name}({ uniforms }: ${Name}Filter, seconds: number): void {`,
      ...steps.flatMap(({ name, perSecond, limit }) => {
        const to = name.includes('.')
          ? `uniforms.${name}`
          : NAME.test(name)
            ? `uniforms.${name}`
            : `uniforms[${JSON.stringify(name)}]`;
        const step = `  ${to} ${perSecond < 0 ? '-=' : '+='} ${Math.abs(perSecond)} * seconds;`;
        if (!limit) return [step];
        const sign = limit.above === undefined ? '<' : '>';
        return [step, `  if (${to} ${sign} ${limit.above ?? limit.below}) ${to} = ${limit.to};`];
      }),
      '}'
    );
  }
  const newer = newerText(entry, values);
  if (newer) {
    lines.push(
      '',
      '/*',
      say(
        "The same shader in the way of Egret 7. It can be put on an object as a material, takes its numbers for each object, and\nreads further pictures. `uv` runs from 0 to 1 over the object and downwards, `source` is its picture, and colours are\nthose of the original with `alpha: 'premultiplied'`. Compare it with `egret-migrate review` before you take it.",
        "用白鹭 7 的写法表达同一个着色器。它可以当材质直接用在对象上，每个对象有自己的参数，还能读更多贴图。\n`uv` 在对象上从 0 到 1，向下为正；`source` 是对象自己的图；写上 `alpha: 'premultiplied'`，颜色算法和原作一致。\n换用之前先用 `egret-migrate review` 对照。"
      ),
      ...(drawn?.length === 1 && drawn[0] === 'offscreen'
        ? [
            say(
              'The original counted from the bottom up here: write `1.0 - uv.y` where above and below matter.',
              '原作在这里是从下往上数的：和上下有关的地方要写 `1.0 - uv.y`。'
            )
          ]
        : []),
      '',
      `import { createShader2D } from '${SHADER_ENTRY}';`,
      `export const ${camel(entry.name)} = createShader2D({`,
      `  name: '${entry.name}',`,
      "  alpha: 'premultiplied',",
      ...(newer.uniforms.length
        ? [
            '  uniforms: {',
            ...newer.uniforms.map(
              ([name, { type, value }], i) =>
                `    ${keyText(name)}: { type: '${type}', value: ${Array.isArray(value) ? `[${value.join(', ')}]` : value} }${i < newer.uniforms.length - 1 ? ',' : ''}`
            ),
            '  },'
          ]
        : []),
      '  fragment: `',
      '    vec4 customFragment(vec4 color, vec2 uv) {',
      ...newer.lines.map(line => `      ${line}`.replaceAll('*/', '* /')),
      '    }`',
      '});',
      '*/'
    );
  }
  return {
    file: `src/shaders/${entry.name}.ts`,
    text: lines.join('\n') + '\n',
    create: `create${Name}Filter`,
    ...(steps.length && { advance: `advance${Name}` })
  };
}
