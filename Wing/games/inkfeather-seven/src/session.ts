import { mobilePresentation } from './stage.ts';
import { learnedControls, runMetrics } from './runMoments.ts';
import { loadContent, type Game, type Wing } from './data.ts';
import { forExpedition, type Content } from './content.ts';
import { buyUnlock, canSelectCharacter, newProfile, newRun, restore, settle, snapshot,
  type Profile, type PurchaseResult, type Run } from './state.ts';

let activeContent: Content;
export const session: { run: Run | null; content: Content; profile: Profile } = {
  run: null, get content() { return activeContent; }, set content(value) { activeContent = value; }, profile: newProfile()
};
let ready = false;
export async function initialize(w: Wing) {
  if (ready) return;
  session.content = await loadContent(w);
  w.progress.configure({ version: 1, defaults: () => snapshot(null, newProfile(session.content)) });
  Object.assign(session, restore(w.progress.load('auto'), session.content));
  ready = true;
}

export function awaitingSettlement(): boolean {
  const r=session.run;
  return !!r && r.outcome!=='playing' && !Object.hasOwn(session.profile.receipts,r.id);
}
export function save(w: Wing): boolean {
  if (awaitingSettlement()) return finish(w);
  return w.progress.save('auto', snapshot(session.run, session.profile));
}
/** Commit the account and resumable run together before publishing the new balance. */
function saveProfile(w: Wing, next: Profile): boolean {
  if (!w.progress.save('auto', snapshot(session.run, next))) return false;
  session.profile = next;
  return true;
}
export function completeTutorial(w: Wing, r: Run) {
  if (session.profile.tutorialComplete || !learnedControls(r, session.content)) return;
  if (saveProfile(w,{...session.profile,tutorialComplete:true})) {
    w.commercial.track('tutorial_complete', {...runMetrics(session.content,r), step:'shore_controls',
      meters:Math.round(r.travelMeters), dashes:r.dashCount, glideMeters:Math.round(r.glideMeters)});
  }
}
export function purchaseUnlock(w: Wing, id: string): PurchaseResult | 'saveFailed' {
  const next = { ...session.profile, ownedUnlocks: [...session.profile.ownedUnlocks] };
  const result = buyUnlock(next, session.content, id);
  if (result !== 'purchased') return result;
  if (!saveProfile(w, next)) return 'saveFailed';
  const item = session.content.unlocks.find(row => row.id === id)!;
  w.commercial.track('purchase', { ...runMetrics(session.content,session.run,next.selectedMapId,next.selectedDifficultyId), item: id, currency: 'ink_crystal', price: item.price, balance: next.wallet });
  return 'purchased';
}
export function selectCharacter(w: Wing, id: string): boolean {
  if (!canSelectCharacter(session.profile, session.content, id)) return false;
  if (id === session.profile.selectedCharacter) return true;
  return saveProfile(w, { ...session.profile, selectedCharacter: id });
}
export function expedition(run?: Pick<Run, 'mapId' | 'difficultyId'> | null) {
  return forExpedition(session.content, run?.mapId ?? session.profile.selectedMapId,
    run?.difficultyId ?? session.profile.selectedDifficultyId);
}
export function selectExpedition(w: Wing, mapId: string, difficultyId: string): boolean {
  if (!Object.hasOwn(session.content.mapById, mapId) || !Object.hasOwn(session.content.difficultyById, difficultyId)) return false;
  if (mapId === session.profile.selectedMapId && difficultyId === session.profile.selectedDifficultyId) return true;
  return saveProfile(w, {...session.profile, selectedMapId: mapId, selectedDifficultyId: difficultyId});
}
type Departure = Pick<Run, 'mapId' | 'difficultyId' | 'characterId'>;
export function beginRun(w: Wing, previous?: Departure) {
  const seed = w.autoplay ? 1 : Math.floor(Math.random() * 0x7fffffff) + 1;
  const id = Date.now().toString(36) + '-' + seed.toString(36);
  const touch = mobilePresentation();
  session.run = newRun(session.content, seed, id, touch ? 'mobile' : 'desktop', previous ? {...session.profile, selectedMapId: previous.mapId, selectedDifficultyId: previous.difficultyId, selectedCharacter: previous.characterId} : session.profile);
  save(w);
  w.commercial.track('level_start', { ...runMetrics(session.content,session.run), character: session.run.characterId, seed });
  return session.run;
}
export function start(w: Wing, previous?: Departure) {
  beginRun(w, previous);
  void w.scenes.goto('arena');
}
export function resume(_g: Game, w: Wing) {
  const restored = restore(w.progress.load('auto'), session.content);
  Object.assign(session, restored);
  if (!session.run) { start(w); return; }
  void w.scenes.goto(session.run.outcome === 'playing' || awaitingSettlement() ? 'arena' : 'end');
}
export function finish(w: Wing): boolean {
  const r = session.run;
  if (!r || r.outcome === 'playing') return false;
  if (!awaitingSettlement()) return true;
  const next = {...session.profile, receipts:{...session.profile.receipts}};
  const reward = settle(r, next, session.content);
  if (!saveProfile(w, next)) return false;
  const won = r.outcome === 'won';
  w.emitEvent(won ? 'win' : 'fail', w.text(won ? 'won' : 'lost'));
  w.commercial.track(won ? 'level_win' : 'level_lose', {
    ...runMetrics(session.content,r), crystals: reward
  });
  return true;
}
