// The rules, apart from the table that shows them: dealing, what may be played, playing and drawing, how a seat chooses
// by its style, how a hand ends and is scored, and when the game does. The stand-in game is simple: play a piece of the
// colour or the number on the pile, or draw; the first to empty their hand wins the hand and is paid the numbers left
// in the other hands. The game's own rules (melds, a wall, bidding) replace it here. They import nothing of the engine,
// so that a rule test can play whole games: the player's seat by its own style, and again by the lazy one, 'eager',
// which has to do worse. Luck decides most hands: 300 games of the stand-in tell the two apart by their points, but it
// takes a thousand to tell them apart by how often each comes first.
import { note, type Piece, state, top } from './state.ts';

/** Shuffles in place with the game's own random numbers, so that a seed gives the same deal. */
function shuffle(pieces: Piece[], random: () => number): Piece[] {
  for (let i = pieces.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pieces[i], pieces[j]] = [pieces[j], pieces[i]];
  }
  return pieces;
}

/** Deals a hand: two of each piece, shuffled; each seat takes its pieces, and one starts the pile. */
export function startHand(random: () => number): void {
  const deck: Piece[] = [];
  for (const suit of state.suits) {
    for (let rank = 1; rank <= state.ranks; rank++) deck.push({ suit: suit.id, rank }, { suit: suit.id, rank });
  }
  state.deck = shuffle(deck, random);
  state.hands = state.seats.map(() => state.deck.splice(0, state.handSize));
  state.pile = state.deck.splice(0, 1);
  state.turn = state.dealer;
  state.handOver = false;
  state.lastWinner = -1;
}

/** Whether a piece may go on the pile, or on another piece: of its colour or its number. */
export function canPlay(piece: Piece, on = top()): boolean {
  return !on || piece.suit === on.suit || piece.rank === on.rank;
}

/** The places in a seat's hand of the pieces it may play. */
export function playable(seat: number): number[] {
  return (state.hands[seat] || []).flatMap((piece, index) => (canPlay(piece) ? [index] : []));
}

/** Plays the piece at `index` of the seat whose turn it is; the hand ends when that empties its hand. */
export function play(seat: number, index: number): boolean {
  const piece = state.hands[seat]?.[index];
  if (state.handOver || seat !== state.turn || !piece || !canPlay(piece)) return false;
  state.hands[seat].splice(index, 1);
  state.pile.push(piece);
  state.played += 1;
  if (state.hands[seat].length === 0) endHand(seat);
  else nextTurn();
  return true;
}

/** Draws for the seat whose turn it is, and passes the turn; the hand ends when the deck runs out. */
export function draw(seat: number): boolean {
  if (state.handOver || seat !== state.turn) return false;
  const piece = state.deck.pop();
  if (!piece) {
    endHand(-1);
    return false;
  }
  state.hands[seat].push(piece);
  state.drawn += 1;
  nextTurn();
  return true;
}

function nextTurn(): void {
  state.turn = (state.turn + 1) % state.seats.length;
}

/**
 * What a seat plays, by its style, as a place in its hand, or -1 to draw. A careful computer player sheds its highest
 * numbers first, an eager one plays the first it can, and a collector keeps the colour it holds most of. The player's
 * seat, when the game plays it for them, weighs two things, as a fair player does: the numbers left in its hand are
 * paid to whoever wins, so a high one is best gone, and after a piece that others in its hand can follow it is less
 * likely to have to draw.
 */
export function choose(seat: number, style = state.seats[seat]?.style): number {
  const can = playable(seat);
  if (!can.length) return -1;
  const hand = state.hands[seat];
  if (style === 'player') {
    // A piece is worth its own number, and one more for every piece of the hand that can go on it.
    const worth = (index: number) => hand[index].rank + hand.filter(piece => canPlay(piece, hand[index])).length;
    return can.reduce((best, index) => (worth(index) > worth(best) ? index : best));
  }
  if (style === 'careful') return can.reduce((best, index) => (hand[index].rank > hand[best].rank ? index : best));
  if (style === 'collector') {
    const counts = new Map<string, number>();
    for (const piece of hand) counts.set(piece.suit, (counts.get(piece.suit) || 0) + 1);
    const kept = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    return can.find(index => hand[index].suit !== kept) ?? can[0];
  }
  return can[0];
}

/** Ends a hand: its winner is paid the numbers left in the other hands; a dealer who wins, or a drawn hand, deals again. */
function endHand(winner: number): void {
  state.handOver = true;
  state.lastWinner = winner;
  if (winner >= 0) {
    for (let seat = 0; seat < state.seats.length; seat++) {
      if (seat === winner) continue;
      const left = state.hands[seat].reduce((sum, piece) => sum + piece.rank, 0);
      state.scores[seat] -= left;
      state.scores[winner] += left;
    }
    if (winner === 0) state.record.handsWon += 1;
    note(`第 ${state.hand} 局 ${state.seats[winner].name} 先出完`);
  } else note(`第 ${state.hand} 局 流局`);
  if (winner >= 0 && winner !== state.dealer) state.dealer = (state.dealer + 1) % state.seats.length;
}

/** After a hand's result: the next hand, or the end of the game, with the seats ranked and the record kept. */
export function afterHand(random: () => number): void {
  if (state.hand >= state.handsPerGame) {
    const first = state.scores.indexOf(Math.max(...state.scores));
    state.record.games += 1;
    if (first === 0) state.record.firsts += 1;
    state.record.best = Math.max(state.record.best, state.scores[0]);
    state.outcome = first === 0 ? 'won' : 'lost';
    return;
  }
  state.hand += 1;
  startHand(random);
}

/** The seats ranked by score, the highest first. */
export function standings(): { name: string; score: number }[] {
  return state.seats
    .map((seat, index) => ({ name: seat.name, score: state.scores[index] }))
    .sort((a, b) => b.score - a.score);
}
