// The game playing itself, when Wing checks it (`wing.autoplay`): it stocks what sells, upgrades when it can afford
// to, opens every day and serves each customer, until the goal is met or the days run out. A new system keeps it
// playing: its choices are made here too.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { buy, capacity, startDay, upgrade } from './rules.ts';
import { serveNext } from './scenes/shop.ts';
import { level, state } from './state.ts';

let wait = 0;

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.4;
  const scene = wing.scenes.current;
  if (scene === 'title' || scene === 'summary') void wing.scenes.goto('prepare');
  else if (scene === 'prepare') {
    // Keep a reserve, upgrade what pays, then fill the shelves from the best margin down.
    for (const entry of state.upgrades) {
      if (state.money > entry.cost * (1 + level(entry.id)) * 2) upgrade(entry.id);
    }
    const byMargin = [...state.items].sort((a, b) => b.price - b.cost - (a.price - a.cost));
    for (let pass = 0; pass < capacity(); pass++) {
      for (const entry of byMargin) {
        if ((state.stock[entry.id] || 0) < Math.ceil(capacity() / 2)) buy(entry.id);
      }
    }
    startDay();
    void wing.scenes.goto('shop');
  } else if (scene === 'shop') serveNext(game);
}
