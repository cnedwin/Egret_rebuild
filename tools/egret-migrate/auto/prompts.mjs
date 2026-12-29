// SPDX-License-Identifier: Apache-2.0
/**
 * What the agents are told. Each text stands by itself, as an agent may begin anew at any time: it says what the piece
 * is, what to read, what to leave behind, and that the tool checks everything once the agent has ended its turn.
 */
import { LEDGER, partPlace } from './gates.mjs';

/** Where the common layer says what it offers. It stays with the game, for whoever goes on with it. */
export const COMMON_GUIDE = 'docs/common.md';

const list = lines => lines.map(line => `- ${line}`).join('\n'),
  section = (title, text) => (text ? `\n## ${title}\n\n${text}\n` : '');

/** How to write what the owner of the game reads. */
const ownerReads = language =>
  `The owner reads these lines. Write them in ${language}, in words that someone who does not program understands, and speak to the owner as ${language === 'Chinese' ? '“你”, never as “您”, “主人” or “游戏主人”' : '“you”, never as “the owner”'}.`;

/** What holds for every agent that writes. */
const rules = ({ language, lean }) => `
## How this works

- You cannot run anything here, and need not. When you end your turn, the tool checks the types, runs the tests, reads the ledger, and later plays the old game and the new one with the same steps. It then comes back to you with what it found.
- Do the whole of it in this turn. Do not stop to ask whether to go on, and do not leave parts for later.
- Whoever knows the original has to find the same game. Add nothing that it does not do, however useful it seems, not even keys, animations or sounds that the new engine would give for nothing. An idea that would make the game better is a \`QUESTION\`, and stays out of the code until the owner says yes.
- Nobody answers questions while you work. Decide as the original does. Where only the owner of the game can decide, take the way that is closest to the original, and end your answer with a line \`QUESTION: …\`. Whatever a player will notice as different on purpose gets a line \`DECISION: …\`, unless the owner asked for it: that is no decision of yours. What an earlier answer of yours says stays known, so say nothing twice. ${ownerReads(language)}
- The same people watch you work, and see each remark between two steps at once. Make it one short sentence in ${language}, about what a player sees or does, without names from the code.
- \`design/original\`, \`design/how.md\`, \`design.md\`, \`types\` and the project's settings are there to be read. The tool puts back any change to them, and any change to the files of another piece.${
  lean
    ? '\n- The pictures and sounds of this game are too many for a copy, so `assets` is not in your folder. They are in the game all the same, as `slots.json` names them. A file that you put into `assets` joins them, or takes the place of the one of that name.'
    : ''
}
- The name of the game stands in the settings of the project. When its owner wants another one, end your answer with a line \`TITLE: …\` that holds the name alone. The tool writes it wherever players see it: on the tab of the browser, in packages and in stores.
- What the common layer lacks you may add there. Keep what is there working, as other pieces stand on it.
- People go on working on this game for years. Keep the names of the original, give each module a short comment that says what it is for, write small functions, and leave no traces of the old engine, no copies of code and nothing that is not used.`;

/** What the owner of the game said on the page. */
export const notesText = notes =>
  section('The owner of the game says', notes?.length ? list(notes.map(one => one.replace(/\s+/g, ' '))) : '');

const guide = (origin, files = []) =>
  `Read these first, in this order:

${list([
  ...files,
  `\`design/how.md\`: the guide. Its rules hold, and it says what each part of ${origin.name[0]} becomes in Egret 7. Read all of it.`,
  '`design.md`: what this game is made of, and what to look out for.'
])}`;

const numbered = (lines, before = 0) => lines.map((one, n) => `${before + n + 1}. ${one}`).join('\n');

/** The table of the files of a piece: what the old one is called, and where the new one goes. */
const table = piece =>
  ['| Old file, to be read | New file, to be written |', '| --- | --- |']
    .concat(piece.files.map((_, n) => `| \`${piece.originals[n]}\` | \`${piece.places[n]}\` |`))
    .join('\n');

const seenIn = screens =>
  screens?.length
    ? `The original shows it in these pictures. Beside each lies a text with the place and look of every part:\n\n${list(
        screens.map(one => `\`design/original/screens/${one}.jpg\``)
      )}`
    : 'The original was never seen on these screens. Its code and interfaces say how they look.';

/** The first text for a piece. */
export function pieceText(
  piece,
  { language, origin, screens, notes, mend = [], change = [], begun = false, lean = false }
) {
  const isCommon = piece.kind === 'common',
    first = isCommon && !piece.needs.length,
    named = files => files.map(one => `\`${one}\``).join(', ');
  const task = isCommon
    ? `You write ${first ? 'the first part' : 'a part'} of the common layer of a game that moves from ${origin.name[0]} to Egret 7: ${piece.names.join(', ')}. ${first ? 'Every other part of the game will stand on it' : 'What was written before is there already, and other parts will stand on yours'}. Other agents write those at the same time as soon as you are done.`
    : `You write one part of a game that moves from ${origin.name[0]} to Egret 7: ${piece.names.join(', ')}. The common layer is there already, and other agents write the other parts.`;
  const own = [
    `\`${LEDGER}\` lists every thing that the old files do. Go through them from the first line to the last, and give each thing its place: \`at\`, \`status\` and, where it is not \`done\`, \`note\`. Its \`about\` says how.`,
    ...(first
      ? [
          `\`src/main.ts\` starts the game as the original starts. It no longer shows the gallery, \`src/scenes/gallery.ts\`, and the tool then takes that file out. Once the common layer is ready, and before the first screen, it calls \`registerParts()\` of \`src/parts/index.ts\`, which the tool writes. It calls \`register()\` of every other part.`,
          ...(origin.starts ? [origin.starts] : [])
        ]
      : []),
    ...(isCommon
      ? []
      : [
          `\`${partPlace(piece)}\` is yours. Its \`register()\` tells the common layer of your screens and windows by name, so that other parts open them without importing them. Leave it empty if there is nothing to tell.`
        ]),
    ...(piece.later?.length
      ? [
          `Your files use these, which later parts write: ${named(piece.later)}. Do not write them, and import none of them. Leave a small place in your code at which they add themselves, such as a list of functions to call or of values to save, and say in \`${COMMON_GUIDE}\` how they do that.`
        ]
      : []),
    ...(piece.earlier?.length
      ? [
          `These files were written before yours, and use yours in the original: ${named(piece.earlier)}. Add what you write at the place that they left for it, or put it in where the original has it, so that they work as in the original.`
        ]
      : []),
    isCommon
      ? `\`${COMMON_GUIDE}\` tells the others what the common layer offers: each function with its parameters and what it gives, how a screen, a window and a row are made and opened by name, how values are saved, and one short example of each. They read this and not your code, so it has to be complete and exact. ${first ? `Write it in ${language}.` : `It has the parts that were written before. Add a chapter for yours in ${language}, and leave the others as they are.`}`
      : `Open the screens and windows of other parts by the name of their old class, whether they are written yet or not.`,
    `Rules, prices, chances and saved values get tests in \`tests/<name>.test.ts\`, with the numbers that the old code gives. They run with \`node --test\`, so they import only modules that need no engine.`,
    ...(piece.skins.length
      ? [
          `The interfaces of this part are made already: ${piece.skins.map(one => `\`${one}\``).join(', ')}. They are yours. Mend them where they differ from the pictures.`
        ]
      : []),
    ...(mend.length
      ? [
          `These modules of the original were kept, and their types are switched off by a first line \`// @ts-nocheck\`. Take the line out and mend them, without changing what they do: ${mend.map(one => `\`${one}\``).join(', ')}.`
        ]
      : []),
    ...(change.length
      ? [
          `Something has to change in these modules of the original, which were kept too:\n${change.map(one => `  - ${one}.`).join('\n')}`
        ]
      : []),
    ...(piece.opens.length ? [`Other parts that yours opens or is opened by: ${piece.opens.join(', ')}.`] : [])
  ];
  return `${task}
${begun ? '\nAn earlier session began this part. What it wrote is in the files. Look at it first, then go on from there.\n' : ''}
${guide(origin, first ? [] : [`\`${COMMON_GUIDE}\`: what the common layer offers. Use it, and do not write any of it again.`])}
${section('The files', table(piece))}${section('How it looks', isCommon && !(piece.skins.length && screens?.length) ? '' : seenIn(screens))}${section('What belongs to it', list(own))}${rules({ language, lean })}
${notesText(notes)}`;
}

/** What the tool found once a turn ended. */
export const againText = (lines, { notes } = {}) => `The tool checked your work. This is left:

${lines.join('\n')}
Mend all of it, and look for the same mistake elsewhere in your files. An entry of the ledger is \`done\` only when the new code really does it.
${notesText(notes)}`;

/** For an agent that did not write a piece, and only looks. */
export const judgeText = (
  piece,
  { language, origin }
) => `You check the work of another agent. It moved a part of a game from ${origin.name[0]} to Egret 7: ${piece.names.join(', ')}. You change nothing.

Compare the old code with the new one, line by line, and find what a player would notice, and what the ledger claims without being true.

${table(piece)}

${list([
  `\`${LEDGER}\` says where each thing of the old code went. Look at each place.`,
  `\`${COMMON_GUIDE}\` says what the common layer offers, and \`design/how.md\` what each part of ${origin.name[0]} becomes in Egret 7.`,
  'Look for: conditions that were turned around or left out, numbers, times and easings that differ, order of drawing, what happens when a window closes during an animation, listeners and timers that are never ended, values that are not saved or are saved under another name, sounds that are missing, texts that differ, rows that keep what the row before them showed, and what the new game does although the original never did.',
  'A difference in how the code is written is no finding. Neither is anything that you cannot point to in both files.',
  'What nobody notices without measuring is no finding either: a pixel at the edge of what can be touched, parts of a pixel, a few milliseconds. Both games are played with the same steps later on, and every picture, sound and number is compared then. So look above all for what happens seldom, and what goes wrong for good.',
  ...(piece.later?.length
    ? [
        `Later parts write these files, so what the old code does with them is not here yet: ${piece.later.map(one => `\`${one}\``).join(', ')}. That is no finding as long as this part left a place at which they add themselves.`
      ]
    : [])
])}
${
  piece.found?.length
    ? `
Somebody looked at it before you and found this:

${list(piece.found)}

${piece.reply ? `Its author answered:\n\n${piece.reply.replace(/^/gm, '> ')}\n\n` : ''}Look at each of these first. Tell one again, with \`"again":true\`, only where it is still so and the author gave no good reason for it. Then look for what was missed.
`
    : ''
}
Answer with JSON alone:

{"findings":[{"old":"file:line","new":"file:line","what":"what differs, and what the new code has to do","player":"what a player notices, in one short sentence without any names from the code, in ${language}","grave":true}]}

\`grave\` is true when a player sees, hears, gains or loses something else than in the original, or when an entry of the ledger is not true. Without findings, answer {"findings":[]}.`;

/** For an agent that looks whether what was found last is mended, and looks for nothing else. */
export const confirmText = (
  piece,
  findings,
  origin
) => `You check the work of another agent. It moved a part of a game from ${origin.name[0]} to Egret 7: ${piece.names.join(', ')}. You change nothing.

Somebody compared the old code with the new one and found what stands below. The author has worked on it since. Say which of it is still so.

${table(piece)}

${numbered(findings.map(one => `${one.what} (old: ${one.old || '?'}, new: ${one.new || '?'})`))}
${piece.reply ? `\nThe author answered:\n\n${piece.reply.replace(/^/gm, '> ')}\n` : ''}
Look at both files for each of them, and go by the code, not by the answer. The lines may have moved. What was never so, or makes no difference to a player, is not still so. Look for nothing else.

Answer with JSON alone, and with the numbers from above:

{"still":[{"number":1,"why":"what the new code still does otherwise"}]}

When all of it is mended, answer {"still":[]}.`;

export const findingsText = (
  findings,
  { notes } = {}
) => `Another agent compared your work with the original and found this:

${list(findings.map(one => `${one.what} (old: ${one.old || '?'}, new: ${one.new || '?'})${one.why ? ` It is still so after your last turn: ${one.why}` : ''}`))}

Check each against the old code. Mend what is right, and leave what is not, with one line in your answer that says why. Mend the ledger too where it claimed something that was not so.
${notesText(notes)}`;

/** For the differences that the two games showed when both were played. */
export function walkText(
  { pieces, lines, pictures, steps, view, turned, drew, asked, question, maybe = false, open = [], cures = [] },
  { language, origin, notes, begun = false, lean = false }
) {
  const files = pieces.flatMap(piece => piece.files.map((_, n) => [piece.originals[n], piece.places[n], piece.id])),
    said = question
      ? `Whoever wrote the new game asked its owner: “${question}” The answer: “${asked}”`
      : `Its owner looked at the new game and says: “${asked}”`,
    wanted = maybe
      ? 'Change what this asks for. When the game is like that already, or nothing is asked for, change nothing.'
      : 'Change the new game so.';
  const task = asked
    ? `A game moved from ${origin.name[0]} to Egret 7. ${said} ${wanted} Where the owner wants something else than the original has, the owner is right. Where the owner tells of a fault, find what brings it about, and mend it wherever that can show, not only where the owner saw it: after a lost round as after a won one, in a window of another shape, with an older save. Where the same words stand in other places too, and the owner says nothing of those, leave them as they are, and ask with a line \`QUESTION: …\` whether they are to change as well. A new screen or window is told to the common layer in \`register()\` of its part. A part of its own is one more module in \`src/parts\` with a \`register()\`, and here you may name it in \`src/parts/index.ts\`. What only the settings of the project can bring about, such as the size of its window, the owner changes in Egret Wing: say so with \`UNFIXABLE\`.`
    : `A game moved from ${origin.name[0]} to Egret 7. The tool played both with the same steps${view ? `, in a window of ${view}${turned ? ' that was opened on its side and turned once the first screen was there, as when a phone is turned while somebody plays' : ''}` : ''}${drew === 'WebGL 2' ? ', and the new one was drawn with WebGL 2, as in mini games and on many phones' : ''}, and they differ. Find out why, and mend the new game.`;
  const waiting = open.length
    ? `The owner was asked this and did not answer yet:

${list(open.map(({ number, text }) => `${number}: ${text}`))}

When the words above answer one of these, end your answer with a line \`ANSWERED: <its number>\`, whether or not anything had to be changed for it.`
    : '';
  const known = cures.length
    ? `Some of this was met on other ways through the game too. What was done about it there:

${list(cures.map(({ did, steps }) => `${steps.map(one => `\`${one}\``).join(', ')}: ${did}`))}

See first whether the same helps here.`
    : '';
  return `${task}
${begun ? '\nEarlier turns mended some of it already.\n' : ''}${section('Questions', waiting)}${section('What the tool found', lines)}${section('Met before', known)}
${section(
  'Look at these',
  list([
    ...pictures.map(one => `\`${one}\``),
    ...steps.map(one => `\`${one}\`: the steps that were played`),
    `\`${COMMON_GUIDE}\`: what the common layer offers`,
    `\`design/how.md\`: how the parts of ${origin.name[0]} behave, and what they become in Egret 7`
  ])
)}
Pictures come in pairs: \`old-\` is the original, \`new-\` the new game. A number at the end is so many frames later.

## The files that take part

| Old file, to be read | New file |
| --- | --- |
${files.map(([old, next]) => `| \`${old}\` | \`${next}\` |`).join('\n')}

Look for the cause, not for a number that makes the pictures equal. When the new game stopped before the end of the steps, begin with that. What was not reached is told as missing.

Before each press and each picture both games are brought to the same moment of a scene, however long each of them took to load it. So add no waits for that. ${origin.lists}

Where chance or the hour decides what both show, two right games differ as well. Then, and when the steps stop in the original, change the steps in \`design/steps\` and not the game: give both the same start with \`export const query = 'seed=7'\`, if the original reads such a parameter, or with \`export const storage\`. The pictures that the steps take have to stay.

Only what is meant to differ goes into \`differences\` of \`${LEDGER}\`, under the name that the report gives it, with the reason: what the owner of the game wants otherwise, a fault of the original that was mended, or a service that no longer exists. ${ownerReads(language)} A difference that you cannot mend is not one of these: end your answer with a line \`UNFIXABLE: <its name in the report> <why, in ${language}>\` for it, and change nothing for its sake.

${
  asked
    ? `The owner reads what came of this. End your answer with a line \`MENDED: …\`: at most three short sentences in ${language}, without names from the code, about what is otherwise now for a player. After a fault, say what had brought it about, where else it could show and is mended too, and what you could not try, so that the owner tries it.`
    : `Whoever watches wants to know what came of the difference. End your answer with a line \`MENDED: …\`: one short sentence in ${language}, without names from the code, about what looked, sounded or went otherwise for a player and is right now. When the game was right all along, and only the steps that try it were changed, say just that.`
}
${rules({ language, lean })}
${notesText(notes)}`;
}

/** For the next agent, after one that changed nothing. */
export const secondText = reasons =>
  reasons.length
    ? `Another agent looked at this, changed nothing and gives these reasons:

${list(reasons)}

See for yourself whether they hold. If they do, give them again in the same form. If not, mend it.
`
    : `Another agent looked at this and changed nothing. Mend it, or say with \`UNFIXABLE\` why nobody can.
`;

/** For an agent that reads once more what the owner is told at the end. `faults` are numbered on from `lines`. */
export const toldText = ({
  lines,
  code = 0,
  faults,
  unseen = [],
  asked = [],
  again = false,
  language,
  origin
}) => `You check what the owner of a game reads at the end of its move from ${origin.name[0]} to Egret 7. You change nothing.

The new game is here, with its code in \`src\`, and the code of the old one is in \`design/original\`. The lines below tell the owner how the new one differs from the old one. They were written along the way, and the game was changed after most of them. Some may hold no longer, and several may tell of the same thing.${code ? ` Lines 1 to ${code} are for programmers, and name the places in the old code that they are said of.` : ''}

${numbered(lines) || 'There are no such lines.'}
${faults.length ? `\nThese are faults of the new code that somebody had found. Nobody has looked since whether they are mended:\n\n${numbered(faults, lines.length)}\n` : ''}${asked.length ? `\nThe owner asked for this, so what the new game does because of it is right:\n\n${list(asked)}\n` : ''}${unseen.length ? `\nThese things of the old game are written anew as well, but none of them came up while the tool played both games. The owner tries them by hand before players get the game:\n\n${numbered(unseen, lines.length + faults.length)}\n` : ''}
Look at the code of both games for each of them, and go by it, not by comments or documents. When you are not sure, leave a line as it is.

Answer with JSON alone, with the numbers from above. Within a text, quote with ${/Chinese/.test(language) ? '“ ” or 「 」' : '“ ”'}: a plain quotation mark ends it.${again ? ' The last answer to this was no JSON that can be read.' : ''}

{"gone":[2],"same":[[3,7]],"words":{"5":"the line said anew"}${unseen.length ? `,"tries":{"${lines.length + faults.length + 1}":"what to do, and what is to be seen or heard then"}` : ''}}

- \`gone\`: lines that hold no longer, because the new game does by now what the old one did, lines that only tell what is as it was in the old game, and faults that are mended or only tell of what the owner asked for. A line that names several places is one only when it holds in none of them. What was wrong in the old game and is right in the new one is a difference: such a line stays.
- \`same\`: lines that tell of one and the same thing, first the one that says it best.
- \`words\`: a line said anew, when it is not in ${language} or only a programmer understands it.${code ? ' Leave those for programmers as they are.' : ''} ${ownerReads(language)}${
  unseen.length
    ? `
- \`tries\`: for each thing that never came up, how a player gets there and what is to be seen or heard then, as one short line in ${language} that begins with the screen, such as “${/Chinese/.test(language) ? '战斗：点一个还在冷却的技能，它的图标会左右晃几下' : 'Battle: tap a skill that is still charging, and its icon shakes'}”. Things that come up together get the same line, word for word. What no player can bring about gets an empty one.`
    : ''
}

When nothing has to be done, answer {}.`;

/** For an agent that writes steps for what the exploration did not reach. */
export const scoutText = ({
  missing,
  left = [],
  failures = [],
  language,
  origin
}) => `A tool played a game of ${origin.name[0]} by itself to find out what is in it, and did not get everywhere. Write steps that reach the rest. The same steps later play the new version of the game, so that both can be compared.

${list([
  ...(origin.outline
    ? [
        '`original/` is the source of the game: its code and its tables.',
        '`interfaces.txt` has the nodes of every scene and prefab that say something, hear a finger or have a script. Steps find them by these names, which the new game keeps. It has none of the old components, so find nothing by its `class`.'
      ]
    : ['`original/` is the source of the game: its code, its interfaces and its tables.']),
  '`screens/` holds what the game showed so far, with a text beside each picture that names everything on it.',
  '`steps/` holds the steps that the tool found. Yours go there too, in new files `steps/x-<name>.mjs`. Leave the others alone.',
  '`how.md` says in its second section what steps can do, and what they are for.'
])}

## What never ran

${missing}
${section(
  'What the tool saw and did not press',
  left.length
    ? `The screen comes first. What says nothing is found by ${origin.outline ? 'the name of its node, `{ name, nth }`' : 'its class, `{ class, nth }`'}.\n\n${list(left)}`
    : ''
)}${section('What went wrong with the last steps', failures.length ? list(failures) : '')}
## What to write

- One file for each way through the game, short, with a name that says what it is about: a lost round, a full bag, a return after a day.
- Its first line says the same in ${language}, as a comment of a few words: \`// A lost round\`. People who watch the work read it.
- Begin from the first screen, as a player does. To begin further on, export \`storage\` with a save such as the game writes itself. The code says what is in it.
- Wait for what the screen shows (\`until\`, \`gone\`), not for a number of frames. Take a \`shot\` of every state that a player sees.
- What only the code can bring about goes through \`evaluate\` in the old game alone and is worth nothing for a comparison. Leave it out.
- Some things cannot be reached at all: dead code, services that no longer answer. Name them in your answer, one per line, as \`UNREACHABLE: <file:line> <reason in ${language}>\`.

Nobody answers questions while you work, and you cannot run the steps. The tool plays them once you end your turn, and tells you what went wrong.
`;

/** The lines of an answer that begin with a word such as `QUESTION`. */
export const linesOf = (word, text) =>
  [...String(text ?? '').matchAll(new RegExp(`^[\\s>*\`-]*${word}[*\`]*\\s*[:：][*\`]*\\s*(.+)$`, 'gm'))].map(
    ([, line]) => {
      const bare = line
        .trim()
        .replace(/^(\*+|`)([^*`]+)\1$/, '$2')
        .replace(/\*+$/, '')
        .trim();
      // A whole line may be shown as code. Then its end is still there.
      return bare.split('`').length % 2 ? bare : bare.replace(/`$/, '');
    }
  );

/** The JSON in an answer, though there may be words around it. */
export function jsonIn(text) {
  const said = String(text ?? ''),
    from = said.indexOf('{'),
    to = said.lastIndexOf('}');
  if (from < 0 || to < from) return undefined;
  try {
    return JSON.parse(said.slice(from, to + 1));
  } catch {
    return undefined;
  }
}
