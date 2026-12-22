// The scene of a case: the people and things to examine, each giving its word to the pouch and saying what is to be
// read on it, and the way to the dossier. A stand-in for the game's own drawn scene, which may be larger than the stage
// and moved and zoomed with a camera (createCamera2D from '@egret/2d').
import type { PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { examine } from '../rules.ts';
import { category, current, state } from '../state.ts';
import { H, W } from '../stage.ts';

/** Examines a clue of the open case, as a tap on it does, and says the word it gave and what is to be read on it. */
export function examineClue(game: PlayGame, id: string, said?: PlayText | null): void {
  const clue = examine(id);
  if (!clue) return;
  game.sfx.play('pickup');
  if (said) said.text = [`收进词囊：${clue.word}`, clue.says].filter(Boolean).join(' · ');
}

export function registerScene(wing: WingContext): void {
  let hud: PlayText | null = null;
  let said: PlayText | null = null;

  wing.scenes.register('scene', {
    label: '现场',
    icon: '🔍',
    setup(game: PlayGame, w: WingContext) {
      const open = current();
      game.rect(W / 2, H / 2, W, H, 0x3b3125);
      game.text(open?.title ?? '', { x: W / 2, y: 20, size: 28, align: 'center', bold: true });
      game.text(open?.story ?? '', { x: W / 2, y: 60, size: 18, align: 'center', color: 0xe8d8c3 });
      for (const clue of open?.clues ?? []) {
        const spot = game.circle(clue.x * W, clue.y * H, 30, category(clue.category)?.color ?? 0x888888);
        game.text(clue.label, { x: clue.x * W, y: clue.y * H + 34, size: 16, align: 'center' });
        game.onTap(spot, () => examineClue(game, clue.id, said));
      }
      hud = game.text('', { x: 16, y: H - 36, size: 18, retainLastText: true });
      said = game.text('', { x: W / 2, y: H - 92, size: 20, align: 'center', color: 0xffe08a });
      game.button('翻开卷宗', { x: W - 120, y: H - 40, width: 200, height: 48, color: 0x8c2f39 }, () => {
        void w.scenes.goto('dossier');
      });
    },
    update() {
      const open = current();
      if (hud) hud.text = `已勘 ${state.examined.length}/${open?.clues.length ?? 0} · 词囊 ${state.pouch.length} 个词`;
    }
  });
}
