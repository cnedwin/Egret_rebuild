// The rules: buying stock, serving customers, upgrading, how a day ends and when the game does.
import { bonus, item, note, state } from './state.ts';

/** How much of everything the shop can hold. */
export function capacity(): number {
  return 10 + bonus('storage');
}

/** How many customers come in a day. */
export function customersToday(): number {
  return 6 + state.day + bonus('customers');
}

export function buy(id: string): boolean {
  const entry = item(id);
  if (!entry || state.money < entry.cost || (state.stock[id] || 0) >= capacity()) return false;
  state.money -= entry.cost;
  state.stock[id] = (state.stock[id] || 0) + 1;
  return true;
}

export function upgrade(id: string): boolean {
  const entry = state.upgrades.find(item => item.id === id);
  if (!entry) return false;
  const cost = entry.cost * (1 + (state.levels[id] || 0));
  if (state.money < cost) return false;
  state.money -= cost;
  state.levels[id] = (state.levels[id] || 0) + 1;
  note(`升级了${entry.name}`);
  return true;
}

/** Serves a customer who wants `id`: paid when it is in stock, missed when it is not. */
export function serve(id: string): boolean {
  const entry = item(id);
  if (!entry || (state.stock[id] || 0) <= 0) {
    state.missed += 1;
    return false;
  }
  state.stock[id] -= 1;
  const paid = entry.price + bonus('price');
  state.money += paid;
  state.earnedToday += paid;
  state.served += 1;
  return true;
}

export function startDay(): void {
  state.earnedToday = 0;
}

/** Ends the day: the next one begins, or the game ends when the goal is met or the days run out. */
export function endDay(): void {
  note(`第 ${state.day} 天收入 ${state.earnedToday}`);
  if (state.money >= state.goal) state.outcome = 'won';
  else if (state.day >= state.maxDays) state.outcome = 'lost';
  else state.day += 1;
}
