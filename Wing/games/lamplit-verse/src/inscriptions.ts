import { data, type Encounter, type NamedRow, type Stage } from './data.ts';
import type { GameState, Receipt } from './state.ts';

export interface InscribedSeat {
  encounter: Encounter;
  receipt: Receipt;
  form: NamedRow;
}
export interface InscribedPage {
  stage: Stage;
  verse: NamedRow;
  seats: InscribedSeat[];
}

/** Each sheet is earned on the first signed receipt. A seat's score and payment
 * are historical entries, even when later shop purchases change the same form. */
export function inscribedPages(run: Pick<GameState, 'verseIds' | 'receipts'>): InscribedPage[] {
  const pages: InscribedPage[] = [];
  for (const stage of data.stages) {
    if (!run.verseIds.includes(stage.verseId)) continue;
    const verse = data.verses.find(row => row.id === stage.verseId);
    if (!verse) continue;
    const seats: InscribedSeat[] = [];
    for (const encounter of data.encounters.filter(row => row.stageId === stage.id)) {
      const receipt = run.receipts.find(row => row.encounterId === encounter.id && row.stageId === stage.id);
      const form = receipt && data.patterns.find(row => row.id === receipt.bill.patternId);
      if (receipt && form) seats.push({ encounter, receipt, form });
    }
    if (seats.length) pages.push({ stage, verse, seats });
  }
  return pages;
}
