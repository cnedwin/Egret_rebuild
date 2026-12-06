// The dossier of the open case: each blank, coloured as the words it takes, shows the word in it; a tap puts the next
// word of its colour from the pouch. A full page can be checked. Later systems (pages, portraits, a written verdict,
// notes) plug in here.
import type { PlayButton, PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { check, full, hint, nextWord } from '../rules.ts';
import { category, current, state } from '../state.ts';
import { H, W } from '../stage.ts';

const VERDICT = {
  sealed: '全对，盖印结案',
  near: '尚有两处以内不实',
  wrong: '不实',
  '': ''
};

/** Checks the page, as the button does, and goes on to the case closed when it is sealed. */
export function checkPage(game: PlayGame, wing: WingContext): void {
  const result = check();
  game.sfx.play(result === 'sealed' ? 'powerup' : 'hurt');
  if (result === 'sealed') void wing.scenes.goto('closed');
}

export function registerDossier(wing: WingContext): void {
  let blanks: { id: string; button: PlayButton }[] = [];
  let verdict: PlayText | null = null;
  let hinted: PlayText | null = null;

  wing.scenes.register('dossier', {
    label: '卷宗',
    icon: '📖',
    setup(game: PlayGame, w: WingContext) {
      const open = current();
      blanks = [];
      game.rect(W / 2, H / 2, W, H, 0xefe4c8);
      game.text(`卷宗 · ${open?.title ?? ''}`, { x: W / 2, y: 24, size: 28, align: 'center', bold: true, color: 0x3b3125 });
      (open?.blanks ?? []).forEach((blank, index) => {
        const y = 110 + index * 76;
        game.text(blank.prompt, { x: W * 0.32, y: y - 12, size: 22, align: 'right', color: 0x3b3125 });
        // A blank tapped with no word of its colour in the pouch says so, rather than doing nothing.
        const button = game.button('＿＿＿', { x: W * 0.5, y, width: 180, height: 48, color: category(blank.category)?.color ?? 0x888888 }, () => {
          if (!nextWord(blank.id) && hinted) hinted.text = `词囊里还没有「${category(blank.category)?.name ?? ''}」类的词：回现场勘查`;
        });
        blanks.push({ id: blank.id, button });
        game.button('提示', { x: W * 0.72, y, width: 80, height: 40, color: 0x7f8c8d }, () => {
          if (hinted) hinted.text = hint(blank.id) ?? '';
        });
      });
      verdict = game.text('', { x: W / 2, y: H - 130, size: 24, align: 'center', bold: true, color: 0x8c2f39 });
      hinted = game.text('', { x: W / 2, y: H - 96, size: 18, align: 'center', color: 0x555555 });
      game.button('核验', { x: W / 2 + 120, y: H - 40, width: 160, height: 48, color: 0x8c2f39 }, () => checkPage(game, w));
      game.button('回现场', { x: W / 2 - 120, y: H - 40, width: 160, height: 48, color: 0x3a6ea5 }, () => {
        void w.scenes.goto('scene');
      });
    },
    update() {
      for (const blank of blanks) blank.button.label.text = state.filled[blank.id] || '＿＿＿';
      if (verdict) verdict.text = full() ? VERDICT[state.lastCheck] || '页已填满，可以核验' : '每个空都填上词，才能核验';
    }
  });
}
