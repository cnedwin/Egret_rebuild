// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { WingContext } from '@egret/wing/runtime';
import { state, type Item, type Upgrade } from './state.ts';

const ITEMS: Item[] = [
  { id: 'tea', name: '清茶', cost: 2, price: 6, color: 0x7fb069 },
  { id: 'bun', name: '包子', cost: 3, price: 9, color: 0xf2e3bc },
  { id: 'fish', name: '烤鱼', cost: 8, price: 22, color: 0xe07a5f }
];

const UPGRADES: Upgrade[] = [
  { id: 'sign', name: '招牌', cost: 60, kind: 'customers', amount: 2 },
  { id: 'shelf', name: '货架', cost: 40, kind: 'storage', amount: 5 },
  { id: 'menu', name: '新菜单', cost: 80, kind: 'price', amount: 2 }
];

/** Fills the state from the tables, as a new game starts. */
export function loadData(wing: WingContext): void {
  state.items = wing.table<Item>('items', ITEMS).map(row => ({ ...row }));
  state.upgrades = wing.table<Upgrade>('upgrades', UPGRADES).map(row => ({ ...row }));
  state.day = 1;
  state.maxDays = wing.tune('maxDays', 10);
  state.money = wing.tune('startMoney', 60);
  state.goal = wing.tune('goalMoney', 600);
  state.stock = Object.fromEntries(state.items.map(entry => [entry.id, 0]));
  state.levels = {};
  state.served = 0;
  state.missed = 0;
  state.earnedToday = 0;
  state.outcome = 'playing';
  state.log = [];
}
