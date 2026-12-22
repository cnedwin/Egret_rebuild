// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import type { BuildSnapshot } from '../BuildPanel';
import type { BuildQueueData, QueueEntry } from '../BuildQueue';
import type { ConfirmRequest } from '../ConfirmDialog';
import { fileToAttachment, readPictures } from '../workbench/documents';
import { newBuildId } from '../workbench/presentation';
import { decisionsOf, NOTHING_SAID, saidOn, sayable, writingOf, type BriefDraft, type BriefSaid } from './brief';
import type { GuidedDraft } from './GuidedWizard';
import {
  EMPTY_BOX,
  isGuided,
  isIn3d,
  isOnline,
  isReworked,
  NEW_IDEA,
  NO_CHOICES,
  PICTURES_LOST,
  useBox,
  useIdeas,
  type GuidedUnsent,
  type Idea,
  type SparkChoices,
  type Wish,
  type Work
} from './ideas';
import { awaited, endOf, goesOn, NO_ANSWER, outcomeOf, request, routeOf, stopBuild, type Outcome } from './requests';

type Draft = BriefDraft | GuidedDraft;

const isPage = (draft: Draft): draft is BriefDraft => 'page' in draft;

const titleOf = (draft: Draft) => (isPage(draft) ? draft.page.title : (draft.doc?.title ?? ''));

const BRIEF_FIRST_KEY = 'egret-wing-brief-first';

/** How often a page is read again while its pictures are drawn: each is on it as soon as it is there. */
const DRAWING_MS = 4000;

/** The longest a request waits for a rewriting that was called off to end, before it goes on all the same. */
const ENDING_MS = 8000;

/** After this long without its build in the queue, a request is taken for one that never reached Wing. */
const LOST_MS = 20_000;

/** A wish as the server takes it. A pick for the hero of a 2D game does not go with a 3D one. */
const sentWish = (wish: Wish) => ({
  brief: wish.words,
  attachments: wish.pictures,
  choices: {
    ...wish.choices,
    ...(isIn3d(wish) && { animation: 'auto' }),
    ...(isOnline(wish) && { egs: true })
  }
});

/** Whether pictures came with an idea that this page no longer has: they do not outlast a reload. */
export const missesPictures = ({ attached, pictures }: Idea) => attached > pictures.length;

/** What is said of a draft the server has no more. */
const goneOf = (idea: Pick<Idea, 'draft'>) => (isGuided(idea) ? '那次分步创作已经不在了' : '那份说明已经不在了');

/** The words of an idea with what its creator wrote on its page and has not sent. */
const wordsOf = ({ words, said }: Idea) => [words, said.notes.trim()].filter(Boolean).join('\n');

/** Whether `build` is the one an AI is at for an idea or the last that ended, or wrote its page. */
const isOf = ({ work, last, draft }: Idea, { id, briefId }: QueueEntry) =>
  id === work?.id || id === last || (Boolean(briefId) && briefId === draft);

/**
 * The new-game window and the ideas begun in it. An idea goes its own way, whether the window shows it or not: its
 * words are read into a page, the page is written again and drawn for until the creator nods at it, and the game is
 * made; or the creator picks each part of it, or has it made from their words at once. What they wrote, picked and
 * have not sent is kept with it (`useIdeas`), so they may close the window, write another idea or reload the page.
 */
export function useNewGame(given: {
  /** Whether there is an AI to read an idea; without one the game is made from the words at once. */
  readers: boolean;
  confirm: (request: ConfirmRequest) => void;
  notify: (message: string, durationMs?: number) => void;
  /** A game played over the network is begun. */
  onOnline: () => void;
  /** A game is made, with what the server says of it. */
  onMade: (data: any) => void;
  /** The game the window showed being made is a project, which the build queue told of. */
  onFound: (project: string) => void;
}) {
  // A request outlives the render it was sent in: what it goes by when it is answered is read here.
  const app = useRef(given);
  app.current = given;

  const { ideas, held, update } = useIdeas();
  const { box, written, write } = useBox();
  const [view, setView] = useState({ open: false, shown: '' });
  const seen = useRef(view);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const kept = useRef(drafts);
  // Why the draft in view could not be read from the server.
  const [unreached, setUnreached] = useState('');
  // The page this window has pictures drawn for, and the one that none came of.
  const [drawing, setDrawing] = useState('');
  const [undrawn, setUndrawn] = useState('');
  const drawn = useRef<{ page: string; of: string } | null>(null);
  // The last rewriting of each page, which the server ends before it does anything else for the page.
  const rewritings = useRef(new Map<string, Promise<unknown>>());
  // How many times over pictures are being read: the game waits for them, or it would be made without.
  const [reading, setReading] = useState(0);
  // What was left before the page was loaded is told of once the server has said whether it is still there.
  const [checked, setChecked] = useState(false);
  // Whether the creator reads a page before a game is made, remembered on this computer.
  const [briefFirst, setBriefFirst] = useState(() => {
    try {
      return localStorage.getItem(BRIEF_FIRST_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(BRIEF_FIRST_KEY, briefFirst ? 'on' : 'off');
    } catch {}
  }, [briefFirst]);

  const now = (id: string) => held.current.find(idea => idea.id === id) ?? null;
  const change = (id: string, by: Partial<Idea>) =>
    update(list => list.map(idea => (idea.id === id ? { ...idea, ...by } : idea)));
  const forget = (id: string) => update(list => list.filter(idea => idea.id !== id));
  const begin = (idea: Idea) => update(list => [idea, ...list]);

  function turnTo(next: { open: boolean; shown: string }) {
    seen.current = next;
    setView(next);
    setUnreached('');
  }
  /** Opens the window on an idea, or on its first screen. */
  const show = (id = '') => turnTo({ open: true, shown: id });
  const close = () => turnTo({ open: false, shown: '' });
  const inView = (id: string) => seen.current.open && seen.current.shown === id;

  function hold(draft: Draft) {
    kept.current = { ...kept.current, [draft.id]: draft };
    setDrafts(kept.current);
  }
  function pageOf(id: string) {
    const draft = kept.current[now(id)?.draft ?? ''];
    return draft && isPage(draft) ? draft : null;
  }

  /** A server may evict an old draft. Keep the creator's words and notes available for recovery. */
  async function recall(id: string) {
    const draft = now(id)?.draft;
    if (!draft) return { gone: false, why: '' };
    const before = kept.current[draft];
    const outcome = await request('GET', routeOf(draft));
    // What took its place while it was read is newer.
    if (outcome.state === 'done' && now(id)?.draft === draft && kept.current[draft] === before) {
      hold(outcome.data.draft);
      change(id, { title: titleOf(outcome.data.draft) });
    }
    const why = outcome.state === 'failed' ? outcome.why : '';
    // While its game is made a draft goes when the game is there, which is told by that.
    const current = now(id);
    const gone = outcome.state === 'failed' && outcome.status === 404 && current?.draft === draft && !current.work;
    if (gone) {
      const { words, choices, pictures } = boxOf(current);
      change(id, {
        ...NEW_IDEA,
        words,
        choices,
        pictures,
        attached: Math.max(current.attached + current.added.length, pictures.length),
        failed: { step: isGuided(current) ? 'step' : 'read', why: goneOf(current) + '。可用保留的描述重新开始。' }
      });
    }
    return { gone, why };
  }

  const idea = ideas.find(one => one.id === view.shown) ?? null;
  const choosing = view.open && !view.shown;
  // The first screen lists what was left, and the topbar tells of it: neither of what is no longer there.
  useEffect(() => {
    if (checked && !choosing) return;
    const left = held.current.filter(one => one.draft && !one.work);
    void Promise.all(left.map(one => recall(one.id))).then(() => setChecked(true));
  }, [choosing]);
  const draft = idea?.draft ? drafts[idea.draft] : undefined;
  // What was settled is of another writing of the page than the one here: another window had it written again.
  const outrun = Boolean(idea?.of && draft && isPage(draft) && idea.of !== writingOf(draft));
  // A draft opened again is read again: another window may have gone on with it.
  useEffect(() => {
    if (!view.open || !idea?.draft) return;
    const { id } = idea;
    void recall(id).then(({ gone, why }) => {
      if (!inView(id)) return;
      if (gone) {
        show();
        app.current.notify(goneOf(idea));
      } else setUnreached(why);
    });
  }, [view, idea?.draft, outrun]);
  // A game this window shows being made may be seen through in another, and is no longer among the ideas then: what
  // came of it is asked for, and it opens here as well.
  const followed = useRef(idea);
  useEffect(() => {
    const gone = followed.current;
    followed.current = idea;
    if (idea || gone?.work?.step !== 'game' || !inView(gone.id)) return;
    const { id, work, draft } = gone;
    void endOf(work, draft, NO_ANSWER).then(outcome => outcome && settle(id, work, outcome));
  }, [idea]);

  /** Gives an idea up for good: what an AI does for it ends, and what the server keeps of it goes. */
  function giveUp(id: string) {
    const idea = now(id);
    if (!idea || idea.work?.step === 'game') return;
    forget(id);
    if (idea.work) void stopBuild(idea.work.id);
    if (idea.draft) void request('DELETE', routeOf(idea.draft));
    if (inView(id)) show();
  }

  function askToGiveUp(id: string) {
    const idea = now(id);
    if (!idea) return;
    const [title, body] = isGuided(idea)
      ? ['放弃这次分步创作？', '前面写好的设定和选好的都会丢掉，找不回来。']
      : idea.draft
        ? ['不要这一页了？', '这一页说明、你写的描述和在上面改过的都会丢掉，找不回来。']
        : ['不要这个点子了？', '你写的描述会丢掉，找不回来。'];
    app.current.confirm({ title, body, confirmLabel: '不要了', danger: true, onConfirm: () => giveUp(id) });
  }

  /** An idea as it goes back into the box, with what its creator settled on its page and has not sent. */
  const boxOf = (idea: Idea, why = '') => {
    const { choices, said, online, pictures, added, from } = idea;
    return {
      words: wordsOf(idea),
      choices: { ...choices, ...said.choices },
      online,
      pictures: [...pictures, ...added],
      from,
      why: [why, missesPictures(idea) ? PICTURES_LOST : ''].filter(Boolean).join('\n')
    };
  };
  const boxTaken = () => Boolean(written.current.words.trim() || written.current.pictures.length);

  /**
   * An idea came to nothing before the server had anything of it. In view it goes back into the words it was, with
   * `why`; while the window is closed, or another is being written in it, it waits as it is (`failed`).
   */
  function giveBack(id: string, failed: NonNullable<Idea['failed']>, why: string) {
    const idea = now(id)!;
    if (!inView(id) || boxTaken()) return change(id, { failed });
    forget(id);
    write(boxOf(idea, why));
    show();
  }

  /** Fetches the pictures of a page into the box again, for words that are written anew after a reload. */
  async function fetchPictures(page: BriefDraft, from: string) {
    setReading(count => count + 1);
    try {
      const pictures = await Promise.all(
        page.references.map(async ({ name, imageUrl }) => {
          const res = await fetch(imageUrl);
          if (!res.ok) throw new Error(name);
          const picture = await res.blob();
          return fileToAttachment(new File([picture], name, { type: picture.type }));
        })
      );
      if (written.current.from === from) write({ pictures: [...pictures, ...written.current.pictures] });
    } catch {
      app.current.notify('附的图没有取回来，要用的话请重新加一次');
    } finally {
      setReading(count => count - 1);
    }
  }

  /** The creator goes back to their words: what reads them is stopped, and a page stays until another takes its place. */
  function takeBack(id: string) {
    const go = () => {
      const idea = now(id);
      if (!idea) return;
      const page = pageOf(id);
      if (idea.work) void stopBuild(idea.work.id);
      if (!idea.draft) forget(id);
      // The server has them all: this window may have none after a reload.
      const fetched = page !== null && page.references.length > idea.pictures.length;
      write({ ...boxOf(idea), ...(idea.draft && { from: id }), ...(fetched && { pictures: idea.added, why: '' }) });
      show();
      if (fetched) void fetchPictures(page, id);
    };
    if (!boxTaken()) return go();
    // Taken back before, they are in the box as the creator has worked on them since, with what is on the page.
    const { from, words, choices, pictures } = written.current;
    const { words: before, said, added } = now(id)!;
    const there =
      from === id &&
      isReworked(before, words) &&
      words.includes(said.notes.trim()) &&
      Object.entries(said.choices).every(([key, value]) => choices[key as keyof SparkChoices] === value) &&
      added.every(one => pictures.includes(one));
    if (there) return show();
    app.current.confirm({
      title: '换掉输入框里的描述？',
      body: '输入框里还有你写过的内容，和这个点子不一样。换掉就找不回来了。',
      confirmLabel: '换掉',
      onConfirm: go
    });
  }

  /** Sends an idea to the AI, one request at a time however often a button is pressed, and goes on by what comes of it. */
  async function run(
    id: string,
    step: Work['step'],
    route: string,
    body: () => object | Promise<object>,
    how: Pick<Work, 'auto' | 'note' | 'resumed'> = {}
  ) {
    const work: Work = { ...how, step, id: newBuildId(), since: Date.now() };
    let taken = false;
    update(list =>
      list.map(idea => {
        if (idea.id !== id || idea.work) return idea;
        taken = true;
        return { ...idea, work, failed: null };
      })
    );
    if (!taken) return null;
    awaited.add(work.id);
    try {
      const sent = await body();
      // Called off while it waited for its turn, it is not sent.
      if (now(id)?.work?.id !== work.id) return null;
      const answer = await request('POST', route, { ...sent, buildId: work.id });
      const outcome = await endOf(work, now(id)?.draft ?? '', answer);
      // Without one the AI is at it still, and the build queue tells of its end (`follow`).
      if (outcome) await settleOnce(id, work, outcome);
      return outcome;
    } finally {
      awaited.delete(work.id);
    }
  }

  /**
   * Takes `work` off its idea, for one window alone. Null in any other, and when the creator went on without it. A
   * build that was to go on with another and made no project of it leaves that one to be gone on with.
   */
  function release(id: string, work: Work) {
    let released = null as Idea | null;
    update(list =>
      list.map(idea => {
        if (idea.id !== id || idea.work?.id !== work.id) return idea;
        released = idea;
        return { ...idea, work: null, last: work.resumed || work.id };
      })
    );
    return released;
  }

  /** Puts a page the AI wrote in the place of the one before; what the creator said to that is in it. */
  function place(id: string, page: BriefDraft, notes = '') {
    const { choices, said, pictures, added } = now(id)!;
    const picked = { ...choices, ...said.choices };
    hold(page);
    setUndrawn('');
    change(id, {
      draft: page.id,
      title: page.page.title,
      // What they picked, on the page too, holds for words written anew, unless their words have turned it since.
      choices: {
        ...picked,
        ...(picked.dimension !== 'auto' && { dimension: page.shape.dimension }),
        ...(picked.orientation !== 'auto' && { orientation: page.shape.orientation })
      },
      said: { ...NOTHING_SAID, look: said.look, notes },
      of: writingOf(page),
      pictures: [...pictures, ...added],
      attached: page.references.length,
      added: [],
      lost: false
    });
  }

  // Two tabs can both see the same finished job after a reload. Serialize the synchronous read, claim
  // and handoff to the next build, never the AI request itself. release() rereads storage under the lock.
  function settleOnce(id: string, work: Work, outcome: Outcome) {
    const finish = () => settle(id, work, outcome);
    if (work.step !== 'game' && navigator.locks) {
      // A restricted WebView may expose the API while denying lock requests.
      let entered = false;
      return navigator.locks
        .request('wing-idea-' + id, () => {
          entered = true;
          finish();
        })
        .catch(error => {
          if (entered) throw error;
          finish();
        });
    }
    finish();
  }

  /** Goes on with an idea by what came of the `work` on it, wherever the creator is by then. */
  function settle(id: string, work: Work, outcome: Outcome) {
    const data = outcome.state === 'done' ? outcome.data : null;
    if (work.step === 'game' && data) return made(id, data);
    const idea = release(id, work);
    if (!idea) {
      // Written all the same, it goes with an idea that was given up; a page written again is the one the server has.
      const late = now(id);
      if (data?.draft && !late) void request('DELETE', routeOf(data.draft.id));
      else if (
        data?.draft &&
        work.step === 'rewrite' &&
        late?.draft === data.draft.id &&
        (pageOf(id)?.revision ?? -1) < (data.draft.revision ?? 0) &&
        late!.of !== writingOf(data.draft)
      ) {
        place(id, data.draft, late!.said.notes);
      }
      return;
    }
    const { auto } = idea.work!;
    if (data?.draft) {
      if (isPage(data.draft)) place(id, data.draft);
      else {
        hold(data.draft);
        change(id, { draft: data.draft.id, title: titleOf(data.draft) });
      }
      if (idea.from) {
        change(id, { from: '' });
        giveUp(idea.from);
      }
      if (auto) make(id, { auto });
      return;
    }

    const why = outcome.state === 'failed' ? outcome.why : '';
    const status = outcome.state === 'failed' ? outcome.status : 0;
    const failed = { step: work.step, why };
    const makeByWords = (note: string) => (missesPictures(idea) ? change(id, { failed }) : make(id, { auto, note }));
    if (data) return makeByWords('现在没有能写说明的 AI，已按你的原话开工');
    if (!why && work.step === 'game') {
      app.current.notify(work.resumed ? '已停止，做好的部分还留着，可以再接着做' : '已停止，新游戏没有创建');
    }
    if (idea.draft && status !== 404) {
      if (status === 409) void recall(id);
      if (why && auto && work.step === 'rewrite' && status >= 500 && !idea.added.length && !idea.lost) {
        return make(id, { auto, approved: true, note: '这一页没有改成，已带上你写的话开工' });
      }
      // Stopped by its creator, it stays as it was and says nothing of it.
      if (why) change(id, { failed });
      return;
    }
    if (idea.draft) change(id, { draft: '', title: '' });
    // Refused, or with Wing not there, it would be refused as a game too: that is for the creator to see to. A game
    // that was cut off stays at hand, for it may have left something to go on with.
    const game = work.step === 'game';
    if (game ? !why || (status >= 400 && status < 500) : status < 500) return giveBack(id, failed, why);
    if (auto && !game) return makeByWords('说明没写成，已按你的原话开工');
    change(id, { failed });
  }

  function made(id: string, data: any) {
    const idea = now(id);
    const watched = inView(id);
    // The window closes on the game it was waiting for; a creator who writes another idea in it is left to that.
    if (watched) close();
    // The creator may have returned to the original page after editing only a setting or adding a picture.
    const pending = written.current;
    if (idea && pending.from === id) {
      const original = boxOf(idea);
      const unchanged =
        pending.words.trim() === original.words &&
        pending.online === original.online &&
        Object.entries(original.choices).every(
          ([key, value]) => pending.choices[key as keyof SparkChoices] === value
        ) &&
        pending.pictures.length === original.pictures.length &&
        pending.pictures.every(
          (picture, at) =>
            picture.name === original.pictures[at].name && picture.dataUrl === original.pictures[at].dataUrl
        );
      write(unchanged ? EMPTY_BOX : { from: '' });
    }
    forget(id);
    if (idea?.from) giveUp(idea.from);
    if (data.stopped) app.current.notify('已停止，做好的部分已经存成项目，在项目主页里');
    if (data.project) app.current.onMade(data);
    // Every window hears of it from the queue: it opens in the one that waited for it.
    else if (watched && data.projectId) app.current.onFound(data.projectId);
  }

  /** What the creator settled on the page of an idea, as the server takes it. */
  function saidOf(id: string) {
    const page = pageOf(id);
    return page ? { ...sayable(page, saidOn(page, now(id)!)), revision: page.revision } : {};
  }

  /** Waits for a rewriting that was called off to end, for the server does one thing at a time for a page. */
  const ended = (id: string) =>
    Promise.race([rewritings.current.get(id), new Promise(resolve => setTimeout(resolve, ENDING_MS))]);

  /**
   * Has the game of an idea made: by what was agreed on its page or picked in its guided creation, or by its words.
   * Its pictures go on being drawn; the server puts them into the game once they are there. `approved` when the
   * creator has seen the page the game is made by.
   */
  function make(id: string, { approved = false, ...how }: { approved?: boolean; auto?: boolean; note?: string } = {}) {
    const idea = now(id);
    if (!idea) return;
    if (isOnline(idea)) app.current.onOnline();
    const agreed = pageOf(id);
    const byPage = async () => {
      await ended(id);
      const page = pageOf(id);
      // Called off too late, the rewriting has put another page here than the one they agreed to.
      if (agreed && page && writingOf(page) !== writingOf(agreed)) {
        change(id, { work: null });
        app.current.notify('这一页刚刚按你的话改好了，看一眼再开工');
      }
      return { ...saidOf(id), approved };
    };
    const [route, body] = isGuided(idea)
      ? [`${routeOf(idea.draft)}/build`, () => ({})]
      : idea.draft
        ? [`${routeOf(idea.draft)}/build`, byPage]
        : ['/api/projects/spark-create', () => sentWish(idea)];
    void run(id, 'game', route, body, how);
  }

  /** Goes on with the game of an idea from what its last build left of it, as the build panel does. */
  function resume(id: string) {
    const left = now(id)?.last ?? '';
    void run(id, 'game', `/api/builds/${encodeURIComponent(left)}/resume`, () => ({}), { resumed: left });
  }

  /** Has the page of an idea written again by what the creator said to it. */
  function rewrite(id: string) {
    const idea = now(id);
    if (!idea || idea.work) return;
    const before = ended(id);
    const body = () => before.then(() => ({ ...saidOf(id), attachments: now(id)?.added ?? [] }));
    rewritings.current.set(id, run(id, 'rewrite', `${routeOf(idea.draft)}/revise`, body));
  }

  /** Calls the rewriting of a page off: it stays as it is. */
  function keepPage(id: string) {
    const work = now(id)?.work;
    if (work?.step !== 'rewrite') return;
    void stopBuild(work.id);
    change(id, { work: null });
  }

  /** Has the AI offer the first step of a guided creation, its design document. */
  function beginGuided(id: string) {
    const idea = now(id);
    if (!idea) return;
    if (isOnline(idea)) app.current.onOnline();
    void run(id, 'step', '/api/guided', () => sentWish(idea));
  }

  /** Has the AI offer a step of a guided creation, or offer it again. */
  function offer(id: string, body: object) {
    const idea = now(id);
    if (idea) void run(id, 'step', `${routeOf(idea.draft)}/generate`, () => body);
  }

  /** Settles a step of a guided creation, or adds pictures to it. Null when the server did not take it. */
  async function settleStep(id: string, action: 'pick' | 'upload', body: object): Promise<GuidedDraft | null> {
    const outcome = await request('POST', `${routeOf(now(id)?.draft ?? '')}/${action}`, body);
    if (outcome.state === 'done') hold(outcome.data.draft);
    change(id, { failed: outcome.state === 'failed' ? { step: 'step', why: outcome.why } : null });
    return outcome.state === 'done' ? outcome.data.draft : null;
  }

  // Keep decisions in words, never by the indexes of questions on a different page. Show them before resubmission.
  const original = now(box.from);
  const previous = original && isReworked(original.words, box.words) ? pageOf(original.id) : null;
  const carry = previous && original ? decisionsOf(previous, saidOn(previous, original)) : [];
  function submit(guided = false, keepDecisions = true) {
    const { why, ...wish } = written.current;
    const words = wish.words.trim();
    if (!words || reading) return;
    const id = newBuildId();
    // Another idea written over the words of a page leaves that page as it is.
    const from = isReworked(now(wish.from)?.words ?? '', words) ? wish.from : '';
    write(EMPTY_BOX);
    const brief = from && keepDecisions && carry.length ? [words, ...carry].join('\n') : words;
    begin({ ...NEW_IDEA, ...wish, id, words: brief, from, attached: wish.pictures.length });
    show(id);
    if (guided) beginGuided(id);
    else if (briefFirst && app.current.readers) read(id);
    else make(id);
  }

  /** Has the words of an idea read into a page. */
  function read(id: string) {
    const idea = now(id);
    if (idea) void run(id, 'read', '/api/briefs', () => sentWish(idea));
  }

  /** Tries once more what came to nothing. */
  function retry(id: string) {
    const step = now(id)?.failed?.step;
    if (step === 'game') make(id);
    else if (step === 'step') beginGuided(id);
    else read(id);
  }

  /**
   * Adds the pictures among `files` to the words being written, the page in view or the `step` of the guided creation
   * in view, and says which were not.
   */
  async function addPictures(files: File[], step = '') {
    const id = now(seen.current.shown)?.id;
    setReading(count => count + 1);
    try {
      const { pictures, notice } = await readPictures(files);
      if (notice) app.current.notify(notice, 8000);
      if (!pictures.length) return;
      if (!id) write({ pictures: [...written.current.pictures, ...pictures], why: '' });
      else if (step) await settleStep(id, 'upload', { step, attachments: pictures });
      else change(id, { added: [...(now(id)?.added ?? []), ...pictures], lost: false });
    } finally {
      setReading(count => count - 1);
    }
  }

  /**
   * Puts what was drawn for a page on it, with the shape it was drawn in, which an answer in the creator's own words
   * may have settled; the rest of the page is not the drawing's to change. What was still on its way when the page was
   * written again is of the page before.
   */
  function showDrawn(drawn: BriefDraft) {
    const page = kept.current[drawn.id];
    if (!page || !isPage(page) || writingOf(page) !== writingOf(drawn)) return;
    const { shape, looks, looksState, looksNote, looksFor, looksPaused } = drawn;
    hold({ ...page, shape, looks, looksState, looksNote, looksFor, looksPaused });
  }

  /** Has three pictures drawn for a page as the creator has settled it. Others being drawn for it are given up. */
  async function draw(id: string) {
    const page = pageOf(id);
    if (!page) return;
    const mine = { page: page.id, of: writingOf(page) };
    drawn.current = mine;
    setDrawing(page.id);
    setUndrawn('');
    const outcome = await request('POST', `${routeOf(page.id)}/looks`, { ...saidOf(id), buildId: newBuildId() });
    if (drawn.current !== mine) return;
    drawn.current = null;
    setDrawing('');
    if (outcome.state === 'done') return showDrawn(outcome.data.draft);
    // Those of a page that is being written again, or was, are given up for others.
    const left = pageOf(id);
    if (!left || writingOf(left) !== mine.of || now(id)?.work?.step === 'rewrite') return;
    setUndrawn(page.id);
    if (outcome.state === 'failed') hold({ ...left, looksNote: outcome.why });
  }
  const drawingHere = view.open && drawing !== '' && drawing === idea?.draft;
  useEffect(() => {
    if (!drawingHere) return;
    const timer = window.setInterval(async () => {
      const mine = drawn.current;
      const outcome = await request('GET', routeOf(drawing));
      if (outcome.state === 'done' && mine && drawn.current === mine) showDrawn(outcome.data.draft);
    }, DRAWING_MS);
    return () => window.clearInterval(timer);
  }, [drawingHere, drawing]);

  /** Opens the idea of `draft`, or without one the page that waits: from a notice, which may tell of one now gone. */
  async function openBrief(draft?: string) {
    const known = () => held.current.find(one => (draft ? one.draft === draft : one.draft && !isGuided(one)));
    if (known() || !draft) return show(known()?.id);
    const outcome = await request('GET', routeOf(draft));
    if (outcome.state !== 'done') {
      show();
      const gone = outcome.state === 'failed' && outcome.status === 404;
      app.current.notify(gone ? goneOf({ draft }) : '没能打开，请稍后再试');
      return;
    }
    const found: Draft = outcome.data.draft;
    hold(found);
    if (!known()) {
      const { egs, ...picked } = found.choices;
      begin({
        ...NEW_IDEA,
        id: newBuildId(),
        words: found.brief,
        choices: { ...NO_CHOICES, ...(picked as Partial<Wish['choices']>) },
        online: egs === true,
        pictures: [],
        attached: 0,
        from: '',
        draft,
        title: titleOf(found)
      });
    }
    show(known()?.id);
  }

  /**
   * Goes on with the ideas whose AI was begun before this page was loaded, or in another window, once the build
   * queue tells that it is done. The build panel can go on with a game too, by a build of its own: `ended`, the last
   * that ended, tell which. Returns whether any is still waited for.
   */
  function follow(queue: BuildQueueData | null, ended: BuildSnapshot[]) {
    let waits = false;
    for (const { id, work, last } of queue ? held.current : []) {
      const by = work ? '' : ended.find(build => build.id === last)?.resumedBy;
      // One that ended before the game was a project has been told of, and is not gone on with.
      if (!by || ended.some(build => build.id === by && !build.projectId)) continue;
      change(id, { work: { step: 'game', id: by, since: Date.now(), resumed: last }, failed: null });
    }
    for (const { id, work, draft } of queue ? held.current : []) {
      if (!work || awaited.has(work.id)) continue;
      const build = queue!.builds.find(one => one.id === work.id);
      if (build ? goesOn(build) : queue!.at < work.since + LOST_MS) {
        waits = true;
        continue;
      }
      awaited.add(work.id);
      void outcomeOf(work, draft, build)
        .then(outcome => settleOnce(id, work, outcome))
        .finally(() => awaited.delete(work.id));
    }
    return waits;
  }

  const id = idea?.id ?? '';
  // A page the creator left to write another in its place does not wait for them.
  const left =
    checked && !view.open ? ideas.filter(one => !one.work && !ideas.some(other => other.from === one.id)) : [];

  return {
    open: view.open,
    readers: given.readers,
    /** What the window shows; null for its first screen. */
    idea,
    ideas,
    page: draft && isPage(draft) ? draft : null,
    guided: draft && !isPage(draft) ? draft : null,
    unreached,
    box,
    carry,
    readingPictures: reading > 0,
    briefFirst,
    drawing: drawingHere,
    undrawn: undrawn !== '' && undrawn === idea?.draft,
    /**
     * What waits for the creator while the window is closed: the newest page or idea that came to nothing, and the
     * newest guided creation.
     */
    waiting: [left.find(one => !isGuided(one)), left.find(isGuided)].filter(one => one !== undefined),
    /** Whether an AI is at work on an idea, for the clocks. */
    working: ideas.some(one => one.work),
    /** What the notices of the build queue go by (`useBuildQueue`). */
    watch: {
      briefInView: (build: QueueEntry) => view.open && idea !== null && isOf(idea, build),
      briefUnattended: (build: QueueEntry) => ideas.some(one => one.work?.auto && isOf(one, build)),
      onOpenBrief: (draft: string) => void openBrief(draft)
    },
    /** Whether this page waits for the answer of a build or shows it, and will tell of its game itself. */
    awaits: (build: string) => awaited.has(build) || (seen.current.open && now(seen.current.shown)?.work?.id === build),
    notify: given.notify,
    show,
    close,
    openBrief,
    follow,
    write,
    setBriefFirst,
    addPictures,
    submit,
    askToGiveUp,
    // The rest is for the idea in view.
    reach: () => show(id),
    retry: () => retry(id),
    takeBack: () => takeBack(id),
    make: (how?: { approved?: boolean }) => make(id, how),
    resume: () => resume(id),
    rewrite: () => rewrite(id),
    keepPage: () => keepPage(id),
    draw: () => void draw(id),
    offer: (body: object) => offer(id, body),
    pick: (body: object) => settleStep(id, 'pick', body),
    /** Whether the game is made as soon as the page is written, without the creator. */
    goOnWithout: (auto: boolean) => {
      const work = now(id)?.work;
      if (work) change(id, { work: { ...work, auto } });
    },
    /** Takes in what the creator settles on the page. */
    say: (by: Partial<BriefSaid>) => {
      const page = pageOf(id);
      if (page) change(id, { said: { ...saidOn(page, now(id)!), ...by }, of: writingOf(page) });
    },
    dropAdded: (at: number) => change(id, { added: now(id)!.added.filter((_, index) => index !== at) }),
    keepUnsent: (unsent: GuidedUnsent) => change(id, { unsent, failed: null })
  };
}

export type NewGame = ReturnType<typeof useNewGame>;
