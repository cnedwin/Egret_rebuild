import { battleMetrics, campaign, campaignReport, content, nextIsland, run, save, type Game, type Wing } from '../data.ts';
import { departures } from '../departure.ts';
import { action, arenaArt, art, bundled, panel, label, amber, ivory, muted } from '../interface.ts';
import { makeWorld } from '../world.ts';
import { screenPoint } from '../camera.ts';
import { music } from '../audio.ts';
import { openWorkshop } from './workshop.ts';
import { advanceBossCinematic } from '../boss.ts';
import { segment } from './chart.ts';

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
        const receiptPanel=panel(g,24,22,448,383,0x102430);
        const image=playing?'chart-back':won?'result-dawn':'result-dark';
        void arenaArt(g,receiptPanel,w.asset(image)??bundled(image),248,74,408,80);
        const breach=run.outcome==='lost' && run.lastLeak ? content.routes[run.lastLeak] : undefined;
        const caption=breach ? w.text('entryName',{id:breach.id,name:breach[w.language]})
            : w.text(playing?'chart':run.bossPhase===4?'bossFalls':'coreBreach');
        label(g,name+'  ·  '+caption,44,123,15,amber,true);
        label(g,playing?w.text('defend',{name}):won?w.text('won',{name}):w.text('lost'),44,154,w.language==='en'?26:30,ivory,true);
        label(g,w.text('remainingHp',{n:run.hp,max:content.level.hp}),45,226,18);
        label(g,w.text('runTime',{n:Math.round(run.elapsed)}),45,260,16,muted);
        if(!playing && receipt){
            panel(g,44,300,402,1,0x6a7164);
            label(g,w.text('starsAward',{n:receipt.stars}),45,195,18,ivory,true);
            label(g,w.text('bestStars',{n:receipt.best}),45,330,16,muted);
            void arenaArt(g,receiptPanel,w.asset('hud-wick')??bundled('hud-wick'),255,343,25);
            label(g,w.text('wicksAward',{n:receipt.earnedWicks}),277,330,17,amber,true);
            const origin=screenPoint(run.camera,0,2,0,true,content.level.lens);
            for(const i of [0,1,2]){
                const x=278+i*42, y=207;
                void arenaArt(g,receiptPanel,w.asset('hud-star')??bundled('hud-star'),x,y,31).then(star=>{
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
        action(g,w,primaryName,755,476,362,primary,'primary');
        action(g,w,w.text('chart'),108,476,180,()=>void w.scenes.goto('chart'),'text');
        if(won) action(g,w,w.text('retry'),291,476,164,replay);
        action(g,w,w.text('workshop'),won?474:320,476,176,()=>openWorkshop(w,origin));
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
            const sky=await art(g,w.asset('voyage-dawn')??bundled('voyage-dawn'),480,270,960,540);
            if(sky && !g.reducedMotion){sky.alpha=.65;g.tween(sky).to({alpha:1},.32,'quadOut');}
            panel(g,0,0,960,93,0x071928,.72);
            label(g,w.text('ending'),480,8,38,ivory,true,'center');
            label(g,w.text('allIslandsLit'),480,61,19,amber,false,'center');
            lightingCoast=true;
            return;
        }
        const completed=campaignReport().campaignComplete;
        const skyId=completed?'voyage-dawn':'chart-back';
        g.timeScale=1;
        music(g,completed?'triumph':'calm');
        const sky=await art(g,w.asset(skyId)??bundled(skyId),480,270,960,540);
        if(sky) sky.alpha=completed?1:.72;
        panel(g,0,0,960,103,0x071928,completed?.66:.84);
        panel(g,0,376,960,164,0x071928,completed?.72:.80);
        label(g,w.text(completed?'ending':'chart'),480,17,38,ivory,true,'center');
        const target=content.levels.find(l=>!campaign.best[l.id]);
        label(g,completed?w.text('allIslandsLit'):w.text('defend',{name:target?.[w.language]??''}),480,74,21,amber,false,'center');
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
                const star=await art(g,w.asset('hud-star')??bundled('hud-star'),x-30+j*30,351,23);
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
            panel(g,30,389,900,42,0x102430,.9);
            label(g,[w.text('remainingHp',{n:run.hp,max:content.level.hp}),w.text('runTime',{n:Math.round(run.elapsed)}),
                w.text('starsAward',{n:receipt.stars}),w.text('wicksAward',{n:receipt.earnedWicks})].join('    ·    '),
                480,398,17,amber,false,'center');
        }
        action(g,w,w.text('chart'),773,481,328,returnToChart,'primary');
        action(g,w,w.text('workshop'),hasReport?357:513,481,174,()=>openWorkshop(w,'finale'));
        if(hasReport) action(g,w,w.text('voyageLog'),136,481,236,()=>void w.scenes.goto('end'),'text');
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
