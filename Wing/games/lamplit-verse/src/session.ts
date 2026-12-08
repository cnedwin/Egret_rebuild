import { Bitmap, Sprite, type PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { beginRun, enterShop, leaveShop, restore, toggleCard } from './rules.ts';
import { buySeal, buyMaterial, buyBook, type ShopSlot } from './market.ts';
import { state, type GameState, type RecordBook } from './state.ts';

import { data } from './data.ts';

type Scene = GameState['phase'] | 'title' | 'journal';
let changing = false;
let turnPage: (scene: Scene) => Promise<void>;

export function isChangingScene() { return changing; }

export function checkpoint(wing: WingContext): void {
  if (!state.hostSample) return;
  wing.progress.save('auto', state);
  wing.save.set('poetryRecord', { ...state.record });
}

export function prepare(game: PlayGame, wing: WingContext): void {
  wing.progress.configure({ version: 1 });
  const ink = game.browser.loadTexture(wing.asset('fx-ink')).catch(() => undefined);
  turnPage = async scene => {
    if (game.reducedMotion || wing.settings.values.calm) return wing.scenes.goto(scene);
    const texture = await ink;
    if (!texture) return wing.scenes.goto(scene);

    // Wing clears the scene layers at goto. Keep the wash on the stage until the new scene is ready.
    const wash = new Sprite();
    const mask = new Bitmap(texture);
    const { x, y, width, height } = game.screen;
    const origin = game.toStage(x, y), corner = game.toStage(x + width, y + height);
    wash.x = origin.x; wash.y = origin.y;
    wash.scaleX = (corner.x - origin.x) / width;
    wash.scaleY = (corner.y - origin.y) / height;
    wash.graphics.beginFill(0x142322, .40).drawRect(0, 0, width, height).endFill();
    wash.hitArea = { x: 0, y: 0, width, height };
    wash.touchEnabled = true;
    game.engine.stage.addChild(wash);
    let size = 1;
    const spread = {
      get radius() { return size; },
      set radius(r: number) {
        size = r;
        wash.renderEffect = { alphaMask: mask, maskRect: {
          x: width / 2 - r, y: height / 2 - r, width: 2 * r, height: 2 * r
        } };
      }
    };
    try {
      spread.radius = 1;
      const full = Math.hypot(width, height) * .85;
      const beat = wing.autoplay ? .16 : .23;
      await game.tween(spread).to({ radius: full }, beat * game.timeScale, 'quadIn').done;
      await wing.scenes.goto(scene);
      // Restart can reset the game clock. Match each half to its own scene's speed.
      spread.radius = full;
      await game.tween(spread).to({ radius: 1 }, beat * game.timeScale, 'quadOut').done;
    } finally {
      wash.renderEffect = undefined;
      wash.dispose();
      mask.dispose();
    }
  };
  const record = wing.save.get<RecordBook>('poetryRecord', { best: 0, games: 0, wins: 0 });
  if (record && [record.best, record.games, record.wins].every(Number.isFinite)) state.record = { ...record };
}

// Direct scene entry in Wing is also a public entry point. Restore the actual play
// session before drawing a receipt. An unopened book has no paid receipt to display.
export function recover(wing: WingContext): void {
  if (!state.hostSample && wing.progress.has('auto')) restore(wing.progress.load('auto'));
}

export function navigate(wing: WingContext, scene: Scene): void {
  if (changing || wing.scenes.current === scene) return;
  if (scene !== 'title' && scene !== 'journal') checkpoint(wing);
  changing = true;
  void turnPage(scene).finally(() => { changing = false; });
}

function eventValues() {
  const encounter = data.encounters[state.encounterIndex];
  return {ruleset:data.runRules[0].id, level:state.encounterIndex+1, stage:data.stages.findIndex(row=>row.id===encounter.stageId)+1,
    encounterId:encounter.id, seat:encounter.seat, seconds:Math.round(state.seatSeconds),
    score:state.score, target:state.target};
}

export function tutorialComplete(wing: WingContext, patternId: string, handScore: number): void {
  wing.commercial.track('tutorial_complete', {...eventValues(),step:'opening_trio',patternId,handScore});
}

function deal(game: PlayGame, wing: WingContext): void {
  const draw = Math.floor(game.random.next() * 0x100000000);
  beginRun((draw ^ Math.imul(state.record.games,0x9e3779b1) ^ state.seed) >>> 0);
  wing.commercial.track('run_start', eventValues());
  wing.commercial.track('level_start', eventValues());
}

export function ensureDesk(game: PlayGame, wing: WingContext): boolean {
  recover(wing);
  if (!state.hostSample) deal(game, wing);
  return state.phase === 'table' && state.seatOutcome === 'playing';
}

export function startRun(game: PlayGame, wing: WingContext, firstCard?: string): void {
  if (changing) return;
  deal(game,wing);
  if (firstCard) toggleCard(firstCard);
  navigate(wing, 'table');
}

export function resume(_game: PlayGame, wing: WingContext): void {
  if (changing) return;
  if (!restore(wing.progress.load('auto'))) {
    wing.ui.toast(wing.text('unreadable'));
    return;
  }
  navigate(wing,state.phase);
}

export function returnToRun(game: PlayGame, wing: WingContext): void {
  recover(wing);
  if (state.hostSample) navigate(wing,state.phase);
  else startRun(game,wing);
}

export function visitShop(wing: WingContext): void {
  if (!changing && enterShop()) navigate(wing,'shop');
}

export function purchaseSeal(wing: WingContext, slot: ShopSlot, replaceIndex?: number): boolean {
  if (changing || !buySeal(slot, replaceIndex)) return false;
  return finishPurchase(wing);
}

export function purchaseMaterial(wing: WingContext, cardId: string): boolean {
  if (changing || !buyMaterial(cardId)) return false;
  return finishPurchase(wing);
}

export function purchaseBook(wing: WingContext): boolean {
  if (changing || !buyBook()) return false;
  return finishPurchase(wing);
}

function finishPurchase(wing: WingContext): boolean {
  checkpoint(wing);
  const purchase = state.purchases[state.purchases.length - 1];
  const fixed = data.openingStalls.find(row=>row.encounterId===data.encounters[state.encounterIndex].id);
  wing.commercial.track('purchase', {...eventValues(), shelf:fixed?.id ?? 'drawn', item: purchase.itemId,
    price: purchase.price, balance: state.feeBalance, ...(purchase.cardId ? {card:purchase.cardId} : {})});
  if (purchase.slot === 'book' || purchase.slot === 'material') wing.commercial.track('upgrade',
    {...eventValues(),item:purchase.itemId,card:purchase.cardId ?? '',
      rank:state.bookLevels[data.books.find(book=>book.id===purchase.itemId)?.patternId ?? ''] ?? 0});
  return true;
}

export function depart(wing: WingContext, showNextDesk = true): void {
  if (changing) return;
  const next = leaveShop();
  if (!next) return;
  if (next === 'table') wing.commercial.track('level_start', eventValues());
  else {
    wing.commercial.track('run_win', {...eventValues(),cleared:state.clearedEncounters});
    wing.emitEvent('milestone',wing.text('endWin'),{seats:state.clearedEncounters});
  }
  if (showNextDesk || next === 'end') navigate(wing,next);
  else checkpoint(wing);
}

export function finishReceipt(wing: WingContext): void {
  const won=state.seatOutcome==='won';
  wing.emitEvent(won ? 'win':'fail',wing.text(won?'accepted':'endLoss'));
  wing.commercial.track(won?'level_win':'level_lose',eventValues());
  if (!won) wing.commercial.track('run_lose',{...eventValues(),cleared:state.clearedEncounters});
}
