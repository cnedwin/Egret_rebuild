import { interfaceTheme } from './uiTheme.ts';
import { beginIsland, departureConflict, islandContent, isIslandOpen, restartIsland, type Game, type Wing } from './data.ts';

export function departures(g: Game, w: Wing) {
    let busy = false;
    return {
        get busy() { return busy; },
        async sail(id: string, plot: string | null = null, restart = false) {
            if (busy || !isIslandOpen(id)) return;
            busy = true;
            let entered = false;
            try {
                const conflict = departureConflict(w, id);
                if (!conflict) {
                    entered = restart ? restartIsland(w, id, plot) : beginIsland(w, id, plot);
                } else {
                    const origin = w.scenes.current;
                    const savedName = islandContent(conflict.island).level[w.language];
                    const destination = islandContent(id).level[w.language];
                    const checkpoint = w.text('abandonCheckpoint', {name: savedName, n: conflict.wave});
                    const warning = w.text('abandonDestination', {name: destination});
                    const accepted = await g.confirm(checkpoint + '\n' + warning, {
                        title: w.text('abandonTitle'), yes: w.text('abandonSail'), no: w.text('cancel'),
                        skin: {panel: interfaceTheme.palette.surface, button: interfaceTheme.palette.danger}, noColor: interfaceTheme.palette.secondary
                    });
                    if (!accepted || w.scenes.current !== origin) return;
                    entered = restartIsland(w, id, plot, conflict);
                }
                if (!entered) g.sfx.play('deny');
            } finally {
                busy = entered;
            }
        }
    };
}
