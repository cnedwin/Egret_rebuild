import { content, campaign, islandContent, isIslandOpen, selectIsland, portIsland, campaignReport, type Game, type Wing } from '../data.ts';
import { departures } from '../departure.ts';
import type { Content } from '../content.ts';
import { action, availability, art, backdrop, bar, bundled, label, panel, quiet, ink, ivory, amber, muted } from '../interface.ts';
import { between, corner, type Layer } from '../edges.ts';
import { music } from '../audio.ts';
import { openWorkshop } from './workshop.ts';
import { nextStudy } from '../workshopTour.ts';
import { previewTour } from '../autoplay.ts';

export function segment(g: Game, x: number, y: number, ex: number, ey: number, thickness: number, color: number, layer: Layer = g.ui) {
    const line = g.rect((x + ex) / 2, (y + ey) / 2, Math.hypot(ex-x,ey-y), thickness, color, layer);
    line.rotation = Math.atan2(ey-y,ex-x) * 180 / Math.PI;
    return line;
}

function approachMap(g: Game, c: Content, cx: number, cy: number, layer: Layer) {
    panel(g,cx-58,cy-40,116,80,0x0a202a,.90,layer);
    const routes = Object.values(c.routes);
    const theta = c.level.yaw * Math.PI / 180;
    function project(x: number, z: number) {
        return [cx + (x*Math.cos(theta)-z*Math.sin(theta))*3.55, cy + (x*Math.sin(theta)+z*Math.cos(theta))*2.5];
    }
    for (const route of routes) {
        const points = route.points.map(([x,z])=>project(x,z));
        for(let i=1;i<points.length;i++) {
            const [x,y] = points[i-1], [ex,ey] = points[i];
            segment(g,x,y,ex,ey,2,0x9aafa7,layer);
        }
    }
    for (const route of routes) {
        const [x,y] = project(...route.points[0]);
        panel(g,x-8,y-8,16,16,0x284651,.95,layer);
        label(g,route.id,x,y-9,14,ivory,true,'center',{layer});
    }
    g.rect(cx,cy,7,7,amber,layer).rotation = 45;
}

export function registerChart(w: Wing) {
    let requestedIndex: number | undefined;
    let tick = (_dt: number, _g: Game) => {};
    w.scenes.register('chart',{label:w.text('chart'),async setup(g: Game) {
        music(g,'calm');
        const sea=backdrop(g,w.asset('chart-back')??bundled('chart-back'),.54);
        bar(g,0,76,ink,.95,'top');
        const heading=corner(g,'left','top'), purse=corner(g,'right','top');
        const middle=between(g,82,434), back=corner(g,'left','bottom'), ahead=corner(g,'right','bottom');
        label(g,w.text('chart'),38,17,32,ivory,true,'left',{layer:heading});
        const report=campaignReport();
        const headerArt=Promise.all([
            art(g,w.asset('hud-star')??bundled('hud-star'),530,38,44,44,purse),
            art(g,w.asset('hud-wick')??bundled('hud-wick'),681,37,36,36,purse)
        ]);
        label(g,report.campaignStars+' / '+content.levels.length*3,557,24,21,ivory,true,'left',{layer:purse});
        label(g,w.text('wickBalance',{n:campaign.wicks}),706,24,20,amber,true,'left',{layer:purse});
        const levels=content.levels;
        const voyage=departures(g,w);
        let index=requestedIndex ?? Math.max(0,levels.findIndex(row=>row.id===portIsland()));
        requestedIndex=undefined;
        const displayedFocus=index;
        const pageStart=Math.floor(index/3)*3;
        const page=levels.slice(pageStart,pageStart+3);
        const markers: ReturnType<typeof panel>[]=[];
        const focus=(i: number)=>{
            index=i;
            if(isIslandOpen(levels[i].id) && !selectIsland(w,levels[i].id)){
                g.sfx.play('deny');
                w.ui.toast(w.text('saveFailed'));
            }
            if(i<pageStart || i>=pageStart+page.length){
                requestedIndex=i;
                void w.scenes.goto('chart');
                return;
            }
            if(levels.length>1 && i!==displayedFocus){requestedIndex=i;void w.scenes.goto('chart');return;}
            markers.forEach((m,j)=>m.visible=j===i);
        };
        const sail=(i: number)=>{
            if(!isIslandOpen(levels[i].id)){w.ui.toast(w.text('lockedIsland')+' · '+w.text('unlockHint',{name:levels[i-1][w.language]}));return;}
            void voyage.sail(levels[i].id);
        };
        if(levels.length>3)action(g,w,w.text('nextChartPage'),395,40,132,()=>focus(pageStart+3<levels.length?pageStart+3:0));
        const xAt=(i:number)=>174+i*306;
        for(let i=1;i<page.length;i++) segment(g,xAt(i-1)+130,277,xAt(i)-130,277,3,isIslandOpen(page[i].id)?amber:0x728181,middle);
        const cards=page.map(async (level,position)=>{
            const i=pageStart+position;
            const x=xAt(position),open=isIslandOpen(level.id),best=campaign.best[level.id]??0;
            panel(g,x-138,90,276,335,0x102632,.97,middle);
            const stripe=panel(g,x-138,94,276,4,amber,.95,middle);
            markers[i]=stripe; stripe.visible=i===index;
            label(g,w.text('waveTotal',{n:islandContent(level.id).waves.length}),x,253,18,muted,false,'center',{layer:middle});
            if(open) {
                label(g,w.text('bestStars',{n:best}),x+22,296,17,amber,false,'center',{layer:middle});
                void art(g,w.asset('hud-star')??bundled('hud-star'),x-60,310,34,34,middle);
            } else {
                label(g,w.text('unlockHint',{name:levels[i-1][w.language]}),x,296,17,muted,false,'center',{layer:middle});
            }
            const choose=action(g,w,open?level[w.language]:'◇ '+level[w.language],x,382,246,()=>focus(i),'secondary',middle);
            if(!open) availability(choose,w.text('unlockHint',{name:levels[i-1][w.language]}));
            const map=await art(g,w.asset('map-'+level.landscape)??bundled('map-'+level.landscape),x,166,248,141,middle);
            if(map) {
                map.alpha=open?1:.70;
                map.name=level[w.language];
                g.onTap(map,()=>{if(open)focus(i);else sail(i);});
            }
            approachMap(g,islandContent(level.id),x+64,192,middle);
        });
        quiet(g,w,w.text('home'),96,479,160,()=>void w.scenes.goto('title'),back);
        action(g,w,w.text('workshop'),280,479,184,()=>openWorkshop(w,'chart'),'secondary',back);
        if(report.campaignComplete) action(g,w,w.text('ending'),491,479,214,()=>void w.scenes.goto('finale'),'secondary',back);
        const depart=action(g,w,w.text('defend',{name:levels[index][w.language]}),778,479,324,()=>sail(index),'primary',ahead);
        if(!isIslandOpen(levels[index].id)) availability(depart,w.text('unlockHint',{name:levels[index-1][w.language]}));
        await Promise.all([sea,headerArt,...cards]);
        let elapsed=0,departed=false;
        tick=(dt,game)=>{
            if(departed||voyage.busy||w.pause.paused)return;
            if(game.keys.pressed('left','pad:left'))focus((index+levels.length-1)%levels.length);
            if(game.keys.pressed('right','pad:right'))focus((index+1)%levels.length);
            if(game.keys.pressed('enter','pad:a')){sail(index);return;}
            elapsed+=dt;
            // The tour sets sail for the first uncompleted, unlocked island.
            const destination=levels.findIndex(l=>isIslandOpen(l.id)&&!campaign.best[l.id]);
            departed=previewTour(dt,elapsed,w,()=>{
                if(report.clearedIslands===1 && nextStudy()) openWorkshop(w,'chart');
                else sail(destination<0?index:destination);
            });
        };
    },update(dt,g){tick(dt,g);}});
}
