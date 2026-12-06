import { advance, type Fact } from './rules.ts';
import { bossCinematicActive } from './boss.ts';
import {topRank,type Content} from './content.ts';
import type { Run } from './state.ts';
import type { Game, Wing } from './data.ts';
import { orbit, zoom, type CameraPoint } from './camera.ts';
import { shellPosition } from './weapons.ts';
import { rankPrice, crownPrice } from './research.ts';
// The scout first covers an entrance, then spends at the junction. Late coverage can cost a life.

export function chooseBuild(r: Run, c: Content): string | null {
    if (r.outcome !== 'playing' || r.sand < c.ranks[0].price)
        return null;
    const plans = c.level.openings;
    const order = plans[r.seed % plans.length] ?? c.plots.map(p => p.id);
    const i = r.towers.length, delays = c.rules.scoutDelays;
    if (r.elapsed < (delays[i] ?? Infinity) + (r.seed % 5) * .12)
        return null;
    return order.find(id => c.plots.some(p => p.id === id) && !r.towers.some(t => t.plot === id)) ?? null;
}

export function demoCamera(r: Run, c: Content, dt: number) {
    if (r.elapsed < 9) {
        orbit(r.camera, c.rules, dt * 17, 0, c.tuning.orbitSensitivity);
        zoom(r.camera, c.rules, r.camera.distance - dt * .24);
    }
}

export function autoplayTitle(game: Game, w: Wing, start: () => void) {
    if (w.autoplay) {
        game.timeScale = 3;
        start();
    }
}

export function chooseOrder(r:Run,c:Content):{plot:string;type:string;level?:number;branch?:string}|null {
    if(r.outcome!=='playing') return null;
    const seedIndex = Math.max(1, r.seed) - 1;
    const layouts = c.level.formations;
    const formation = layouts?.length ? layouts[seedIndex % layouts.length] : undefined;
    const battery=c.level.battery??[];
    if(r.towers.length<battery.length){
        const order=battery[r.towers.length];
        const plot = formation?.[order.plot] ?? order.plot;
        const price=c.ranks.find(rank=>rank.tower===order.type && rank.level===1)?.price;
        const delay = formation ? ((seedIndex % 6) + 1) * .2 : 0;
        if(price!==undefined && r.sand>=price && (r.wait===null || r.elapsed>=order.at + delay) && !r.towers.some(t=>t.plot===plot))
            return {plot,type:order.type};
        return null;
    }
    const plan=c.waves.length>7?c.level.mixedDefence:c.level.defence;
    if (c.waves.length > 3 && plan) {
        const approach = c.waves[r.wave].groups.some(group => group.afterEscorts);
        const orders = approach ? [...plan,...(c.level.finalDefence ?? [])] : plan;
        for (const order of orders) {
            const sites = [order.plot,...(order.alternatives??[])];
            const site = sites[seedIndex % sites.length];
            const plot = formation?.[site] ?? site;
            const tower = r.towers.find(t => t.plot === plot);
            const crownId='branch' in order ? order.branch as string : undefined;
            if(crownId && tower?.type===order.type && tower.level===topRank(c,tower.type) && !tower.branch){
                const branch=c.branches.find(b=>b.id===crownId && b.tower===tower.type);
                return branch && r.sand>=crownPrice(branch,r.research)?{plot,type:order.type,level:tower.level,branch:crownId}:null;
            }
            if (tower && (tower.type !== order.type || tower.level >= order.level)) continue;
            const rank = c.ranks.find(t => t.tower === order.type && t.level === order.level);
            return rank && r.sand >= rankPrice(rank,r.research) ? {...order,plot} : null;
        }
        return null;
    }
    if(r.wave<2) return null;
    const plot=chooseBuild(r,c);
    return plot?{plot,type:c.towers[0].id}:null;
}

export function launchAtChart(w: Wing) { void w.scenes.goto('chart'); }

export function previewTour(dt: number, elapsed: number, w: Wing, launch: ()=>void) {
    if (!w.autoplay || elapsed < .13 || dt <= 0) return false;
    launch();
    return true;
}

// The rule clock runs quickly at sea. Entry, whalefall and camera control have their own real-time clock.
export function voyageRate(r: Run, highlight: number, rate: number) {
    const first = r.island === 'cape';
    if (!first) return 4200;
    if (highlight > 0) return rate;
    if (r.bossPhase === 3) {
        const boss=r.foes.find(f=>f.id===r.bossPose?.id);
        return boss && boss.hp<=boss.maxHp*.30 ? 7 : 32;
    }
    if (r.bossPhase >= 2) return 80;
    return r.wave < 2 ? 80 : 600;
}

// Keep the first complete performance; later islands repeat the same choreography at tour speed.
export function tourCutRate(autoplay:boolean, islandNumber:number) {
    return autoplay && islandNumber>1 ? 12 : 1;
}

export interface VolleyShot {
    kind:'shell'|'chain';
    id:number;
    points:CameraPoint[];
}

// A shot starts on the fixed step that really fired it. Its hold starts at the
// actual impact or last discharge. Other simultaneous contacts cannot shorten it.
export function firstVolleys(arcHeight:number) {
    let shot:VolleyShot|undefined, hold=0, landed=false;
    let shellShown=false,chainShown=false;
    return {
        get shot(){return shot;},
        get finished(){return shellShown && chainShown && !shot;},
        begin(r:Run,c:Content,facts:Fact[]){
            if(shot)return false;
            const shell=r.shells[0];
            if(!shellShown && shell){
                const peak=shell.flight*Math.max(0,Math.min(1,.5-1.94/(8*arcHeight)));
                shot={kind:'shell',id:shell.id,points:[0,peak,shell.flight].map(t=>shellPosition(shell,t,arcHeight))};
                shellShown=true;
            }else if(!chainShown){
                const chain=r.chains.find(link=>link.targets.length>=2);
                const lead=chain && facts.find(f=>f.kind==='arc' && f.sourceId===chain.id && f.hop===0);
                if(!chain || !lead)return false;
                const points=[{x:lead.fromX!,y:lead.fromY!,z:lead.fromZ!},...chain.targets.map(target=>{
                    const foe=r.foes.find(f=>f.id===target.id);
                    return {x:target.x,y:.75+(foe?c.enemies[foe.type].height??0:0),z:target.z};
                })];
                shot={kind:'chain',id:chain.id,points};
                chainShown=true;
            }else return false;
            landed=false;
            return true;
        },
        advance(r:Run,seconds:number){
            if(!shot)return;
            if(!landed){
                const active=shot.kind==='shell'?r.shells:r.chains;
                if(active.some(s=>s.id===shot!.id))return;
                landed=true;
                hold=shot.kind==='shell'?.46:.64;
            }else if((hold-=seconds)<=0)shot=undefined;
        },
        rate(){return shot?.kind==='shell'?.43:.19;}
    };
}

// Give the commander a chance to spend income between volleys, even on a slow frame.
export function advanceFleet(r:Run,c:Content,seconds:number,events:Fact[],
    execute:(order:NonNullable<ReturnType<typeof chooseOrder>>)=>void) {
    let remaining=seconds;
    while(remaining>1e-8 && r.outcome==='playing' && !bossCinematicActive(r)){
        const order=chooseOrder(r,c);
        if(order) execute(order);
        const slice=Math.min(.18,remaining);
        const phase=r.bossPhase;
        advance(r,c,slice,events);
        remaining-=slice;
        if(phase===2 && r.bossPhase===3)break;
    }
}
