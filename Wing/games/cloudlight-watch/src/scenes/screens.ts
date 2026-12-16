import { paintHarbour, voyageKey } from '../harbourArt.ts';
import { openWorkshop, registerWorkshop } from './workshop.ts';
import { registerChart } from './chart.ts';
import { registerEnding } from './ending.ts';
import { campaign, islandContent, portIsland, resume, run, type Game, type Wing } from '../data.ts';
import { departures } from '../departure.ts';
import { makeWorld } from '../world.ts';
import { newRun } from '../state.ts';
import { harbourSiteAt, openingPlot, pickPlot, screenPoint } from '../camera.ts';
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
        button.graphics.clear().lineStyle(1,0x86bdbb,.74).moveTo(-54,23).lineTo(54,23);
        button.label.color = 0xcbeae8;
        button.hitArea = {x:-90,y:-34,width:180,height:68};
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
            // Let the player orbit and select a build site on the live island behind the cover.
            const plate = await art(g, w.asset('front-plate') ?? bundled('front-plate'), 216, 138, 480, 312);
            const compass = paintHarbour(g, w);
            if (plate) plate.touchEnabled = false;
            const motes = g.sprite(p=>{
                for (let i=0;i<25;i++) {
                    const x = 15+(i*141)%426, y = 18+(i*63)%150;
                    p.beginFill(0xfff9b1,.92).drawCircle(x,y,i%3===0?2.1:1).endFill();
                    if (i%3===0) p.beginFill(ivory).drawRect(x-.6,y-5,1.2,10).drawRect(x-4,y-.5,8,1).endFill();
                }
            },g.ui);
            motes.touchEnabled=false;
            const english=w.language==='en';
            const progress=checkpoint ? w.text('waveOf',{n:checkpoint.wave+1,max:port.waves.length})
                : w.text('waveTotal',{n:port.waves.length});
            const hero=(words:string,y:number,size:number,color:number,width=365)=>{
                const t=g.text(words,{x:32,y,size,color,layer:g.ui,bold:true,fontFamily: english ? 'Georgia' : 'Microsoft YaHei UI'});
                if(t.width>width)t.scaleX=t.scaleY=width/t.width;
                return t;
            };
            hero(name+'   /   '+progress,174,18,amber,309);
            hero(w.text('title'),215,english?36:55,ivory,352);
            // The English subtitle intentionally spans two lines.
            hero(w.text('subtitle'),english?262:283,english?17:19,0xddf6ff,331);
            hero(w.text('hintPlot'),312,18,0x81f2ef,320);
            voyageKey(action(g,w, checkpoint ? w.text('continueRun') : w.text('defend',{name}), 760, 397, 344, () => embark(), 'primary'), 344);
            voyageKey(action(g,w, w.text('chart'), 114, 397, 172, () => void w.scenes.goto('chart')), 172);
            voyageKey(action(g,w, w.text('workshop'), 302, 397, 184, () => openWorkshop(w,'title')), 184);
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
            g.sprite(p=>p.beginFill(0x092b48,.84).drawRoundRect(683,12,268,42,42).endFill(),g.ui);
            const orbitTip=label(g,w.text('hintOrbit')+' · '+w.text('hintPinch'),816,22,17,ivory,false,'center');
            orbitTip.scaleX=orbitTip.scaleY=Math.min(1,232/Math.max(1,orbitTip.width));
            // The label stays attached to the socket even after a full orbit or pinch.
            const tagWidth = w.language === 'en' ? 160 : 106;
            const tag = g.sprite(p => {
                const x = tagWidth / 2;
                p.beginFill(0x082b46,.97).moveTo(-x,0).lineTo(-x+10,-17)
                    .lineTo(x-10,-17).lineTo(x,0).lineTo(x-10,17).lineTo(5,17)
                    .lineTo(0,22).lineTo(-5,17).lineTo(-x+10,17).endFill();
                p.lineStyle(1,amber,.87).moveTo(-x+10,-17).lineTo(x-10,-17);
            },g.ui);
            const stem = panel(g,0,0,2,17,amber);
            const tower = trial.towers.find(tower => tower.plot === site.id);
            const siteName = port.towers.find(type => type.id === tower?.type)?.[w.language] ?? w.text('emptyPlot');
            const caption = label(g,siteName,0,0,14,ivory,true,'center');
            tag.touchEnabled = stem.touchEnabled = caption.touchEnabled = false;
            const calm = () => g.reducedMotion || w.settings.values.calm;
            const pointAtSite = () => {
                const point = screenPoint(trial.camera,site.x,.34,site.z,true,port.level.lens);
                const show = point.x - tagWidth / 2 > 385 && point.x + tagWidth / 2 < 958 && point.y > 119 && point.y < 296;
                tag.visible = stem.visible = caption.visible = show;
                tag.x = caption.x = stem.x = point.x;
                tag.y = point.y - 41 + (calm() ? 0 : 3*Math.sin(atPort*3));
                caption.y = tag.y - 13;
                stem.y = tag.y + 24;
                return point;
            };
            pointAtSite();
            const pick = (x:number, y:number) => pickPlot(trial.camera, port.plots, x, y, true, port.level.lens);
            const input = controls(g, w, port, trial.camera, true, inHarbour,
                id => { if (id && !confirmingRestart) embark(id); }, undefined,
                () => voyage.busy || confirmingRestart,
                (x,y) => harbourSiteAt(tag, tagWidth, site.id, x, y, pick));
            let toolsReady = false;
            titleStep = dt => {
                if (!toolsReady) toolsReady = fitPortTools(g, !!checkpoint);
                if (!calm()) {
                    if (plate) plate.y=138+3*Math.sin(atPort*1.34);
                    motes.y=-8*Math.sin(atPort*1.1);
                    motes.alpha=.7+.26*Math.sin(atPort*2.2);
                }
                motes.visible = !calm();
                input(dt);
                compass.rotation = -trial.camera.yaw;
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
