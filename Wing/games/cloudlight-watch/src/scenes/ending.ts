import { battleMetrics, campaign, campaignReport, content, nextIsland, run, save, type Game, type Wing } from '../data.ts';
import { departures } from '../departure.ts';
import { action, arenaArt, art, backdrop, bar, bundled, panel, quiet, label, amber, ivory, muted } from '../interface.ts';
import { corner, onWindow, spare } from '../edges.ts';
import { makeWorld } from '../world.ts';
import { screenPoint } from '../camera.ts';
import { music } from '../audio.ts';
import { openWorkshop } from './workshop.ts';
import { advanceBossCinematic } from '../boss.ts';
import { segment } from './chart.ts';

const paper=0x102430;

/** The name of the last page over the painted sky: outlined words on a shade that runs out below them. */
function title(g:Game,w:Wing,completed:boolean,under:string){
    const shade=g.sprite(undefined,g.ui);
    shade.touchEnabled=false;
    onWindow(()=>{
        const {screen}=g, foot=128+spare(g).top;
        shade.graphics.clear().beginLinearGradientFill(0,screen.y,0,foot,[
            {offset:0,color:0x071928,alpha:.9},{offset:.62,color:0x071928,alpha:.62},{offset:1,color:0x071928,alpha:0}
        ]).drawRect(screen.x,screen.y,screen.width,foot-screen.y).endFill();
    });
    const layer=corner(g,'middle','top');
    label(g,w.text(completed?'ending':'chart'),480,14,44,ivory,true,'center',{layer,stroke:7});
    label(g,under,480,72,21,amber,true,'center',{layer,stroke:4});
}

export function registerEnding(w: Wing) {
    let step = (_dt: number, _g: Game) => {};
    const setupReceipt = (g: Game) => {
        step = () => {};
        const origin = w.scenes.current === 'landfall' ? 'landfall' : 'end';
        const won=run.outcome==='won', playing=run.outcome==='playing';
        const name=content.level[w.language], next=nextIsland(), receipt=campaign.receipt;
        const last=won && !next && campaignReport().campaignComplete;
        const voyage=departures(g,w);
        const replay=()=>void voyage.sail(content.level.id,null,true);
        const primary=()=>{
            if(playing) void voyage.sail(content.level.id);
            else if(last) void w.scenes.goto('finale');
            else if(won && next) void voyage.sail(next);
            else replay();
        };
        g.timeScale=1;
        music(g,playing?'calm':won?'triumph':'mystery');
        makeWorld(g,w,content,run);
        if(!playing){if(!won && !g.reducedMotion)g.flash(0x653e51,.08);g.sfx.play(won?'win':'fail');}
        const log=corner(g,'left','top'), back=corner(g,'left','bottom'), ahead=corner(g,'right','bottom');
        // The painting keeps its shape across the head of the log and sinks into the plate under the words.
        const receiptPanel=panel(g,24,22,448,383,paper,1,log);
        const image=playing?'chart-back':won?'result-dawn':'result-dark';
        const veil=g.sprite(p=>p.beginLinearGradientFill(0,40,0,250,[
            {offset:0,color:paper,alpha:0},{offset:.42,color:paper,alpha:.5},{offset:.8,color:paper,alpha:.93},{offset:1,color:paper,alpha:1}
        ]).drawRect(24,40,448,235).endFill(),log);
        veil.touchEnabled=false;
        void arenaArt(g,receiptPanel,w.asset(image)??bundled(image),248,148,448,252).then(picture=>{
            if(picture && picture.parent===log)log.setChildIndex(picture,log.getChildIndex(receiptPanel)+1);
        });
        const breach=run.outcome==='lost' && run.lastLeak ? content.routes[run.lastLeak] : undefined;
        const caption=breach ? w.text('entryName',{id:breach.id,name:breach[w.language]})
            : w.text(playing?'chart':run.bossPhase===4?'bossFalls':'coreBreach');
        const line=(words:string,x:number,y:number,size:number,color=ivory,bold=false,stroke=0)=>label(g,words,x,y,size,color,bold,'left',{layer:log,stroke});
        line(name+'  ·  '+caption,44,112,21,amber,true,4);
        const verdict=line(playing?w.text('defend',{name}):won?w.text('won',{name}):w.text('lost'),44,147,44,ivory,true,7);
        verdict.scaleX=verdict.scaleY=Math.min(1,408/Math.max(1,verdict.width));
        line(w.text('remainingHp',{n:run.hp,max:content.level.hp}),45,280,18);
        line(w.text('runTime',{n:Math.round(run.elapsed)}),254,280,16,muted);
        if(!playing && receipt){
            panel(g,44,324,402,1,0x6a7164,.95,log);
            line(w.text('starsAward',{n:receipt.stars}),236,228,18,ivory,true);
            line(w.text('bestStars',{n:receipt.best}),45,346,16,muted);
            void arenaArt(g,receiptPanel,w.asset('hud-wick')??bundled('hud-wick'),268,358,34);
            line(w.text('wicksAward',{n:receipt.earnedWicks}),292,346,17,amber,true);
            // The stars fly out of the crystal, which the camera shows at the middle of the window.
            const seen=screenPoint(run.camera,0,2,0,true,content.level.lens), origin={x:seen.x-log.x,y:seen.y-log.y};
            for(const i of [0,1,2]){
                const x=68+i*58, y=241;
                void arenaArt(g,receiptPanel,w.asset('hud-star')??bundled('hud-star'),x,y,60).then(star=>{
                    if(!star)return;
                    if(i>=receipt.stars){star.alpha=.22;return;}
                    if(!g.reducedMotion){
                        star.x=origin.x;star.y=origin.y;star.alpha=0;
                        g.tween(star).to({alpha:0},.10+i*.15).to({x,y,alpha:1},.36,'quadOut')
                            .call(()=>g.sfx.play('gain',{pitch:.94+i*.18,volume:.30}));
                    }
                });
            }
        }
        const primaryName=last?w.text('ending'):won&&next?w.text('nextIsland')+' · '+content.levels.find(l=>l.id===next)![w.language]:
            playing?w.text('continueRun'):w.text('retry');
        action(g,w,primaryName,755,476,362,primary,'primary',ahead);
        quiet(g,w,w.text('chart'),114,476,180,()=>void w.scenes.goto('chart'),back);
        if(won) action(g,w,w.text('retry'),295,476,164,replay,'secondary',back);
        action(g,w,w.text('workshop'),won?474:306,476,176,()=>openWorkshop(w,origin),'secondary',back);
        let elapsed=0,leaving=false;
        step=(dt,game)=>{
            if(leaving||voyage.busy)return;
            if(game.keys.pressed('enter','pad:a')){primary();return;}
            elapsed+=dt;
            if(w.autoplay && !playing && elapsed>.16){
                leaving=true;
                if(!won)replay();
                else if(!last && next && run.island!==content.levels[0].id) void voyage.sail(next);
                else if(!last) void w.scenes.goto('chart');
            }
        };
    };
    for (const scene of ['landfall','end']) {
        w.scenes.register(scene, {pause:false,label:w.text('voyageLog'),
            setup:setupReceipt, update(dt,g){step(dt,g);}});
    }

    let returnToChart=()=>{};
    let finaleClock = 0;
    let lightingCoast=false;
    w.scenes.register('finale',{pause:false,label:w.text('ending'),async setup(g: Game) {
        returnToChart=()=>void w.scenes.goto('chart');
        finaleClock = 0;
        lightingCoast=false;
        if(run.island===content.levels.at(-1)?.id && run.outcome==='playing' && run.bossPhase===4 && run.bossClock>=content.rules.fallSeconds-1e-9){
            g.timeScale=1;
            music(g,'triumph');
            const sky=await backdrop(g,w.asset('voyage-dawn')??bundled('voyage-dawn'));
            if(sky && !g.reducedMotion){sky.alpha=.65;g.tween(sky).to({alpha:1},.32,'quadOut');}
            title(g,w,true,w.text('allIslandsLit'));
            lightingCoast=true;
            return;
        }
        const completed=campaignReport().campaignComplete;
        const skyId=completed?'voyage-dawn':'chart-back';
        g.timeScale=1;
        music(g,completed?'triumph':'calm');
        await backdrop(g,w.asset(skyId)??bundled(skyId),completed?1:.72);
        bar(g,376,164,0x071928,completed?.72:.80,'bottom');
        const foot=corner(g,'middle','bottom'), back=corner(g,'left','bottom'), ahead=corner(g,'right','bottom');
        const target=content.levels.find(l=>!campaign.best[l.id]);
        title(g,w,completed,completed?w.text('allIslandsLit'):w.text('defend',{name:target?.[w.language]??''}));
        const xs=content.levels.map((_,i)=>content.levels.length===1?480:177+i*606/(content.levels.length-1));
        const heights=content.levels.map((_,i)=>i%2?198:219);
        content.levels.forEach((l,i)=>{
            if(i && !completed)segment(g,xs[i-1]+95,heights[i-1],xs[i]-95,heights[i],4,campaign.best[l.id]?amber:muted);
        });
        await Promise.all(content.levels.map(async(l,i)=>{
            const x=xs[i],y=heights[i],best=campaign.best[l.id]??0;
            if(completed) {
                panel(g,x-102,302,204,65,0x0b202e,.84);
                panel(g,x-102,302,204,2,amber,.88);
            } else {
                panel(g,x-109,y-81,218,162,best?0xd0aa65:0x546876);
                const map=await art(g,w.asset('map-'+l.landscape)??bundled('map-'+l.landscape),x,y,212,156);
                if(map&&!best)map.alpha=.68;
            }
            label(g,l[w.language],x,307,23,ivory,true,'center');
            await Promise.all([0,1,2].map(async j=>{
                const star=await art(g,w.asset('hud-star')??bundled('hud-star'),x-34+j*34,351,36);
                if(star){
                    star.alpha=j<best?1:.22;
                    if(completed && j<best && !g.reducedMotion){
                        star.alpha=0;
                        g.tween(star).to({alpha:0},.08*(i*3+j+1)).to({alpha:1},.23,'quadOut');
                    }
                }
            }));
        }));
        const receipt=campaign.receipt;
        const hasReport=completed && receipt && receipt.runId===run.runId && run.outcome!=='playing';
        if(hasReport){
            panel(g,30,389,900,42,0x102430,.9,foot);
            label(g,[w.text('remainingHp',{n:run.hp,max:content.level.hp}),w.text('runTime',{n:Math.round(run.elapsed)}),
                w.text('starsAward',{n:receipt.stars}),w.text('wicksAward',{n:receipt.earnedWicks})].join('    ·    '),
                480,398,17,amber,false,'center',{layer:foot});
        }
        action(g,w,w.text('chart'),773,481,328,returnToChart,'primary',ahead);
        action(g,w,w.text('workshop'),hasReport?357:119,481,174,()=>openWorkshop(w,'finale'),'secondary',back);
        if(hasReport) quiet(g,w,w.text('voyageLog'),142,481,236,()=>void w.scenes.goto('end'),back);
    },update(dt,g){
        if(lightingCoast){
            if(g.paused || w.pause.paused) return;
            advanceBossCinematic(run,content,dt);
            if(run.outcome==='won'){
                lightingCoast=false;
                if (!save(w)) {
                    g.sfx.play('deny');
                    w.ui.toast(w.text('saveFailed'));
                }
                const stars=campaign.receipt?.stars??0;
                w.commercial.track('level_win',{...battleMetrics(),score:stars});
                w.emitEvent('win',w.text('won',{name:content.level[w.language]}),{island:run.island,stars});
                void w.scenes.goto(w.autoplay?'end':'finale');
            }
        }else if(g.keys.pressed('enter','pad:a','pad:b'))returnToChart();
        else if(w.autoplay && campaignReport().campaignComplete && campaign.receipt && run.outcome!=='playing' && (finaleClock+=dt)>=.52){
            finaleClock=-Infinity;
            void w.scenes.goto('end');
        }
    }});
}
