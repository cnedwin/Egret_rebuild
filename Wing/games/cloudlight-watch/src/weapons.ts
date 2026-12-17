import { effectiveRank, inRange, location, type Species, type TowerType, type Content, type Plot, type Rank } from './content.ts';
import { strongestSlow, type Discharge, type Enemy, type Run, type Shell } from './state.ts';
import type { Fact } from './rules.ts';
import { travelTime } from './fields.ts';
import { bossCinematicActive, marchSpeed, resolveBossHit } from './boss.ts';

export function canTarget(attack: TowerType['attack'], species: Species) {
    return attack !== 'aura' && !(attack === 'shell' && species.airborne);
}

export function visible(foe: Enemy) {
    return foe.hp > 0 && (!foe.hidden || (foe.revealedFor ?? 0) > 0);
}

function damage(run: Run, content: Content, foe: Enemy, raw: number, elemental: boolean, events: Fact[],
    armorPierce = 0, shieldMultiplier = 1, shell?: Shell): number {
    if (!visible(foe)) return 0;
    const species = content.enemies[foe.type];
    const absorbed = Math.min(foe.shield ?? 0, raw * shieldMultiplier);
    if (absorbed > 0) {
        foe.shield! -= absorbed;
        run.absorbedByShield += absorbed;
        events.push({ kind: 'shieldHit', id: foe.id, x: foe.x, z: foe.z, amount: absorbed, broken: foe.shield === 0 });
    }
    const remaining = raw - absorbed / shieldMultiplier;
    const armor = species.boss && run.bossPhase === 3 ? species.openedArmor ?? species.armor : species.armor;
    const mitigation = elemental ? 0 : armor * (1 - armorPierce);
    const hit = remaining > 0 ? Math.min(foe.hp, Math.max(1, Math.round(remaining * (1 - mitigation)))) : 0;
    foe.hp -= hit;
    // Attribute the actual victims, including splash, even if the original target escaped.
    const source = shell ? { sourceId: shell.id } : undefined;
    events.push({kind:'hit', id:foe.id, x:foe.x, z:foe.z, amount:hit + absorbed, ...source});
    resolveBossHit(run, content, foe, events);
    if (foe.hp === 0) {
        run.defeated++;
        const bounty = foe.bounty ?? species.bounty;
        run.sand += bounty;
        run.earnedSand += bounty;
        events.push({kind:'die', id:foe.id, x:foe.x, z:foe.z, amount:bounty, ...source});
    }
    return hit;
}

// Only advance a copy: both the gunner's sight and the shot must respect expiring slows.
export function projectedTravel(run: Run, content: Content, target: Enemy, seconds: number) {
    const time = target.slows?.length
        ? travelTime({ ...target, slows: target.slows.map(s => ({ ...s })) }, seconds)
        : seconds;
    return target.travel + time * marchSpeed(run, content.enemies[target.type]);
}

// Air time and blast radius belong to the rules; arc height only changes its appearance.
export function shellPosition(shell: Shell, age: number, height: number, muzzle?: {x:number; y:number; z:number}) {
    const u = Math.min(1, Math.max(0, age / shell.flight));
    const start = muzzle ?? shell;
    return { x:start.x*(1-u)+shell.endX*u, z:start.z*(1-u)+shell.endZ*u,
        y:(muzzle?.y ?? 2.12)*(1-u)+.18*u+4*height*u*(1-u) };
}

function discharge(run: Run, content: Content, chain: Discharge, events: Fact[]) {
    while (chain.index < chain.targets.length && chain.age+1e-8 >= chain.index*chain.delay) {
        const index = chain.index++;
        const mark = chain.targets[index];
        const foe = run.foes.find(f => f.id === mark.id);
        const x = foe?.x ?? mark.x, z = foe?.z ?? mark.z;
        if (foe && visible(foe)) {
            const hit = damage(run,content,foe,chain.damage*chain.retention**index,true,events,0,chain.shieldMultiplier);
            if (index > 0) run.secondaryShockDamage += hit;
            const previousRoute=chain.lastRoute??(index>0?chain.targets[index-1].route:undefined);
            events.push({kind:'arc', id:foe.id, sourceId:chain.id, x, z, fromX:chain.x, fromY:chain.y, fromZ:chain.z,
                hop:index, amount:hit, fromRoute:previousRoute, route:mark.route, crossRoute:previousRoute!==undefined && previousRoute!==mark.route});
            chain.x=x; chain.y=.75+(content.enemies[foe.type].height??0); chain.z=z;
            chain.lastRoute=mark.route;
        }
    }
}

function lockChain(run: Run, content: Content, plot: Plot, first: Enemy, rank: Rank, events: Fact[]) {
    const locked: Enemy[] = [first];
    while (locked.length < rank.links!) {
        const last = locked[locked.length-1];
        const candidates = run.foes.filter(f => visible(f) && !locked.includes(f))
            .map(f => ({foe:f, distance:Math.hypot(f.x-last.x, f.z-last.z)}))
            .filter(item => item.distance <= rank.jumpRange!)
            .sort((a,b) => a.distance-b.distance || a.foe.id-b.foe.id);
        if (!candidates.length) break;
        locked.push(candidates[0].foe);
    }
    const chain:Discharge = {id:run.nextId++, x:plot.x, y:3.05, z:plot.z, index:0, age:0,
        delay:rank.hopDelay!, damage:rank.damage, retention:rank.retention!, shieldMultiplier:rank.shieldMultiplier ?? 1,
        targets:locked.map(({id,x,z,route}) => ({id,x,z,route}))};
    discharge(run,content,chain,events);
    if (chain.index < chain.targets.length) run.chains.push(chain);
}

export function fireTowers(run: Run, content: Content, dt: number, events: Fact[]) {
    for (const tower of run.towers) {
        if (bossCinematicActive(run)) return;
        tower.cooldown=Math.max(0,tower.cooldown-dt);
        if (tower.cooldown>1e-8) continue;
        const rank=effectiveRank(content,tower,run.research);
        const kind=content.towers.find(t=>t.id===tower.type)!;
        const attack=kind.attack;
        if (attack === 'aura') continue;
        const plot=content.plots.find(p=>p.id===tower.plot)!;
        const remaining=(f:Enemy)=>content.routes[f.route].length-f.travel;
        const candidates=run.foes.filter(f=>visible(f) && canTarget(attack, content.enemies[f.type])
            && inRange(f, plot, rank.range))
            .sort((a,b)=>remaining(a)-remaining(b) || a.id-b.id);
        const target = candidates[0];
        if (!target) continue;
        tower.cooldown=rank.reload / (1 + (tower.boost ?? 0));
        tower.yaw=Math.atan2(target.x-plot.x,target.z-plot.z)*180/Math.PI;
        events.push({kind:'shoot', plot:plot.id, weapon:kind.kit});
        if (attack==='shell') {
            const predicted = location(content.routes[target.route], projectedTravel(run, content, target, rank.flight!));
            run.shells.push({id:run.nextId++, x:plot.x, z:plot.z, endX:predicted.x, endZ:predicted.z,
                age:0, flight:rank.flight!, radius:rank.splash!, damage:rank.damage});
        } else if (attack==='chain') {
            lockChain(run,content,plot,target,rank,events);
        } else if (attack==='frost') {
            const hits = rank.area ? run.foes.filter(f => visible(f) && Math.hypot(f.x-target.x,f.z-target.z) <= rank.area!) : [target];
            for (const foe of hits) {
                damage(run, content, foe, rank.damage, true, events);
                const strength = rank.slow! * (1 - (content.enemies[foe.type].slowResistance ?? 0));
                const deepened = foe.hp > 0 && strength > strongestSlow(foe);
                if (foe.hp > 0) {
                    (foe.slows ??= []).push({ strength, remaining: rank.duration! });
                }
                events.push({ kind: 'frost', id: foe.id, plot: plot.id, fromX: plot.x, fromZ: plot.z, fromY: 2.35,
                    x: foe.x, z: foe.z, route: foe.route, amount: strength, deepened });
            }
        } else {
            for (const foe of candidates.slice(0,rank.targets ?? 1)) {
                run.arrows.push({id:run.nextId++,tower:plot.id,target:foe.id,x:plot.x,z:plot.z,y:2.35,
                    damage:rank.damage,speed:rank.shotSpeed!,armorPierce:rank.armorPierce ?? 0});
            }
        }
    }
}

export function advanceWeapons(run: Run, content: Content, dt: number, events: Fact[]) {
    run.arrows=run.arrows.filter(a=>{
        if (bossCinematicActive(run)) return true;
        const f=run.foes.find(e=>e.id===a.target && visible(e));
        if(!f) return false;
        const dx=f.x-a.x, dz=f.z-a.z, dy=.65+(content.enemies[f.type].height ?? 0)-a.y, distance=Math.hypot(dx,dz,dy), travel=dt*a.speed;
        if(distance>travel){a.x+=dx*travel/distance; a.z+=dz*travel/distance; a.y+=dy*travel/distance; return true;}
        damage(run,content,f,a.damage,false,events,a.armorPierce);
        return false;
    });
    run.shells=run.shells.filter(s=>{
        if (bossCinematicActive(run)) return true;
        s.age+=dt;
        if(s.age+1e-8<s.flight) return true;
        events.push({kind:'impact',id:s.id,x:s.endX,z:s.endZ});
        for(const f of run.foes) {
            if(visible(f) && !content.enemies[f.type].airborne && Math.hypot(f.x-s.endX,f.z-s.endZ)<=s.radius)
                damage(run,content,f,s.damage,false,events,0,1,s);
        }
        return false;
    });
    run.chains=run.chains.filter(chain=>{
        if (bossCinematicActive(run)) return true;
        chain.age+=dt;
        discharge(run,content,chain,events);
        return chain.index<chain.targets.length;
    });
}
