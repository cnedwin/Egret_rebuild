// SPDX-License-Identifier: Apache-2.0
/**
 * How a game is split into milestones, and what the agent is asked for each of them.
 *
 * Wing had asked for milestones of "about twenty minutes" each, on the skeleton of the whole game. Eight descriptions
 * of eight kinds of game then came back as eight to eleven milestones each, a toy of one minute as many as a strategy
 * game: the first laid out empty screens for the rest, and what decides whether anyone plays the game twice came late
 * or not at all. A milestone now settles one thing that would make the player leave if it were broken, the worst of
 * them first, and the game decides how many there are (`splitSection`).
 *
 * Each milestone of `plan.json` is a card (`readCard`): what the player can do then (`build`), how to tell that it is
 * done (`pass`), the lazy way of playing that must not get through (`lazy`), what the creator is asked to try (`trial`)
 * and what it leaves out (`leave`). The plan itself says how long the game is to last (`minutes`), what was decided for
 * the creator (`decided`) and what may come after (`later`). Every one of these may be missing: plans written before
 * them are built as they are.
 *
 * The request of a milestone is written when its turn comes, not with the plan: its card, what design.md holds it to,
 * what the game has by then, read from its files, and what the last check left open (`stepBlocks`). The agent may put
 * right the cards of the milestones to come with what it learned, and nothing else of the plan (`holdPlan`). What was
 * asked, answered and checked is kept in the game's `.wing/steps/` (`writeStepRecord`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pictureLines, picturesShown } from './design-folder.mjs';
import { writeFileDurable, writeJsonDurable } from './durable-file.mjs';
import { readDesign } from './game-design.mjs';
import { gameTestFiles } from './game-tests.mjs';

/** The game's plan, in its folder. */
export const PLAN_FILE = 'plan.json';

/** Where a game keeps what was asked for each milestone and what came of it. */
export const STEPS_DIR = path.join('.wing', 'steps');

/** What a milestone's card says beside its title and its systems. */
const CARD_FIELDS = ['build', 'pass', 'lazy', 'trial', 'leave'];

const clip = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const list = value => (Array.isArray(value) ? value : []);

/** A milestone's title as Wing knows it by: one line. One with a line break in it had a record nobody could find. */
export const titleText = value =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 40).trim() : '';

/**
 * `titles` with each that was there before told apart by a number. Wing knows a milestone by its title: of two alike,
 * one had taken the other's card when the creator moved it on the roadmap.
 */
export function apart(titles) {
  const seen = new Set();
  return titles.map(title => {
    let own = title;
    for (let nth = 2; seen.has(own); nth++) own = `${title.slice(0, 34)}（${nth}）`;
    seen.add(own);
    return own;
  });
}

/**
 * A project's record of its plan with each milestone by the title Wing knows it by now: an earlier Wing kept a title
 * with the line break in it, and two milestones of one title. Null without one.
 */
export function titledPlan(plan) {
  if (!Array.isArray(plan?.milestones)) return plan ?? null;
  const titles = apart(plan.milestones.map(milestone => titleText(milestone?.title)));
  return { ...plan, milestones: plan.milestones.map((milestone, index) => ({ ...milestone, title: titles[index] })) };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
}

/**
 * The laziest ways to play games of a kind, each with how far it gets at most, for the agent to choose from or to find
 * its own by. A lazy way that must simply "not get through" fitted only games one can lose: a shop that never closes, a
 * block puzzle that ends in a loss for everyone and a game of cards that luck wins now and then each passed a check
 * that said nothing. `kinds` are the genres of a sort of game and `said` what a description says of one that is no genre;
 * `wide` marks the two, far apart, that are shown when Wing knows neither. A draft that the creator of Wing has yet to
 * settle: this list is the only place it is written.
 */
export const LAZY_PLAYS = [
  {
    name: '自己出手的动作',
    kinds: ['action'],
    plays: ['站着不动只按住攻击，撑不到认真玩的一半', '只绕圈不出手，赢不了'],
    wide: true
  },
  { name: '射击、弹幕', kinds: ['shooter'], plays: ['停在下方中间不动，过不了第一个首领'] },
  { name: '自动开火的割草', kinds: ['survivors'], plays: ['站着不动、升级总选第一个，撑不到认真玩的一半'] },
  { name: '闯关、跑酷', kinds: ['platformer'], plays: ['按住一个方向、隔固定时间跳一下，走不到一半'] },
  { name: '节奏', kinds: ['rhythm'], plays: ['一直连打或全部按住，得分不到一半'] },
  { name: '反应、弹球、体育', kinds: ['timing', 'breakout', 'sports'], plays: ['不看球也不看时机，得分不到一半'] },
  {
    name: '三消、益智、落块',
    kinds: ['puzzle', 'physics-puzzle'],
    plays: ['每次做最先看到的一步，前几关能过，整款过不到一半', '每块不挪不转直接落下，得分不到一成']
  },
  { name: '塔防', kinds: ['tower-defence'], plays: ['只造一种、全堆在入口，从第三关起守不住'] },
  { name: '策略', kinds: ['strategy'], plays: ['只出一种兵、见人就打，对上会应变的对手赢不到三成'] },
  { name: '经营', kinds: ['management'], plays: ['每天照旧、有钱不花，开不出下一样东西'] },
  { name: '放置', kinds: ['idle'], plays: ['如果升级是核心选择，比较从不升级和合理升级的收益，离线收益仍须兑现'] },
  { name: '卡牌、桌牌', kinds: ['cards', 'tabletop'], plays: ['总出第一张能出的，打上一千局，胜率明显低于认真打的'] },
  {
    name: '剧情、恋爱',
    kinds: ['story', 'romance'],
    plays: ['只有承诺了更难到达的结局时，才查每次乱选能否轻易到达它']
  },
  {
    name: '推理',
    kinds: ['deduction'],
    plays: ['随便填，蒙对的机会低于百分之一', '挨个试词，比看线索慢或者丢评价']
  },
  { name: '竞速、驾驶', kinds: ['driving'], plays: ['从不刹车，能跑完但拿不到名次'] },
  { name: '潜行', kinds: ['stealth'], plays: ['不躲，直着走过去，第一道岗就被发现'] },
  { name: '冒险、角色扮演', kinds: ['rpg'], plays: ['一路普通攻击不看血量，过不了第一个首领'] },
  {
    name: '安静、不会输的',
    kinds: ['collecting', 'exploration'],
    plays: ['什么都不做，不判输，也没有新东西'],
    wide: true
  },
  {
    name: '认字、学习',
    kinds: [],
    said: /认字|识字|拼音|单词|背诗|算术|加减法|学习|spelling|vocabulary/i,
    plays: ['从头到尾不看字，挨个点开、拿画对画，照样走到底，但每一回都要多点一两下']
  },
  {
    name: '双人同屏',
    kinds: [],
    said: /双人|两个人|二人|同屏|两人一起|co-?op|two players/i,
    plays: ['一个人放着不动，合作的过不了关，对战的赢不了']
  },
  {
    name: '联机',
    kinds: [],
    said: /联机|联网|在线对战|跟朋友|和朋友|online|multiplayer/i,
    plays: ['全程躲着，或快输时断线，不算赢']
  }
];

/**
 * The lazy plays of the sorts of game a description is of, as examples for the agent: its two leading kinds, and what it
 * says itself (`said`). Two far apart when neither is known: eight sorts at once had read as a list to copy from.
 */
function lazyExamples(genres, brief) {
  const own = LAZY_PLAYS.filter(
    entry => entry.kinds.some(kind => genres.slice(0, 2).includes(kind)) || entry.said?.test(brief)
  );
  return (own.length ? own : LAZY_PLAYS.filter(entry => entry.wide))
    .map(entry => `${entry.name}：${entry.plays.join('；')}`)
    .join('。');
}

/**
 * The first of the rules a game is split by: how the creator's words are read, by who may `ask` them something too.
 * `network` is as `splitSection` has it.
 * Friends who are each on a phone of their own had been promised for the first version, and the creator was told only
 * once it was planned that this takes a server they have to set up.
 */
const wordsRule = (
  network,
  { asks = false } = {}
) => `**Read the creator's words.** Take from them what the player does, what is in the game, what is ruled out, and where
   and with whom it is played. What they rule out stays out. Of a thing games of the kind often have, ask: would
   someone who knows the kind say, without it, that this is not that kind of game? Then it counts as said: the upgrades
   to pick in a survivors game, the boss that ends a stage of bullets, the waves and the money of a tower defence, what
   an idle game makes and improves. Otherwise it goes in \`later\`: a boss in a match-three, a shop in a runner, energy
   in a detective game. Of a game the creator names, the three or four things anyone thinks of at its name count as
   said. Where the words can be read two ways, take what most people who say them mean, and put the choice in
   \`decided\`. What cannot be given here${asks ? ', unless you ask about it,' : ''} goes in \`decided\` too, with the
   nearest thing that works: a window that floats over the desktop; a voice actor (the phone's own voice reads instead, and some phones have none for Chinese)${
     network === 'own'
       ? '.'
       : `;
   friends each on a phone of their own, which takes a server that the creator sets up, so the first milestone has no
   network in it.`
   }`;

const SIZE_RULE = `**Settle its size.** A toy is a few minutes of one thing, played over and over; a short match against others is one
   too. A standard game is played through in half an hour to an hour, a long one in hours. When neither the words nor
   the kind say, it is a standard game.`;

/** What stands in the place of both once the creator has the page before them that was written by them. */
const PAGE_RULE = `**Keep to the page above.** It has settled what the creator's words mean, what counts as said, what waits in
   \`later\`, how large the game is and what is played first.`;

/** What would make a player leave is ranked, and what it takes to try the worst. */
const WORST_RULES = [
  `**Rank what would make the player leave**, and keep the worst three or four. Ask of each: with everything else right
   and only this broken, would they quit in the middle, or never open it again?
   - The main action does not feel as the words promise: 爽, 紧张, 安静.
   - It stops before a result: the game locks up, a level or a puzzle has no solution, the goal is not to be found.
   - What to act on is not seen or not reached, on the device and by the number of people the words name; without a
     word, by one person on a phone.
   - Choices do not matter: one move wins everything, or the other side is a fool.
   - The numbers do not hold: everything is plentiful too early, or stays out of reach.
   - It is over much sooner, or drags on much longer, than it says; or, in a game that keeps moving, half a minute
     passes with nothing to want.
   - What it says is wrong: a sum, a word or how it sounds, a fact, a beat that is off its music.
   - Nobody wants to know what happens next: the people all want the same thing, and talk alike. Only a person can judge
     this, in \`trial\`; never count pet phrases instead.
   - It does not fit where it is played: it makes a noise at work, two pairs of hands are in each other's way, a child
     cannot read it.
   - Earned progress is lost on reopening or reconnecting, or a promised choice cannot be undone.
   - Those who play together do not see the same result.
   - The third level, character or day asks for nothing new.`,
  `**Find the least that tries out the worst one.** What has to be there before anyone can tell whether it holds? Each
   of those comes with it in the first milestone, in its smallest amount, and has no milestone of its own: two clerks,
   three teas and five days for the books of a tea shop; six cards and three foes for a game of building a deck; the
   whole of a game of falling blocks. What the words did not name and this needs goes in \`decided\`. A technique it
   cannot do without, and you are unsure of, is tried there at its worst: the hardest bend of a race, the largest crowd.`
];

/** How the rest is put in order and measured out. */
const REST_RULES = [
  `**Order the rest** by how bad it is when broken; of two as bad, first the one whose failure would throw away more of
   the work. Two that cannot be tried without each other are one milestone.`,
  `**Add content by what is new to the player.** A way to play is new when it asks for an action or a judgement they
   have not needed before, each counted on its own: where to stand and beside whom are two. A milestone, the first too,
   brings at most three. Other numbers, looks, words, cards and single moves of a fight are rows of tables, and come
   whole with the way to play they belong to. What is written by hand comes about four thousand characters at a time
   (one person's story, two cases), what is placed by hand about ten levels of a 2D game, or two or three stretches of
   a 3D place.`,
  `**Say in one sentence what is new for the player** after each milestone. One without such a sentence joins its
   neighbour.`
];

const numbered = rules => rules.map((rule, at) => `${at + 1}. ${rule}`).join('\n');

const FIRST_MILESTONE = `**The first milestone** settles the worst thing and is played from its start to a result, or, in a game without an end,
to its first new thing. It has its main screen at its final quality, the main action with its own sound (unless explicitly silent) and its answer
on the screen, a line that tells how to play (for who cannot read, a hand that shows it), and every control within
reach. When that is too much, cut content, never what it settles. When what it settles is a sum (the books of a shop,
how strong the other side is, whether a puzzle can be solved), get the game to start, make the numbers hold in a rule
test, and finish the picture after that.`;

/**
 * What the first milestone of a game is, from the creator's words: the first rules of `splitSection`. The page a creator
 * reads before the build (`game-brief.mjs`) is written by them too. Written without them, it promised a first version
 * that the plan then had to take back. `network` is as `splitSection` has it.
 */
export const readingRules = ({ network = '' } = {}) =>
  `${numbered([wordsRule(network, { asks: true }), SIZE_RULE, ...WORST_RULES])}\n\n${FIRST_MILESTONE}`;

/**
 * How the task tells the agent to split the game into milestones, and what the card of each says. `brief` is what the
 * creator described and `genres` the kinds it is of; `network` is `'own'` when this computer runs an EGS project of the
 * creator's own, whose rules a game played over a network can use from its first milestone. `page` is whether the task
 * holds the page the creator read (`game-brief.mjs`), which was written by the first of these rules: an agent that read
 * the words again by them wrote the same, and told the creator twice what the page had told them.
 */
export function splitSection({ genres = [], brief = '', network = '', page = false } = {}) {
  return `## How to split the game into milestones

A milestone settles one thing that would make the player leave if it were broken. The game decides how many there are: a
toy may have one, a long game ten. Do not split by kind of work (art, sound, menus) or by the clock, and do not add
milestones to reach a number. The recipe of a kind of game says how things are built; which of them this game has is
settled here.

${numbered([...(page ? [PAGE_RULE] : [wordsRule(network), SIZE_RULE]), ...WORST_RULES, ...REST_RULES])}

${FIRST_MILESTONE} It also has what costs little now and much
later: the words in two languages, the title with its settings and credits, the pause and play by finger (see The
foundation).

**The last milestone** only finishes: the rest of the sounds, the way in for a new player, the names in the credits, the
store page, the balance of the whole. A toy finishes in its first when there is no more to it than what that settles, such
as a wheel to spin; otherwise the rest of its content and the finish make a second. Some of it comes sooner where the
game needs it: music and voices when they are the game (rhythm, learning to read, horror), and saving in the first
milestone when the fun is in what builds up, or a run lasts ten minutes or more (idle, management, raising, a story, a
case, an open world)${page ? ', or the page says that it is saved' : ''}; the first milestone's \`pass\` then says that what was built up is
still there when the game is closed and opened again.

${
  network === 'own'
    ? `**A game played over a network.** This computer runs an EGS project of the creator's own, so two people may play over
it in the first milestone, when that is where the game would fail. Keep every action a command and the result decided in
one place.`
    : `**A game played over a network** makes every action a command and decides the result in one place from its first
milestone, so that the network can take it over without new rules. Where one screen shows both players, that milestone is
two people on one computer. Where the view follows one player, never split the screen: the rule tests play the second
player until the network comes. The milestone that connects them says in its card what the creator has to set up: this
computer has no server with this game's rules.`
}
People play both sides, never a bot in the place of one; only Wing's checks press the keys of both. \`pass\` holds what
a rule test can tell, such as the same commands giving the same score on both sides; that two people played it goes in
\`trial\`.

Each milestone of \`plan.json\` is a card, in plain Chinese, for the creator, who reads it and then plays the result. So
an answer or a turn of the story stands in design.md alone, and in no card, title or \`decided\`:

- \`title\`: what the player can do then, in about ten characters.
- \`build\`: how it plays and what the screen shows, with this game's own names, places and things.
- \`pass\`: two to four lines that tell it is done, each with its number and each something Wing can look at: a rule
  test (a dozen runs tell only a large difference, a closer one takes hundreds, and all the tests together have a
  minute), the game playing itself, a picture of a screen, the frame rate on a slowed processor. What takes a person, a
  real phone or a real network goes in \`trial\`.
- \`lazy\`: how to get furthest in this very game without doing what it is about, and how far that gets at most against
  playing well. Choose a threshold the rules and the promise justify. Half as far is a starting point only for a
  score or distance that rewards skill. Never penalize the intended way to play (waiting in an idle game, exploring at
  leisure or choosing between equally valid endings). Compare what the game has: how often it wins, how long it
  lasts, its score, how many new things it gets to see, which ending; a game of luck, such as one of cards, over a
  thousand runs or more. Examples from other games, to think from and not to copy: ${lazyExamples(genres, brief)}。
  Leave it out where nothing can be done well or badly, such as a wheel to spin, and of a milestone that only finishes or
  connects. Add nothing to the game to have something to write here.
- \`trial\`: the one thing the creator should try, and what they should feel: what no program can judge.
- \`leave\`: what it leaves out, and which milestone brings it.

Where they disagree, the creator's latest words come first, then the page they approved, then the card, then design.md.
`;
}

/** How a game is built so that its milestones add to it. */
export const GROW_SECTION = `## Built to grow

The creator may play each milestone before the next exists. Build so that the next one adds to the game instead of
rewriting it:

- **One state, from the start.** One module holds the game's state. What later systems will read and change has its
  place in it from the first milestone. The content is in tables, and the rules are apart from the view.
- **Each milestone brings its own screens.** A screen, a button or an entry comes with the milestone that makes it work.
  No empty screens, no locked buttons and no words about what is to come: whoever the creator shows the game to sees
  only what works.
- **Each later milestone plugs in.** It reads and changes the state, and leaves what works, and what the creator has
  changed, as it is.
`;

/** The card of a milestone as `plan.json` gives it: only the fields it has besides `build`, each within its bounds. */
export function readCard(milestone) {
  const pass = (Array.isArray(milestone?.pass) ? milestone.pass : [milestone?.pass])
    .map(line => clip(line, 240))
    .filter(Boolean)
    .slice(0, 6);
  const card = {};
  if (pass.length) card.pass = pass;
  for (const field of ['lazy', 'trial', 'leave']) {
    const value = clip(milestone?.[field], 300);
    if (value) card[field] = value;
  }
  return card;
}

/** What the creator may have instead of a thing decided for them, as it reads after 可以换成. */
export const insteadOf = text => text.replace(/^(?:也?可以?)?(?:换成|改成|换为|改为)[：:，,\s]*/, '');

/**
 * What a plan says beside its systems and milestones: how many minutes a run and the whole game last (`minutes`), what
 * was decided for the creator and what they may have instead (`decided`), and what may come later (`later`). Only what
 * it says.
 */
export function readPlanNotes(read) {
  const notes = {};
  const minutes = {};
  for (const key of ['run', 'whole']) {
    const value = Number(read?.minutes?.[key]);
    if (Number.isFinite(value) && value > 0) minutes[key] = Math.min(Math.round(value * 10) / 10, 100_000);
  }
  if (Object.keys(minutes).length) notes.minutes = minutes;
  const decided = list(read?.decided)
    .map(entry => ({ what: clip(entry?.what ?? entry, 160), instead: insteadOf(clip(entry?.instead, 160)) }))
    .filter(entry => entry.what)
    .slice(0, 12)
    .map(({ what, instead }) => ({ what, ...(instead ? { instead } : {}) }));
  if (decided.length) notes.decided = decided;
  const later = list(read?.later)
    .map(entry => clip(entry?.what ?? entry, 120))
    .filter(Boolean)
    .slice(0, 24);
  if (later.length) notes.later = later;
  return notes;
}

/**
 * What a milestone's builder is told of its card. `last` is the plan's last, which may have no lazy way to play. A writer
 * that answers with patches (`patch`) has neither the plan nor the tests before it, and is not asked for them.
 */
function cardBlock(milestone, { last = false, patch = false } = {}) {
  const card = readCard(milestone);
  const unsaid = patch
    ? ''
    : `Before you build, write in this milestone's card in ${PLAN_FILE} how to tell that it is done: \`pass\`, two to ` +
      'four lines in Chinese, each with its number and each something Wing can look at (a rule test, the game playing ' +
      'itself, a picture), and, unless nothing in it can be done well or badly, `lazy`, how to get furthest without ' +
      'doing what the game is about and how far that gets at most. Then build to them.';
  const lazy = card.lazy ? `The laziest way to play, and how far it gets at most: ${card.lazy}` : '';
  return [
    milestone.build ? `Build: ${milestone.build}` : '',
    card.pass ? `It is done when:\n${card.pass.map(line => `- ${line}`).join('\n')}` : unsaid,
    lazy && !patch
      ? `${lazy}\nPlay it in a rule test beside a player who plays well (\`policy: 'lazy'\`, with this milestone's title ` +
        'in `step`, see Tests): the test fails when it gets further than that.'
      : lazy,
    card.pass && !card.lazy && !last && !patch
      ? 'Its card names no lazy way to play. When one would get as far as playing well, add it there as `lazy` and test it.'
      : '',
    card.trial ? `The creator will then try this, and it has to hold when they do: ${card.trial}` : '',
    card.leave ? `What it leaves out, and when that comes: ${card.leave}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * A milestone in a few words of its own, for what looks up the engine's guides and the game's modules by words: its
 * whole request, which also says what to leave out and what was wrong before, had brought up the recipe of a tower
 * defence for a match-three that was to have none.
 */
export function stepTopic(milestone) {
  return [milestone.title, milestone.build, list(milestone.systems).join('、')].filter(Boolean).join('\n');
}

/** The systems of a milestone, each with what it does and where it connects, as far as the plan says. */
function systemsBlock(plan, milestone) {
  const systems = list(plan.systems).filter(system => milestone.systems.includes(system.name));
  if (!systems.some(system => system.what)) {
    return milestone.systems.length ? `Its systems: ${milestone.systems.join(', ')}.` : '';
  }
  return `Its systems:\n${systems
    .map(
      system =>
        `- ${system.name}${system.what ? `: ${system.what}` : ''}${system.connects ? ` (connects: ${system.connects})` : ''}`
    )
    .join('\n')}`;
}

/** How much of design.md the request of a milestone quotes. */
const QUOTED_LINES = 12;
const QUOTED_CHARACTERS = 1500;

/**
 * The three bullets of design.md's `## 验收` that say how the game's first moment plays: the first milestone is given
 * them apart (`playerMoments`), and they are of no other.
 */
const MOMENT = /^\s*(?:[-*]|\d+[.)])\s+【(?:起手|回应|余韵)】/;

/** A heading or a line about the whole game, whatever systems what stands under it names. */
const OF_THE_WHOLE = /平衡|整局|全局|整款|时长|胜率|\bbalance\b|\bwhole game\b/i;

/** The rule under the head of a Markdown table. */
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/**
 * The lines of design.md's `## 验收` that a milestone is held to: those that name one of its systems, with what is
 * written under each, and for the plan's last milestone those of the whole game too (how long it lasts, how often each
 * side wins). A request that only pointed at the document left most of its conditions unread. What stands under a line
 * or a heading is of the system that one names: the last milestone had been given the details of every other system,
 * without the lines they belong to. Empty when it says nothing of them.
 */
export function milestoneAcceptance(dir, plan, index) {
  const own = plan.milestones[index].systems.filter(Boolean);
  const others = list(plan.systems)
    .map(system => system.name)
    .filter(name => name && !own.includes(name));
  const last = index === plan.milestones.length - 1;
  const names = (line, systems) => systems.some(name => line.includes(name));
  const rows = (readDesign(dir)?.['验收'] || '').split('\n');
  const kept = [];
  // Whose the heading over the lines read now is, and the lines they stand under, each with whose it is: `own`,
  // `other`, `whole` for the whole game, or '' for one that says nothing of it.
  let headed = '';
  let above = [];
  rows.forEach((line, at) => {
    const head = line.includes('|') && TABLE_RULE.test(rows[at + 1] ?? '');
    if (!line.trim() || MOMENT.test(line) || TABLE_RULE.test(line) || head) return;
    const heading = /^\s*#{3,}\s/.test(line);
    const indent = line.search(/\S/);
    above = heading ? [] : above.filter(entry => entry.indent < indent);
    const under = heading ? '' : (above.at(-1)?.of ?? headed);
    let of = under;
    if (under !== 'own') {
      if (names(line, own)) of = 'own';
      else if (under !== 'whole' && names(line, others)) of = 'other';
      else if (!under && OF_THE_WHOLE.test(line)) of = 'whole';
    }
    if (heading) headed = of;
    else above.push({ indent, of });
    if (of === 'own' || (last && (of === 'whole' || (!of && !heading)))) kept.push({ of, line: line.trimEnd() });
  });
  // Its own lines first, then what the whole game is held to: a limit had cut off the balance of the game.
  const ranked = ['own', 'whole', ''].flatMap(of => kept.filter(entry => entry.of === of));
  const quoted = [];
  let size = 0;
  for (const { line } of ranked) {
    if (quoted.length === QUOTED_LINES || size + line.length > QUOTED_CHARACTERS) {
      quoted.push('(More in design.md.)');
      break;
    }
    quoted.push(line);
    size += line.length;
  }
  return quoted.join('\n');
}

/** The rows of a table of `tables.json`, which is `{ label, rows }` or its rows alone; null when it is neither. */
const rowsOf = table => (Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : null);

/** The first `most` of `names`, joined, with how many more there are. */
const some = (names, most) =>
  `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`;

/** The modules under a game's `src/`, as paths from its folder. */
function modulesOf(dir) {
  try {
    return fs
      .readdirSync(path.join(dir, 'src'), { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && /\.[cm]?[jt]s$/.test(entry.name))
      .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
      .sort();
  } catch {
    return [];
  }
}

/** Whether a slot has something to show or to play: an address, or a file that is there. */
function filled(dir, slot) {
  if (slot?.url || slot?.glbUrl) return true;
  return typeof slot?.file === 'string' && fs.existsSync(path.join(dir, slot.file));
}

/**
 * What the game in `dir` has now, read from its files, one line of each kind: a builder that began a new session had
 * written again what was there. What only the code holds is not seen here. A writer that answers with patches (`patch`)
 * is told what of it a patch cannot change, and nothing of the tests, which it neither runs nor writes.
 */
export function builtSoFar(dir, { patch = false } = {}) {
  const tables = Object.entries(readJson(path.join(dir, 'tables.json')) || {})
    .map(([id, table]) => [id, rowsOf(table)])
    .filter(([, rows]) => rows?.length)
    .map(([id, rows]) => `${id} ${rows.length}`);
  const feel = list(readJson(path.join(dir, 'tuning.json'))?.parameters)
    .filter(entry => entry?.key)
    .map(entry => `${entry.label || entry.key} ${entry.value}`);
  const art = list(readJson(path.join(dir, 'slots.json'))?.slots)
    .filter(slot => slot?.id && filled(dir, slot))
    .map(slot => slot.id);
  const modules = modulesOf(dir);
  const tests = gameTestFiles(dir);
  return [
    tables.length ? `- Rows in tables.json${patch ? ', which a patch cannot change' : ''}: ${some(tables, 24)}.` : '',
    feel.length ? `- Feel in tuning.json: ${some(feel, 16)}.` : '',
    art.length ? `- Pictures, models and sounds that have their file: ${some(art, 30)}.` : '',
    modules.length ? `- Modules: ${some(modules, 40)}.` : '',
    tests.length && !patch ? `- Rule tests: ${some(tests, 16)}.` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

/** How many of the pictures a game was settled with each milestone's builder is shown again, the chosen screen first. */
export const SETTLED_PICTURES = 4;

/**
 * The parts of a milestone's request that a new game's build and a later「继续搭建」share: its card, its systems, the
 * pictures the game goes by, the document it is built to and what that holds it to, what the game has by now, what the
 * last check left open (`open`, sentences) and the rule tests it brings. `dir` is the game's folder; without one
 * nothing is read, and what a new game has before its first milestone is its skeleton, which the task describes.
 * `patch` is for a writer that answers with patches: it is shown the pictures themselves, and writes no tests. `later`
 * is a milestone built after the game was made: the first one comes so when a build ended before it was done, and has
 * something to build on too.
 */
export function stepBlocks(plan, index, { dir = '', open = [], patch = false, later = false } = {}) {
  const milestone = plan.milestones[index];
  const last = index === plan.milestones.length - 1;
  const pictures = dir && !patch ? picturesShown(dir, SETTLED_PICTURES) : [];
  const held = dir ? milestoneAcceptance(dir, plan, index) : '';
  const has = dir && (later || index > 0) ? builtSoFar(dir, { patch }) : '';
  // A game made before Wing asked for a design has none to build to.
  const designed = !dir || Boolean(readDesign(dir));
  return {
    card: cardBlock(milestone, { last, patch }),
    systems: systemsBlock(plan, milestone),
    pictures: pictures.length ? `Look again at the pictures this game goes by:\n${pictureLines(pictures)}` : '',
    design:
      designed && !patch
        ? 'Build to design.md: its rules and numbers, its screens, its content, the pictures of its 美术 and the sounds of its 声音 that this milestone brings, each meeting its 验收. Where the game takes another way, change design.md with it.'
        : '',
    held: held ? `What design.md's 验收 holds this milestone to:\n${held}` : '',
    has: has
      ? `What the game has now, read from its files. Build on it, and do not write it again.${
          // The last milestone finishes the game, whatever of its play is there already.
          patch || last || !index
            ? ''
            : ' When an earlier milestone already brought all that this one asks for, leave the play as it is, write ' +
              'the rule tests its card asks for, and begin your reply with 前面已经做好.'
        }\n${has}`
      : '',
    open: open.length
      ? `What the last check left open. Put right what this milestone meets:\n${open.map(line => `- ${line}`).join('\n')}`
      : '',
    tests: patch
      ? ''
      : 'Write tests/<system>.test.ts for the rules this milestone brings (see Tests), and keep the earlier tests passing.'
  };
}

/**
 * What the last check of a game left open, as sentences for the next milestone's builder, from the game's health
 * record (`readHealthRecord`) or the part of one there is: rule tests that fail, systems that did not show at work,
 * screens a phone cannot use and what a player still met. What the record holds of an earlier version (`stale`) is not
 * told.
 */
export function openProblems(record, most = 12) {
  const [tests, playtest, review] = ['tests', 'playtest', 'review'].map(field =>
    list(record?.stale).includes(field) ? null : record?.[field]
  );
  const issues = review?.recheck
    ? [...list(review.recheck.open), ...list(review.recheck.fresh)]
    : review?.polished
      ? []
      : list(review?.issues).filter(issue => issue.severity !== 'minor');
  return [
    tests?.error ? `The rule tests could not run: ${tests.error}` : '',
    ...list(tests?.failed).map(failure => `The rule test "${failure.name}" fails.`),
    ...list(playtest?.systems)
      .filter(system => !system.ok && !system.later)
      .map(system => `The system ${system.name} did not show at work while the game played itself.`),
    ...issues.map(issue => `A reviewer who played it: ${issue.issue}${issue.why ? ` Still: ${issue.why}` : ''}`),
    ...list(playtest?.screens).flatMap(screen =>
      list(screen.findings).map(finding => `On the screen \`${screen.id}\`: ${finding.zh || finding.kind}`)
    )
  ]
    .filter(Boolean)
    .slice(0, most);
}

/**
 * Whether a plan was written as cards, each milestone bringing screens of its own. One written before Wing asked for
 * them laid out stand-ins for its later milestones, and stays such a plan when the builder of a milestone has written
 * how to tell that it is done, as Wing asks (`cardBlock`): that alone had made it a new one, whose last milestone was
 * no longer asked to fill what stood empty.
 */
export function hasCards(plan) {
  if (plan?.minutes || list(plan?.decided).length || list(plan?.later).length) return true;
  const cards = list(plan?.milestones).map(readCard);
  return cards.length > 0 && cards.every(card => card.pass) && cards.some(card => card.trial || card.leave);
}

/**
 * What an independent reviewer is told of how far the game is built, `built` the titles of the milestones built, and
 * of what the cards of those under review (`now`, titles; the last built without any) promised the creator. A reviewer
 * who was told only of the whole plan had listed what later milestones bring as missing. `own` are the titles of those
 * whose builder wrote how to tell that they are done, which their plan had left out. What a card asks the creator to try
 * is not among them: it is what no reviewer can judge. `again` is for a look at the same build once it was polished,
 * whose answer has no place for what cannot be told. '' for a whole game whose plan has no cards.
 */
export function reviewScope(plan, built = [], now = [], own = [], { again = false } = {}) {
  const milestones = list(plan?.milestones);
  const done = milestones.filter(milestone => built.includes(milestone.title));
  if (!done.length) return '';
  const under = done.filter(milestone => now.includes(milestone.title));
  const cards = (under.length ? under : done.slice(-1)).flatMap(milestone => {
    const card = readCard(milestone);
    const lines = [
      ...(card.pass || []).map(line => `- It is done when: ${line}`),
      card.lazy ? `- The laziest way to play gets no further than this: ${card.lazy}` : ''
    ].filter(Boolean);
    if (lines.length && own.includes(milestone.title)) {
      lines.push("- Its builder wrote these lines, not the plan: hold it to design.md's 验收 as well.");
    }
    return lines.length ? [`${milestone.title}:\n${lines.join('\n')}`] : [];
  });
  return [
    done.length < milestones.length
      ? `The game holds ${done.length} of the ${milestones.length} milestones of plan.json (${done.map(milestone => milestone.title).join(', ')}); the others come later. Judge what it holds as a game of its own, and do not list what a later milestone brings.`
      : '',
    cards.length
      ? `The creator was promised this. Check each line against what Wing measured, the pictures, the tests and the code, and list as an issue what does not hold.${
          again
            ? ''
            : ' A line that you have nothing to tell by is no issue, and is never taken as held: it goes in `untold`.'
        }\n\n${cards.join('\n\n')}`
      : ''
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** What a milestone's builder does with the cards of the milestones to come; `holdPlan` holds it to this. */
export const HANDOVER = `When this milestone works, read the cards of the milestones to come in ${PLAN_FILE} against what you built, and put right what no longer holds: what they stand on, their names and numbers, how to tell they are done. Change only their \`build\`, \`pass\`, \`lazy\`, \`trial\` and \`leave\`. Loosen or drop a line of \`pass\` only when the game showed it wrong: Wing shows the creator what changed. It keeps every title, their order and their number, and the cards of what is built, this milestone's among them. When nothing needs it, leave ${PLAN_FILE} as it is.`;

/** What Wing put back of a plan (`holdPlan`), as the agent is told of each. */
const PUT_BACK = {
  steps: 'the titles, the order or the number of the milestones',
  built: 'the card of a milestone that is built',
  pass: 'what its card already said of the milestone you were building',
  size: 'how large the game is or how long it lasts',
  agreement: 'the agreed game, its decisions, deferred features or system checks',
  broken: 'the whole file, which could not be read or held no milestone, and with it what you put right in later cards'
};

/** What the next request says when Wing put back changes to the plan, by their kinds (`holdPlan`); '' without any. */
export function planPutBack(kinds = []) {
  const said = kinds.map(kind => PUT_BACK[kind]).filter(Boolean);
  if (!said.length) return '';
  return `Wing put back a change of yours to ${PLAN_FILE}: ${said.join('; ')}. While milestones are built, only the cards of those to come may change.`;
}

/** The title a milestone goes by, as `readStudioPlan` gives one to a milestone without. */
export const titleOf = (entry, index) => titleText(entry.title) || `第 ${index + 1} 步`;

/** The entries of a plan's `milestones` that are milestones, as `readStudioPlan` reads them, no two titled alike. */
export function milestonesOf(plan) {
  const entries = list(plan?.milestones).filter(
    entry => entry && typeof entry === 'object' && (titleText(entry.title) || clip(entry.build, 600))
  );
  const titles = entries.map(titleOf);
  return apart(titles).map((title, index) => (title === titles[index] ? entries[index] : { ...entries[index], title }));
}

/** What a milestone says, each field as Wing reads it: two that differ only in how they are written say the same. */
const saidOf = entry => ({ build: clip(entry?.build, 600), ...readCard(entry) });

/**
 * The milestones of `base` with what a turn that builds one of them (`step`) may change of the plan: the cards of those
 * not built yet, matched by their titles. The card of `step` is what its builder is held to: only what it left unsaid
 * may be added. `done` are the titles of those built.
 */
function heldMilestones(base, written, { step, done }) {
  const left = milestonesOf(written).map((entry, index) => ({ entry, title: titleOf(entry, index) }));
  return milestonesOf(base).map((entry, index) => {
    const title = titleOf(entry, index);
    const at = left.findIndex(other => other.title === title);
    if (at < 0) return entry;
    const [{ entry: other }] = left.splice(at, 1);
    if (done.includes(title)) return entry;
    const own = saidOf(entry);
    const card = saidOf(other);
    const next = { ...entry };
    for (const field of CARD_FIELDS) {
      if (!card[field]?.length || isDeepStrictEqual(card[field], own[field])) continue;
      if (title !== step || !own[field]?.length) next[field] = card[field];
    }
    return next;
  });
}

/**
 * The milestones after a change that is not one of the plan's steps: as the agent wrote them, since the creator may
 * have asked for another plan, with every milestone built (`done`) still there. A built one that only lost its name
 * takes it back, as Wing knows what is built by its title.
 */
function changedMilestones(base, written, done) {
  const before = milestonesOf(base);
  const titles = before.map(titleOf);
  const next = [...milestonesOf(written)];
  before.forEach((entry, index) => {
    const title = titles[index];
    if (!done.includes(title) || next.some((other, at) => titleOf(other, at) === title)) return;
    const there = next[index];
    if (there && !titles.includes(titleOf(there, index))) next[index] = { ...there, title };
    else next.splice(Math.min(index, next.length), 0, entry);
  });
  return next;
}

/** The name of a plan's system, as Wing reads it. */
const systemName = system => clip(system?.name, 40);

/**
 * A builder may clarify a system's description, but not drop its check, point it at an easier counter or displace it
 * from the list. Match by name even if the writer reordered the systems. Preserve unknown fields of the original.
 */
function describedSystems(base, written) {
  const byName = new Map(list(written.systems).map(system => [systemName(system), system]));
  return list(base.systems).map(system => {
    const other = byName.get(systemName(system));
    if (!other || !systemName(system)) return system;
    const next = { ...system };
    for (const field of ['what', 'connects']) {
      if (clip(other[field], 300)) next[field] = other[field];
    }
    return next;
  });
}

/** The systems `written` has, and each of `base` that one of `milestones` still names and `written` dropped. */
function heldSystems(base, written, milestones) {
  const now = list(written.systems).filter(systemName);
  const named = new Set(milestones.flatMap(entry => list(entry.systems).map(name => clip(name, 40))));
  const dropped = list(base.systems).filter(
    system => named.has(systemName(system)) && !now.some(other => systemName(other) === systemName(system))
  );
  return [...now, ...dropped];
}

/**
 * `milestones` naming none of the systems of `base` that are not among `systems` any more. A creator had the tide
 * taken out of a game: the milestone that built it still named it, Wing put it back into the plan, and every check
 * after told the agent that it did not show at work.
 */
function namingOnly(systems, base, milestones) {
  const now = new Set(systems.map(systemName));
  const gone = new Set(
    list(base.systems)
      .map(systemName)
      .filter(name => name && !now.has(name))
  );
  const isGone = name => gone.has(clip(name, 40));
  return milestones.map(entry =>
    list(entry.systems).some(isGone) ? { ...entry, systems: entry.systems.filter(name => !isGone(name)) } : entry
  );
}

/** The game's `plan.json` as it lies there, for `holdPlan`; '' without one. */
export function planText(dir) {
  try {
    return fs.readFileSync(path.join(dir, PLAN_FILE), 'utf8');
  } catch {
    return '';
  }
}

/** Of the systems `then` and `now` hold, in that order, those that did not leave the plan with a step put off. */
const systemsBack = (then, now, gone) => {
  const names = new Set(list(then).map(systemName));
  return [...list(then), ...list(now).filter(system => !names.has(systemName(system)))].filter(
    system => !gone.has(systemName(system))
  );
};

/**
 * The roadmap of a game that goes back to an earlier version of itself, from what the version keeps of it (`then`) and
 * what it is (`now`): each `{ file, plan }`, the text of `plan.json` and the project's record. What is built, and what
 * each card says, is as it was then. What is to come is the creator's latest word: a step they added since is still on
 * the roadmap, one they put off stays put off, and the rest keep the order they were given. A game made anew since
 * (`remade`) had another plan, and gets the one of the version. Returns the roadmap with the titles of the steps
 * `added` since and of those put off since (`aside`), for the creator to be told.
 */
export function roadmapBack(then, now, { remade = false } = {}) {
  if (remade || !then.plan?.milestones || !now.plan?.milestones) return { ...then, added: [], aside: [] };
  const [was, is] = [then, now].map(
    ({ plan }) => new Map(titledPlan(plan).milestones.map(milestone => [milestone.title, milestone]))
  );
  const built = [...was.keys()].filter(title => was.get(title).done);
  const aside = list(now.plan.aside).filter(one => !built.includes(one.title));
  const putOff = new Set(aside.map(one => one.title));
  const order = [...is.keys()].filter(title => !built.includes(title));
  // One that a change took off the plan is back, after the one it came after.
  const before = [...was.keys()];
  before.forEach((title, index) => {
    if (built.includes(title) || is.has(title) || putOff.has(title)) return;
    order.splice(1 + order.indexOf(before.slice(0, index).findLast(other => order.includes(other))), 0, title);
  });
  const notBuilt = ({ failed, ...milestone }) => ({ ...milestone, done: false });
  const milestones = [...built, ...order].map(title => was.get(title) ?? notBuilt(is.get(title)));
  const named = new Set(milestones.flatMap(milestone => list(milestone.systems)));
  const gone = new Set(aside.flatMap(one => list(one.parts).map(systemName)).filter(name => !named.has(name)));
  const plan = { ...then.plan, milestones, systems: systemsBack(then.plan.systems, now.plan.systems, gone) };
  for (const [field, value] of [
    ['aside', aside],
    ['added', list(now.plan.added)],
    ['later', list(now.plan.later)]
  ]) {
    if (value.length) plan[field] = value;
    else delete plan[field];
  }
  const told = { added: order.filter(title => !was.has(title)), aside: [...putOff].filter(title => was.has(title)) };
  const [written, since] = [then.file, now.file].map(text => {
    try {
      return JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      return null;
    }
  });
  if (!milestonesOf(written).length) return { file: then.file, plan, ...told };
  const entries = new Map(
    [since, written].flatMap(text => milestonesOf(text).map((entry, index) => [titleOf(entry, index), entry]))
  );
  const next = {
    ...written,
    ...(written.systems || since?.systems ? { systems: systemsBack(written.systems, since?.systems, gone) } : {}),
    ...(Array.isArray(since?.later) ? { later: since.later } : {}),
    milestones: milestones.map(({ title, build = '', systems = [], ...milestone }) => ({
      ...(entries.get(title) ?? { build, systems, ...readCard(milestone) }),
      title
    }))
  };
  const same = isDeepStrictEqual(next, { ...written, milestones: milestonesOf(written) });
  return { file: same ? then.file : `${JSON.stringify(next, null, 2)}\n`, plan, ...told };
}

/**
 * What of `written` Wing does not take, by its kind: `steps`, the titles of the milestones, their order or their number;
 * `built`, the card of one that is built; `pass`, how to tell that the one being built (`step`) is done; `size`, how
 * large and how long the game is to be. Only what says something else counts: a card written with another space, or a
 * field Wing does not read, had been told to the creator as a change to the steps. Of a change the creator asked for
 * (`free`), only a built milestone that was taken out.
 */
function refusedChanges(base, written, milestones, { step, done, free, sized }) {
  const titled = plan => milestonesOf(plan).map((entry, index) => [titleOf(entry, index), entry]);
  const now = titled(written);
  if (free) {
    const kept = milestones.map(titleOf).filter(title => done.includes(title));
    return kept.every(title => now.some(([other]) => other === title)) ? [] : ['steps'];
  }
  const changed = field => Object.hasOwn(written, field) && !isDeepStrictEqual(base[field], written[field]);
  const checks = plan =>
    list(plan.systems)
      .filter(systemName)
      .map(system => [systemName(system), system.check]);
  const before = titled(base);
  const same = isDeepStrictEqual(
    before.map(([title]) => title),
    now.map(([title]) => title)
  );
  const cards = new Map(now.map(([title, entry]) => [title, saidOf(entry)]));
  const differs = ([title, entry], fields) => {
    const card = cards.get(title);
    const own = saidOf(entry);
    return Boolean(card) && fields.some(field => own[field]?.length && !isDeepStrictEqual(own[field], card[field]));
  };
  return [
    same ? '' : 'steps',
    before.some(entry => entry[0] !== step && done.includes(entry[0]) && differs(entry, CARD_FIELDS)) ? 'built' : '',
    before.some(entry => entry[0] === step && differs(entry, ['pass', 'lazy'])) ? 'pass' : '',
    !sized && ['scale', 'minutes'].some(changed) ? 'size' : '',
    ['kind', 'decided', 'later'].some(changed) ||
    (Object.hasOwn(written, 'systems') && !isDeepStrictEqual(checks(base), checks(written)))
      ? 'agreement'
      : ''
  ].filter(Boolean);
}

/**
 * Holds `plan.json` of the game in `dir` to `before`, its text when the turn began. A turn that builds the milestone
 * titled `step` may change the cards of those to come (`heldMilestones`) and the plan's words about its systems; how
 * large and how long the game is to be is what it is measured by, and stays. With `free`, a change the creator asked
 * for outside the steps, the plan may change, and only what is built (`done`, titles) stays, without the systems taken
 * out of the game. With `sized`, a fix of a whole game's documents, the size may be put right too. A plan the turn
 * broke or removed is put back. Returns the milestones whose cards changed, each as it was (`card`), whether `step` had
 * no `pass` and its builder wrote it (`own`), the kinds of what Wing put back (`refusedChanges`, or `broken`), and with
 * `pass` among them the lines of `step`'s own card that its builder would have taken out (`was`) and put in (`now`)
 * (`refused`).
 */
export function holdPlan(dir, before, { step = '', done = [], free = false, sized = false } = {}) {
  const kept = { changed: [], own: false, putBack: [] };
  const file = path.join(dir, PLAN_FILE);
  let base;
  try {
    base = JSON.parse(before.replace(/^\uFEFF/, ''));
  } catch {
    return kept;
  }
  if (planText(dir) === before) return kept;
  const written = readJson(file);
  // Whole or not at all, and with no `.bak` of its own in the game.
  const alone = { keepPrevious: false };
  if (!milestonesOf(written).length) {
    writeFileDurable(file, before, alone);
    return { ...kept, putBack: ['broken'] };
  }
  const held = free ? changedMilestones(base, written, done) : heldMilestones(base, written, { step, done });
  // A system taken out of the game leaves the milestones that are built. One still to come that names it brings it
  // back, and it is judged when that one is built.
  const cut = free && Array.isArray(written.systems);
  const built = (entry, index) => done.includes(titleOf(entry, index));
  // Only a creator-directed edit may change what Wing measures. A final size correction is still a builder turn.
  const systems = free
    ? heldSystems(base, written, cut ? held.filter((entry, index) => !built(entry, index)) : held)
    : describedSystems(base, written);
  const without = cut ? namingOnly(list(written.systems), base, held) : held;
  const milestones = held.map((entry, index) => (built(entry, index) ? without[index] : entry));
  // Start from the approved plan. Spreading the entire draft let the builder change a creator's decisions, and
  // invent a duration on an old plan that had none, even when every milestone was held in place.
  const next = { ...base, ...(free ? written : {}), ...(systems.length ? { systems } : {}), milestones };
  if (sized) {
    for (const field of ['scale', 'minutes']) if (Object.hasOwn(written, field)) next[field] = written[field];
  }
  const earlier = new Map(milestonesOf(base).map((entry, index) => [titleOf(entry, index), entry]));
  const changed = milestones.flatMap((entry, index) => {
    const title = titleOf(entry, index);
    const card = saidOf(earlier.get(title));
    return isDeepStrictEqual(card, saidOf(entry)) ? [] : [{ title, card }];
  });
  if (isDeepStrictEqual(next, base)) writeFileDurable(file, before, alone);
  else if (!isDeepStrictEqual(next, written)) writeJsonDurable(file, next, alone);
  const putBack = refusedChanges(base, written, milestones, { step, done, free, sized });
  const wanted = saidOf(milestonesOf(written).find((entry, index) => titleOf(entry, index) === step));
  const own = saidOf(earlier.get(step));
  return {
    changed,
    own: Boolean(step && !own.pass?.length && wanted.pass?.length),
    putBack,
    ...(putBack.includes('pass') ? { refused: passChange(own, wanted) } : {})
  };
}

/** The lines of `pass` that `before` has and `after` has not (`was`), and the other way round (`now`). */
function passChange(before, after) {
  const [was, now] = [before.pass || [], after.pass || []];
  return { was: was.filter(line => !now.includes(line)), now: now.filter(line => !was.includes(line)) };
}

/**
 * Of `cards`, milestones' cards as they were before their first change, by title, those that say something else in the
 * game's plan now: each with the lines of its `pass` that went (`was`) and that came (`now`). A card changed twice had
 * been told with what the first change took out and what the last one put in, which were not of one line.
 */
export function changedCards(dir, cards) {
  const now = new Map(
    milestonesOf(readJson(path.join(dir, PLAN_FILE))).map((entry, index) => [titleOf(entry, index), saidOf(entry)])
  );
  return [...cards].flatMap(([title, card]) => {
    const said = now.get(title);
    return !said || isDeepStrictEqual(said, card) ? [] : [{ title, ...passChange(card, said) }];
  });
}

/** What a game holds that its creator plays and tunes: the rows of its tables and the values of its feel. */
export function contentSnapshot(dir) {
  const tables = new Map();
  for (const [id, table] of Object.entries(readJson(path.join(dir, 'tables.json')) || {})) {
    const rows = rowsOf(table);
    if (!rows) continue;
    tables.set(id, {
      name: clip(table.label, 24) || id,
      rows: rows.map((row, index) => {
        const name = clip(row?.name ?? row?.label ?? row?.title, 24);
        const words = clip(row?.zh, 24);
        return {
          id: String(row?.id ?? ''),
          // A row that is nothing but words, as those of `strings`, goes by them: its id says nothing to the creator.
          name: name || words || String(row?.id ?? `第 ${index + 1} 行`),
          words: name ? '' : words,
          row
        };
      })
    });
  }
  const feel = new Map(
    list(readJson(path.join(dir, 'tuning.json'))?.parameters)
      .filter(entry => entry?.key)
      .map(entry => [entry.key, { name: clip(entry.label, 24) || entry.key, value: entry.value }])
  );
  return { tables, feel };
}

/** Whether `now` says all that `was` said: a column a milestone added to a table changes none of its rows. */
const saysStill = (was, now) =>
  was && now && typeof was === 'object' && typeof now === 'object'
    ? Object.keys(was).every(key =>
        key === 'id' ? String(was.id) === String(now.id) : isDeepStrictEqual(was[key], now[key])
      )
    : isDeepStrictEqual(was, now);

/**
 * Each row of a table as it was with the row it is now, undefined for one that went: by its id, and a row without one
 * by what it says, then by its name, then by its place among those left over. A row put in before the others of such a
 * table had been told as a change of every one after it.
 */
function pairedRows(before, after) {
  const left = new Set(after);
  const byId = Map.groupBy(
    after.filter(row => row.id),
    row => row.id
  );
  const take = found => (left.delete(found), found);
  // The groups of a wave may share its id: the first is the first, the second the second.
  const pairs = before.map(was => [was, was.id ? take(byId.get(was.id)?.shift()) : undefined]);
  const nameless = [(was, now) => saysStill(was.row, now.row), (was, now) => was.name === now.name, () => true];
  for (const same of nameless) {
    for (const pair of pairs) {
      if (pair[1] || pair[0].id) continue;
      for (const now of left) {
        if (now.id || !same(pair[0], now)) continue;
        pair[1] = take(now);
        break;
      }
    }
  }
  return pairs;
}

/**
 * What a milestone changed of the content that was there before it, for the creator to know: rows it changed or took
 * out, and values of the feel it moved, but for those of `held`, which the creator holds and Wing put back. What it
 * added is what it was asked for, and is not told. Words the player reads are told by one of them, as it was and as it
 * is. Empty when the earlier content is as it was.
 */
export function contentChanges(before, after, { held = [] } = {}) {
  const names = rows =>
    rows.every(row => row.words)
      ? ` ${rows.length} 句，例如${rows
          .slice(0, 1)
          .map(({ words, now }) =>
            now === undefined
              ? `「${words}」`
              : now && now !== words
                ? `「${words}」改成「${now}」`
                : `「${words}」的英文`
          )
          .join('')}`
      : ` ${rows
          .slice(0, 4)
          .map(row => row.name)
          .join('、')}${rows.length > 4 ? ` 等 ${rows.length} 行` : ''}`;
  const parts = [];
  for (const [id, table] of before.tables) {
    const now = after.tables.get(id);
    if (!now) {
      parts.push(`删掉了「${table.name}」整张表`);
      continue;
    }
    const pairs = pairedRows(table.rows, now.rows);
    const gone = pairs.filter(([, row]) => !row).map(([was]) => was);
    const changed = pairs
      .filter(([was, row]) => row && !saysStill(was.row, row.row))
      .map(([was, row]) => ({ ...was, now: row.words }))
      // One whose Chinese changed says more than one whose English did.
      .sort((a, b) => Number(b.now !== b.words) - Number(a.now !== a.words));
    if (changed.length) parts.push(`「${table.name}」改了${names(changed)}`);
    if (gone.length) parts.push(`「${table.name}」删了${names(gone)}`);
  }
  const moved = [...before.feel].flatMap(([key, { name, value }]) => {
    const now = after.feel.get(key);
    if (held.includes(key) || value === undefined) return [];
    if (now?.value === undefined) return [`${name} 没有了`];
    return isDeepStrictEqual(now.value, value) ? [] : [`${name} ${value} → ${now.value}`];
  });
  if (moved.length) {
    parts.push(`手感 ${moved.slice(0, 4).join('，')}${moved.length > 4 ? ` 等 ${moved.length} 项` : ''}`);
  }
  return parts.join('；');
}

/** What an agent wrote as a sentence, without the stop at its end, to stand in one of Wing's. */
export const unstopped = text =>
  String(text ?? '')
    .trim()
    .replace(/[\s。．.；;，,、]+$/u, '');

/**
 * Whether a run lasts as long as the creator was told: the plan's `minutes.run` against what the balance test of the
 * whole game measured (`runGameTests`), or, while it has none, a test of what there is so far that plays a run of it.
 * Told when one is twice the other or more, with how the test counted a minute (`note`) when it says so. How long a
 * game lasts is how long it lasts one who plays it well; the lazy way of playing is no run a player has. A test that
 * played the whole of a game made of levels or days, and took as long as the plan's `minutes.whole`, found nothing to
 * put right. While milestones are still to come (`whole` false), what there is makes a shorter run than the game is to
 * have: that is told as it stands, and is nothing for the creator to put right; a longer one is not told yet. Empty
 * when they agree, or one of them is not known.
 */
export function lengthLine(plan, tests, { whole = true } = {}) {
  if (tests?.error) return '';
  const promised = Number(plan?.minutes?.run);
  const timed = entries => {
    const played = list(entries).filter(entry => entry?.policy !== 'lazy' && Number(entry?.minutes) > 0);
    const strong = played.filter(entry => entry.policy === 'strong');
    return strong.length ? strong : played;
  };
  const full = timed(tests?.balance);
  const measured = full.length ? full : timed(tests?.slices);
  if (!(promised > 0) || !measured.length) return '';
  const lasts = measured.reduce((sum, entry) => sum + Number(entry.minutes), 0) / measured.length;
  const near = minutes => minutes > 0 && lasts < minutes * 2 && lasts > minutes / 2;
  if (near(promised) || near(Number(plan.minutes.whole)) || (!whole && lasts > promised)) return '';
  const minutes = value => (value >= 10 ? Math.round(value) : Math.round(value * 10) / 10);
  const note = unstopped(clip(measured.find(entry => entry.note)?.note, 40));
  const counted = `约 ${minutes(lasts)} 分钟${note ? `（${note}）` : ''}`;
  if (!whole) return `- **一局多长**：现在打完一局${counted}，整款做完时计划约 ${minutes(promised)} 分钟`;
  return (
    `- **一局多长**：计划约 ${minutes(promised)} 分钟，测试里按规则打完一局${counted}，差得比较多。` +
    `觉得太${lasts > promised ? '长' : '短'}，直接说一句就能改`
  );
}

/** How many lazy ways to play a reply names one by one. */
const LAZY_TOLD = 3;

/**
 * What the creator is told of the lazy ways to play that the cards of `milestones`, one or several that are built, name
 * and no rule test played: that they were not tried, for them to try. A test says in `step` which milestone's it plays
 * (see Tests). Earlier games could omit that name, which is unambiguous only for one card. Never count one test for
 * two cards such as “涨潮” and “涨潮会赶人”.
 */
export function lazyLine(milestones, tests) {
  if (!tests || tests.error) return '';
  const cards = [milestones]
    .flat()
    .map(milestone => ({ title: titleText(milestone?.title), lazy: readCard(milestone).lazy }))
    .filter(card => card.lazy);
  const played = new Set(
    [...list(tests.balance), ...list(tests.slices)]
      .filter(entry => entry?.policy === 'lazy')
      .filter(entry =>
        entry.runs === undefined
          ? Object.entries(entry).some(([key, value]) => key !== 'step' && Number.isFinite(value))
          : Number.isInteger(entry.runs) && entry.runs > 0
      )
      .filter(entry => entry.step == null || typeof entry.step === 'string')
      .map(entry => titleText(entry.step))
  );
  if (cards.length === 1 && played.has('')) return '';
  const untried = cards.filter(card => !card.title || !played.has(card.title));
  if (!untried.length) return '';
  const told = untried.slice(0, LAZY_TOLD).map(({ lazy }) => unstopped(lazy));
  const more = untried.length > LAZY_TOLD ? `；另外 ${untried.length - LAZY_TOLD} 种写在路线图里` : '';
  return `- **还没测过的偷懒玩法**：${told.join('；')}${more}。试玩时可以故意这样玩一下，看是不是真的占不到便宜`;
}

/** `body` as a block of code in Markdown, in a fence no line of it closes. */
function fenced(body) {
  const longest = Math.max(2, ...[...body.matchAll(/`+/g)].map(match => match[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${body}\n${fence}`;
}

/**
 * A milestone's record as it is kept, in Chinese: its card, what was asked, what was answered and what Wing saw. `own`
 * says that its builder wrote how to tell that it is done, which the plan had left out.
 */
function recordText({ number, title, milestone, own, at, writer, prompt, answer, ok, error, checks }) {
  const card = readCard(milestone);
  const section = (heading, lines, between = '\n') =>
    lines.some(Boolean) ? `## ${heading}\n\n${lines.filter(Boolean).join(between)}` : '';
  return [
    `# 第 ${number} 步：${title}`,
    [
      `- 时间：${at}`,
      writer ? `- 由谁来做：${writer}` : '',
      `- 结果：${ok ? '做完了' : '没有做完'}${error ? `（${String(error).replace(/\s+/g, ' ').slice(0, 300)}）` : ''}`
    ]
      .filter(Boolean)
      .join('\n'),
    section('任务卡', [
      milestone?.build ? `- 玩家这时能做什么：${milestone.build}` : '',
      card.pass
        ? `- 做到这些才算好${own ? '（计划里没写，是 AI 动手前自己定的）' : ''}：\n${card.pass.map(line => `  - ${line}`).join('\n')}`
        : '',
      card.lazy ? `- 最偷懒的打法最多能到哪：${card.lazy}` : '',
      card.trial ? `- 请你试：${card.trial}` : '',
      card.leave ? `- 这一步不做：${card.leave}` : ''
    ]),
    section(
      '给 AI 的话',
      prompt
        ? [
            '引擎说明、文件约定和测试要求每一步都一样，这里不重复，只留这一步自己的部分。',
            fenced(String(prompt).trim())
          ]
        : [],
      '\n\n'
    ),
    section('AI 的回答', [String(answer || '').trim()]),
    section('检查', list(checks))
  ]
    .filter(Boolean)
    .join('\n\n')
    .concat('\n');
}

/**
 * Keeps the record of a milestone in the game's `.wing/steps/`, as `03.md`, or `03-2.md` when a third step was built
 * before. A record kept once has its `file`, and is written over as more is known of it. Returns the record with its
 * file. Nothing of it fails a build.
 */
export function writeStepRecord(dir, record) {
  const kept = { at: new Date().toISOString(), ...record };
  try {
    const folder = path.join(dir, STEPS_DIR);
    fs.mkdirSync(folder, { recursive: true });
    if (!kept.file) {
      const name = String(kept.number).padStart(2, '0');
      kept.file = `${name}.md`;
      for (let again = 2; fs.existsSync(path.join(folder, kept.file)); again++) kept.file = `${name}-${again}.md`;
    }
    writeFileDurable(path.join(folder, kept.file), recordText(kept), { keepPrevious: false });
  } catch {}
  return kept;
}

/** The records of the milestone titled `title`, the latest first, each `{ name, at, text }`. */
export function readStepRecords(dir, title) {
  const folder = path.join(dir, STEPS_DIR);
  const wanted = titleText(title);
  let names = [];
  try {
    names = fs.readdirSync(folder).filter(name => /^\d+(?:-\d+)?\.md$/.test(name));
  } catch {}
  return names
    .flatMap(name => {
      try {
        const text = fs.readFileSync(path.join(folder, name), 'utf8');
        const [, own] = /^# 第 \d+ 步：(.*)$/m.exec(text) || [];
        return titleText(own) === wanted ? [{ name, at: /^- 时间：(\S+)$/m.exec(text)?.[1] || '', text }] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.at.localeCompare(a.at) || b.name.localeCompare(a.name, 'en', { numeric: true }));
}
