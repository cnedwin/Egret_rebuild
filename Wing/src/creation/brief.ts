// SPDX-License-Identifier: Apache-2.0

/** What the creator says to a question of the page: an option by its number, words of their own, or nothing. */
export type BriefAnswer = { option: number } | { text: string } | null;

/** What a picture of the creator's is for; empty while nobody has said and the AI could not tell. */
export type PictureUse = '' | 'style' | 'subject' | 'layout' | 'asset';

interface GameShape {
  dimension: '2d' | '3d';
  orientation: 'landscape' | 'portrait';
}

export interface BriefAsk {
  question: string;
  options: {
    label: string;
    play: string;
    /** What the game is, and what is played first, with this option taken in place of the one recommended. */
    pitch?: string;
    first?: string;
    trial?: string;
    /** Something else is on the game's screen with this option. */
    looks?: true;
  }[];
  /** The option the AI recommends, by its number. */
  pick: number;
}

/** A picture the creator attached, and what it is for. */
export interface BriefReference {
  id: string;
  name: string;
  imageUrl: string;
  use: PictureUse;
}

/** A picture the game may come to look like: one drawn for it, or a screen of a template. */
export interface BriefLook {
  id: string;
  name: string;
  desc: string;
  imageUrl: string;
  from: 'drawn' | 'template';
}

/** The page a creator reads before their game is made, as the server shows it (`server/game-brief.mjs`). */
export interface BriefDraft {
  id: string;
  revision?: number;
  looksPaused?: boolean;
  brief: string;
  choices: Partial<GameShape> & { animation?: string; build: 'core' | 'whole'; egs?: true };
  /** What the game is made as: what the creator picked, else what the AI judged. */
  shape: GameShape;
  page: {
    title: string;
    pitch: string;
    asks: BriefAsk[];
    /** What the AI settled for the creator, and what it could be instead. */
    decided: { what: string; instead?: string }[];
    first: { play: string; trial: string };
    /** In how many steps it is built, as words (`steps`) and at most (`most`); how long one run and all of it lasts. */
    whole: { steps: string; most: number; run: string; all: string };
    later: string[];
  };
  references: BriefReference[];
  looks: BriefLook[];
  /** `drawable` also while they are being drawn; `creator` when a picture of the creator's says how it looks. */
  looksState: 'creator' | 'drawable' | 'drawn' | 'template' | 'none';
  /** Why no pictures were drawn, in the creator's words; empty when nothing went wrong. */
  looksNote: string;
  /** The answers and the shape the pictures are drawn for; null before any were asked for. */
  looksFor: ({ answers: BriefAnswer[] } & GameShape) | null;
  writer: string;
  /** Whether the writer reads only words, and so saw none of the creator's pictures. */
  unseen: boolean;
}

/** What the creator settled on the page and the server has not been told, as its requests take it. */
export interface BriefSaid {
  answers: BriefAnswer[];
  /** The decisions they changed to what they could be instead, by their numbers. */
  swaps: number[];
  /** What they want now of the things left for later, by their numbers. */
  wants: number[];
  /** What their pictures are for, by the picture's id, of those they said it of. */
  uses: Record<string, PictureUse>;
  /** What they changed here of what they picked for the game. */
  choices: Partial<GameShape> & { build?: 'core' | 'whole' };
  look: string | null;
  notes: string;
}

export const NOTHING_SAID: BriefSaid = {
  answers: [],
  swaps: [],
  wants: [],
  uses: {},
  choices: {},
  look: null,
  notes: ''
};

/** Tells one writing of a page from another, for what was said to it by the numbers of its lines. */
export const writingOf = ({ page: { asks, decided, later }, revision }: BriefDraft) =>
  revision
    ? 'v' + revision
    : [...asks.map(ask => ask.question), ...decided.map(item => item.what), ...later].join('\n');

/**
 * What `said` holds of the page as it stands, said to the writing `of` of it. Numbers that belong to another writing,
 * or to nothing on this one, are left out, and so is a picture the page no longer has.
 */
export function saidOn(draft: BriefDraft, { said, of }: { said: BriefSaid; of: string }): BriefSaid {
  const { page, references, looks } = draft;
  const { answers, swaps, wants } = of === writingOf(draft) ? said : NOTHING_SAID;
  return {
    ...said,
    answers: page.asks.map((ask, at) => {
      const answer = answers[at] ?? null;
      return answer && 'option' in answer && !ask.options[answer.option] ? null : answer;
    }),
    swaps: swaps.filter(at => page.decided[at]?.instead),
    wants: wants.filter(at => page.later[at]),
    uses: Object.fromEntries(Object.entries(said.uses).filter(([id]) => references.some(one => one.id === id))),
    look: looks.some(look => look.id === said.look) ? said.look : null
  };
}

/** The creator can carry these choices into a new reading of the description, even if the questions change. */
export function decisionsOf({ page }: BriefDraft, said: BriefSaid) {
  return [
    ...page.asks.flatMap((ask, at) => {
      const answer = said.answers[at];
      const words = answer && ('text' in answer ? answer.text.trim() : ask.options[answer.option]?.label);
      return words ? [ask.question + ' ' + words] : [];
    }),
    ...said.swaps.map(at => page.decided[at].instead!),
    ...said.wants.map(at => '这次就要' + page.later[at])
  ];
}

/** Whether a picture of the creator's says how the game is to look: none is drawn for it then, or taken. */
export const styled = ({ references }: BriefDraft, { uses }: BriefSaid) =>
  references.some(picture => (uses[picture.id] ?? picture.use) === 'style');

/** What of `said` goes to the server: an answer in words that were never written is no answer. */
export function sayable(draft: BriefDraft, said: BriefSaid): BriefSaid {
  return {
    ...said,
    answers: said.answers.map(answer => {
      if (!answer || !('text' in answer)) return answer;
      const text = answer.text.trim();
      return text ? { text } : null;
    }),
    look: styled(draft, said) ? null : said.look,
    notes: said.notes.trim()
  };
}

/** What the game is made as, with what the creator changed of it on the page. */
export const shapeOf = ({ shape }: BriefDraft, { choices }: BriefSaid): GameShape => ({
  dimension: choices.dimension ?? shape.dimension,
  orientation: choices.orientation ?? shape.orientation
});

/** The option an answer takes in place of the one recommended; nothing for any other answer. */
export const turnedTo = (ask: BriefAsk, answer: BriefAnswer) =>
  answer && 'option' in answer && answer.option !== ask.pick ? ask.options[answer.option] : undefined;

/**
 * How the page reads with the creator's `answers`: what the game is and what is played first. Of two questions answered
 * another way only the first can say it whole, and `by` is its number; the server writes the page by the same rule.
 */
export function asAnswered({ page }: BriefDraft, answers: BriefAnswer[]) {
  const by = page.asks.findIndex((ask, at) => turnedTo(ask, answers[at] ?? null));
  const option = by < 0 ? undefined : turnedTo(page.asks[by], answers[by]);
  return {
    by,
    pitch: option?.pitch || page.pitch,
    first: option?.first || page.first.play,
    trial: option?.trial || (option?.first ? '' : page.first.trial)
  };
}

/** Whether something else is on the game's screen by how a question is answered. */
export const changesLook = (ask: BriefAsk) => ask.options.some(option => option.looks);

/** What a game of either shape is called on the page. */
export const SHAPE_WORDS = { landscape: '横着玩', portrait: '竖着玩', '2d': '平面画面', '3d': '立体画面' };

/**
 * What the pictures of a page were drawn for and its game has not stayed: the answers and the shape of then that have
 * changed since, in the creator's words. Empty while the pictures show the game as it is.
 */
export function outdated(draft: BriefDraft, said: BriefSaid): string[] {
  const { looksFor, page } = draft;
  if (!looksFor) return [];
  const taken = (ask: BriefAsk, answer: BriefAnswer) =>
    answer && 'text' in answer ? answer.text.trim() : ask.options[answer?.option ?? ask.pick]?.label;
  const { answers } = sayable(draft, said);
  const shape = shapeOf(draft, said);
  const before = page.asks.flatMap((ask, at) => {
    const then = taken(ask, looksFor.answers[at] ?? null);
    return changesLook(ask) && then && then !== taken(ask, answers[at]) ? [then] : [];
  });
  if (looksFor.orientation !== shape.orientation) before.push(SHAPE_WORDS[looksFor.orientation]);
  if (looksFor.dimension !== shape.dimension) before.push(SHAPE_WORDS[looksFor.dimension]);
  return before;
}
