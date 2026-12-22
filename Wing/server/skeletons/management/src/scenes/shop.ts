// The shop open: customers come in wanting something; tapping one serves them if it is in stock. The day ends when
// they have all come and gone. Later systems (staff, cooking, queues) plug in here.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { customersToday, endDay, serve } from '../rules.ts';
import { item, state } from '../state.ts';
import { H, W } from '../stage.ts';

interface Customer {
  body: Sprite;
  wants: string;
  bubble: PlayText;
  patience: number;
}

/** The customers in the shop now, the first come first. */
let customers: Customer[] = [];

function leave(game: PlayGame, customer: Customer): void {
  customers = customers.filter(entry => entry !== customer);
  game.remove(customer.body);
  game.remove(customer.bubble);
}

/** Serves the customer who came first, as a tap on them does. */
export function serveNext(game: PlayGame): void {
  const customer = customers[0];
  if (!customer) return;
  const paid = serve(customer.wants);
  game.sfx.play(paid ? 'coin' : 'hurt');
  if (paid) game.burst(customer.body.x, customer.body.y, { color: 0xffd166 });
  leave(game, customer);
}

export function registerShop(wing: WingContext): void {
  let toCome = 0;
  let nextIn = 0;
  let hud: PlayText | null = null;

  wing.scenes.register('shop', {
    label: '营业',
    icon: '🍜',
    setup(game: PlayGame) {
      customers = [];
      toCome = customersToday();
      nextIn = 0.5;
      game.rect(W / 2, H / 2, W, H, 0x3d2c1e);
      game.rect(W / 2, H * 0.75, W * 0.8, 24, 0x8c5a33);
      hud = game.text('', { x: 16, y: 12, size: 20, retainLastText: true });
    },
    update(seconds: number, game: PlayGame, w: WingContext) {
      nextIn -= seconds;
      if (toCome > 0 && nextIn <= 0 && customers.length < 4) {
        toCome -= 1;
        nextIn = w.tune('customerEverySeconds', 2.2);
        const wants = game.random.pick(state.items).id;
        const x = W * (0.2 + 0.2 * customers.length);
        const body = game.circle(x, H * 0.55, 34, 0xd9a066);
        const bubble = game.text(item(wants)?.name || '', { x, y: H * 0.55 - 78, size: 18, align: 'center' });
        const customer: Customer = { body, wants, bubble, patience: w.tune('patienceSeconds', 6) };
        customers.push(customer);
        game.onTap(body, () => {
          // A tap serves this customer, wherever they are in the queue.
          customers = [customer, ...customers.filter(entry => entry !== customer)];
          serveNext(game);
        });
      }
      for (const customer of [...customers]) {
        customer.patience -= seconds;
        if (customer.patience <= 0) {
          state.missed += 1;
          leave(game, customer);
        }
      }
      if (hud) hud.text = `第 ${state.day} 天 · 钱 ${state.money} · 今日 ${state.earnedToday} · 还有 ${toCome + customers.length} 位客人`;
      if (toCome === 0 && customers.length === 0 && w.scenes.current === 'shop') {
        endDay();
        void w.scenes.goto(state.outcome === 'playing' ? 'summary' : 'end');
      }
    }
  });
}
