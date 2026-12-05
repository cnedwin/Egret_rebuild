// The rules: travelling, fighting in turns, growing, finishing quests, and how the game ends.
import type { PlayGame } from '@egret/2d';
import { foe, note, place, state } from './state.ts';

/** Goes to a linked place; a place with a foe starts a fight. */
export function travel(to: string): 'moved' | 'fight' | 'refused' {
  const here = place(state.place);
  const there = place(to);
  if (!here || !there || !here.links.includes(to)) return 'refused';
  state.place = to;
  const met = foe(there.foe);
  if (met && !state.done.some(id => state.quests.find(quest => quest.id === id)?.foe === met.id)) {
    state.fight = { foe: met.id, hp: met.hp };
    return 'fight';
  }
  return 'moved';
}

/** One round of a fight: the hero strikes (or rests), then the foe strikes back. */
export function round(game: PlayGame, rest = false): 'won' | 'lost' | 'going' {
  const fight = state.fight;
  const met = fight ? foe(fight.foe) : undefined;
  if (!fight || !met) return 'going';
  if (rest) state.hero.hp = Math.min(state.hero.maxHp, state.hero.hp + 8);
  else fight.hp -= state.hero.attack + game.random.int(0, 3);
  if (fight.hp <= 0) {
    win(met.id);
    return 'won';
  }
  state.hero.hp -= Math.max(1, met.attack - game.random.int(0, 2));
  if (state.hero.hp <= 0) {
    state.hero.hp = 0;
    state.fight = null;
    state.outcome = 'lost';
    return 'lost';
  }
  return 'going';
}

function win(id: string): void {
  const met = foe(id);
  state.fight = null;
  if (!met) return;
  state.hero.xp += met.xp;
  state.hero.gold += met.gold;
  note(`打败了${met.name}`);
  // Growth: every 20 experience is a level.
  while (state.hero.xp >= state.hero.level * 20) {
    state.hero.level += 1;
    state.hero.maxHp += 8;
    state.hero.attack += 2;
    state.hero.hp = state.hero.maxHp;
    note(`升到了 ${state.hero.level} 级`);
  }
  for (const quest of state.quests) {
    if (quest.foe === id && !state.done.includes(quest.id)) {
      state.done.push(quest.id);
      note(`完成任务：${quest.name}`);
    }
  }
  if (state.quests.length && state.done.length === state.quests.length) state.outcome = 'won';
}

/** Rest at the first place: back to full health. */
export function rest(): void {
  state.hero.hp = state.hero.maxHp;
}
