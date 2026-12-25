// SPDX-License-Identifier: Apache-2.0
/**
 * Says of every shader whether it comes over by itself. `automatic`: the source runs as it is. `attention`: it runs, and
 * something about it is worth a look. `manual`: somebody has to write a part anew, and the note says which part, why,
 * and what to do. Every note names the line of the TypeScript, and the line inside the shader where there is one.
 */
import { placeOfLine } from './constants.mjs';
import { numbersOf, tidy } from './evidence.mjs';
import { BUILT_IN, readShader, readVertex, withoutRemarks } from './compiler.mjs';

const WHY = {
  parameter: ['is handed over by a caller', '由调用者传入'],
  changes: ['is changed while the game runs', '运行时会改变'],
  'no-value': ['gets its value only while the game runs', '运行时才有值'],
  'no-resource': ['names a file that is not among the resources', '指向的文件不在资源清单里'],
  call: ['comes out of a function', '由函数算出'],
  'unknown-name': ['is not declared in the sources', '在源码里找不到声明'],
  'not-text': ['is no text', '不是一段文字']
};
const RANK = { info: 0, attention: 1, manual: 2 };

/** Lines on which a pattern stands in a source without remarks, counted from 1. */
const linesWith = (source, pattern) =>
  withoutRemarks(source)
    .split('\n')
    .flatMap((line, i) => (pattern.test(line) ? [i + 1] : []));

/** A measured number without the dust of adding many small ones. */
const rounded = value => Number(Number(value.toFixed(6)).toPrecision(3));
/** A number as a shader writes it: with a point, and short. */
const shaderNumber = value => {
  const text = String(Number(value.toFixed(5)));
  return /[.]/.test(text) ? text : `${text}.0`;
};

/** The steps of a number that goes on by a fixed one, with where it begins again, or nothing for all else. */
export function stepsOf(changes = [], run = undefined, frameRate = 60) {
  const steps = [];
  for (const one of changes) {
    if (!/^[+-]=$/.test(one.how) || one.by === undefined || one.loose) continue;
    const name = one.member ? `${one.name}.${one.member}` : one.name;
    // One that goes there and back has more to it than a step.
    if (steps.some(two => two.name === name)) {
      steps.find(two => two.name === name).isMore = true;
      continue;
    }
    const by = one.how === '-=' ? -one.by : one.by,
      move = run?.moves[name],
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

/**
 * @param about one filter as `findFilters` tells it, or nothing when only the run saw it.
 * @param run the evidence of `evidenceOf`, or nothing when the run never came to it.
 */
export function judgeShader({ about, run, vertex, fragment, uniforms = {}, workedOut = [] }) {
  const notes = [],
    home = about ? { file: about.file, line: about.line } : {};
  const note = (level, code, [en, zh], [nextEn, nextZh], place = {}) =>
    void notes.push({ code, level, ...home, ...place, reason: { en, zh }, next: { en: nextEn, zh: nextZh } });
  const inFragment = shaderLine => ({
      ...(fragment?.marks?.length && placeOfLine(fragment, shaderLine)),
      shaderLine,
      stage: 'fragment'
    }),
    inVertex = shaderLine => ({
      ...(vertex?.marks?.length && placeOfLine(vertex, shaderLine)),
      shaderLine,
      stage: 'vertex'
    });
  const done = extra => {
    const worst = Math.max(0, ...notes.map(one => RANK[one.level]));
    return { status: ['automatic', 'attention', 'manual'][worst], notes, ...extra };
  };

  if (about)
    for (const [name, source] of Object.entries({ vertex: about.vertex, fragment: about.fragment })) {
      if (!source.why) continue;
      const [en, zh] = WHY[source.why] ?? ['is put together while the game runs', '在运行时拼出'];
      if (run)
        note(
          'attention',
          'SHADER_SOURCE_FROM_RUN',
          [
            `The ${name} shader ${en} (\`${source.code}\`). The text here is the one that the run of the original used.`,
            `${name === 'vertex' ? '顶点' : '片元'}着色器的源码${zh}（\`${source.code}\`）。这里的文本取自原作运行时实际使用的那一份。`
          ],
          [
            'If the game can put together other texts there, play to them with a steps file and study it again; each becomes a file of its own.',
            '如果游戏在这里还会拼出别的文本，写步骤脚本走到那里再运行一次 `study`，每一种会各写成一个文件。'
          ],
          source.where
        );
      else
        note(
          'manual',
          'SHADER_SOURCE_UNKNOWN',
          [
            `The ${name} shader ${en} (\`${source.code}\`), and the run never drew with it, so its text is not known.`,
            `${name === 'vertex' ? '顶点' : '片元'}着色器的源码${zh}（\`${source.code}\`），运行时又没有用它画过，所以不知道它的内容。`
          ],
          [
            'Write a steps file that comes to where this filter shows, and study the game again.',
            '写步骤脚本走到显示这个滤镜的地方，再运行一次 `study`。'
          ],
          source.where
        );
    }
  for (const { name, file, line } of about?.inner ?? [])
    note(
      'manual',
      'SHADER_INNER_FIELD',
      [`The code uses \`${name}\`, a field that Egret 5 kept for itself.`, `代码用到了白鹭 5 的内部字段 \`${name}\`。`],
      [
        'Set `uniforms` or `padding` instead, or make a new filter for another source.',
        '改成设置 `uniforms` 或 `padding`；要换源码就新建一个滤镜。'
      ],
      { file, line }
    );
  if (!fragment?.text) {
    if (!notes.some(one => one.level === 'manual'))
      note(
        'manual',
        'SHADER_SOURCE_EMPTY',
        [
          'The filter has no fragment shader. Egret 5 drew nothing of its own with it either.',
          '滤镜没有片元着色器，在白鹭 5 里也画不出效果。'
        ],
        ['Leave it out, or write the effect with `createShader2D`.', '去掉它，或者用 `createShader2D` 写出想要的效果。']
      );
    return done({ uniforms: {}, vertex: { kind: 'none' } });
  }

  const corner = readVertex(vertex?.text),
    isTinted = run?.worn.some(one => one.tint !== undefined),
    // An ordinary vertex shader is what the engine does anyway.
    keepsVertex = corner.kind === 'coordinates' || corner.kind === 'renamed' || (corner.onlyRed && isTinted === true),
    ways = new Set(run ? Object.keys(run.ways) : []),
    told = readShader({
      vertex: keepsVertex ? vertex.text : '',
      fragment: fragment.text,
      drawing: ways.has('direct') ? 'direct' : 'offscreen'
    }),
    source = withoutRemarks(fragment.text);

  if (corner.kind === 'refused')
    for (const one of corner.findings.filter(two => two.severity === 'error').slice(0, 4))
      note(
        'manual',
        'SHADER_VERTEX_MOVES',
        [
          `The vertex shader does more than the one of Egret 5 (\`${one.words?.[0] ?? one.code}\`), and the engine places the corners itself.`,
          `顶点着色器做的事比白鹭 5 默认的多（\`${one.words?.[0] ?? one.code}\`），而顶点由引擎自己放置。`
        ],
        [
          'Move it into `customVertex(vec2 position, vec2 uv)` of `createShader2D`, where the position is in the units of the object, and say in `reach` how far a corner may go.',
          '把这段写进 `createShader2D` 的 `customVertex(vec2 position, vec2 uv)`，位置以对象自己的单位计，并在 `reach` 里写明最大位移。'
        ],
        inVertex(one.line)
      );
  if (corner.onlyRed && !keepsVertex)
    note(
      'info',
      'SHADER_VERTEX_DEFAULT',
      [
        `The vertex shader is the usual one, so the engine does its work. This copy spreads the red of a tint over all four numbers of \`vColor\`; ${run ? 'no object with this filter had a tint' : 'nobody saw whether an object with this filter has a tint'}.`,
        `顶点着色器是通常的写法，由引擎代劳。这一份会把着色的红色分量填满 \`vColor\` 的四个数；${run ? '用这个滤镜的对象都没有着色' : '用它的对象有没有着色，还没有看到'}。`
      ],
      ['Nothing, unless you tint such an object.', '不用处理，除非以后要给这样的对象着色。']
    );

  const seconds = new Set();
  for (const one of told.findings) {
    if (one.severity !== 'error') {
      if (one.code === 'LOW_PRECISION')
        note(
          'info',
          'SHADER_LOW_PRECISION',
          [
            'The source asks for low precision. A computer always counted it in full; some phones did not, and looked otherwise.',
            '源码要求低精度。电脑一直按高精度计算；有些手机真的用低精度，当时的画面会不同。'
          ],
          ['Nothing: every device now counts as a computer did.', '不用处理：现在各种设备都按电脑上的算法来。'],
          inFragment(one.line)
        );
      else
        note(
          'attention',
          `SHADER_${one.code}`,
          [one.en.message, one.zh.message],
          [one.en.fix, one.zh.fix],
          inFragment(one.line)
        );
      continue;
    }
    const place = one.stage === 'vertex' ? inVertex(one.line) : inFragment(one.line);
    const kind = one.code.replace(/^LEGACY_/, '');
    if (kind === 'SAMPLER') {
      const [name] = one.words;
      if (seconds.has(name)) continue;
      seconds.add(name);
      note(
        'manual',
        'SHADER_SECOND_PICTURE',
        [
          `The shader reads a second picture, \`${name}\`. Egret 5 had no way to give one: either the game bound it itself, or the shader read the object's own picture twice.`,
          `着色器还读第二张图 \`${name}\`。白鹭 5 没有给它绑图的办法：要么是游戏自己绑的，要么着色器把对象自己的图读了两次。`
        ],
        [
          `Find in the sources which picture is bound to it (\`activeTexture\`, \`bindTexture\`). Then write the shader with \`createShader2D\` and name the picture under \`textures: { ${name}: {} }\`.`,
          `在源码里找到绑给它的是哪张图（搜 \`activeTexture\`、\`bindTexture\`），再用 \`createShader2D\` 改写，把图写在 \`textures: { ${name}: {} }\` 里。`
        ],
        place
      );
    } else if (kind !== 'VERTEX' || corner.kind !== 'refused')
      note('manual', `SHADER_${one.code}`, [one.en.message, one.zh.message], [one.en.fix, one.zh.fix], place);
  }

  const begins = { ...uniforms, ...run?.begins };
  for (const [name, type] of Object.entries(told.uniforms)) {
    if (BUILT_IN.has(name)) continue;
    const line = linesWith(fragment.text, new RegExp(`\\buniform\\b.*\\b${name}\\b`))[0] ?? 1;
    const value = begins[name];
    if (value === undefined && workedOut.includes(name))
      note(
        'attention',
        'SHADER_UNIFORM_WORKED_OUT',
        [
          `The game works out what \`${name}\` begins with, so the file cannot hold it and begins with 0.`,
          `\`${name}\` 的初始值是游戏算出来的，文件里写不出，先写成 0。`
        ],
        [
          `Give it where the filter is made: \`create…Filter({ ${name}: … })\`.`,
          `创建滤镜的地方把它传进去：\`create…Filter({ ${name}: … })\`。`
        ]
      );
    else if (value === undefined)
      note(
        'attention',
        'SHADER_UNIFORM_MISSING',
        [
          `Nothing gives \`${name}\` a value. Egret 5 kept what another filter with the same sources had left there; now it is always 0.`,
          `没有代码给 \`${name}\` 赋值。白鹭 5 会沿用同源码的另一个滤镜留下的值，现在固定是 0。`
        ],
        [`Give \`${name}\` a value in \`uniforms\`.`, `在 \`uniforms\` 里给 \`${name}\` 写上值。`],
        inFragment(line)
      );
    else if (Array.isArray(value) && /^[bi]?vec/.test(type))
      note(
        'attention',
        'SHADER_UNIFORM_LIST',
        [
          `\`${name}\` is a \`${type}\`, but the code gives it a list. Egret 5 read \`x\` and \`y\` of it and found nothing.`,
          `\`${name}\` 是 \`${type}\`，代码给的却是数组。白鹭 5 只读 \`x\`、\`y\`，什么也读不到。`
        ],
        [
          'Decide what was meant, and write `{ x, y }`. The picture then differs from the original, which had no such value.',
          '先想清楚原意，再写成 `{ x, y }`。这样画面会和原作不同，因为原作里这个值没有生效。'
        ],
        inFragment(line)
      );
  }

  const size = linesWith(fragment.text, /\buTextureSize\b/)[0];
  if (size)
    note(
      'attention',
      'SHADER_TEXTURE_SIZE',
      [
        `The shader counts in dots of \`uTextureSize\`. In the original that was ${run?.texture ? `${run.texture.join('x')} dots` : 'the size of the sheet or of the picture made first'}, and not the size of the object.`,
        `着色器按 \`uTextureSize\` 的像素计算。原作里它是${run?.texture ? ` ${run.texture.join('x')} 像素` : '图集或离屏图的大小'}，不是对象的大小。`
      ],
      [
        'Compare how wide lines and blurs are, and set the step yourself if they differ.',
        '对照线条和模糊的宽度；不一致时自己写定步长。'
      ],
      inFragment(size)
    );
  const screen = linesWith(fragment.text, /\bgl_FragCoord\b/)[0];
  if (screen)
    note(
      'attention',
      'SHADER_SCREEN_PLACE',
      [
        'The shader reads `gl_FragCoord`, which counts dots of the screen and not of the object.',
        '着色器读取 `gl_FragCoord`，它按屏幕像素计，不按对象计。'
      ],
      [
        'Compare it at another window size as well, or use `vTextureCoord`.',
        '换一种窗口大小再对照一次，或者改用 `vTextureCoord`。'
      ],
      inFragment(screen)
    );
  const sheet = run?.worn.find(one => one.way === 'direct' && (one.sheet || one.slices)),
    reckons = linesWith(
      fragment.text.replace(/texture2D\s*\(\s*uSampler\s*,\s*vTextureCoord\s*\)/g, ''),
      /\bvTextureCoord\b(?!\s*;\s*$)/
    ).filter(line => !/\bvarying\b/.test(source.split('\n')[line - 1]))[0];
  // `vTextureCoord` over the piece, brought to where the piece lay in its sheet.
  const { sheet: whole, piece } = sheet ?? {},
    over = (a, b) => `vec2(${[a[0] / b[0], a[1] / b[1]].map(value => shaderNumber(value)).join(', ')})`,
    scaled = whole && piece && `vTextureCoord * ${over(piece.slice(2), whole)} + ${over(piece, whole)}`;
  if (sheet && reckons)
    note(
      'attention',
      'SHADER_SHEET_COORDINATES',
      [
        'The object shows a part of a sheet, and Egret 5 counted over the whole sheet there. `CustomFilter` does so too, but this project cuts sheets into their pictures, and then 0 to 1 is the object. What is reckoned with the coordinates looks otherwise.',
        '这个对象显示的是图集里的一块，白鹭 5 按整张图集计算坐标。`CustomFilter` 也这样算，但新工程会把图集切成单张图，切开后 0 到 1 就是这个对象，用坐标算出来的图案会不同。'
      ],
      [
        `The new coordinates are most often what was meant. To repeat the original, reckon with ${scaled ? `\`${scaled}\`` : 'coordinates scaled to the part of the sheet that the object had'}, and go on reading \`uSampler\` at \`vTextureCoord\`.`,
        `多数时候新的坐标才是原意。要和原作一模一样，图案改用 ${scaled ? `\`${scaled}\`` : '换算到图集里那一块的坐标'} 计算，读 \`uSampler\` 时仍用 \`vTextureCoord\`。`
      ],
      inFragment(reckons)
    );
  if (ways.size > 1 && reckons)
    note(
      'attention',
      'SHADER_TWO_WAYS',
      [
        'Egret 5 drew this filter in two ways, straight and by way of a picture, and the shader got other coordinates in each.',
        '白鹭 5 用了两种画法（直接画、先画成图），两种画法给着色器的坐标不同。'
      ],
      [
        'Compare both places. The new one gives 0 to 1 over the object in both.',
        '两处都要对照。现在两种情况都是对象上的 0 到 1。'
      ],
      inFragment(reckons)
    );
  const wide = run?.padding ?? about?.padding;
  if (wide)
    note(
      'info',
      'SHADER_PADDING',
      [`The filter has a \`padding\` of ${wide}, which came along.`, `滤镜的 \`padding\` 是 ${wide}，已经带过来。`],
      [
        'Nothing. It made the object wider and higher in the original, too.',
        '不用处理。原作里它同样会让对象的宽高变大。'
      ]
    );
  const among = Math.max(
    1,
    ...(run?.worn ?? []).map(one => one.among),
    ...(about?.worn ?? []).map(one => one.among ?? 1)
  );
  if (among > 1)
    note(
      'attention',
      'SHADER_IN_A_ROW',
      [`The object wears ${among} filters, one after the other.`, `对象同时用了 ${among} 个滤镜，按顺序叠加。`],
      [
        'Keep them in one list and in the same order. An object takes four shaders at most.',
        '放在同一个数组里，次序不变。一个对象最多用四个着色器。'
      ]
    );
  if (run?.worn.some(one => one.cached))
    note(
      'attention',
      'SHADER_UNDER_CACHE',
      [
        'Something above the object has `cacheAsBitmap`, so Egret 5 did not show its numbers moving.',
        '对象的上层开了 `cacheAsBitmap`，白鹭 5 里参数变了画面也不更新。'
      ],
      ['Decide whether it is to stand still as it did.', '先决定要不要像原作那样静止。']
    );
  if (!/\bvColor\b/.test(source.replace(/\bvarying\b[^;]*;/g, '')))
    note(
      run?.worn.some(one => one.alpha !== undefined && one.way === 'direct') ? 'attention' : 'info',
      'SHADER_WITHOUT_ALPHA',
      [
        'The shader never uses `vColor`, so an object that Egret 5 drew straight did not fade with its `alpha`.',
        '着色器没有用到 `vColor`，所以白鹭 5 直接画的对象不会随 `alpha` 变淡。'
      ],
      ['Nothing, unless the object fades. Then compare that moment.', '不用处理；对象会淡入淡出时，对照那一刻的画面。']
    );
  // What a step in every frame tells whole, and what the game does with more care than that.
  const steps = stepsOf(about?.changes, run),
    nameOf = one => (one.member ? `${one.name}.${one.member}` : one.name),
    byFrame = (about?.changes ?? []).find(one => steps.some(two => two.name === nameOf(one))),
    measured = !about && Object.entries(run?.moves ?? {}).find(([, one]) => one.clock === 'frame'),
    ownWay = (about?.changes ?? []).find(
      one => !(one.how === '=' && one.by !== undefined) && !steps.some(two => two.name === nameOf(one))
    ),
    seen = ownWay && run?.moves?.[nameOf(ownWay)],
    // What the run measured, for whoever writes it again.
    pace = seen?.by && seen.ms ? [Math.abs(seen.by), (Math.abs(seen.by) / seen.ms) * 1000].map(rounded) : undefined,
    ends = pace && [seen.from, seen.to].map(rounded);
  if (ownWay)
    note(
      'attention',
      'SHADER_MOVES_ITS_OWN_WAY',
      [
        `The game moves \`${nameOf(ownWay)}\` with more than a step in every frame, so the file has no \`advance\` for it.`,
        `\`${nameOf(ownWay)}\` 的变化不只是每帧加一步，所以文件里没有它的 \`advance\`。`
      ],
      [
        `Write these lines again in the new game: set \`filter.uniforms.${nameOf(ownWay)}\` and count in seconds, not in frames.${pace ? ` In the run it went between ${ends[0]} and ${ends[1]}${seen.turns ? ', there and back' : seen.again ? ', and began again' : ''}, by about ${pace[0]} a step, ${pace[1]} a second.` : ''}`,
        `把这几行在新游戏里重写一遍：设置 \`filter.uniforms.${nameOf(ownWay)}\`，按秒而不是按帧推进。${pace ? `取证时它在 ${ends[0]} 到 ${ends[1]} 之间${seen.turns ? '来回变化' : seen.again ? '变化，到头后重新开始' : '变化'}，每步约 ${pace[0]}，折合每秒 ${pace[1]}。` : ''}`
      ],
      { file: ownWay.file, line: ownWay.line }
    );
  if (byFrame || measured)
    note(
      'info',
      'SHADER_BY_FRAME',
      [
        `\`${byFrame?.name ?? measured[0]}\` moves by a fixed step in every frame. The file says how much that is in a second, so that it goes as fast on every screen.`,
        `\`${byFrame?.name ?? measured[0]}\` 每帧加固定的数。生成的文件写明了折合每秒多少，这样在各种刷新率下速度一致。`
      ],
      ['Call `advance` of the file with the seconds of each frame.', '每帧用经过的秒数调用文件里的 `advance`。'],
      byFrame ? { file: byFrame.file, line: byFrame.line } : {}
    );
  if (about && !run)
    note(
      'info',
      'SHADER_NOT_SEEN',
      ['The run of the original never drew with this filter.', '原作运行时没有用这个滤镜画过。'],
      ['Write steps that come to it, or drop it if no player can.', '写步骤走到那里；玩家到不了的，可以不做。']
    );
  return done({
    uniforms: Object.fromEntries(Object.entries(told.uniforms).filter(([name]) => !BUILT_IN.has(name))),
    ...{ vertex: { kind: corner.kind, kept: keepsVertex && corner.kind !== 'refused' }, still: !isMoving(about, run) }
  });
}

export const STATUS_WORDS = {
  automatic: ['comes over by itself', '可自动转换'],
  attention: ['comes over, with something to look at', '可以转换，但要留意'],
  manual: ['has a part to write anew', '要人工改写']
};

/** A shader and what is to be known of it, as lines of a list in Markdown. */
export function shaderNotes({ name, status, places, notes }, say, isWhole = false) {
  const at = places.map(one => `\`${one.file}:${one.line}\``).join(', ');
  return [
    `- **${name}**${at ? ` (${at})` : ''}: ${say(...STATUS_WORDS[status])}`,
    ...notes
      .filter(one => isWhole || one.level !== 'info')
      .map(one => {
        const where = [
          one.file && `\`${one.file}:${one.line}\``,
          one.shaderLine &&
            say(
              `line ${one.shaderLine} of the ${one.stage} shader`,
              `${one.stage === 'vertex' ? '顶点' : '片元'}着色器第 ${one.shaderLine} 行`
            )
        ].filter(Boolean);
        return `  - ${one.code}${where.length ? ` (${where.join(', ')})` : ''}: ${say(one.reason.en, one.reason.zh)} ${say(one.next.en, one.next.zh)}`;
      })
  ];
}

/** Whether anything in the original gives the shader other numbers from one moment to the next. */
function isMoving(about, run) {
  if (Object.keys(run?.moves ?? {}).length) return true;
  return (about?.changes ?? []).some(
    one => one.how !== '=' || one.with !== undefined || !(one.by === numbersOf(about.uniforms)[one.name])
  );
}
