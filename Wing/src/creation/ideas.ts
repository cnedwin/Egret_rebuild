// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from 'react';
import { isGame3d } from '../../server/creation-format.mjs';
import { suggestsOnline } from '../EgsPanel';
import type { AttachmentItem } from '../workbench/documents';
import { NOTHING_SAID, type BriefAnswer, type BriefSaid, type PictureUse } from './brief';

/** What the creator picks for a new game; `auto` leaves it to the description. */
export interface SparkChoices {
  dimension: 'auto' | '2d' | '3d';
  orientation: 'auto' | 'landscape' | 'portrait';
  animation: 'auto' | 'static' | 'frames' | 'bones' | 'spine';
  /** The core of the game first, and the rest step by step from the desk beside the stage; or all of it at once. */
  build: 'core' | 'whole';
}

/** What the creator gives for a new game. */
export interface Wish {
  words: string;
  choices: SparkChoices;
  /** Whether it is played over the network, once they ticked it on or off; before that their words tell. */
  online?: boolean;
  /** The pictures they attached. Too large for the browser to remember, they last as long as this page does. */
  pictures: AttachmentItem[];
  /** The idea whose page they left to write this one, which goes once this one has come to something. */
  from: string;
}

/** Whether a wish is for a 3D game, by the form and the project builder alike. */
export const isIn3d = ({ words, choices }: Wish) => isGame3d(words, choices.dimension);

/** Whether a wish is for a game played over the network. */
export const isOnline = ({ words, online }: Wish) => online ?? suggestsOnline(words);

/** An AI at work on an idea, as a build of Wing. */
export interface Work {
  /** It reads the words into a page, writes the page again, offers a step of a guided creation or makes the game. */
  step: 'read' | 'rewrite' | 'step' | 'game';
  /** The build, by which its outcome is found after a reload too. */
  id: string;
  since: number;
  /** The creator does not wait for the page: the game is made as soon as it is written. */
  auto?: boolean;
  /** What the creator is told above the build. */
  note?: string;
  /** The earlier build whose game it goes on with, which is a project of the creator's from then on. */
  resumed?: string;
}

/** What the creator has in a guided creation and has not sent. */
export interface GuidedUnsent {
  /** The step in view, and the option taken on it. */
  view: string;
  selected: string | null;
  /** Their words to each step. */
  notes: Record<string, string>;
  /** Their edits of the design document, and the writing of it that they edited (`of`). */
  doc: { title: string; text: string; of: string } | null;
}

/** A game begun in the new-game window and not made yet, as this browser remembers it. */
export interface Idea extends Wish {
  id: string;
  /** How many pictures came with the words, to tell when they are no longer here. */
  attached: number;
  /** What the server keeps of it: its page (`b-…`), its guided creation (`g-…`), or nothing yet. */
  draft: string;
  /** Its name, once it has one. */
  title: string;
  /** What the creator settled on its page and has not sent, and the writing of the page they said it to. */
  said: BriefSaid;
  of: string;
  /** The pictures they add to the page, which go with the next rewriting of it. */
  added: AttachmentItem[];
  /** Whether there were some that this window has not: they do not outlast a reload either. */
  lost: boolean;
  unsent: GuidedUnsent | null;
  work: Work | null;
  /** The last build that ended for it: a notice is known by it to be of this idea, and it may be gone on with. */
  last: string;
  /** What the last work on it was, when that came to nothing, and why, in the creator's words; empty when stopped. */
  failed: { step: Work['step']; why: string } | null;
}

export const NO_CHOICES: SparkChoices = { dimension: 'auto', orientation: 'auto', animation: 'auto', build: 'core' };

/** What an idea is before anything came of it. */
export const NEW_IDEA = {
  draft: '',
  title: '',
  said: NOTHING_SAID,
  of: '',
  added: [],
  lost: false,
  unsent: null,
  work: null,
  last: '',
  failed: null
};

/** Whether an idea is a guided creation: the creator picks each part of it. */
export const isGuided = ({ draft }: Pick<Idea, 'draft'>) => draft.startsWith('g-');

/**
 * Whether `words` are those `before` them worked over, and not another idea written in their place: half of them still
 * stand in one piece.
 */
export function isReworked(before: string, words: string) {
  const start = before.slice(0, 200);
  const half = Math.ceil(start.length / 2);
  return [...Array(start.length - half + 1).keys()].some(at => words.includes(start.slice(at, at + half)));
}

/** What an idea is called: its name, or how its words begin. */
export function nameOf({ title, words }: Idea) {
  if (title) return `《${title}》`;
  const line = words.trim().split('\n')[0];
  return `「${line.length > 16 ? `${line.slice(0, 16)}…` : line}」`;
}

const IDEAS_KEY = 'egret-wing-ideas';
const WISH_KEY = 'egret-wing-new-game';
/** More than anyone goes back to; the server keeps the newest ten pages. */
const MOST_IDEAS = 20;

const DIMENSIONS = ['2d', '3d'] as const;
const ORIENTATIONS = ['landscape', 'portrait'] as const;
const ANIMATIONS = ['auto', 'static', 'frames', 'bones', 'spine'] as const;
const BUILDS = ['core', 'whole'] as const;
const USES: readonly PictureUse[] = ['', 'style', 'subject', 'layout', 'asset'];
const STEPS = ['read', 'rewrite', 'step', 'game'] as const;

const fields = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const text = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '');
const oneOf = <T>(value: unknown, values: readonly T[]) => values.find(known => known === value);
const isNumber = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;
const numbers = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter(isNumber))].slice(0, 20) : []);

function readWish(wish: Record<string, unknown>): Wish {
  const choices = fields(wish.choices);
  return {
    words: text(wish.words, 100_000),
    choices: {
      dimension: oneOf(choices.dimension, DIMENSIONS) ?? 'auto',
      orientation: oneOf(choices.orientation, ORIENTATIONS) ?? 'auto',
      animation: oneOf(choices.animation, ANIMATIONS) ?? 'auto',
      build: oneOf(choices.build, BUILDS) ?? 'core'
    },
    ...(typeof wish.online === 'boolean' && { online: wish.online }),
    pictures: [],
    from: text(wish.from, 64)
  };
}

function readAnswer(value: unknown): BriefAnswer {
  const answer = fields(value);
  if (isNumber(answer.option)) return { option: answer.option };
  return typeof answer.text === 'string' ? { text: answer.text.slice(0, 200) } : null;
}

function readSaid(value: unknown): BriefSaid {
  const said = fields(value);
  const choices = fields(said.choices);
  const dimension = oneOf(choices.dimension, DIMENSIONS);
  const orientation = oneOf(choices.orientation, ORIENTATIONS);
  const build = oneOf(choices.build, BUILDS);
  return {
    answers: Array.isArray(said.answers) ? said.answers.slice(0, 5).map(readAnswer) : [],
    swaps: numbers(said.swaps),
    wants: numbers(said.wants),
    uses: Object.fromEntries(
      Object.entries(fields(said.uses)).flatMap(([id, value]) => {
        const use = oneOf(value, USES);
        return use === undefined ? [] : [[id, use]];
      })
    ),
    choices: { ...(dimension && { dimension }), ...(orientation && { orientation }), ...(build && { build }) },
    look: text(said.look, 80) || null,
    notes: text(said.notes, 2000)
  };
}

function readUnsent(value: unknown): GuidedUnsent | null {
  const unsent = fields(value);
  const doc = fields(unsent.doc);
  if (!unsent.view) return null;
  return {
    view: text(unsent.view, 20),
    selected: text(unsent.selected, 80) || null,
    notes: Object.fromEntries(Object.entries(fields(unsent.notes)).map(([step, words]) => [step, text(words, 2000)])),
    doc:
      typeof doc.text === 'string'
        ? { title: text(doc.title, 24), text: text(doc.text, 20000), of: text(doc.of, 20100) }
        : null
  };
}

/** An idea as it was remembered, or null for what is none: others can write to the browser's storage as well. */
function readIdea(value: unknown): Idea | null {
  const idea = fields(value);
  const id = text(idea.id, 64);
  const wish = readWish(idea);
  if (!id || !wish.words.trim()) return null;
  const draft = text(idea.draft, 20);
  const work = fields(idea.work);
  const step = oneOf(work.step, STEPS);
  const build = text(work.id, 64);
  const since = Number(work.since);
  const failed = fields(idea.failed);
  const failedStep = oneOf(failed.step, STEPS);
  return {
    ...wish,
    id,
    attached: isNumber(idea.attached) ? idea.attached : 0,
    draft: /^[bg]-[0-9a-f]{12}$/.test(draft) ? draft : '',
    title: text(idea.title, 40),
    said: readSaid(idea.said),
    of: text(idea.of, 4000),
    added: [],
    lost: idea.lost === true,
    unsent: readUnsent(idea.unsent),
    work:
      step && /^[\w-]{8,64}$/.test(build) && Number.isFinite(since)
        ? {
            step,
            id: build,
            since,
            auto: work.auto === true,
            note: text(work.note, 200),
            resumed: text(work.resumed, 64)
          }
        : null,
    last: text(idea.last, 64),
    failed: failedStep ? { step: failedStep, why: text(failed.why, 1000) } : null
  };
}

/** The ideas the browser remembers, with the pictures those of them that this page `held` came with. */
function remembered(held: Idea[]): Idea[] {
  let list: unknown;
  try {
    list = JSON.parse(localStorage.getItem(IDEAS_KEY) ?? '[]');
  } catch {
    return held;
  }
  const read = Array.isArray(list) ? list.map(readIdea).filter(idea => idea !== null) : [];
  return read
    .filter((idea, at) => read.findIndex(one => one.id === idea.id) === at)
    .map(idea => {
      const known = held.find(one => one.id === idea.id);
      if (!known) return idea;
      const { pictures, added } = known;
      return { ...idea, pictures, added, lost: idea.lost && !added.length };
    });
}

/**
 * The ideas the creator has begun and not made a game of, newest first. They outlast a reload, and are the same in
 * every window of Wing: each change starts from what is remembered now. In a browser that remembers nothing they last
 * as long as this page.
 */
export function useIdeas() {
  const [ideas, setIdeas] = useState(() => remembered([]));
  // The latest, for a request that was sent when they were otherwise.
  const held = useRef(ideas);
  const remembers = useRef(true);

  const update = useCallback((by: (ideas: Idea[]) => Idea[]) => {
    held.current = by(remembers.current ? remembered(held.current) : held.current).slice(0, MOST_IDEAS);
    const kept = held.current.map(({ pictures, added, ...idea }) => ({ ...idea, lost: idea.lost || added.length > 0 }));
    try {
      localStorage.setItem(IDEAS_KEY, JSON.stringify(kept));
    } catch {
      remembers.current = false;
    }
    setIdeas(held.current);
  }, []);
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      // What this window could not write is not there: another's writing would take it away.
      if (event.key !== IDEAS_KEY || !remembers.current) return;
      held.current = remembered(held.current);
      setIdeas(held.current);
    };
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, []);

  return { ideas, held, update };
}

/** The words of a new game while they are written, and what the creator is told of them (`why`). */
export type Box = Wish & { why: string };

/** What they are told when pictures of theirs did not outlast a reload. */
export const PICTURES_LOST = '附的图没有留下来，要用的话请重新加一次。';

export const EMPTY_BOX: Box = { words: '', choices: NO_CHOICES, online: undefined, pictures: [], from: '', why: '' };

/** What the creator writes in the new-game window and has not sent. A reload of this window keeps it, but for pictures. */
export function useBox() {
  const [box, setBox] = useState<Box>(() => {
    try {
      const kept = fields(JSON.parse(sessionStorage.getItem(WISH_KEY) ?? 'null'));
      return { ...readWish(kept), why: kept.attached ? PICTURES_LOST : '' };
    } catch {
      return EMPTY_BOX;
    }
  });
  const written = useRef(box);
  const write = useCallback((by: Partial<Box>) => {
    const next = { ...written.current, ...by };
    // Words begun anew are no longer another writing of the idea they came from.
    if (!next.words.trim()) next.from = '';
    written.current = next;
    try {
      const { pictures, ...kept } = next;
      sessionStorage.setItem(WISH_KEY, JSON.stringify({ ...kept, attached: pictures.length }));
    } catch {}
    setBox(next);
  }, []);
  return { box, written, write };
}
