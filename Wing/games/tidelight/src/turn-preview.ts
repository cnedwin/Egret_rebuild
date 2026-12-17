import type { DisplayObject, PlayGame } from '@egret/2d';
import { applyAction, trace, type Board, type Trace } from './rules.ts';
import { currentLevel, state } from './state.ts';

export interface TurnPreview {
  piece: number;
  board: Board;
  trace: Trace;
  extinguished: readonly number[];
  key?: string;
}

type Pad = ReturnType<PlayGame['keys']['gamepad']>;

interface Press {
  source: object | string;
  pad?: Pad;
  board: Board;
  cell: number;
  piece: number;
  age: number;
  preview?: TurnPreview;
}

/** Keep the live board, journal and hint intact until a single release.
 * The engine captures each contact on its original display object. */
export function createTurnHold(game: PlayGame, allowed: (cell:number) => boolean,
    commit: (cell:number) => void, cue: (opening:boolean) => void) {
  const input = game.browser?.pointer;
  const spent = new WeakSet<object>();
  const dragged = new WeakSet<object>();
  let press: Press | undefined;

  // Play keeps one live pad object per connection. A replacement can reuse
  // the index and id. Check the existing sample without polling the host.
  function sampledPad(down: boolean): Pad {
    try {
      const pad = game.keys.gamepad();
      if (pad?.standard && pad.buttonCount > 0 && pad.pressed('a') === down &&
          game.keys.down('pad:a') === down) return pad;
    } catch { /* An unreadable button cannot confirm a move. */ }
    return undefined;
  }

  function begin(source: object | string, cell: number, pad?: Pad) {
    if (press || cell < 0 || !allowed(cell) || state.won) return false;
    const piece = state.board.findIndex(p => p.cell === cell && !p.fixed && p.kind !== 'stone');
    if (piece < 0) return false;
    press = {source, pad, board:state.board, cell, piece, age:0};
    return true;
  }

  function valid(p: Press) {
    return !game.paused && !state.won && p.board === state.board && allowed(p.cell);
  }

  function cancel(quiet = true) {
    if (!press) return false;
    if (typeof press.source !== 'string') spent.add(press.source);
    const visible = !!press.preview;
    press = undefined;
    if (visible && !quiet) cue(false);
    return true;
  }

  function finish() {
    const p = press;
    if (!p || !valid(p)) { cancel(); return; }
    press = undefined;
    // A short pointer press still goes through the native (also accessible)
    // tap. Keys have no separate tap event.
    if (p.preview || typeof p.source === 'string') commit(p.cell);
  }

  function bind(node: DisplayObject, cell: () => number, inside: (x:number,y:number) => boolean, portable = false) {
    if (!input) return;
    const {events} = input;
    let x = 0, y = 0;
    node.on(events.begin, ({payload:p}) => {
      if (input.contacts.length > 1 || (p.session.pointerType === 'mouse' && p.buttons && !(p.buttons & 1))) {
        spent.add(p.session);
        return;
      }
      if (begin(p.session,cell())) { x = p.globalX; y = p.globalY; }
    });
    node.on(events.move, event => {
      const p = event.payload;
      if (spent.has(p.session)) event.stopImmediatePropagation();
      if (press?.source !== p.session) return;
      const at = game.fromStage(p.globalX,p.globalY);
      const outside = !inside(at.x,at.y);
      if (portable && !press.preview) {
        // Leave the entire drag to the portable-piece gesture, including a
        // start near the edge. Re-entering the cell must not also turn it.
        if (outside || Math.hypot(p.globalX-x,p.globalY-y) > 12) {
          dragged.add(p.session);
          press = undefined;
        }
        return;
      }
      if (!press.preview) event.stopImmediatePropagation();
      if (outside) cancel(false);
    }, {capture:true});
    node.on(events.end, ({payload:p}) => {
      if (press?.source !== p.session) return;
      const at = game.fromStage(p.globalX,p.globalY);
      if (inside(at.x,at.y)) finish();
      else cancel(false);
    });
    // Even a long press may emit a tap after end if it finishes near its
    // origin. Consume just this session, never the next tap or reader action.
    node.on(events.tap, event => {
      if (spent.has(event.payload.session) || dragged.has(event.payload.session)) event.stopImmediatePropagation();
    }, {capture:true});
  }

  // Also hear cancellation if an overlay has hidden the original hit target.
  const stop = input?.observe(({kind,contact}) => {
    if (kind === 'begin' || ((kind === 'cancel' || kind === 'end') && press?.source === contact.session)) cancel();
  });
  const loseFocus = () => { cancel(); };
  if (typeof window !== 'undefined') window.addEventListener('blur',loseFocus);

  function update(dt:number) {
    const p = press;
    if (!p) return;
    if (!valid(p)) { cancel(); return; }
    const key = typeof p.source === 'string' ? p.source : undefined;
    if (key) {
      const released = game.keys.released(key);
      if (p.pad && sampledPad(!released) !== p.pad) { cancel(); return; }
      if (released) { finish(); return; }
      if (!game.keys.down(key)) { cancel(); return; }
    }
    p.age += dt;
    if (p.preview || p.age < .30) return;
    const board = applyAction(currentLevel(),p.board,{kind:'rotate',piece:p.piece});
    if (!board) { cancel(); return; }
    // One trial can open a new crystal and cut light to a different one.
    // Compare receivers by cell rather than comparing totals.
    const trial = trace(currentLevel(),board);
    const extinguished = state.trace.lit.filter(cell=>!trial.lit.includes(cell));
    p.preview = {piece:p.piece,board,trace:trial,extinguished,key};
    if (typeof p.source !== 'string') spent.add(p.source);
    cue(true);
  }

  return {
    bind, update, cancel,
    preview: () => press?.preview,
    key(key:string, cell:number) {
      if (press || input?.contacts.length) return true;
      const released = game.keys.released(key);
      const pad = key === 'pad:a' ? sampledPad(true) : undefined;
      // A handoff can release the old A and press the new A in one frame.
      // Consume that edge so the desk cannot fall back to a direct tap.
      if (key === 'pad:a' && (released || !pad)) return true;
      if (!begin(key,cell,pad)) return false;
      if (released) finish();
      return true;
    },
    dispose() {
      cancel();
      stop?.();
      if (typeof window !== 'undefined') window.removeEventListener('blur',loseFocus);
    }
  };
}
