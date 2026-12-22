// A part of the day: the date and the player's stats, the activities to spend it on, and the people to be found now,
// each where she is, with her affection. Later systems (a map of the campus, a wardrobe, a phone) plug in here.
import type { PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { doActivity, startTalk } from '../rules.ts';
import { PARTS, placeOf, state } from '../state.ts';
import { H, W } from '../stage.ts';

/** Spends the part of the day on an activity, as its button does, and goes on to the festival after the last day. */
export function act(game: PlayGame, w: WingContext, id: string): void {
  doActivity(id, () => game.random.next());
  game.sfx.play('click');
  void w.scenes.goto(state.outcome === 'playing' ? 'day' : 'end');
}

/** Goes to talk with a person, as her button does. */
export function visit(w: WingContext, id: string): void {
  startTalk(id);
  void w.scenes.goto('talk');
}

export function registerDay(wing: WingContext): void {
  let statsLine: PlayText | null = null;

  wing.scenes.register('day', {
    label: '日程',
    icon: '📅',
    setup(game: PlayGame, w: WingContext) {
      game.rect(W / 2, H / 2, W, H, 0x2b2d42);
      game.text(`第 ${state.day}/${state.days} 天 · ${PARTS[state.part]}`, {
        x: W / 2,
        y: 18,
        size: 28,
        align: 'center',
        bold: true
      });
      statsLine = game.text('', { x: W / 2, y: 62, size: 18, align: 'center', color: 0xedf2f4, retainLastText: true });
      game.text('做点什么', { x: W * 0.25, y: 104, size: 20, align: 'center', color: 0x8d99ae });
      state.activities.forEach((activity, index) => {
        game.button(activity.name, { x: W * 0.25, y: 156 + index * 64, width: 220, height: 48, color: 0x5c677d }, () =>
          act(game, w, activity.id)
        );
      });
      game.text('去见谁', { x: W * 0.7, y: 104, size: 20, align: 'center', color: 0x8d99ae });
      state.people.forEach((person, index) => {
        const y = 160 + index * 96;
        const place = placeOf(person);
        if (place) {
          game.button(`去${place}找${person.name}`, { x: W * 0.7, y, width: 300, height: 48, color: person.color }, () =>
            visit(w, person.id)
          );
        } else {
          game.text(`${person.name} · 这会儿找不到她`, { x: W * 0.7, y: y - 12, size: 20, align: 'center', color: 0x8d99ae });
        }
        game.text(`好感 ${state.affection[person.id] ?? 0}`, {
          x: W * 0.7,
          y: y + 30,
          size: 15,
          align: 'center',
          color: 0xedf2f4
        });
      });
      game.text(state.log[0] ?? '', { x: W / 2, y: H - 36, size: 16, align: 'center', color: 0x8d99ae });
    },
    update() {
      const { study, fitness, charm } = state.stats;
      if (statsLine) {
        statsLine.text = `学识 ${study} · 体能 ${fitness} · 魅力 ${charm} · 金钱 ${state.money} · 礼物 ${state.bag.length}`;
      }
    }
  });
}
