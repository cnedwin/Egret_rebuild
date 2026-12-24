import type { Content } from './content.ts';
import type { Game, Wing } from './data.ts';
import type { Run } from './state.ts';
import { action, amber, ivory, label, panel } from './interface.ts';
import { skipBossArrival } from './boss.ts';
import { corner, type Layer } from './edges.ts';

/** `layer` is the corner the wave forecast hangs on: the whale's bar takes its place. */
export function bossHud(g: Game, w: Wing, c: Content, run: Run, layer: Layer) {
    const boss = Object.values(c.enemies).find(species => species.boss);
    if (!boss) return () => {};
    const name = label(g, boss[w.language], 464, 17, 19, ivory, true, 'left', { layer });
    const subtitle = label(g, '', 850, 36, 14, amber, true, 'right', { layer });
    const value = label(g, '', 850, 12, 15, ivory, true, 'right', { layer });
    const left = 464, width = 386;
    const bar = (x: number, y: number, wide: number, high: number, color: number) => panel(g, x, y, wide, high, color, .95, layer);
    const rail = bar(left, 64, width, 6, 0x304956);
    const armoured = bar(left, 64, width, 6, 0xf2b653);
    const exposed = bar(left, 64, width, 6, 0xf58c6a);
    const threshold = boss.openFraction!;
    const seam = bar(left + width * threshold - 1, 61, 2, 12, ivory);
    const skip = action(g,w, w.text('skipFlyover'), 778, 477, 320, () => skipBossArrival(run), 'primary', corner(g, 'right', 'bottom'));
    function draw() {
        const active = run.bossPhase > 0;
        for (const piece of [name, subtitle, value, rail, seam]) piece.visible = active;
        armoured.visible = active && run.bossPhase <= 2;
        exposed.visible = active && run.bossPhase > 2;
        skip.sprite.visible = run.bossPhase === 1;
        if (!active) return;
        const whale = run.foes.find(foe => c.enemies[foe.type].boss);
        const species = whale ? c.enemies[whale.type] : boss;
        name.text=species[w.language];
        seam.x=left+width*species.openFraction!;
        const max = whale?.maxHp ?? c.level.bossHp;
        const hp = Math.max(0, whale?.hp ?? 0);
        const fill = armoured.visible ? armoured : exposed;
        fill.scaleX = Math.min(1, hp / max);
        fill.x = left + width * fill.scaleX / 2;
        value.text = Math.ceil(hp) + ' / ' + max;
        subtitle.text = run.bossPhase === 2 ? '' : w.text(run.bossPhase === 1 ? 'bossArrives' :
            run.bossPhase === 3 ? 'bossOpens' : run.bossPhase === 4 ? 'bossFalls' : 'coreBreach');
    }
    draw();
    return draw;
}
