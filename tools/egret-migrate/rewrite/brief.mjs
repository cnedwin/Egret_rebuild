// SPDX-License-Identifier: Apache-2.0
/** The plan of a rewrite, for whoever writes it: what came over by itself, what is left, and in which order. */

const cell = text => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** Files after those they use, as far as the original lets them: rules first, then controls, screens and the entry. */
function inOrder(modules, units) {
  const inFile = Map.groupBy(units, unit => unit.file),
    stageOf = file => {
      const all = (inFile.get(file) ?? []).map(unit => unit.kind);
      return all.includes('entry')
        ? 3
        : all.some(kind => kind === 'view' || kind === 'row')
          ? 2
          : all.includes('control')
            ? 1
            : 0;
    };
  const left = new Map(
      [...modules]
        .sort((a, b) => (a.file < b.file ? -1 : 1))
        .map(one => [one.source, { one, stage: stageOf(one.source) }])
    ),
    done = [];
  while (left.size) {
    let next;
    for (const { one, stage } of left.values()) {
      const waits = one.uses.filter(other => left.has(other) && other !== one.source).length;
      if (!next || stage < next.stage || (stage === next.stage && waits < next.waits)) next = { one, stage, waits };
    }
    left.delete(next.one.source);
    done.push(next.one);
  }
  return done;
}

/**
 * `modules` are the files that are written anew, as `{ file, place, source, uses }`: what they are called among the
 * originals, where the new one goes, which source that is, and the sources that it uses. `kept` are those that came over
 * as they are.
 * `skinFile(name)` tells where the look of an old skin stands now, and `different` what looks otherwise on purpose.
 * `from` names the original in both languages. What holds for its engine alone comes with it: `touch` tells who keeps a
 * finger from what lies below, `places` where the code goes that has no file of its own, and `drawings` are the ways to make
 * a picture in code, each as a pattern, and what becomes of it in both languages. `more` is what else came over: what it is,
 * how many there are, and where. `figure` is the file that shows a character with bones. `sounding` tells the sounds that
 * nobody plays, since they begin with what holds them.
 */
export function briefText({
  title,
  from,
  say,
  ledger,
  modules,
  kept,
  assets,
  tables,
  config,
  actors,
  libraries,
  shaders = [],
  screens,
  left,
  problems,
  different,
  touch,
  places,
  drawings = [],
  more = [],
  figure = 'src/kit/actor.ts',
  sounding = [],
  skinFile,
  textOf = () => '',
  guide = false
}) {
  const units = ledger.units,
    count = list => list.length,
    systems = Object.keys(assets.particles),
    maps = Object.values(assets.maps),
    thingsIn = source => units.reduce((sum, unit) => sum + (unit.file === source ? unit.does.length : 0), 0),
    things = modules.reduce((sum, { source }) => sum + thingsIn(source), 0);
  const rows = inOrder(modules, units).map(({ file, place, source }) => {
    const here = units.filter(unit => unit.file === source),
      skins = [
        ...new Set(
          here
            .flatMap(unit => unit.skins)
            .map(skinFile)
            .filter(Boolean)
        )
      ];
    return `| ${[
      `\`${place}.ts\``,
      cell(
        here
          .map(unit => unit.class)
          .filter(Boolean)
          .join(', ') || '-'
      ) + (place === file ? '' : ` (\`design/original/${file}.ts\`)`),
      thingsIn(source),
      cell(skins.map(one => `\`${one}\``).join(', ') || '-')
    ].join(' | ')} |`;
  });
  const list = (head, items) => (items.length ? ['', `## ${head}`, '', ...items.map(one => `- ${one}`)] : []);
  const lost = actors.flatMap(one =>
    ['lost', 'near'].flatMap(kind => (one.notes[kind] ?? []).map(text => `\`${one.id}\`: ${text}`))
  );
  const made = drawings
    .map(([pattern, en, zh]) => [
      modules.filter(({ source }) => pattern.test(textOf(source))).map(({ source }) => `\`${source}\``),
      say(en, zh)
    ])
    .filter(([files]) => files.length);
  return [
    say(`# ${title}: from ${from[0]} to Egret 7`, `# ${title}：从${from[1]} 到白鹭 7`),
    '',
    say(
      'This project was begun by `egret-migrate rewrite`. What a rule can carry over is here already and runs: the first screen is a gallery of every interface. What the game does is written anew, file by file, from the original in `design/original/src`. It is finished when every line of `design/ledger.json` says where its thing went, and when `egret-migrate review` finds no difference that a player would see.',
      '这个工程由 `egret-migrate rewrite` 建成。能按规则转换的都已经转好，并且能运行：第一屏是全部界面的图廊。游戏的行为要照 `design/original/src` 里的原代码，一个文件一个文件地重新写。`design/ledger.json` 里每一项都写明去处，并且 `egret-migrate review` 逐屏对照找不出玩家看得见的差别，才算完成。'
    ),
    '',
    ...(guide
      ? [
          say(
            `\`design/how.md\` says how: the few modules that all screens stand on, what each call of ${from[0]} becomes, and what to look out for.`,
            '怎样写见 `design/how.md`：所有界面共用的几个模块、旧引擎的每种写法换成什么、要留意哪些地方。'
          ),
          ''
        ]
      : []),
    say('## What came over', '## 已经转好的'),
    '',
    `| ${say('What', '内容')} | ${say('How much', '数量')} | ${say('Where', '在哪里')} |`,
    '| --- | --- | --- |',
    `| ${say('Pictures, sounds and files, as slots under their old names', '图片、声音和文件，都是槽位，编号就是原来的资源名')} | ${count(assets.slots)} | \`slots.json\`, \`assets/\`, \`design/assets.json\` |`,
    `| ${say('Interfaces', '界面')} | ${ledger.skins.length} | \`src/skins/\` |`,
    `| ${say('Tables that Wing edits', '能在 Wing 里改的数据表')} | ${Object.keys(tables).length} | \`tables.json\`, \`${config}\` |`,
    ...(actors.length
      ? [`| ${say('Characters with bones', '骨骼角色')} | ${actors.length} | \`src/data/actors.ts\`, \`${figure}\` |`]
      : []),
    ...(systems.length
      ? [
          `| ${say('Particle systems', '粒子配置')} | ${systems.length} | \`src/data/particles.ts\`, \`src/kit/particles.ts\` |`
        ]
      : []),
    ...(maps.length
      ? [
          `| ${say('Maps of Tiled', 'Tiled 地图')} | ${maps.length} | ${maps.map(id => `\`${id}\``).join(', ')}, \`src/kit/tilemap.ts\` |`
        ]
      : []),
    ...more.map(([what, many, where]) => `| ${say(...what)} | ${many} | ${where} |`),
    ...(shaders.length
      ? [
          `| ${say('Shaders of its own, with their sources as they were', '自定义着色器，源码保持原样')} | ${shaders.length} | \`src/shaders/\`, \`design/shaders.json\` |`
        ]
      : []),
    ...(kept.length
      ? [
          `| ${say('Rules that never touched the engine, as they were', '与引擎无关的规则，原样保留')} | ${kept.length} | ${kept.map(one => `\`${one}\``).join(', ')} |`
        ]
      : []),
    ...(screens
      ? [
          `| ${say('What the original showed, each picture with the places and words of all that is on it', '原作的画面，每张附一份内容说明：各物件的位置和文字')} | ${screens} | \`design/original/screens/\` |`
        ]
      : []),
    ...libraries
      .filter(one => one.file)
      .map(one => `| ${say('Library', '第三方库')} ${one.name} | ${one.names.length} | \`${one.file}\` |`),
    '',
    say(
      '`src/stage.ts` has the size of the original, how it fills a window, and the colour and viewport of its page.',
      '`src/stage.ts` 里是原作的舞台大小、铺满窗口的方式，以及原作网页的底色和视口设置。'
    ),
    '',
    say(
      '`GROUPS` in `src/data/pictures.ts` tells what the original loaded together. Load a group as `src/scenes/loading.ts` loads the first one, and its effects with `loadSounds(GROUPS[name].sounds)` from `src/app/sound.ts`.',
      '原作一起载入的东西列在 `src/data/pictures.ts` 的 `GROUPS` 里。装一组时照 `src/scenes/loading.ts` 装第一组的写法，音效用 `src/app/sound.ts` 的 `loadSounds(GROUPS[组].sounds)`。'
    ),
    '',
    say(
      'When you replace the gallery, set `FIRST_PICTURES` in `src/data/pictures.ts` to images of the opening scene. The loading screen prepares at most four pages already loaded. The rest upload on draw.',
      '换掉图廊时，把 `src/data/pictures.ts` 里的 `FIRST_PICTURES` 改成首屏用到的图片。加载画面只预热已经加载的图片，最多四个纹理页，其余按需绘制。'
    ),
    '',
    ...(ledger.skins.length ? [say(...touch), ''] : []),
    ...(shaders.length
      ? [
          say('## Shaders', '## 着色器'),
          '',
          say(
            'Give an object `filters = [createSweepFilter()]` where the original did, and call `advanceSweep(filter, seconds)` in every frame of a screen that shows it; each file says the names it has. A still picture or a clip in the place of one is no migration: `egret-migrate review` draws both sides with the same numbers and refuses what stands still.',
            '在原作设置滤镜的地方写 `filters = [createSweepFilter()]`，显示它的界面每帧调用 `advanceSweep(filter, seconds)`；各文件里写着自己的函数名。不能用静态图或序列帧代替：`egret-migrate review` 会用同样的参数画两边，画面不动的判为不通过。'
          ),
          '',
          ...shaders.flatMap(one => one.lines),
          ''
        ]
      : []),
    ...(made.length
      ? [
          say('## Pictures that code makes', '## 用代码做的画面'),
          '',
          say(
            'The graphics card does these. Do not go through pixels as a screen opens or in every frame, and do not put a clip or a set of coloured copies in the place of an effect.',
            '这些事都交给显卡做。进场时和每一帧都不要逐像素算图，也不要用序列帧或多存几份换了色的图顶替效果。'
          ),
          '',
          ...made.map(([files, text]) => `- ${text} ${files.join(', ')}`),
          ''
        ]
      : []),
    say(
      `## What is written anew: ${modules.length} files, ${things} things`,
      `## 要重新写的：${modules.length} 个文件，${things} 件事`
    ),
    '',
    say(
      `In this order, a file stands on those above it as far as the original lets it: some use each other, and some open a screen that comes later. A new file goes where the first column says. ${places[0]}`,
      `按这个顺序，每个文件尽量只依赖它上面的；互相引用的，和要打开后面界面的，排不出这样的先后。新文件写到第一列所说的位置；${places[1]}`
    ),
    '',
    `| ${say('File', '文件')} | ${say('Classes', '类')} | ${say('Things', '件数')} | ${say('Interface', '界面')} |`,
    '| --- | --- | --- | --- |',
    ...rows,
    ...list(
      say(
        'Sounds that begin by themselves, each time their node is shown, and stop when it hides',
        '自己会响的声音：节点每次显示出来都会响，藏起来就停'
      ),
      sounding
    ),
    ...list(
      say('Not brought along: no source and no data names them', '没有带来的文件：源码和数据里都没有提到它们'),
      left.map(one => `\`${one}\``)
    ),
    ...list(
      say('Different from the original on purpose', '有意和原作不同的地方'),
      different.length ? different : [say('Nothing yet. Add one line for each.', '还没有。以后每有一处，就加一行。')]
    ),
    ...list(say('To look at', '需要留意的'), [...problems, ...lost].map(cell)),
    ''
  ].join('\n');
}
