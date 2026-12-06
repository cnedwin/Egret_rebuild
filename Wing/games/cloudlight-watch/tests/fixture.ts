import { compile, tables } from './project.ts';
import { newRun, type Run } from '../src/state.ts';
import { step, build } from '../src/rules.ts';
import { chooseBuild } from '../src/autoplay.ts';
export const completeCape = compile(tables);
export const campaignCape = {...completeCape,waves:completeCape.waves.slice(0,14)};
export const fullCape = {...campaignCape,waves:campaignCape.waves.slice(0,7)};
// Milestones 1 and 2 retain their original three-wave balance and outcome checks.
export const c = {...fullCape,waves:fullCape.waves.slice(0,3)};
export const fresh = (seed = 1) => newRun(c, seed);

export function play(r: Run, bot = true, observe?: (run: Run) => void) {
    for (let frame = 0; frame < 9000 && r.outcome === 'playing'; frame++) {
        const site = bot && chooseBuild(r, c);
        if (site)
            build(r, c, site);
        step(r, c, c.rules.step);
        observe?.(r);
    }
    return r;
}
