// A talk: the person, her lines one by one, the choice of how near to stand, a gift to give, and how she took it.
// Later systems (portraits with expressions, voiced lines with wing.say, branching chapters, the wardrobe) plug in
// here.
import type { PlayButton, PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { choose, endTalk, giveGift, nextLine, talkLines } from '../rules.ts';
import { personOf, state, type Tone } from '../state.ts';
import { H, W } from '../stage.ts';

const BOX_X = W * 0.62;

/** Answers in a tone, as its button does. */
export function answer(game: PlayGame, tone: Tone): void {
  choose(tone);
  game.sfx.play('click');
}

/** Leaves the talk, as the button does: back to the day, or on to the festival after the last day. */
export function leave(w: WingContext): void {
  endTalk();
  void w.scenes.goto(state.outcome === 'playing' ? 'day' : 'end');
}

export function registerTalk(wing: WingContext): void {
  let line: PlayText | null = null;
  let affection: PlayText | null = null;
  let buttons: PlayButton[] = [];
  let shown = '';

  /** Draws the buttons of the talk's step again: go on, the choices with a gift, or leave. */
  function redraw(game: PlayGame, w: WingContext): void {
    for (const button of buttons) game.remove(button);
    buttons = [];
    const talk = state.talk;
    if (!talk) return;
    const at = (index: number) => H * 0.56 + index * 56;
    if (talk.step === 'lines') {
      buttons.push(game.button('继续', { x: BOX_X, y: at(0), width: 200, height: 46, color: 0x5c677d }, () => nextLine()));
    } else if (talk.step === 'choose') {
      const choices = talk.chapter?.choices ?? [
        { text: '聊几句', tone: 'polite' as Tone },
        { text: '靠近一点', tone: 'close' as Tone },
        { text: '只是笑笑', tone: 'quiet' as Tone }
      ];
      choices.forEach((choice, index) => {
        buttons.push(
          game.button(choice.text, { x: BOX_X, y: at(index), width: 420, height: 46, color: 0x4a4e69 }, () =>
            answer(game, choice.tone)
          )
        );
      });
      if (state.bag.length) {
        buttons.push(
          game.button('送礼物', { x: BOX_X, y: at(3), width: 200, height: 42, color: 0xc9184a }, () => giveGift())
        );
      }
    } else {
      buttons.push(game.button('离开', { x: BOX_X, y: at(0), width: 200, height: 46, color: 0x5c677d }, () => leave(w)));
    }
  }

  wing.scenes.register('talk', {
    label: '对话',
    icon: '💬',
    setup(game: PlayGame) {
      buttons = [];
      shown = '';
      const person = personOf(state.talk?.person ?? '');
      game.rect(W / 2, H / 2, W, H, 0x22223b);
      game.circle(W * 0.2, H * 0.4, 100, person?.color ?? 0x9a8c98);
      game.text(person?.name ?? '', { x: W * 0.2, y: H * 0.4 + 116, size: 26, align: 'center', bold: true });
      affection = game.text('', { x: W * 0.2, y: H * 0.4 + 154, size: 16, align: 'center', color: 0xf2e9e4, retainLastText: true });
      game.rect(BOX_X, H * 0.24, 540, 150, 0x4a4e69);
      line = game.text('', { x: BOX_X - 250, y: H * 0.24 - 56, size: 22, color: 0xf2e9e4 });
    },
    update(_seconds: number, game: PlayGame, w: WingContext) {
      const talk = state.talk;
      if (!talk) return;
      // At the choice her last line stays, so that the player sees what they answer, until a gift brings a reaction.
      const lines = talkLines();
      const said = lines[Math.min(talk.line, lines.length - 1)] ?? '';
      if (line) line.text = talk.step === 'lines' ? said : talk.reaction || said;
      if (affection) affection.text = `好感 ${state.affection[talk.person] ?? 0}`;
      const now = `${talk.step}|${state.bag.length}`;
      if (now !== shown) {
        shown = now;
        redraw(game, w);
      }
    }
  });
}
