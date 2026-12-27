import { topRank } from '../content.ts';
import { battleMotion } from '../motion.ts';
import { battleMetrics, completeBuildTutorial, campaign, content as c, run as r, save, type Game, type Wing } from '../data.ts';
import { resultScene } from '../campaign.ts';
import { chooseOrder, demoCamera, tourCutRate, voyageRate, advanceFleet, firstVolleys } from '../autoplay.ts';
import { makeWorld } from '../world.ts';
import { initialCamera } from '../state.ts';
import { advance, build, upgrade, selectCrown, callWave, type Fact } from '../rules.ts';
import { arenaArt, bundled, figures, fit, panel, label, action, controls, amber, ivory, muted, outline } from '../interface.ts';
import { buildPalette, paletteTop } from '../buildPalette.ts';
import { advanceBossCinematic, bossCinematicActive, cinematicClock, skipBossArrival, whalefallStep } from '../boss.ts';
import { bossHud } from '../bossHud.ts';
import { battleBanner, battleFigures } from '../battleWords.ts';
import { corner, spare } from '../edges.ts';
import { gateLabels } from '../gateLabels.ts';
import { combatFrames } from '../combatFrames.ts';
import { combatMix, music, stopMusic } from '../audio.ts';
import { crownPrice, rankPrice } from '../research.ts';

export function registerArena(w: Wing) {
    let tick: (dt: number) => void = () => { };
    let closeCutClock = () => {};
    w.scenes.register('arena', { label: w.text('defend',{name:c.level[w.language]}), setup(g: Game) {
            closeCutClock();
            const islandNumber = c.levels.findIndex(l=>l.id===r.island)+1;
            const world = makeWorld(g, w, c, r);
            const motion = () => battleMotion(w.settings.values.calm, g.reducedMotion);
            const fallRate = () => motion().fallRate(w.tune('bossSlow', c.tuning.bossSlow));
            g.timeScale = r.bossPhase === 4 && r.bossClock < c.rules.fallSeconds ? fallRate() : 1;
            if (r.bossPhase === 4) stopMusic(g,0); else music(g, r.bossPhase ? 'tense' : 'battle');
            let finished = false, shownSand = r.sand, shownLife = r.hp, statusUntil = 0, dirty = true, lifeHurt = 0;
            const events: Fact[] = [];
            const renderFrame = combatFrames();
            const mix = combatMix(g);
            const cutClock = cinematicClock();
            const wallClock = typeof document!=='undefined' && typeof requestAnimationFrame==='function';
            function startCutClock() {
                closeCutClock();
                if(!wallClock)return;
                let frame = 0;
                const signal = w.scenes.scope.signal;
                const sample = () => cutClock.sample(performance.now(), !document.hidden && !w.pause.paused && !g.paused);
                const stop = () => {
                    cancelAnimationFrame(frame);
                    document.removeEventListener('visibilitychange',sample);
                    signal.removeEventListener('abort',stop);
                    if(closeCutClock===stop)closeCutClock=()=>{};
                };
                const watch = () => {
                    if (w.scenes.current !== 'arena' || !bossCinematicActive(r)) { stop(); return; }
                    sample();
                    frame = requestAnimationFrame(watch);
                };
                // Wing holds scene updates while paused. RAF still observes pause;
                // visibilitychange covers mobile suspension when RAF itself stops.
                document.addEventListener('visibilitychange',sample);
                signal.addEventListener('abort',stop);
                cutClock.consume();
                cutClock.sample(performance.now(),false);
                sample();
                frame = requestAnimationFrame(watch);
                closeCutClock = stop;
            }
            let tutorial: ReturnType<Game['hints']> | undefined;
            const select = (id: string | null) => {
                r.selected = id;
                dirty = true;
                if (id) {
                    tutorial?.dispose();
                    tutorial=undefined;
                    g.sfx.play('focus');
                }
            };
            const cinematic = () => bossCinematicActive(r);
            const input = controls(g, w, c, r.camera, false, (_x, y) => {
                const edge = spare(g);
                return y > (c.waves[r.wave].groups.length>2?110:75)+edge.top && y < 415+edge.bottom && !(r.selected && y >= paletteTop+edge.bottom);
            }, select, () => {
                if (r.bossPhase !== 1) return false;
                skipBossArrival(r);
                return true;
            }, cinematic,world.pick);
            const message = (key: string) => {
                hint.text = w.text(key);
                statusUntil = r.elapsed + 2;
            };
            const saveGame = () => {
                const success = save(w);
                if (!success) {
                    g.sfx.play('deny');
                    message('saveFailed');
                }
                return success;
            };
            // A finger releasing Build must not immediately cycle to a different socket.
            let builtAt = -Infinity;
            const purchase = (type:string) => {
                if (!r.selected)
                    return;
                const rank=c.ranks.find(row=>row.tower===type && row.level===1);
                if (!rank) return;
                if (!build(r, c, r.selected, type, events)) {
                    g.sfx.play('deny');
                    const missing=rank.price-r.sand;
                    if(missing>0){hint.text=w.text('missingSand',{n:missing});statusUntil=r.elapsed+2;}
                    return;
                }
                if (!r.tutorialBuilt) {
                    r.tutorialBuilt = true;
                    tutorial?.dispose();
                    w.commercial.track('tutorial_step', { ...battleMetrics(), step: 'build' });
                    completeBuildTutorial(w);
                }
                w.commercial.track('upgrade', { ...battleMetrics(), type: 'build', tower: type, rank: rank.level, rankId: rank.id, cost: rank.price });
                builtAt=performance.now();
                g.sfx.play('build');
                select(null);
                saveGame();
            };
            const refit = (expectedLevel:number) => {
                const tower=r.towers.find(t=>t.plot===r.selected);
                if(!tower || tower.level!==expectedLevel)return;
                const rank=c.ranks.find(row=>row.tower===tower.type && row.level===expectedLevel+1);
                if(!rank)return;
                if(!upgrade(r,c,tower.plot,events,expectedLevel)){
                    const missing=rankPrice(rank,r.research)-r.sand;
                    if(missing>0){hint.text=w.text('missingSand',{n:missing});statusUntil=r.elapsed+2;}
                    g.sfx.play('deny');
                    return;
                }
                w.commercial.track('upgrade',{...battleMetrics(),type:'rank',tower:tower.type,rank:tower.level,rankId:rank.id,cost:rankPrice(rank,r.research)});
                select(null);
                saveGame();
            };
            const crown=(branchId:string)=>{
                const plot=r.selected,tower=r.towers.find(t=>t.plot===plot);
                const branch=c.branches.find(b=>b.id===branchId && b.tower===tower?.type);
                if(!plot||!branch)return;
                if(!selectCrown(r,c,plot,branchId,events)){
                    g.sfx.play('deny');
                    const missing=crownPrice(branch,r.research)-r.sand;
                    if(missing>0){hint.text=w.text('missingSand',{n:missing});statusUntil=r.elapsed+2;}
                    return;
                }
                w.commercial.track('upgrade',{...battleMetrics(),type:'crown',tower:branch.tower,rank:tower!.level,branch:branch.id,cost:crownPrice(branch,r.research)});
                w.emitEvent('milestone',branch[w.language],{tower:branch.tower,branch:branch.id});
                select(null);
                saveGame();
            };
            const cycle = (direction: number) => {
                const i = c.plots.findIndex(p => p.id === r.selected);
                select(c.plots[(i + direction + c.plots.length) % c.plots.length].id);
            };
            const drawGates=gateLabels(g,c,r);
            const struck=battleFigures(g,c,r);
            // Each group of controls hangs on its corner, so a wider screen shows more of the island between them.
            const status=corner(g,'left','top'), sighting=corner(g,'right','top');
            const advice=corner(g,'left','bottom'), orders=corner(g,'right','bottom');
            const hudPanel=panel(g, 12, 11, 386, 63, undefined, .95, status);
            panel(g, 12, 11, 4, 63, amber, .95, status);
            void arenaArt(g,hudPanel,w.asset('hud-life') ?? bundled('hud-life'),40,42,48);
            void arenaArt(g,hudPanel,w.asset('hud-sand') ?? bundled('hud-sand'),179,43,46);
            label(g, w.text('coreHp'), 66, 13, 17, muted, false, 'left', {layer:status});
            const life = figures(g, 66, 54, {layer:status,size:21});
            label(g, w.text('sand'), 205, 13, 17, muted, false, 'left', {layer:status});
            const sand = figures(g, 205, 54, {layer:status,size:21});
            const waveText = label(g, '', 388, 30, 17, ivory, true, 'right', {layer:status});
            const forecastPanel=panel(g, 407, 11, 452, 63, undefined, .95, sighting);
            const extraRow=panel(g,407,74,452,33,undefined,.95,sighting);
            const slots=Object.values(c.enemies).flatMap(species=>{
                const repeats=Math.max(...c.waves.map(wave=>wave.groups.filter(group=>group.enemy===species.id).length));
                return Array.from({length:repeats},(_,copy)=>({id:species.id,copy}));
            });
            const portraits=slots.map(slot=>({...slot,image:null as Awaited<ReturnType<typeof arenaArt>>}));
            const incoming=label(g,w.text('incoming'),419,13,12,amber,true,'left',{layer:sighting});
            const previews=Array.from({length:Math.max(...c.waves.map(wave=>wave.groups.length))},()=>({
                route:label(g,'',0,0,13,amber,true,'left',{layer:sighting}), name:label(g,'',0,0,15,ivory,false,'left',{layer:sighting})
            }));
            const palette=buildPalette(g,w,c,r,purchase,refit,crown,()=>select(null),()=>cycle(1));
            const forecastLetters=previews.map(view=>view.route);
            const toolbar = panel(g, 12, 425, 324, 72, undefined, .84, advice);
            const resetPlate = panel(g, 484, 418, 128, 76, undefined, .84, orders);
            const hint = label(g, '', 25, 435, 15, muted, false, 'left', {layer:advice});
            const focusButton = action(g,w, w.text('focusPlot'), 411, 456, 122, () => cycle(1), 'secondary', orders);
            const resetButton = action(g,w, w.text('resetView'), 548, 456, 128, () => Object.assign(r.camera, initialCamera(c)), 'text', orders);
            const speed = action(g,w, w.text('speedRate', { n: r.speed }), 680, 456, 116, () => {
                r.speed = r.speed % 3 + 1;
                dirty = true;
            }, 'secondary', orders);
            const sendWave = () => {
                const firstOrder = r.wait === null;
                callWave(r);
                if (firstOrder) saveGame();
            };
            const call = action(g,w, w.text('startWave'), 845, 466, 186, sendWave, 'primary', orders);
            const defend = action(g,w, w.text('focusPlot'), 845, 466, 186, () => { if (performance.now()-builtAt>350) cycle(1); }, 'secondary', orders);
            const drawBoss = bossHud(g,w,c,r,sighting);
            const banner = battleBanner(g);
            // The wave opens on its number and what it brings, in words large enough to read at a glance.
            const announce = () => banner.tell(w.text('waveOf',{n:r.wave+1,max:c.waves.length}),
                c.waves[r.wave].groups.map(group=>w.text('groupCount',{name:c.enemies[group.enemy][w.language],n:group.count})).join('  ·  '));
            w.pause.items([{ text: w.text('saveRun'), leave: true, tap: () => { if (saveGame()) {
                        g.sfx.play('save');
                        w.pause.close();
                        void w.scenes.goto('title');
                    } } }]);
            // The key hint is drawn along the foot in bare white words: it gets a dark band, gone before its ends.
            const hintBand = g.sprite(p => p.beginLinearGradientFill(-170, 0, 170, 0, [
                { offset: 0, color: outline, alpha: 0 }, { offset: .24, color: outline, alpha: .78 },
                { offset: .76, color: outline, alpha: .78 }, { offset: 1, color: outline, alpha: 0 }
            ]).drawRect(-170, -18, 340, 36).endFill(), corner(g, 'middle', 'bottom'));
            hintBand.x = 480;
            hintBand.y = 514;
            if (!r.tutorialBuilt && !r.selected && !cinematic())
                tutorial = g.hints([{ action: w.text('focusPlot'), key: 'right', pad: 'r1', touch: w.text('hintPlot') }]);
            function hud() {
                palette.show();
                speed.text = w.text('speedRate', { n: r.speed });
                dirty = false;
            }
            let previewWave = -1, previewBoss = false;
            function drawForecast(bossVisible: boolean) {
                if (previewWave===r.wave && previewBoss===bossVisible) return;
                previewWave=r.wave;
                previewBoss=bossVisible;
                waveText.text = w.text('waveOf', { n: r.wave + 1, max: c.waves.length });
                const wave=c.waves[r.wave];
                const wide=wave.groups.length>2;
                const column=(i:number)=>419+((i%2)*220);
                const baseline=(i:number)=>wide&&i>1?89:53;
                extraRow.visible=wide&&!bossVisible;
                for(const portrait of portraits){
                    const matches=wave.groups.flatMap((group,i)=>group.enemy===portrait.id?[i]:[]);
                    const index=matches[portrait.copy];
                    const img=portrait.image;
                    if(!img)continue;
                    img.visible=bossVisible?!!c.enemies[portrait.id].boss:index!==undefined;
                    if(!img.visible)continue;
                    img.x=bossVisible?435:column(index)+12;
                    img.y=bossVisible?39:baseline(index);
                    img.scaleX=img.scaleY=bossVisible?1.45:1.05;
                }
                incoming.visible=!bossVisible;
                previews.forEach((view,i)=>{
                    const group=wave.groups[i];
                    view.route.visible=view.name.visible=!!group && !bossVisible;
                    if(!group)return;
                    view.route.x=column(i)+32;
                    view.name.x=column(i)+54;
                    view.route.y=view.name.y=baseline(i)-10;
                    view.route.text=group.route;
                    view.name.text=w.text('groupCount',{name:c.enemies[group.enemy][w.language],n:group.count});
                    // A long name keeps clear of the next column.
                    fit(view.name,150,true);
                });
            }
            function drawHUD(dt: number) {
                if (dirty)
                    hud();
                drawBoss();
                const bossVisible = r.bossPhase > 0;
                const commands = !cinematic() && !r.selected;
                for (const piece of [toolbar,resetPlate,hint,resetButton.sprite,speed.sprite]) piece.visible = commands;
                hintBand.visible = tutorial?.visible === true;
                focusButton.sprite.visible = commands && r.phase === 'prepare';
                defend.sprite.visible = commands && r.phase !== 'prepare';
                shownLife += (r.hp - shownLife) * Math.min(1, dt * 12);
                shownSand += (r.sand - shownSand) * Math.min(1, dt * 12);
                lifeHurt = Math.max(0, lifeHurt - dt);
                life.set([{text:String(Math.round(shownLife)),color:lifeHurt>0?banner.hurt:ivory,size:30},{text:' / '+c.level.hp,color:muted}]);
                sand.set([{text:String(Math.round(shownSand)),color:amber,size:30}]);
                drawForecast(bossVisible);
                drawGates(dt,forecastLetters,!bossVisible && !volleys.shot && r.outcome==='playing',world.frame());
                incoming.text=r.wait===null?w.text('firstDeployment').split(' · ')[0]:r.phase==='prepare'?w.text('incoming')+'   '+Math.ceil(r.wait)+' s':w.text('incoming');
                call.sprite.visible = commands && r.phase === 'prepare';
                if(statusUntil<=r.elapsed){
                    const tower=r.towers.find(t=>t.plot===r.selected);
                    const key=tower && tower.level===topRank(c,tower.type)?(tower.branch?'lockedCrown':'chooseCrown'):tower?'hintUpgrade':r.selected?'hintTower':r.towers.length?'hintSelectTower':'hintPlot';
                    hint.text=w.text(key).replace(/^(.{1,26})\s(?=.{4})/,'$1\n');
                }
            }
            const volleys=firstVolleys(w.tune('shellArc', c.tuning.shellArc));
            let showcase=0, showcaseSpeed=.70, shownCross=false, shownFrost=false, shownSplit=false;
            let pendingCrown='',readingTime=0;
            const buffed=new Set<string>();
            let showedHeal=false,showedShield=false,showedReveal=false,showedCrown=false;
            tick = dt => {
                if (finished || w.pause.paused)
                    return;
                // The engine scales particle and animation clocks. The cinematic deadline uses display seconds.
                const presentationDt = dt / g.timeScale;
                const inCut = cinematic();
                let visualDt = presentationDt;
                if (inCut) {
                    if(wallClock)cutClock.sample(performance.now(),!document.hidden);
                    const cutSeconds = (wallClock ? cutClock.consume() : presentationDt) * tourCutRate(w.autoplay,islandNumber);
                    visualDt = cutSeconds;
                    if (r.bossPhase === 4) {
                        visualDt = whalefallStep(r.bossClock,cutSeconds,fallRate(),c.rules.fallSeconds);
                    }
                    // The last coast lights up in the real finale, whose update settles this same sortie.
                    if (w.autoplay && islandNumber===c.levels.length && r.bossPhase===4 &&
                        r.bossClock+cutSeconds>=c.rules.fallSeconds) {
                        r.bossClock=c.rules.fallSeconds;
                        finished=true;
                        closeCutClock();
                        void w.scenes.goto('finale');
                        return;
                    }
                    if (r.bossPhase === 1 && g.keys.pressed('enter','space','pad:a','pad:b')) skipBossArrival(r);
                    else advanceBossCinematic(r,c,cutSeconds,events,w.tune('bossSweep', c.tuning.bossSweep));
                    if (r.bossPhase === 4) g.timeScale = r.bossClock >= c.rules.fallSeconds ? 1 : fallRate();
                } else {
                    dt *= r.speed;
                    if(w.autoplay){
                        showcase=Math.max(0,showcase-presentationDt);
                        const rate=volleys.shot?volleys.rate():voyageRate(r,showcase,showcaseSpeed);
                        dt=(volleys.shot?Math.min(presentationDt,.095):presentationDt)*rate;
                    }
                    visualDt = w.autoplay ? presentationDt : dt;
                    palette.preview();
                    if(r.selected && g.keys.pressed('up','pad:up'))palette.cycle(-1);
                    if(r.selected && g.keys.pressed('down','pad:down'))palette.cycle(1);
                    input(presentationDt);
                    if (g.keys.pressed('left', 'pad:l1', 'pad:left'))
                        cycle(-1);
                    if (g.keys.pressed('right', 'pad:r1', 'pad:right'))
                        cycle(1);
                    if (g.keys.pressed('enter', 'pad:a')) {
                        if (r.selected)
                            palette.confirm();
                        else
                            cycle(1);
                    }
                    if (g.keys.pressed('pad:b'))
                        select(null);
                    if (g.keys.pressed('space'))
                        sendWave();
                    if (w.autoplay && islandNumber===1) {
                        if(!motion().still)demoCamera(r, c, dt);
                        const order=chooseOrder(r,c);
                        if(order){
                            if(order.branch){
                                if(pendingCrown!==order.branch){
                                    pendingCrown=order.branch;
                                    readingTime=showedCrown?.02:.22;
                                    select(order.plot);
                                    palette.focusCrown(order.branch);
                                    showcase=readingTime;showcaseSpeed=.65;
                                }else if((readingTime-=presentationDt)<=0){
                                    crown(order.branch);
                                    pendingCrown='';
                                }
                            }else{
                                select(order.plot);
                                if((order.level??1)>1)refit(order.level!-1);else purchase(order.type);
                            }
                        }
                    }
                    if(w.autoplay && islandNumber===1 && (!volleys.finished || r.bossPhase===2)){
                        let remaining=dt;
                        while(remaining>1e-8 && !cinematic() && r.outcome==='playing'){
                            const slice=Math.min(c.rules.step,remaining);
                            const phase=r.bossPhase;
                            advance(r,c,slice,events);
                            remaining-=slice;
                            if(volleys.begin(r,c,events) || (phase===2 && r.bossPhase===3))break;
                        }
                    }else if(w.autoplay && islandNumber>1){
                        advanceFleet(r,c,dt,events,order=>{
                            select(order.plot);
                            if(order.branch) crown(order.branch);
                            else if((order.level??1)>1) refit(order.level!-1);
                            else purchase(order.type);
                        });
                    }else advance(r, c, dt, events);
                }
                const volley=volleys.shot;
                struck.read(events);
                const visible = renderFrame(events,presentationDt,w.autoplay && dt > presentationDt*3,volley?.kind==='chain'?volley.id:undefined);
                world.draw(visualDt, visible, palette.type(),volley,palette.forecast());
                volleys.advance(r,Math.min(.095,presentationDt));
                const clear=!cinematic() && r.outcome==='playing', calm=motion().still;
                struck.draw(presentationDt,world.frame(),clear,calm);
                banner.draw(presentationDt,r.outcome==='playing',calm);
                if (r.bossPhase===0) g.music.intensity=r.phase==='prepare'?.23:.63;
                let newSupportLink=false;
                for(const tower of r.towers)if(tower.boost && !buffed.has(tower.plot)){
                    buffed.add(tower.plot);newSupportLink=true;
                }
                mix(visible,presentationDt,newSupportLink);
                for (const e of visible) {
                    if (e.kind === 'bossArrival' || e.kind === 'bossRupture' || e.kind === 'bossDown') {
                        const arrival = e.kind === 'bossArrival', down = e.kind === 'bossDown';
                        if (arrival || down) { select(null); tutorial?.dispose(); }
                        if (arrival || down) startCutClock();
                        if (arrival) music(g,'tense');
                        if (e.kind==='bossRupture') g.music.intensity=.92;
                        if (down) {
                            g.timeScale = fallRate();
                            stopMusic(g,.10);
                        }
                        if (e.kind === 'bossRupture') { showcase=.14; showcaseSpeed=1; }
                        const told=w.text(arrival?'bossArrives':down?'bossFalls':'bossOpens');
                        banner.tell(told,'',arrival?banner.hurt:amber,down?1.2:2.2);
                        w.emitEvent('milestone',told,{route:e.route,phase:r.bossPhase});
                        saveGame();
                    }
                    if(e.kind==='frost'){
                        if(!shownFrost){shownFrost=true;showcaseSpeed=.8;showcase=.32;}
                    }
                    if(e.kind==='split'){
                        if(!shownSplit){shownSplit=true;showcaseSpeed=.7;showcase=.25;}
                    }
                    if(e.kind==='heal'){
                        if(!showedHeal){showedHeal=true;showcaseSpeed=1;showcase=.17;}
                    }
                    if(e.kind==='shieldHit'){
                        if(e.broken&&!showedShield){showedShield=true;showcaseSpeed=.9;showcase=.13;}
                    }
                    if(e.kind==='reveal'){
                        if(!showedReveal){showedReveal=true;showcaseSpeed=.8;showcase=.20;}
                    }
                    if(e.kind==='crown'){
                        if(!showedCrown){showedCrown=true;showcaseSpeed=.85;showcase=.10;}
                    }
                    if(e.kind==='arc'){
                        if(e.crossRoute && !shownCross){shownCross=true;showcaseSpeed=.42;showcase=.32;w.emitEvent('milestone',c.towers.find(t=>t.attack==='chain')![w.language],{fromRoute:e.fromRoute,toRoute:e.route,damage:e.amount});}
                    }
                    if (e.kind === 'hit') {
                        w.emitEvent('hit', w.text('damage', { n: e.amount??0 }));
                    }
                    if (e.kind === 'leak') {
                        lifeHurt = .5;
                        w.emitEvent('miss', w.text('coreBreach'));
                    }
                    if (e.kind === 'wave' && r.bossPhase === 0) announce();
                    if (e.kind === 'clear') {
                        if (r.outcome === 'playing') banner.tell('+'+w.text('cost',{n:e.amount??0}),w.text('waveOf',{n:r.wave,max:c.waves.length}),amber,1.5);
                        w.emitEvent('milestone', w.text('waveOf', { n: r.outcome === 'won' ? r.wave + 1 : r.wave, max: c.waves.length }));
                        saveGame();
                    }
                }
                if (events.length)
                    dirty = true;
                events.length = 0;
                drawHUD(presentationDt);
                if (r.outcome !== 'playing') {
                    finished = true;
                    saveGame();
                    const won = r.outcome === 'won';
                    w.commercial.track(won ? 'level_win' : 'level_lose', { ...battleMetrics(), score: campaign.receipt?.stars ?? 0 });
                    const destination=resultScene(r,c.levels);
                    w.emitEvent(won ? destination==='finale'?'win':'milestone' : 'fail',
                        w.text(won?'won':'lost',{name:c.level[w.language]}),{island:r.island,stars:campaign.receipt?.stars??0});
                    void w.scenes.goto(destination);
                }
            };
            drawHUD(0);
            for(const portrait of portraits){
                void arenaArt(g,forecastPanel,w.asset('portrait-'+c.enemies[portrait.id].skin)??bundled('portrait-'+c.enemies[portrait.id].skin),429,44,30).then(image=>{
                    if(!image || forecastPanel.isDisposed)return;
                    portrait.image=image;
                    image.touchEnabled=false;
                    previewWave=-1;
                    drawForecast(r.bossPhase>0);
                });
            }
            if(cinematic())startCutClock();
            saveGame();
        }, update(dt) { tick(dt); } });
}
