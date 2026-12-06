// The rules, apart from the screens that show them: examining a clue, filling a blank with a word of its colour,
// checking a page without saying which blank is wrong, hints that point but never answer, and closing a case.
import { openCase } from './data.ts';
import { current, note, state } from './state.ts';

/** Examines a clue: its word goes to the pouch, once. */
export function examine(id: string): string | null {
  const clue = current()?.clues.find(entry => entry.id === id);
  if (!clue) return null;
  if (!state.examined.includes(id)) state.examined.push(id);
  if (!state.pouch.some(entry => entry.word === clue.word)) {
    state.pouch.push({ word: clue.word, category: clue.category });
  }
  return clue.word;
}

/** The words of the pouch a blank may take: those of its colour. */
export function wordsFor(blankId: string): string[] {
  const blank = current()?.blanks.find(entry => entry.id === blankId);
  return blank ? state.pouch.filter(entry => entry.category === blank.category).map(entry => entry.word) : [];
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

/**
 * Checks the page: all right seals the case; two or fewer wrong, and more, are each said without saying which. A
 * sealed case closes, and the next opens or the game is won.
 */
export function check(): typeof state.lastCheck {
  const open = current();
  if (!open || !full()) return '';
  state.checks += 1;
  const wrong = open.blanks.filter(blank => state.filled[blank.id] !== blank.answer).length;
  state.lastCheck = wrong === 0 ? 'sealed' : wrong <= 2 ? 'near' : 'wrong';
  if (state.lastCheck === 'sealed') {
    state.closed += 1;
    note(`「${open.title}」结案`);
  }
  return state.lastCheck;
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
