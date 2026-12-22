// The table: the four seats around it, the player's hand at the bottom to tap, the pile in the middle and the deck to
// draw from. The computer players take their turns in time, each by its style. Later systems (melds, calls such as a
// pong, a wall, hints) plug in here.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { canPlay, choose, draw, play } from '../rules.ts';
import { type Piece, state, suitOf, top } from '../state.ts';
import { H, W } from '../stage.ts';

/** What is drawn of the hand and the pile, drawn again when they change. */
let drawn: (Sprite | PlayText)[] = [];
let shownPlays = -1;
let shownDraws = -1;

/** Draws a piece: its colour, and its number on it. */
function piece(game: PlayGame, at: { x: number; y: number }, of: Piece, dim = false): Sprite {
  const face = game.rect(at.x, at.y, 52, 72, dim ? 0x6b6b6b : 0xf4ecd8);
  drawn.push(face, game.rect(at.x, at.y - 22, 44, 10, suitOf(of)?.color ?? 0x888888));
  const label = game.text(String(of.rank), { x: at.x, y: at.y - 6, size: 28, align: 'center', bold: true, color: 0x222222 });
  drawn.push(label);
  return face;
}

/** Plays the piece at `index` of the player's hand, as a tap on it does. */
export function playMine(game: PlayGame, index: number): boolean {
  const played = play(0, index);
  game.sfx.play(played ? 'click' : 'hurt');
  return played;
}

/** Draws for the player, as a tap on the deck does. */
export function drawMine(game: PlayGame): void {
  if (draw(0)) game.sfx.play('pickup');
}

function redraw(game: PlayGame): void {
  for (const sprite of drawn) game.remove(sprite);
  drawn = [];
  const on = top();
  if (on) piece(game, { x: W / 2, y: H * 0.42 }, on);
  const deck = game.rect(W / 2 + 110, H * 0.42, 52, 72, 0x1f4e5f);
  drawn.push(deck);
  game.onTap(deck, () => {
    if (state.turn === 0) drawMine(game);
  });
  const hand = state.hands[0] || [];
  const gap = Math.min(62, (W - 120) / Math.max(1, hand.length));
  hand.forEach((of, index) => {
    const x = W / 2 + (index - (hand.length - 1) / 2) * gap;
    const face = piece(game, { x, y: H - 70 }, of, !canPlay(of));
    game.onTap(face, () => {
      if (state.turn === 0) playMine(game, index);
    });
  });
}

export function registerTable(wing: WingContext): void {
  let hud: PlayText | null = null;
  let seatsText: PlayText[] = [];
  let thinking = 0;

  wing.scenes.register('table', {
    label: '牌桌',
    icon: '🀫',
    setup(game: PlayGame) {
      drawn = [];
      shownPlays = shownDraws = -1;
      game.rect(W / 2, H / 2, W, H, 0x0f3b2e);
      hud = game.text('', { x: 16, y: 12, size: 20, retainLastText: true });
      // The three computer players sit left, across and right of the player.
      const places = [
        { x: W / 2, y: H - 150 },
        { x: 110, y: H * 0.4 },
        { x: W / 2, y: 80 },
        { x: W - 110, y: H * 0.4 }
      ];
      seatsText = state.seats.map((seat, index) =>
        game.text('', { x: places[index].x, y: places[index].y, size: 18, align: 'center', color: seat.color, retainLastText: true })
      );
      thinking = 0.8;
    },
    update(seconds: number, game: PlayGame, w: WingContext) {
      if (state.played !== shownPlays || state.drawn !== shownDraws) {
        shownPlays = state.played;
        shownDraws = state.drawn;
        redraw(game);
      }
      state.seats.forEach((seat, index) => {
        const mark = index === state.turn ? '▶ ' : '';
        seatsText[index].text = `${mark}${seat.name} · ${state.hands[index]?.length ?? 0} 张 · ${state.scores[index]} 分`;
      });
      if (hud) hud.text = `第 ${state.hand}/${state.handsPerGame} 局 · 牌堆 ${state.deck.length} · ${state.log[0] || ''}`;
      if (state.handOver) {
        if (w.scenes.current === 'table') void w.scenes.goto('result');
        return;
      }
      // A computer player thinks a moment, then plays by its style or draws.
      if (state.turn !== 0) {
        thinking -= seconds;
        if (thinking > 0) return;
        thinking = w.tune('thinkSeconds', 0.8);
        const seat = state.turn;
        const index = choose(seat);
        if (index >= 0) play(seat, index);
        else draw(seat);
        game.sfx.play('click');
      }
    }
  });
}
