import { wingPlay3d } from '@egret/wing/runtime';
import { projectDefaults } from './settings.ts';
import { loadData, run, campaignReport } from './data.ts';
import { registerScreens } from './scenes/screens.ts';
import { registerArena } from './scenes/arena.ts';
import { fitShellButton, interfaceTheme } from './interface.ts';
import { sounds } from './audio.ts';
import { report } from './state.ts';
import { W, H } from './stage.ts';
import { loadCloud } from './sky.ts';
let loaded = false;
let shownLanguage = '';
let shellScene = '';
await wingPlay3d({ width: W, height: H, background: 0x192b43, pauseButton: true,
    async setup(game, wing) {
        if (!loaded) {
            const defaults = await projectDefaults().catch(() => undefined);
            loadData(wing, defaults?.tables, defaults?.tuning);
            loadCloud(wing);
            loaded = true;
        }
        shownLanguage = wing.language;
        shellScene = '';
        sounds(game,wing);
        wing.ui.theme(interfaceTheme);
        registerScreens(wing);
        registerArena(wing);
        await wing.scenes.start('title', game);
    },
    update(seconds, game, wing) {
        if (shownLanguage !== wing.language && !wing.pause.paused && wing.scenes.current) {
            shownLanguage = wing.language;
            void wing.scenes.goto(wing.scenes.current);
            return;
        }
        if (shellScene !== wing.scenes.current) {
            shellScene = wing.scenes.current;
            for (let i=0; i<game.ui.numChildren; i++) {
                const node = game.ui.getChildAt(i);
                if (!('label' in node)) continue;
                const button = node as ReturnType<typeof game.button>;
                if (button.label.text === 'II' && button.x > W-80 && button.y < 72) {
                    button.x = W-50;
                    button.y = 48;
                    fitShellButton(button,76);
                    break;
                }
            }
        }
        wing.scenes.step(seconds, game);
        const voyage=campaignReport();
        const island=report(run);
        // A won sortie can still have unopened sea lanes. Report both goals independently.
        const awaitingReport = wing.autoplay && wing.scenes.current === 'finale';
        const outcome = island.outcome === 'won' && (!voyage.campaignComplete || awaitingReport) ? 'playing' : island.outcome;
        wing.state({ scene:wing.scenes.current,island:run.island,...island,...voyage,islandOutcome:island.outcome,outcome });
    }
});
