// The rules, apart from the screens that show them: examining a clue, filling a blank with a word of its colour,
// checking a page without saying which blank is wrong, the page that the clues and the checks lead to, hints that point
// but never answer, and closing a case. Nothing here is imported from the engine, so that a rule test can play every
// case: by `deduce`, and again the lazy way, one word after another, which has to take more checks.
import { openCase } from './data.ts';
import { type Clue, current, note, state } from './state.ts';

/** Examines a clue: its word goes to the pouch, once. */
export function examine(id: string): Clue | null {
  const clue = current()?.clues.find(entry => entry.id === id);
  if (!clue) return null;
  if (!state.examined.includes(id)) state.examined.push(id);
  if (!state.pouch.some(entry => entry.word === clue.word)) {
    state.pouch.push({ word: clue.word, category: clue.category });
  }
  return clue;
}

/** The words of the pouch a blank may take: those of its colour. */
export function wordsFor(blankId: string): string[] {
  const blank = current()?.blanks.find(entry => entry.id === blankId);
  return blank ? state.pouch.filter(entry => entry.category === blank.category).map(entry => entry.word) : [];
}

/** The words of its colour that the clues examined leave a blank: those that none of them rules out. */
export function leftFor(blankId: string): string[] {
  const seen = current()?.clues.filter(clue => state.examined.includes(clue.id)) ?? [];
  return wordsFor(blankId).filter(word => !seen.some(clue => clue.rulesOut?.[blankId]?.includes(word)));
}

/** Puts a word of its colour in a blank; a word of another colour, or not in the pouch, does not go in. */
export function fill(blankId: string, word: string): boolean {
  if (!wordsFor(blankId).includes(word)) return false;
  state.filled[blankId] = word;
  state.lastCheck = '';
  return true;
}

/** Puts the next word of its colour in a blank, as a tap on it does. */
export function nextWord(blankId: string): string | null {
  const words = wordsFor(blankId);
  if (!words.length) return null;
  const at = words.indexOf(state.filled[blankId] ?? '');
  const word = words[(at + 1) % words.length];
  fill(blankId, word);
  return word;
}

/** Whether every blank of the open case holds a word: only a full page can be checked. */
export function full(): boolean {
  return Boolean(current()?.blanks.every(blank => state.filled[blank.id]));
}

/** What a check says of a page, were `right` the right one: all right, two or fewer blanks wrong, or more. */
function verdict(page: Record<string, string>, right: Record<string, string>): 'sealed' | 'near' | 'wrong' {
  const wrong = Object.keys(right).filter(id => page[id] !== right[id]).length;
  return wrong === 0 ? 'sealed' : wrong <= 2 ? 'near' : 'wrong';
}

/**
 * Checks the page: all right seals the case; two or fewer wrong, and more, are each said without saying which. A
 * sealed case closes, and the next opens or the game is won.
 */
export function check(): typeof state.lastCheck {
  const open = current();
  if (!open || !full()) return '';
  state.checks += 1;
  state.lastCheck = verdict(state.filled, Object.fromEntries(open.blanks.map(blank => [blank.id, blank.answer])));
  if (state.lastCheck === 'sealed') {
    state.closed += 1;
    note(`「${open.title}」结案`);
  } else state.refused.push({ page: { ...state.filled }, said: state.lastCheck });
  return state.lastCheck;
}

/**
 * The page a fair player checks next, worked out without the answers: each blank has a word the clues leave it, and
 * were this page the right one, every check so far would have said what it did. It goes on from the words in `page`,
 * and through the pages one by one: the clues of a larger case have to leave some thousands of them at most. Null when
 * there is no such page: a blank has no word left, and there is more to find.
 */
export function deduce(page: Record<string, string> = {}): Record<string, string> | null {
  const blank = current()?.blanks.find(entry => !page[entry.id]);
  if (!blank) return state.refused.every(past => verdict(past.page, page) === past.said) ? page : null;
  for (const word of leftFor(blank.id)) {
    const found = deduce({ ...page, [blank.id]: word });
    if (found) return found;
  }
  return null;
}

/** After a sealed case: the next case, or the end of the game. */
export function nextCase(): void {
  if (state.open + 1 >= state.cases.length) state.outcome = 'won';
  else openCase(state.open + 1);
}

/** The next hint for a blank: where to look, then which clue, then a question; never the answer. */
export function hint(blankId: string): string | null {
  const blank = current()?.blanks.find(entry => entry.id === blankId);
  if (!blank) return null;
  const level = Math.min(2, state.hintLevel[blankId] ?? 0);
  state.hintLevel[blankId] = level + 1;
  state.hintsUsed += 1;
  return blank.hints[level];
}
