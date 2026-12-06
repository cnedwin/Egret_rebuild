// The rules, apart from the battle that shows them: the deck, drawing a hand each turn, the energy cards cost, what a
// card does, the foe's moves in turn, winning a battle and the card it rewards, and the end of a run. A later system
// (statuses, relics, elements that power the cards, a board to clear) changes these rules here.
import { cardOf, intent, note, state } from './state.ts';

/** Shuffles in place with the game's own random numbers, so that a seed gives the same run. */
function shuffle(ids: string[], random: () => number): string[] {
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

/** Starts a run: the starting deck, full health, the first battle. */
export function startRun(random: () => number): void {
  state.deck = [...state.starter];
  state.hp = state.maxHp;
  state.battle = 1;
  state.played = 0;
  state.dealt = 0;
  state.taken = 0;
  state.outcome = 'playing';
  state.record.runs += 1;
  startBattle(random);
}

/** Starts the battle of `state.battle`: its foe, the deck shuffled into the draw pile, and the first turn. */
export function startBattle(random: () => number): void {
  const foe = state.foes[(state.battle - 1) % Math.max(1, state.foes.length)];
  state.foe = foe ? { ...foe, moves: foe.moves.map(move => ({ ...move })) } : null;
  state.foeHp = foe?.hp ?? 0;
  state.foeBlock = 0;
  state.move = 0;
  state.drawPile = shuffle([...state.deck], random);
  state.hand = [];
  state.discard = [];
  state.rewards = [];
  state.turn = 0;
  state.battleOver = false;
  note(`第 ${state.battle} 战：${state.foe?.name ?? ''}`);
  startTurn(random);
}

/** Draws `count` cards, shuffling the discard back into the draw pile when it runs out. */
export function draw(count: number, random: () => number): void {
  for (let i = 0; i < count; i++) {
    if (!state.drawPile.length) {
      state.drawPile = shuffle(state.discard, random);
      state.discard = [];
    }
    const id = state.drawPile.pop();
    if (id === undefined) return;
    state.hand.push(id);
  }
}

/** The player's turn begins: full energy, last turn's block gone, a new hand. */
export function startTurn(random: () => number): void {
  state.turn += 1;
  state.energy = state.maxEnergy;
  state.block = 0;
  draw(state.handSize, random);
}

/** Whether the card at `index` of the hand may be played now: the battle goes on and its cost is met. */
export function canPlay(index: number): boolean {
  const card = cardOf(state.hand[index] ?? '');
  return Boolean(card) && !state.battleOver && (card?.cost ?? 0) <= state.energy;
}

/** Plays the card at `index` of the hand: pays its cost and does what it does. */
export function playCard(index: number, random: () => number): boolean {
  if (!canPlay(index)) return false;
  const [id] = state.hand.splice(index, 1);
  const card = cardOf(id);
  if (!card) return false;
  state.energy -= card.cost;
  state.discard.push(id);
  state.played += 1;
  if (card.kind === 'attack') {
    const through = Math.max(0, card.value - state.foeBlock);
    state.foeBlock = Math.max(0, state.foeBlock - card.value);
    state.foeHp = Math.max(0, state.foeHp - through);
    state.dealt += through;
    note(`${card.name}：${through} 点伤害`);
  } else if (card.kind === 'block') {
    state.block += card.value;
    note(`${card.name}：格挡 ${card.value}`);
  } else {
    draw(card.value, random);
    note(`${card.name}：摸 ${card.value} 张`);
  }
  if (state.foeHp <= 0) winBattle(random);
  return true;
}

/** Ends the player's turn: the hand is discarded, the foe makes its move, and the next turn begins. */
export function endTurn(random: () => number): void {
  if (state.battleOver) return;
  state.discard.push(...state.hand);
  state.hand = [];
  const move = intent();
  state.foeBlock = 0;
  if (move?.kind === 'attack') {
    const through = Math.max(0, move.value - state.block);
    state.block = Math.max(0, state.block - move.value);
    state.hp = Math.max(0, state.hp - through);
    state.taken += through;
    note(`${state.foe?.name ?? ''}攻击：受到 ${through} 点伤害`);
  } else if (move?.kind === 'block') {
    state.foeBlock = move.value;
    note(`${state.foe?.name ?? ''}防御 ${move.value}`);
  }
  state.move += 1;
  if (state.hp <= 0) {
    state.battleOver = true;
    state.outcome = 'lost';
    state.record.furthest = Math.max(state.record.furthest, state.battle);
    return;
  }
  startTurn(random);
}

/** Three different cards to choose from after a battle. */
function offer(random: () => number): string[] {
  return shuffle(
    state.cards.map(card => card.id),
    random
  ).slice(0, 3);
}

function winBattle(random: () => number): void {
  state.battleOver = true;
  state.record.furthest = Math.max(state.record.furthest, state.battle);
  if (state.battle >= state.battles) {
    state.outcome = 'won';
    state.record.wins += 1;
  } else {
    state.rewards = offer(random);
  }
}

/** Takes the reward at `index` into the deck, or none for -1, and goes on to the next battle. */
export function takeReward(index: number, random: () => number): void {
  const id = state.rewards[index];
  if (id) state.deck.push(id);
  state.battle += 1;
  startBattle(random);
}

/**
 * The card a fair player plays now, by the foe's intent, which a player sees: a block when a blow is coming that the
 * block does not stop yet, else an attack, else a draw; -1 to end the turn.
 */
export function choosePlay(): number {
  const playable = state.hand.map((id, index) => ({ card: cardOf(id), index })).filter(({ index }) => canPlay(index));
  const coming = intent();
  const threatened = coming?.kind === 'attack' && coming.value > state.block;
  const first = (kind: string) => playable.find(entry => entry.card?.kind === kind)?.index ?? -1;
  if (threatened && first('block') >= 0) return first('block');
  if (first('attack') >= 0) return first('attack');
  if (first('draw') >= 0) return first('draw');
  return first('block');
}
