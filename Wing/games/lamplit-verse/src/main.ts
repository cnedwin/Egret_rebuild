import { wingPlay } from '@egret/wing/runtime';
import { autoplay } from './autoplay.ts';
import { data } from './data.ts';
import { prepareCatalog } from './catalog-setup.ts';
import { registerScreens } from './scenes/screens.ts';
import { registerTable } from './scenes/table.ts';
import { checkpoint, isChangingScene, navigate, prepare } from './session.ts';
import { report, state } from './state.ts';
import { fitPauseCorner, fitShellSheets, pauseAt } from './scenes/shell-layout.ts';
import { H, W } from './stage.ts';
import { prepareSceneMusic } from './scene-music.ts';
import { routeButtonKeys } from './button-keys.ts';
import { setLetteringLanguage, setPlainFace } from './scenes/desk-art.ts';

let loaded = false;

await wingPlay({
  width: W, height: H, background: 0x152123, pauseButton: pauseAt,
  async setup(game, wing) {
    if (!loaded) {
      await prepareCatalog(wing);
      prepare(game, wing);
      fitShellSheets(game,wing);
      // The calligraphy face of a text set later (a live score or form name) follows the language.
      wing.settings.onChange(() => setLetteringLanguage(wing.language));
      loaded = true;
    }
    setLetteringLanguage(wing.language);
    setPlainFace(game.fontFamily);
    wing.ui.theme({
      palette: {
        primary: 0xd04c2e, onPrimary: 0xfff7d7, secondary: 0x16464a, onSecondary: 0xf4eee0,
        danger: 0x913b32, onDanger: 0xfff5e7, surface: 0x172b2b, onSurface: 0xf5ebd7, muted: 0xbfcac0
      },
      font: { display: 46, title: 30, body: 22, caption: 16 }, radius: 8,
      height: { primary: 68, secondary: 56, text: 56 }
    });
    prepareSceneMusic(game,wing);
    game.scope.use(routeButtonKeys());
    registerScreens(wing);
    registerTable(wing);
    wing.pause.items([{ text: wing.text('saveExit'), leave: true, tap: () => {
      checkpoint(wing);
      wing.pause.close();
      navigate(wing, 'title');
    } }]);
    await wing.scenes.start('title', game);
    fitPauseCorner(game);
    // Warm the opening shelf while the player writes the teaching verse.
    const opening = data.openingStalls.find(row=>row.encounterId===data.encounters[0].id);
    const art = [data.edits.find(row=>row.id===opening?.editId)?.slot,
      data.books.find(row=>row.id===opening?.bookId)?.slot, 'shop-stall'];
    void Promise.allSettled(art.filter(Boolean).map(id=>game.browser.loadTexture(wing.asset(id))));
  },
  update(seconds, game, wing) {
    if (!isChangingScene()) {
      if (wing.scenes.current === 'table' && state.phase === 'table' && !game.paused && !wing.pause.paused && game.timeScale > 0)
        state.seatSeconds += seconds / game.timeScale;
      wing.scenes.step(seconds, game);
      if (!isChangingScene()) autoplay(seconds, game, wing);
    }
    // The seat is decided at submission. The run ends after the ink, receipt and shop.
    const scene = wing.scenes.current;
    const viewingEnd = scene === 'end' || (scene === 'journal' && state.phase === 'end');
    wing.state({ ...report(), scene, seatOutcome: state.seatOutcome, outcome: viewingEnd ? state.outcome : 'playing' });
  }
});
