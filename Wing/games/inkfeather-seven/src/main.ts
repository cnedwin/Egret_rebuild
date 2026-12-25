import { wingPlay3d } from '@egret/wing/runtime';
import { W, H } from './stage.ts';
import { awaitingSettlement, initialize, session } from './session.ts';
import { report } from './state.ts';
import { shouldShowFinale } from './finaleRules.ts';
import { theme } from './interface.ts';
import { fitShell } from './shellLayout.ts';
import { voices } from './sound.ts';
import { registerScreens, reportVisible } from './scenes/screens.ts';
import { arenaQualitySnapshot } from './arenaQuality.ts';
import { arenaRenderSnapshot, registerArena } from './scenes/arena.ts';

let shownLanguage = '';
await wingPlay3d({
  width: W, height: H, fit: 'expand', background: 0xf2f7f7, pauseButton: true, uiScale: { min: .86 },
  async setup(g, w) {
    await initialize(w);
    voices(g);
    w.ui.theme(theme);
    fitShell(g,w);
    shownLanguage = w.language;
    registerScreens(w);
    registerArena(w);
    await w.scenes.start('title', g);
  },
  update(dt, g, w) {
    if (w.scenes.current && !w.pause.paused && shownLanguage !== w.language && !awaitingSettlement()) {
      shownLanguage = w.language;
      const finishing = w.scenes.current === 'arena' && session.run?.outcome !== 'playing';
      void w.scenes.goto(finishing ? 'end' : w.scenes.current);
      return;
    }
    w.scenes.step(dt, g);
    const scene = w.scenes.current;
    const finishing = scene === 'arena' && !!session.run && session.run.outcome !== 'playing';
    const finale = finishing && !awaitingSettlement() && shouldShowFinale(session.run!, session.content.boss.id);
    const preparing = (scene==='end'||scene==='scroll') && !reportVisible();
    const inResults = (!preparing && (scene==='end'||scene==='scroll')) || (scene === 'case' && session.run && session.run.outcome !== 'playing');
    const choosing = scene === 'arena' && !!session.run?.offers.length && !finishing;
    const voyage = scene === 'scroll' ? session.profile.lastPainting :
      scene === 'arena' || inResults ? session.run : null;
    w.state({
      ...arenaRenderSnapshot(), ...arenaQualitySnapshot(), ...report(session.run, session.profile),
      scene, phase: finale ? 'finale' : finishing ? 'settling' : preparing ? 'mounting' : inResults ? 'results' : choosing ? 'choice' : scene,
      ...(awaitingSettlement() ? {outcome:'playing'} : {}),
      map: voyage?.mapId ?? session.profile.selectedMapId,
      character: voyage?.characterId ?? session.profile.selectedCharacter,
      difficulty: voyage?.difficultyId ?? session.profile.selectedDifficultyId
    });
  }
});
