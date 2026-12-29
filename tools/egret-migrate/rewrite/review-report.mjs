// SPDX-License-Identifier: Apache-2.0
/**
 * What `review` found, as lines of text for an agent and as a page for people. Every sentence of the page stands in
 * English and in Chinese, and a switch at the top shows one of them.
 */

const escape = text => String(text).replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);
const rank = { missing: 0, different: 1, explained: 2, close: 3, same: 4 };
const cut = (text, most = 60) => (text.length > most ? text.slice(0, most) + '…' : text);
const quoted = text => JSON.stringify(cut(String(text), 40));

/** Every function below gives a sentence as `[English, Chinese]`. */
const WORDS = {
  same: ['same', '一致'],
  close: ['close', '接近'],
  different: ['different', '不同'],
  explained: ['different on purpose', '有意不同'],
  missing: ['missing', '缺画面'],
  incomplete: ['not finished', '没有查完'],
  'not compared': ['not compared', '没有对照']
};

/**
 * What the original and the new game are called where both are versions of one game, before a change and after it, in
 * English and in Chinese.
 */
const VERSIONS = [
  [
    [/^Original\b/, 'Before'],
    [/^Written anew\b/, 'Now'],
    [/\bOriginal: /, 'Before: '],
    [/\bNew: /, 'Now: '],
    [/\bThe original\b/g, 'The earlier version'],
    [/\bthe original\b/g, 'the earlier version'],
    [/\bThe new game\b/g, 'The present one'],
    [/\bthe new game\b/g, 'the present one']
  ],
  [
    [/原[版作]里停下了/, '改动前的版本里停下了'],
    [/重写版里停下了/, '现在的版本里停下了'],
    [/原[版作](?=的第?[二两]遍|跑了|自己)/g, '改动前的版本'],
    [/原[版作]里?/g, '改动前'],
    [/重写版(?=报告|一行|在这里报错|用)|新游戏/g, '现在的游戏'],
    [/重写版里?/g, '现在']
  ]
];
/** A sentence about two versions of one game. What the game itself says stands in quotes, and stays. */
export const asChange = said =>
  said.map((text, n) =>
    text
      .split(/(“[^”]*”|"(?:[^"\\]|\\.)*")/)
      .map((part, i) => (i % 2 ? part : VERSIONS[n].reduce((all, [from, to]) => all.replace(from, to), part)))
      .join('')
  );

export function wordNote({ kind, words, at, object, now, ...told }) {
  const text = quoted(words),
    place = at.join(',');
  if (kind === 'missing')
    return told.sometimes
      ? [
          `words that the original shows only sometimes, and the new game not now: ${text} at ${place}`,
          `原版有时才出现的文字，重写版这时没有：${text}，在 ${place}`
        ]
      : [
          `words missing: ${text} at ${place} (${object.split(' ')[0]})`,
          `缺文字：${text}，在 ${place}（${object.split(' ')[0]}）`
        ];
  if (kind === 'other')
    return [
      `the original says something else each time at ${place}, but no file of it holds ${text}`,
      `原版在 ${place} 每次说的不一样，但它的文件里没有 ${text} 这样的文字`
    ];
  if (kind === 'extra')
    return told.inPicture
      ? [
          `words where the original shows a picture that it painted itself, which may have them too: ${text} at ${place}`,
          `原版在这里放的是自己拍成的一张图，图里可能就有这些文字：${text}，在 ${place}`
        ]
      : [`words that the original does not show: ${text} at ${place}`, `原版没有的文字：${text}，在 ${place}`];
  if (kind === 'replaced')
    return [
      `words that say something else: ${text} at ${place}, new ${quoted(now)} (${object.split(' ')[0]})`,
      `换成了别的文字：${text}，在 ${place}，重写版是 ${quoted(now)}（${object.split(' ')[0]}）`
    ];
  if (kind === 'late')
    return [
      `words that come later than in the original: ${text} at ${place}`,
      `比原版晚出现的文字：${text}，在 ${place}`
    ];
  if (kind === 'running')
    return [
      `words that change by themselves on one side only: ${text} at ${place}, new ${quoted(now)}`,
      `只有一边会自己变化的文字：${text}，在 ${place}，重写版是 ${quoted(now)}`
    ];
  const parts = [
    told.off && [`moved by ${told.off.join(',')}`, `偏了 ${told.off.join(',')}`],
    told.width && [`width ${told.width.join(' → ')}`, `宽 ${told.width.join(' → ')}`],
    told.height && [`height ${told.height.join(' → ')}`, `高 ${told.height.join(' → ')}`],
    told.color && [`colour ${told.color.join(' → ')}`, `颜色 ${told.color.join(' → ')}`],
    told.bold !== undefined && (told.bold ? ['bold now', '变成了粗体'] : ['no longer bold', '不再是粗体']),
    told.alpha && [`alpha ${told.alpha.join(' → ')}`, `透明度 ${told.alpha.join(' → ')}`]
  ].filter(Boolean);
  return [
    `words ${text} at ${place}: ${parts.map(one => one[0]).join(', ')}`,
    `文字 ${text}，在 ${place}：${parts.map(one => one[1]).join('，')}`
  ];
}

export function placeNote({ at: [x, y, width, height], kind, status, old, new: next, ...told }) {
  const place = `${x},${y} ${width}x${height}`,
    there = [
      `Original: ${old.join('; ') || 'nothing named'}. New: ${next.join('; ') || 'nothing named'}`,
      `原版：${old.join('；') || '没有名字的东西'}。重写版：${next.join('；') || '没有名字的东西'}`
    ],
    say = (en, zh) => [`${en}. ${there[0]}`, `${zh}。${there[1]}`];
  if (kind === 'moved')
    return say(`stands ${told.moved.join(',')} aside at ${place}`, `${place} 处偏了 ${told.moved.join(',')}`);
  if (kind === 'shade')
    return say(
      `another shade at ${place}: ${told.shades.join(' → ')}`,
      `${place} 处的明暗或颜色不同：${told.shades.join(' → ')}`
    );
  if (kind === 'chance')
    return say(
      `looks different at ${place}, where the original does not look the same each time`,
      `${place} 处不同，不过原版每次运行也不一样`
    );
  if (kind === 'late') {
    const { more, when } = told,
      [where, wo] = [
        `${place}${more ? ` and ${more} more ${more > 1 ? 'places' : 'place'}` : ''}`,
        `${place}${more ? ` 等 ${more + 1} 处` : ' 处'}`
      ];
    return when === 'sooner'
      ? say(`is alike at ${where}, and changes some frames later on one side only`, `${wo}当时一样，过几帧只有一边变了`)
      : say(`differs at ${where}, and is alike some frames later`, `${wo}当时不同，过几帧就一样了`);
  }
  if (kind === 'scattered')
    return [
      `small things move by themselves in other places, ${told.count[0]} in the original and ${told.count[1]} in the new game, within ${place}: chance, or a wrong place`,
      `${place} 里会自己动的小东西位置不同，原版 ${told.count[0]} 处，重写版 ${told.count[1]} 处：可能是随机，也可能是放错了地方`
    ];
  if (kind === 'moves') {
    if (told.alone === 'old')
      return say(`moves by itself in the original only, at ${place}`, `${place} 处只有原版会自己动`);
    if (told.alone === 'new')
      return say(`moves by itself in the new game only, at ${place}`, `${place} 处只有重写版会自己动`);
    if (status === 'different')
      return say(`moves on both sides and looks different at ${place}`, `${place} 处两边都会动，但看上去不同`);
    if (told.large)
      return say(
        `so much moves by itself at ${place} that you have to look at it yourself`,
        `${place} 处自己动得太多，要自己看一眼`
      );
    return say(`moves on both sides at ${place}, but not quite alike`, `${place} 处两边都会动，但动得不太一样`);
  }
  return say(`looks different at ${place}, ${told.pixels} pixels`, `${place} 处不同，${told.pixels} 个像素`);
}

/** What was pressed, as somebody would point at it, in both languages: its words, or a picture beside some. */
function pressed(press) {
  if (press === 'a place') return ['a place', '画面上某处'];
  const [, picture, near] = /^(\S+_(?:png|jpe?g|webp)) (.+)$/.exec(press) ?? [];
  return picture
    ? [`${picture} beside “${cut(near, 24)}”`, `“${cut(near, 24)}”旁边的 ${picture}`]
    : [`“${cut(press, 24)}”`, `“${cut(press, 24)}”`];
}
/** All that was pressed. */
const pressesOf = list => {
  const names = [...new Set(list.map(one => one.press))],
    [en, zh] = [0, 1].map(
      n =>
        names
          .slice(0, 8)
          .map(one => pressed(one)[n])
          .join(' / ') + (names.length > 8 ? ' …' : '')
    );
  return names.length === 1
    ? { en: `when ${en} is pressed`, zh: `按${zh}${/\w$/.test(zh) ? ' ' : ''}时` }
    : { en: `at ${presses(list.length)}, on ${en}`, zh: `按下 ${list.length} 处时（${zh}）` };
};
const orNone = (list, none) => list.join(' + ') || none;
const presses = number => (number === 1 ? 'one press' : `${number} presses`);
const timesOf = number => (number === 1 ? 'once' : `${number} times`);

export function soundNote({ kind, sound, ...told }) {
  const long = told.seconds ? `${Math.round(told.seconds * 100) / 100} s` : '?';
  if (kind === 'never')
    return [
      `${sound} is never heard in the new game. The original plays it ${timesOf(told.times)}`,
      `重写版里始终没有 ${sound}，原版放了 ${told.times} 次`
    ];
  if (kind === 'own') {
    const { times, asLong } = told;
    return [
      `${sound} (${long}) is none of the original's sounds, or one it did not play. The new game plays it ${timesOf(times)}${asLong ? `. It is as long as ${asLong}` : ''}`,
      `${sound}（${long}）不是原版放过的声音，重写版放了 ${times} 次${asLong ? `，和 ${asLong} 一样长` : ''}`
    ];
  }
  if (['silent', 'uncalled', 'twice'].includes(kind)) {
    const { en, zh } = pressesOf(told.presses);
    return {
      silent: [`${sound} is missing ${en}`, `${zh}少了声音 ${sound}`],
      uncalled: [`${sound} comes ${en}, where the original is silent`, `${zh}多了声音 ${sound}，原版没有`],
      twice: [`${sound} plays more often than in the original ${en}`, `${zh}声音 ${sound} 响的次数比原版多`]
    }[kind];
  }
  if (kind === 'volume') {
    const { at, more } = told,
      [before, after] = [told.old, told.new].map(one => Number(one.toPrecision(2))),
      [where, wo] = at
        ? [` at "${at}"${more ? ` and ${more} more` : ''}`, `在“${at}”${more ? `等 ${more + 1} 处` : ''}`]
        : ['', ''];
    return [
      `${sound} is ${Math.abs(told.decibels)} dB ${told.decibels > 0 ? 'louder' : 'softer'}${where}: volume ${before} → ${after}`,
      `${sound} ${wo}${told.decibels > 0 ? '响' : '轻'}了 ${Math.abs(told.decibels)} 分贝：音量 ${before} → ${after}`
    ];
  }
  if (kind === 'times')
    return [
      `${sound} plays ${timesOf(told.new)} instead of ${told.old}`,
      `${sound} 放了 ${told.new} 次，原版 ${told.old} 次`
    ];
  if (kind === 'replaced')
    return [
      `${sound} has another recording now (${long}). Listen to both`,
      `${sound} 换成了另一段声音（${long}），要自己听一听`
    ];
  return [
    `other music ${told.screens.length > 1 ? `at ${told.screens.length} pictures, from` : 'at'} "${told.screens[0]}": original ${orNone(told.old, 'silence')}, new ${orNone(told.new, 'silence')}`,
    `${told.screens.length > 1 ? `从“${told.screens[0]}”起 ${told.screens.length} 幅画面` : `“${told.screens[0]}”这幅画面`}的音乐不同：原版 ${orNone(told.old, '没有')}，重写版 ${orNone(told.new, '没有')}`
  ];
}

/** A finding about sounds, with the reason that the ledger gives for it. */
const heard = note =>
  note.purpose
    ? soundNote(note).map((text, i) => text + (i ? `。有意为之：${note.purpose}` : `. On purpose: ${note.purpose}`))
    : soundNote(note);

const REASONS = {
  empty: () => ['it is not filled in', '还没有填'],
  status: ({ status }) => [
    `its status is ${JSON.stringify(status)}, and not done, changed or dropped`,
    `状态写的是 ${JSON.stringify(status)}，不是 done、changed 或 dropped`
  ],
  'no reason': ({ status }) =>
    status === 'dropped'
      ? ['it was dropped without a reason', '写了 dropped，没有说明原因']
      : ['it was changed, and the note does not say how', '写了 changed，没有说明改了什么'],
  'no place': () => ['it does not say where it is now', '没有写现在在哪里'],
  plan: ({ place }) => [`${place} belongs to the plan and not to the game`, `${place} 是计划文件，不是游戏的一部分`],
  'no file': ({ place }) => [`there is no file ${place}`, `没有 ${place} 这个文件`],
  'no words': ({ place, words }) => [`${place} does not hold ${JSON.stringify(words)}`, `${place} 里没有“${words}”`],
  'no line': ({ place, lines }) => [
    `the file has ${lines} lines, and ${place} is none of them`,
    `文件只有 ${lines} 行，没有 ${place}`
  ]
};
/** One entry of the ledger: which one it is, and what is the matter with it. */
export function ledgerNote({ unit, thing, what, why, note, ...rest }) {
  const name = `${unit}${thing ? ` > ${thing}` : ''}${what ? ` (${cut(what, 80)})` : ''}`;
  return why
    ? REASONS[why]({ ...rest, ...(rest.place && { place: rest.place }) }).map(
        (text, i) => `${name}${i ? '：' : ': '}${text}`
      )
    : [`${name}: ${rest.status}. ${note}`, `${name}：${rest.status}。${note}`];
}

function ledgerHead({ status, units, does, done, changed, dropped, unfinished, missing, blank }) {
  const count = units + does,
    all = `${done} done, ${changed} changed, ${dropped} dropped`,
    alle = `完成 ${done}，改动 ${changed}，去掉 ${dropped}`;
  if (missing)
    return [
      `There is no ${missing}, so none of the ${units} units with ${does} things of the original is accounted for. Copy ${blank} there and fill it in. Pass --project if --game holds only the pages.`,
      `没有 ${missing}，原作的 ${units} 个单元、${does} 件事都还没有着落。请把 ${blank} 复制过去填写。--game 如果只是网页目录，请用 --project 指明工程。`
    ];
  return status === 'complete'
    ? [
        `The ledger is complete. Of ${count} entries, ${units} units and ${does} things that they do: ${all}.`,
        `台账已经填完，共 ${count} 条（${units} 个单元、${does} 件事）：${alle}。`
      ]
    : [
        `The ledger is not complete. Of ${count} entries, ${units} units and ${does} things that they do: ${unfinished.length} open, ${all}.`,
        `台账没有填完，共 ${count} 条（${units} 个单元、${does} 件事）：还差 ${unfinished.length}，${alle}。`
      ];
}

const STALE = [
  'The project has changed since the pages were made of it. Export the game again.',
  '工程在导出网页以后改过，对照的不是现在这一版，请重新导出。'
];
/** How a steps file began: a file that plays the steps of another one loses its save unless it passes that on. */
const startNote = ({ name, saved, parameters }) => [
  `${name} ${saved ? `with ${saved} saved ${saved === 1 ? 'value' : 'values'}` : 'without a save'}${parameters.length ? ` and ${parameters.join(', ')} in the address` : ''}`,
  `${name} ${saved ? `带 ${saved} 项存档` : '没有存档'}${parameters.length ? `，网址里有 ${parameters.join('、')}` : ''}`
];
/** Addresses outside the games that gave nothing, and which game asked them if only one did. */
const unansweredNotes = ({ old, new: next }) => {
  const list = zh =>
    [...new Set([...old, ...next])]
      .map(address => {
        if (!next.includes(address)) return address + (zh ? '（只有原版去取）' : ' (asked by the original alone)');
        return address + (old.includes(address) ? '' : zh ? '（只有重写版去取）' : ' (asked by the new game alone)');
      })
      .join(zh ? '、' : ', ');
  return [
    `Nothing came from ${list()}. What a game gets from there is missing in the pictures, so it was not compared. Let the steps give both games the same invented answers, or pass \`--online\`.`,
    `从 ${list(true)} 没有取到东西。游戏从那里取的，画面上都没有，等于没有对照过。在步骤脚本里给两边同样的假数据，或者加上 \`--online\`。`
  ];
};

/** Where the steps stopped, side by side. Two versions of one game may stop at the same place, which is told once. */
function stopLines({ failures, stops }) {
  const lines = [];
  for (const { name, both } of stops ?? [])
    for (const line of both)
      lines.push([
        `The steps stop at the same place in both versions, and nobody has seen what comes after it: ${name}: ${line}`,
        `两个版本都停在同一处，后面的没有查到：${name}: ${line}`
      ]);
  for (const [side, en, zh] of [
    ['old', 'original', '原版里停下了'],
    ['new', 'new game', '重写版里停下了'],
    [
      'again',
      'second run of the original, and chance is not told apart after that',
      '原版的第二遍里停下了，之后没有区分随机'
    ]
  ]) {
    const own = stops && side !== 'again' ? stops.flatMap(one => one[side].map(line => `${one.name}: ${line}`)) : null;
    for (const line of own ?? failures[side] ?? [])
      lines.push([`The steps stopped in the ${en}: ${line}`, `步骤在${zh}：${line}`]);
  }
  return lines;
}

/** What a frame held too much of, by the reason or the code that the engine gives. */
const TOO_MUCH = {
  color: ['the canvas and the effects took more than 64 MiB', '画布和效果一共超过了 64 MiB'],
  FRAME_IMAGE_BUDGET: ['there were too many pictures in it', '里面的图片太多'],
  FRAME_EFFECT_BUDGET: [
    'there were more than 32 effects in it, or more than 4 inside each other',
    '效果超过了 32 个，或者套了 4 层以上'
  ],
  FRAME_SHADER_BUDGET: ['there were too many shaders with pictures of their own in it', '自带图片的着色器太多'],
  FRAME_BUDGET_EXCEEDED: ['there were too many shapes in it', '里面的图形太多']
};

function heads({ status, view, turned, backend, fineness, undrawn, starts = [], unanswered, change, ...rest }) {
  const { screens, sounds, states, failures, errors, stale, stops, renamed = [] } = rest;
  const lines = [];
  if (change)
    lines.push([
      `The game as it is now is held against an earlier version of itself: ${change.from[0]}.`,
      `这次是拿游戏现在的样子，和它以前的一个版本对照：${change.from[1]}。`
    ]);
  // A game that stops halfway is not heard to the end.
  const isFewer = sounds.status === 'same' && sounds.old.length !== sounds.new.length;
  if (!view && status === 'different')
    lines.push([
      'The shader comparison failed. No game steps were supplied.',
      '着色器对照未通过。本次未提供游戏操作步骤。'
    ]);
  else if (status === 'not compared')
    lines.push(['The screens were not compared: there were no --steps.', '没有对照画面：没有给 --steps。']);
  else
    lines.push(
      [
        `Result: ${status}. ${screens.same} screens are the same, ${screens.close} close, ${screens.explained ? `${screens.explained} different on purpose, ` : ''}${screens.different} different, ${screens.missing} missing on one side. View ${view}${backend ? `, the new game drawn with ${backend}` : ''}.`,
        `结果：${WORDS[status][1]}。${screens.same} 幅画面一致，${screens.close} 幅接近，${screens.explained ? `${screens.explained} 幅有意不同，` : ''}${screens.different} 幅不同，${screens.missing} 幅只有一边有。视口 ${view}${backend ? `，重写版用 ${backend} 画` : ''}。`
      ],
      [
        `Sounds: ${sounds.status}${isFewer ? ' where both games got to' : ''}. The original played ${sounds.old.length}, the new game ${sounds.new.length}.`,
        `声音：${isFewer ? '两边都走到的地方' : ''}${WORDS[sounds.status][1]}。原版放了 ${sounds.old.length} 次，重写版放了 ${sounds.new.length} 次。`
      ],
      ...(starts.length
        ? [
            [
              `The steps began so: ${starts.map(one => startNote(one)[0]).join('; ')}.`,
              `各份步骤这样开始：${starts.map(one => startNote(one)[1]).join('；')}。`
            ]
          ]
        : []),
      [
        'The original ran twice, the second time with other random numbers. Where its two runs differ, the new game is free to differ too.',
        '原版跑了两遍，第二遍换了随机数。原版自己两遍都不一样的地方，重写版不一样也不算错。'
      ]
    );
  if (turned)
    lines.push([
      'The window was opened on its side and turned once the first screen was there. What a game settles for good as it begins, such as places that go by the size of the window, shows here.',
      '窗口先是放倒的，第一屏出来以后才转正。游戏在开始时就定死的东西，比如按窗口大小算出的位置，在这里会露出来。'
    ]);
  if (stale) lines.push(STALE);
  if (unanswered) lines.push(unansweredNotes(unanswered));
  if (fineness < 0.9)
    lines.push([
      `The new game draws ${Math.round(fineness * 100)}% of the pixels that the screen has in a line, so words and pictures look blurred. With \`pixelRatio: sharpness()\` of \`src/app/sharpness.ts\` in \`wingPlay\` it draws them all, or a little less on a very large screen.`,
      `重写版一行只画了屏幕像素的 ${Math.round(fineness * 100)}%，字和图会发虚。在 \`wingPlay\` 里写上 \`src/app/sharpness.ts\` 的 \`pixelRatio: sharpness()\`，就按屏幕的像素来画，特别大的屏幕会略少一些。`
    ]);
  if (undrawn) {
    const why = undrawn.why.map(one => TOO_MUCH[one] ?? [one, one]);
    lines.push([
      `The engine did not draw ${undrawn.frames} frame${undrawn.frames === 1 ? '' : 's'} of the new game${why.length ? `: ${why.map(one => one[0]).join('; ')}` : ''}. The picture before stays on the screen then. For too large effects \`src/kit/frames.ts\` leaves the largest ones out until all of it fits again, and the game looks otherwise than it should. Give the effect to something smaller, or do not put one into another.`,
      `重写版有 ${undrawn.frames} 帧引擎没有画出来${why.length ? `：${why.map(one => one[1]).join('；')}` : ''}。这时屏幕上停着前一帧。如果是效果太大，\`src/kit/frames.ts\` 会先省掉最大的那几层，等放得下了再放回来，这段时间画面就和该有的样子不同。请把效果放在小一点的东西上，或者不要一层套一层。`
    ]);
  }
  if (!change && /^(?:\d*[13579]x|\d+x\d*[13579]@)/.test(view ?? ''))
    lines.push([
      'The window has an odd width or height. On the web Egret 5 makes its canvas even, one pixel larger than such a window, so what stands at the right or lower edge may differ for that alone. Give `--view` two even numbers.',
      '窗口的宽或高是单数。白鹭 5 在网页上把画布凑成双数，比这样的窗口大 1 像素，所以靠右边和下边的东西可能只因为这个就不同。请给 `--view` 两个双数。'
    ]);
  const asked = new Map(renamed.map(one => [JSON.stringify([one.what, one.now]), one]));
  for (const { what, now } of asked.values())
    lines.push([
      `The steps look for ${JSON.stringify(what)}, which is ${JSON.stringify(now)} by now. They went on with that.`,
      `步骤里找的 ${JSON.stringify(what)} 现在是 ${JSON.stringify(now)}，已经照新的接着走了。`
    ]);
  lines.push(...stopLines({ failures, stops }));
  for (const line of errors.new) lines.push([`The new game reports: ${line}`, `重写版报告：${line}`]);
  for (const one of states)
    if (one.status !== 'same')
      lines.push([
        `${one.name} is ${JSON.stringify(one.new)}, and ${JSON.stringify(one.old)} in the original${one.purpose ? `. On purpose: ${one.purpose}` : ''}`,
        `${one.name} 是 ${JSON.stringify(one.new)}，原版是 ${JSON.stringify(one.old)}${one.purpose ? `。有意为之：${one.purpose}` : ''}`
      ]);
  return lines;
}

/** Everything that is worth a line about a screen, the worst first. */
const WHERE = [
  [
    ['at the top left', '左上角'],
    ['at the top', '上方'],
    ['at the top right', '右上角']
  ],
  [
    ['on the left', '左边'],
    ['in the middle', '中间'],
    ['on the right', '右边']
  ],
  [
    ['at the bottom left', '左下角'],
    ['at the bottom', '下方'],
    ['at the bottom right', '右下角']
  ]
];
/** Where something stands on the screen, as people say it. */
export function whereOf([x, y, width = 0, height = 0], [wide, high]) {
  if (width * height > 0.6 * wide * high) return ['all over the screen', '整个画面'];
  const third = (at, all) => Math.min(2, Math.max(0, Math.floor((3 * at) / all)));
  return WHERE[third(y + height / 2, high)][third(x + width / 2, wide)];
}
const plainWord = ({ kind, words, at, sometimes, off, width, height, now }, view) => {
  const [where, wo] = whereOf(at, view),
    text = cut(String(words), 20);
  if (kind === 'replaced') {
    const other = cut(String(now), 20);
    return [`“${text}” ${where} says “${other}” now`, `${wo}的“${text}”变成了“${other}”`];
  }
  if (kind === 'missing' && !sometimes) return [`“${text}” is missing ${where}`, `${wo}少了文字“${text}”`];
  if (kind === 'extra')
    return [`“${text}” stands ${where}, and the original does not say it`, `${wo}多了文字“${text}”`];
  if (kind === 'late') return [`“${text}” comes later than in the original`, `文字“${text}”出来得比原作晚`];
  if (kind === 'running') return [`“${text}” changes in one of the games only`, `文字“${text}”只有一边会变`];
  if (off || width || height)
    return [
      `“${text}” ${where} has another ${off ? 'place' : 'size'}`,
      `${wo}的文字“${text}”${off ? '位置' : '大小'}不一样`
    ];
  return [`The words ${where} look otherwise`, `${wo}的文字不一样`];
};
/** Words that came or went together, such as those of a whole window. */
function plainTexts(kind, list, at, view) {
  const [where, wo] = whereOf(at, view),
    some = list.slice(0, 3).map(({ words }) => `“${cut(String(words), 16)}”`),
    more = list.length - some.length,
    [en, zh] = [
      `${some.join(', ')}${more ? ` and ${more} more` : ''}`,
      `${some.join('、')}${more ? `等 ${list.length} 处文字` : ''}`
    ];
  return kind === 'missing'
    ? [`${en} are missing ${where}`, `${wo}少了${zh}`]
    : [`${en} stand ${where}, and the original does not say them`, `${wo}多了${zh}`];
}
const plainPlace = ({ kind, at, alone }, view) => {
  const [where, wo] = whereOf(at, view);
  if (kind === 'chance')
    return [`What chance decides ${where} looks different this time`, `${wo}由随机决定的东西，这次不一样`];
  if (kind === 'moved') return [`Something ${where} stands a little aside`, `${wo}有东西偏了一点`];
  if (kind === 'shade') return [`The colours ${where} are lighter or darker`, `${wo}的颜色深浅不一样`];
  if (kind === 'late') return [`It changes at another moment ${where}`, `${wo}变化的早晚不一样`];
  if (alone === 'old') return [`What moves ${where} in the original stands still`, `${wo}原来会动的东西不动了`];
  if (alone === 'new') return [`Something moves ${where} that stands still in the original`, `${wo}多了会自己动的东西`];
  return [`It looks different ${where}`, `${wo}看上去不一样`];
};
/**
 * Whether what differs at a place on the screen may be the words with this corner. Under a shade only some of the letters
 * differ enough, so the place may begin a little to the right of the corner and below it.
 */
const covers = ([x, y, width, height], [left, top]) =>
  left >= x - 24 && left <= x + width + 8 && top >= y - 16 && top <= y + height + 8;
/** How large the screens of a review were, in pixels of the page. */
export const sizeOf = view => /^(\d+)x(\d+)/.exec(view)?.slice(1).map(Number) ?? [1, 1];
/**
 * What differs on a screen, for somebody who plays the game: what is said of it, in short sentences without any names of
 * the code, and `at`, the place on the screen where it is one. What is `minor` makes no difference on its own, `looks`
 * tells how a place differs of which nothing more is known, and `word` is what was found of a single text.
 */
export function plainFindings(
  { status, on, words = [], regions = [], sizes, slower, errors = [], purpose },
  view = '',
  rank = 'different'
) {
  const alone = (en, zh) => ({ said: [en, zh] });
  if (status === 'missing')
    return [
      on === 'old'
        ? alone('The new game did not get as far as this screen', '新游戏没有走到这一幅')
        : alone('The original does not show this screen', '原作里没有这一幅')
    ];
  if (purpose) return [alone(cut(purpose, 200), cut(purpose, 200))];
  if (![rank, 'different', 'explained'].includes(status)) return [];
  const size = sizeOf(view),
    // Where so much moves that nobody can tell, nothing was found.
    isTold = one => one.status !== 'same' && !(one.kind === 'moves' && one.large),
    isOut = one => one.status === rank && isTold(one),
    places = regions.filter(isOut),
    // Of words only the corner is known. The place that differs around them says better where they stand, also when it
    // is a small one, as a short word makes few pixels.
    all = [...places, ...regions.filter(one => isTold(one) && !isOut(one))],
    // Of a line whose number alone is another one, only the number differs, and that is far from the corner.
    isWithin = ({ at: [left, top], ...place }, { kind, object, at: [x, y] }) =>
      object !== undefined &&
      (kind === 'extra' ? place.new : place.old)?.[0] === object &&
      left >= x - 24 &&
      Math.abs(top - y) <= 24,
    wrong = words.filter(isOut).map(one => {
      const place = all.find(({ at }) => covers(at, one.at)) ?? all.find(other => isWithin(other, one));
      return { ...one, corner: one.at, place, at: place?.at ?? one.at };
    }),
    // What the words there say of a place is enough, unless it differs more than they do.
    worded = words.filter(one => isOut(one) || one.status === 'different'),
    together = [
      ...Map.groupBy(
        wrong.filter(({ kind, place, sometimes }) => place && !sometimes && ['missing', 'extra'].includes(kind)),
        ({ kind, place }) => `${kind} ${all.indexOf(place)}`
      ).values()
    ].filter(list => list.length > 2),
    found = [
      ...(errors.length ? [alone('The new game reports an error here', '新游戏在这里报了错')] : []),
      ...(sizes ? [alone('The whole picture has another size', '整幅画面的大小不一样')] : []),
      ...together.map(list => ({ said: plainTexts(list[0].kind, list, list[0].at, size), at: list[0].at })),
      ...wrong
        .filter(one => !together.some(list => list.includes(one)))
        .map(one => ({ said: plainWord(one, size), at: one.at, word: one })),
      ...places
        .filter(place => !worded.some(one => covers(place.at, one.at) || isWithin(place, one)))
        .map(one => ({ said: plainPlace(one, size), at: one.at, looks: one.kind ?? 'other' }))
    ],
    told = new Map();
  if (slower)
    found.push({
      ...alone(
        `It comes ${Math.abs(slower)} s ${slower > 0 ? 'later' : 'sooner'} than in the original`,
        `比原作${slower > 0 ? '晚' : '早'} ${Math.abs(slower)} 秒出现`
      ),
      // It counts by itself where nothing else is the matter, and is long enough.
      minor: found.length > 0 || Math.abs(slower) <= 1
    });
  for (const one of found) if (!told.has(one.said[0])) told.set(one.said[0], one);
  return [...told.values()];
}
/** The same in a few sentences, each as `[English, Chinese]`, also of a screen that nearly agrees. */
export function plainNotes(screen, view, most = 4) {
  const isClose = screen.status === 'close',
    told = plainFindings(screen, view, isClose ? 'close' : undefined).map(({ said }) => said);
  if (isClose && screen.regions?.some(one => one.kind === 'moves' && one.large))
    told.push([
      'Much of the screen moves by itself all the time, so it cannot be compared point by point. Have a look yourself',
      '画面有一大片一直自己在动，没法一点一点地比，请用眼睛看一眼'
    ]);
  return told.length <= most
    ? told
    : [...told.slice(0, most), [`and ${told.length - most} more`, `另外还有 ${told.length - most} 处`]];
}

export function screenNotes({ words = [], regions = [], sizes, slower, apart, errors = [], purpose }) {
  const order = one => rank[one.status] ?? rank.same,
    told = regions.filter(one => one.status !== 'same'),
    alike = regions.length - told.length;
  return [
    ...(purpose ? [[`on purpose: ${purpose}`, `有意为之：${purpose}`]] : []),
    ...errors.map(one => [`the new game reported an error here: ${one}`, `重写版在这里报错：${one}`]),
    ...(sizes
      ? [
          [
            `the pictures are ${sizes[0]}x${sizes[1]} and ${sizes[2]}x${sizes[3]}`,
            `两张图的大小是 ${sizes[0]}x${sizes[1]} 和 ${sizes[2]}x${sizes[3]}`
          ]
        ]
      : []),
    ...(apart
      ? [
          [
            'the two runs of the original show something else here, so chance is not told apart',
            '原版的两遍在这里走到了不同的画面，所以没有区分随机'
          ]
        ]
      : []),
    ...(slower
      ? [
          [
            `comes ${Math.abs(slower)} s ${slower > 0 ? 'later' : 'sooner'} than in the original`,
            `比原版${slower > 0 ? '晚' : '早'} ${Math.abs(slower)} 秒`
          ]
        ]
      : []),
    ...[...words].sort((one, other) => order(one) - order(other)).map(wordNote),
    ...told.sort((one, other) => order(one) - order(other)).map(placeNote),
    ...(alike
      ? [
          [
            `${alike} ${alike === 1 ? 'place moves' : 'places move'} by itself on both sides, much alike`.replace(
              'places move by itself',
              'places move by themselves'
            ),
            `${alike} 处两边都会自己动，动得差不多`
          ]
        ]
      : [])
  ];
}

/** What became of a shader: its verdict, the graphics card, and every reason for not calling it the same. */
export function shaderLines({
  status,
  backend,
  moments = [],
  renderer = {},
  software,
  use,
  still,
  reasons,
  errors = [],
  purpose,
  file
}) {
  const cards = [...new Set([renderer.old, renderer.new].filter(Boolean))].join(' / '),
    count = moments.length;
  return [
    ...(backend ? [[`The shader page used ${backend}.`, `着色器对照页使用 ${backend}。`]] : []),
    ...(count
      ? [
          [
            `${count} ${count === 1 ? 'moment' : 'moments'} with the same numbers on both sides; the dots that differ: ${moments.map(one => `${one.share} %`).join(', ')}.`,
            `两边用同样的参数画了 ${count} 个时刻；不同的像素：${moments.map(one => `${one.share}%`).join('、')}。`
          ]
        ]
      : []),
    ...(cards
      ? [
          [
            `Drawn by ${cards}${software ? ', which is software and says nothing of the devices of players' : ''}.`,
            `显卡：${cards}${software ? '（软件渲染，不能当作真机结论）' : ''}。`
          ]
        ]
      : []),
    ...reasons
      .filter(one => one.code !== 'SHADER_SOFTWARE_RENDERER')
      .map(one => [`${one.code}: ${one.en}`, `${one.code}：${one.zh}`]),
    ...(still ? [['Nothing in the original ever moves it.', '原作里它的参数从来不变。']] : []),
    ...(use?.status === 'unseen'
      ? [
          [
            'Nothing was played to where the game wears it, so only the shader by itself was compared.',
            '没有步骤走到用它的地方，所以只单独对照了着色器本身。'
          ]
        ]
      : []),
    ...errors.map(one => [one]),
    ...(purpose ? [[`On purpose: ${purpose}`, `有意不同：${purpose}`]] : []),
    ...(status === 'same' || status === 'close' || !file ? [] : [[`Its file: ${file}`, `文件：${file}`]])
  ];
}

const shaderTitle = ({ name, way }) => [
  `Shader ${name}${way ? ' (' + way + ')' : ''}`,
  `着色器 ${name}${way ? (way === 'direct' ? '（直接绘制）' : '（离屏绘制）') : ''}`
];

export function reviewText(result) {
  const { screens, sounds, ledger } = result,
    inEnglish = row => (result.change ? asChange(row) : row)[0],
    lines = [...heads(result), ...(result.change ? [] : [ledgerHead(ledger)])].map(inEnglish);
  const section = (title, rows) => {
    if (rows.length) lines.push('', `# ${title}`, ...rows.map(row => `- ${inEnglish(row)}`));
  };
  section('Sounds', sounds.notes.map(heard));
  for (const one of result.shaders ?? []) section(`${shaderTitle(one)[0]}: ${WORDS[one.status][0]}`, shaderLines(one));
  for (const one of [...screens.list].sort((a, b) => rank[a.status] - rank[b.status])) {
    if (one.status === 'same') continue;
    lines.push(
      '',
      `# ${one.name}: ${WORDS[one.status][0]}${one.on ? `, only the ${one.on} side showed it` : ''}${one.share ? `, ${(one.share * 100).toFixed(2)}% of the pixels` : ''}`
    );
    if (!one.on) lines.push(`old-${one.file}.png new-${one.file}.png${one.mark ? ` ${one.mark}` : ''}`);
    const notes = screenNotes(one);
    lines.push(...notes.slice(0, 16).map(row => `- ${inEnglish(row)}`));
    if (notes.length > 16) lines.push(`- … and ${notes.length - 16} more in review.json`);
  }
  const same = screens.list.filter(one => one.status === 'same').map(one => one.name);
  if (same.length) lines.push('', `Same: ${same.join(', ')}`);
  // These may be hundreds of lines.
  section('Open entries of the ledger', ledger.missing ? [] : ledger.unfinished.map(ledgerNote));
  section('Changed or dropped', ledger.reasons.map(ledgerNote));
  section(
    'Entries that the original does not know',
    ledger.others.map(one => [one])
  );
  section(
    'Reasons for a difference that is not there',
    (ledger.idle ?? []).map(one => [one])
  );
  return lines.join('\n').trimEnd() + '\n';
}

const style = `body { font: 15px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 1500px; padding: 24px; color: #1c2430; background: #f4f6f8 }
:root[lang=en] [lang=zh], :root[lang=zh] [lang=en] { display: none }
section, .head { background: #fff; border-left: 5px solid #2e9e6b; border-radius: 6px; padding: 12px 16px; margin: 16px 0 }
.close { border-color: #c9a227 } .explained { border-color: #3f78c4 } .different, .missing, .incomplete { border-color: #d0402b }
section div { display: flex; gap: 12px; flex-wrap: wrap } figure { margin: 0; flex: 1 1 240px; max-width: 460px }
h1, h2 { line-height: 1.25 } h2 { font-size: 16px } small { font-weight: 400; color: #5b6776 } img { width: 100%; background: #dfe4ea }
li, p { overflow-wrap: anywhere } details { margin-top: 8px } button { float: right; font: inherit; padding: 4px 12px }`;

export function reviewPage(result) {
  const { status, screens, sounds, ledger } = result,
    title = result.change
      ? ['The game before and after a change', '改动前后的对照']
      : ['The original and the game written anew', '原版与重写版的对照'],
    both = said => {
      const [en, zh] = result.change ? asChange(said) : said;
      return zh === undefined || en === zh
        ? escape(en)
        : `<span lang="en">${escape(en)}</span><span lang="zh">${escape(zh)}</span>`;
    },
    list = rows => `<ul>${rows.map(row => `<li>${both(row)}</li>`).join('')}</ul>`,
    folded = (title, rows, open) =>
      rows.length ? `<details${open ? ' open' : ''}><summary>${both(title)}</summary>${list(rows)}</details>` : '';
  const row = one => {
    const picture = (file, title) =>
        `<figure><a href="${encodeURIComponent(file)}.png"><img loading="lazy" src="${encodeURIComponent(file)}.png" alt=""></a><figcaption>${both(title)}</figcaption></figure>`,
      shown = [];
    if (one.on !== 'new') shown.push(picture(`old-${one.file}`, ['Original', '原版']));
    if (one.on !== 'old') shown.push(picture(`new-${one.file}`, ['Written anew', '重写版']));
    if (one.mark)
      shown.push(
        picture(one.mark.slice(0, -4), ['Red: different. Blue: moves by itself', '红色：不同。蓝色：会自己动'])
      );
    const notes = screenNotes(one);
    return `<section class="${one.status}"><h2>${escape(one.name)} <small>${both(WORDS[one.status])}</small></h2><div>${shown.join('')}</div>${folded([`${notes.length} notes`, `${notes.length} 条说明`], notes, one.status === 'different')}</section>`;
  };
  const shaderRow = one => {
    const { old = [], new: next = [] } = one.pictures ?? {},
      shown = [
        ...old.map((file, i) => [
          file,
          i ? [`Original, moment ${i}`, `原版，第 ${i} 个时刻`] : ['Original without it', '原版，不加着色器']
        ]),
        ...next.map((file, i) => [
          file,
          i
            ? [`Written anew, moment ${i}`, `重写版，第 ${i} 个时刻`]
            : ['Written anew without it', '重写版，不加着色器']
        ])
      ].map(
        ([file, title]) =>
          `<figure><a href="${encodeURI(file)}"><img loading="lazy" src="${encodeURI(file)}" alt=""></a><figcaption>${both(title)}</figcaption></figure>`
      );
    const kind = one.status === 'not compared' ? 'different' : one.status;
    return `<section class="${kind}"><h2>${both(shaderTitle(one))} <small>${both(WORDS[one.status])}</small></h2><div>${shown.join('')}</div>${list(shaderLines(one))}</section>`;
  };
  const [first, ...rest] = heads(result);
  // An earlier version of the game itself keeps no account of the original.
  const settled = result.change
    ? ''
    : `<section class="${ledger.status === 'complete' ? 'same' : 'incomplete'}"><h2>${both(['Ledger', '台账'])}</h2><p>${both(ledgerHead(ledger))}</p>
${folded([`${ledger.unfinished.length} open entries`, `${ledger.unfinished.length} 条没有完成`], ledger.missing ? [] : ledger.unfinished.map(ledgerNote), ledger.unfinished.length <= 20)}
${folded([`${ledger.reasons.length} changed or dropped`, `${ledger.reasons.length} 条改动或去掉`], ledger.reasons.map(ledgerNote))}
${folded(
  [`${ledger.others.length} entries that the original does not know`, `${ledger.others.length} 条原版里没有的条目`],
  ledger.others.map(one => [one])
)}
${folded(
  [
    `${ledger.idle?.length} reasons for a difference that is not there`,
    `${ledger.idle?.length} 条差异说明现在没有对应的差异`
  ],
  (ledger.idle ?? []).map(one => [one])
)}</section>`;
  return `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title[0]}: ${status}</title>
<style>
${style}
</style>
<script>
const speak = name => (document.documentElement.lang = name);
speak(/^zh/.test(navigator.language) ? 'zh' : 'en');
</script>
<button onclick="speak(document.documentElement.lang === 'zh' ? 'en' : 'zh')"><span lang="en">中文</span><span lang="zh">English</span></button>
<h1>${both(title)}</h1>
<div class="head ${status === 'not compared' ? '' : status}"><p>${both(first)}</p>${list(rest)}</div>
${settled}
${!result.view ? '' : `<section class="${sounds.status}"><h2>${both(['Sounds', '声音'])} <small>${both(WORDS[sounds.status])}</small></h2>${list(sounds.notes.map(heard))}</section>`}
${(result.shaders ?? []).map(shaderRow).join('\n')}
${[...screens.list]
  .sort((one, other) => rank[one.status] - rank[other.status])
  .map(row)
  .join('\n')}
</html>
`;
}

/** What the command prints: all that is open, and where to read the rest. */
export function reviewSummary({
  screens: { list, ...screens },
  sounds,
  ledger,
  errors,
  failures,
  states,
  shaders = [],
  status,
  view,
  stale,
  change,
  stops,
  renamed,
  out,
  seconds
}) {
  const most = 500,
    open = ledger.missing ? [] : ledger.unfinished.map(one => ledgerNote(one)[0]);
  return {
    ...{ status, report: `${out}/index.html`, text: `${out}/review.txt`, view },
    ...(stale && { stale: STALE[0] }),
    screens: {
      ...screens,
      look: list.filter(one => one.status === 'different' || one.status === 'missing').map(one => one.name)
    },
    sounds: {
      status: sounds.status,
      notes: sounds.notes.map(note => (change ? asChange(heard(note)) : heard(note))[0])
    },
    ...(shaders.length && {
      shaders: shaders.map(({ name, status, way, backend, requestedBackend, renderer, software, reasons }) => ({
        ...{ name, status, way, backend, requestedBackend, renderer },
        ...(software && { software }),
        ...(reasons.length && { why: reasons.map(one => `${one.code}: ${one.en}`) })
      }))
    }),
    states: states.filter(one => one.status !== 'same').map(one => one.name),
    failures,
    ...(stops?.length && { stops }),
    ...(renamed && { renamed }),
    errors: errors.new,
    ledger: {
      ...{
        status: ledger.status,
        units: ledger.units,
        does: ledger.does,
        done: ledger.done,
        changed: ledger.changed,
        dropped: ledger.dropped
      },
      ...(ledger.missing && { missing: ledger.missing, blank: ledger.blank }),
      open: open.length > most ? [...open.slice(0, most), `… and ${open.length - most} more in review.txt`] : open
    },
    seconds
  };
}
