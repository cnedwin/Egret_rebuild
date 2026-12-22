// The battle: the foe at the top with its health and what it means to do next, the player's health, block and energy,
// the hand at the bottom to tap, and the end of the turn. Later systems (statuses, relics, a board to clear for
// energy, portraits that move) plug in here.
import type { PlayButton, PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { canPlay, endTurn, playCard } from '../rules.ts';
import { cardOf, intent, state } from '../state.ts';
import { H, W } from '../stage.ts';

const WHAT = { attack: '伤害', block: '格挡', draw: '摸牌' };

/** Plays the card at `index` of the hand, as a tap on it does. */
export function playFromHand(game: PlayGame, index: number): void {
  game.sfx.play(playCard(index, () => game.random.next()) ? 'hit' : 'hurt');
}

/** Ends the turn, as the button does. */
export function endPlayerTurn(game: PlayGame): void {
  endTurn(() => game.random.next());
  game.sfx.play('click');
}

export function registerBattle(wing: WingContext): void {
  let hand: (PlayButton | PlayText)[] = [];
  let foeLine: PlayText | null = null;
  let intentLine: PlayText | null = null;
  let playerLine: PlayText | null = null;
  let logLine: PlayText | null = null;
  let shown = '';

  /** Draws the hand again: a button for each card, and what it does under it. */
  function redraw(game: PlayGame): void {
    for (const node of hand) game.remove(node);
    hand = [];
    const gap = Math.min(170, (W - 80) / Math.max(1, state.hand.length));
    state.hand.forEach((id, index) => {
      const card = cardOf(id);
      if (!card) return;
      const x = W / 2 + (index - (state.hand.length - 1) / 2) * gap;
      const color = canPlay(index) ? card.color : 0x5d6d7e;
      hand.push(
        game.button(`${card.name} · ${card.cost}`, { x, y: H - 96, width: gap - 16, height: 64, color }, () =>
          playFromHand(game, index)
        ),
        game.text(`${WHAT[card.kind]} ${card.value}`, { x, y: H - 54, size: 16, align: 'center', color: 0xd5dbdb })
      );
    });
  }

  wing.scenes.register('battle', {
    label: '战斗',
    icon: '🃏',
    setup(game: PlayGame) {
      hand = [];
      shown = '';
      game.rect(W / 2, H / 2, W, H, 0x1c2833);
      const foe: Sprite = game.circle(W / 2, 168, 54, state.foe?.color ?? 0x7f8c8d);
      foe.alpha = 0.9;
      foeLine = game.text('', { x: W / 2, y: 24, size: 26, align: 'center', bold: true, retainLastText: true });
      intentLine = game.text('', { x: W / 2, y: 62, size: 18, align: 'center', color: 0xf5b041 });
      playerLine = game.text('', { x: 24, y: H - 190, size: 20, color: 0xd6eaf8, retainLastText: true });
      logLine = game.text('', { x: W / 2, y: 238, size: 16, align: 'center', color: 0xaab7b8, retainLastText: true });
      game.button('结束回合', { x: W - 110, y: H - 178, width: 180, height: 48, color: 0x7d3c98 }, () =>
        endPlayerTurn(game)
      );
    },
    update(_seconds: number, game: PlayGame, w: WingContext) {
      if (state.battleOver) {
        if (w.scenes.current === 'battle') void w.scenes.goto(state.outcome === 'playing' ? 'reward' : 'end');
        return;
      }
      // The hand is drawn again when it, or the energy that lets its cards be played, changes.
      const now = `${state.hand.join(',')}|${state.energy}|${state.turn}`;
      if (now !== shown) {
        shown = now;
        redraw(game);
      }
      const move = intent();
      if (foeLine) foeLine.text = `${state.foe?.name ?? ''}  生命 ${state.foeHp}/${state.foe?.hp ?? 0}  格挡 ${state.foeBlock}`;
      if (intentLine) intentLine.text = move ? `下回合：${move.kind === 'attack' ? '攻击' : '防御'} ${move.value}` : '';
      if (playerLine) {
        playerLine.text = `第 ${state.battle}/${state.battles} 战 · 第 ${state.turn} 回合\n生命 ${state.hp}/${state.maxHp} · 格挡 ${state.block} · 能量 ${state.energy}/${state.maxEnergy}`;
      }
      if (logLine) logLine.text = state.log[0] ?? '';
    }
  });
}
