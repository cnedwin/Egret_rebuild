import { openWorkshop, registerWorkshop } from './workshop.ts';
import { registerChart } from './chart.ts';
import { registerEnding } from './ending.ts';
import { campaign, islandContent, portIsland, resume, run, type Game, type Wing } from '../data.ts';
import { departures } from '../departure.ts';
import { makeWorld } from '../world.ts';
import { newRun } from '../state.ts';
import { openingPlot, pickPlot, screenPoint } from '../camera.ts';
import { fitShellButton, action, bundled, art, panel, label, controls, amber, muted, ivory } from '../interface.ts';
import { music } from '../audio.ts';
import { autoplayTitle } from '../autoplay.ts';

const frontRowY = 493;

// Wing attaches its own front controls after the scene is ready. Keep their callbacks
// and reader nodes while fitting the utility row to the harbour panel.
function fitPortTools(g: Game, sameCheckpoint: boolean) {
    const tools: ReturnType<Game['button']>[] = [];
    for (let i=0; i<g.ui.numChildren; i++) {
        const node = g.ui.getChildAt(i);
        if (node.y === frontRowY && 'label' in node) tools.push(node as ReturnType<Game['button']>);
    }
    if (!tools.length) return false;
    tools.sort((a,b)=>a.x-b.x);
    if (sameCheckpoint && tools.length === 3) tools.shift()!.visible = false;
    tools.forEach((button,i)=>{
        button.x = 480 + (i-(tools.length-1)/2)*194;
        fitShellButton(button,180);
    });
    return true;
}

export function registerScreens(w: Wing) {
    let titleStep: (dt: number) => void = () => { };
    w.scenes.register('title', { pause: false, front: { resume: resume, y: frontRowY }, label: w.text('title'),
        async setup(g: Game) {
            g.timeScale = 1;
            const port = islandContent(portIsland());
            const name = port.level[w.language];
            const checkpoint = campaign.latestRunId > 0 && run.island === port.level.id && run.outcome === 'playing' ? run : null;
            const trial = newRun(port);
            if (checkpoint) {
                trial.towers = checkpoint.towers;
                trial.wave = checkpoint.wave;
            }
            const world = makeWorld(g, w, port, trial, true);
            music(g, 'calm');
            const site = openingPlot(port);
            let confirmingRestart = false, atPort = 0;
            const voyage = departures(g,w);
            const embark = (id: string | null = null) => {
                void voyage.sail(port.level.id, id);
            };
            const inHarbour = (x: number, y: number) => y < 342 && !(x <= 380 && y < 335);
            const input = controls(g, w, port, trial.camera, true, inHarbour, id => { if (id && !confirmingRestart) embark(id); }, undefined, () => voyage.busy);
            panel(g, 24, 38, 356, 287, 0x10232f, .95);
            const plate = await art(g, (w.asset('front-plate') ?? bundled('front-plate')), 202, 77, 354, 76);
            void art(g, w.asset('icon') ?? bundled('icon'), 350, 76, 40);
            if (plate)
                plate.alpha = .6;
            // The plate's line ends before the lantern badge at its right (from x 330): a longer English line is drawn
            // smaller, its size known as it is made.
            const plateLine = label(g, name+' · '+w.text('islandLit'), 54, 76, 15, 0xf6d9a9, true);
            if (plateLine.width > 268) plateLine.scaleX = plateLine.scaleY = 268 / plateLine.width;
            label(g, w.text('title'), 48, 138, w.language==='en'?30:49, ivory, true);
            const subtitle = label(g, w.text('subtitle'), 51, 194, 19, amber);
            // The rule stands under the subtitle, two lines of it in English; the wave count moves down with it, and the
            // hint under the count when it must.
            const below = Math.max(0, Math.ceil(194 + subtitle.height + 2 - 239));
            panel(g, 50, 239 + below, 257, 1, 0x8b7759);
            const progress = checkpoint ? w.text('waveOf', { n: checkpoint.wave + 1, max: port.waves.length })
                : w.text('waveTotal', { n: port.waves.length });
            const wave = label(g, progress, 51, 245 + below, 17, ivory);
            const hintAt = w.language==='en' ? Math.max(269, Math.ceil(245 + below + wave.height + 2)) : 287 + below;
            label(g, w.language==='en'?w.text('hintPlot').replace(' beside','\nbeside'):w.text('hintPlot'), 51, hintAt, w.language==='en'?13:15, muted);
            action(g,w, checkpoint ? w.text('continueRun') : w.text('defend',{name}), 764, 397, 336, () => embark(), 'primary');
            action(g,w, w.text('chart'), 114, 397, 172, () => void w.scenes.goto('chart'));
            action(g,w, w.text('workshop'), 302, 397, 184, () => openWorkshop(w,'title'));
            if (checkpoint) action(g,w, w.text('restartRun'), 493, 397, 170, async () => {
                if (confirmingRestart || voyage.busy) return;
                confirmingRestart = true;
                try {
                    if (await g.confirm(w.text('restartWarning'), {
                        title: w.text('restartRun'), yes: w.text('confirmAction'), no: w.text('cancel'),
                        skin: {panel: w.ui.tokens.palette.surface, button: w.ui.tokens.palette.danger},
                        noColor: w.ui.tokens.palette.secondary
                    })) await voyage.sail(port.level.id, null, true);
                } finally { confirmingRestart = false; }
            }, 'text');
            panel(g, 562, 301, 370, 42);
            label(g,w.text('hintOrbit')+' · '+w.text('hintPinch'),747,308,17,ivory,false,'center');
            // The label stays attached to the socket even after a full orbit or pinch.
            const tagWidth = w.language === 'en' ? 150 : 97;
            const tag = panel(g,0,0,tagWidth,30,0x112936,.94);
            const stem = panel(g,0,0,2,17,amber);
            const tower = trial.towers.find(tower => tower.plot === site.id);
            const siteName = port.towers.find(type => type.id === tower?.type)?.[w.language] ?? w.text('emptyPlot');
            const caption = label(g,siteName,0,0,14,ivory,true,'center');
            tag.touchEnabled = stem.touchEnabled = caption.touchEnabled = false;
            const pointAtSite = () => {
                const point = screenPoint(trial.camera,site.x,.34,site.z,true,port.level.lens);
                const show = point.x - tagWidth / 2 > 385 && point.x + tagWidth / 2 < 958 && point.y > 60 && point.y < 296;
                tag.visible = stem.visible = caption.visible = show;
                tag.x = caption.x = stem.x = point.x;
                tag.y = point.y - 37;
                caption.y = tag.y - 13;
                stem.y = point.y - 18;
                return point;
            };
            pointAtSite();
            let toolsReady = false;
            titleStep = dt => {
                if (!toolsReady) toolsReady = fitPortTools(g, !!checkpoint);
                input(dt);
                world.draw(dt);
                const point = pointAtSite();
                if (voyage.busy || confirmingRestart)
                    return;
                if (g.keys.pressed('enter', 'space', 'pad:a')) embark();
                else if ((atPort += dt) >= .30)
                    autoplayTitle(g, w, () => embark(pickPlot(trial.camera,port.plots,point.x,point.y,true,port.level.lens)));
            };
        }, update(dt) { titleStep(dt); }
    });
    registerChart(w);
    registerWorkshop(w);
    registerEnding(w);
}
