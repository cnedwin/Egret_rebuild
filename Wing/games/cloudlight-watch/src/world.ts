import { battleMotion, mortarMotion, mortarMuzzle } from './motion.ts';
import { InstancedMesh3D, Mesh3D, type PlayThing3D, type Material3D } from '@egret/3d';
import type { Game, Wing } from './data.ts';
import {effectiveRank, type Content} from './content.ts';
import type { Run } from './state.ts';
import type { Fact } from './rules.ts';
import type { SitePreview } from './sitePreview.ts';
import { arrivalCamera, cameraFrame, deploymentFrame, finaleCamera, openingPlot, pickFramePlot, volleyCamera, whaleBearing, whaleCamera } from './camera.ts';
import type { VolleyShot } from './autoplay.ts';
import { capePennants } from './islandTerrain.ts';
import { poseCrystal } from './crystalTower.ts';
import { softLights } from './softLight.ts';
import { shoreLights, whaleView } from './whaleView.ts';
import {whaleFallPosition} from './boss.ts';
import { skyReefs } from './skyReefs.ts';
import { cloudSea } from './sky.ts';
import { weaponView } from './weaponView.ts';
import { crown } from './crownModels.ts';
import { specialist } from './specialists.ts';
import { specialistView } from './specialistView.ts';
import * as m from './models.ts';
import { W, H } from './stage.ts';
import { signalPaths, commissioning, contactShadow, groundContacts, harbourSignal, marchingShadows, rangeMarkers, statusMark } from './modelEffects.ts';

function at(body: PlayThing3D, x: number, y: number, z: number) {
    body.x = x;
    body.y = y;
    body.z = z;
    return body;
}

// Roll away from the blast. For a hit along the road, let the front and
// rear of the group tip in opposite directions instead of stacking together.
function shellResponse(body: PlayThing3D, blast: Fact) {
    const yaw = body.rotationY * Math.PI / 180;
    const dx = body.x - blast.x!, dz = body.z - blast.z!;
    const across = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const along = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    const lean = Math.abs(across) > .06 ? across : along;
    const distance = Math.max(.22, Math.hypot(dx,dz));
    return {side:lean > 0 ? -1 : 1, x:dx/distance, z:dz/distance};
}

// Warm the battle's ordinary and instanced shader variants while the harbour
// is visible. Browsers without this renderer capability use normal first draw.
function prepareHarbour(g:Game) {
    const renderer=g.app.renderer;
    if(!('preparePrograms' in renderer) || typeof renderer.preparePrograms!=='function')return;
    const seen=new Map<Material3D,Set<boolean>>();
    const requests:{mesh:Mesh3D;material:Material3D;fog?:boolean;receiveShadows?:boolean;pass?:'shadow'}[]=[];
    g.scene.traverse(node=>{
        if(!(node instanceof Mesh3D) || Array.isArray(node.material))return;
        const material=node.material, instanced=node instanceof InstancedMesh3D;
        const modes=seen.get(material)??new Set<boolean>();
        if(modes.has(instanced))return;
        modes.add(instanced);seen.set(material,modes);
        requests.push({mesh:node,material,fog:material.fog,receiveShadows:node.receiveShadow});
        if(node.castShadow)requests.push({mesh:node,material,pass:'shadow'});
    });
    void renderer.preparePrograms(requests,{includeAutoInstancing:true}).catch(()=>{
        // The normal renderer re-creates programs if the graphics context changes.
    });
}

// What shines on a tower: how high above the ground, how wide its halo is, its colour and how strong it is at rest. The
// halo leaps when the tower fires.
const towerLights: Record<string, { y: number; size: number; color: number; strength: number }> = {
    chain: { y: 3.02, size: 2.1, color: 0xa489ff, strength: .42 },
    frost: { y: 2.2, size: 2.2, color: 0x7fdcff, strength: .3 },
    aura: { y: 2.1, size: 2.9, color: 0xdfe86f, strength: .42 }
};

export function makeWorld(g: Game, w: Wing, c: Content, r: Run, title = false) {
    const light=c.level.light;
    const [sx,sy,sz]=light.sunFrom;
    const shadowX=-sx/sy,shadowZ=-sz/sy;
    g.look(light);
    g.sun.castShadow = true;
    g.sun.shadow.mapSize = g.canvas.clientHeight > 0 && g.canvas.clientHeight < 480 ? 512 : 1024;
    g.sun.shadow.extent = c.level.landscape==='cape'?16:19;
    g.sun.shadow.normalBias=.025;
    g.sun.shadow.radius=1;
    w.slot3d('island-' + c.level.landscape, { label:c.level[w.language],width:c.level.landscape==='cape'?18:25, height:c.level.landscape==='cape'?6:10, depth:c.level.landscape==='cape'?17:24, fallback: () => m.island(g, c) });
    m.roads(g,c);
    groundContacts(g,c);
    cloudSea(g);
    m.distant(g);
    skyReefs(g);
    const broken = r.outcome === 'lost';
    const core = broken ? w.slot3d('crystal-broken',{width:2,height:1,depth:2,fallback:()=>m.crystal(g,true)}) : w.slot3d('crystal', { width: 2, height: 2.5, depth: 2, fallback: () => m.crystal(g, broken) });
    w.tag(core, { id: 'heart', label: w.text('coreHp'), role: 'objective' });
    if (!broken)
        g.lamp(0xffaa4b, { x: 0, y: 2.4, z: .3 }, { range: 5, intensity: 3 });
    for (const [i, [x, z]] of c.level.lamps.entries())
        at(w.slot3d('beacon', { id: 'beacon-' + i, width: .5, height: 1.2, depth: .5, fallback: () => m.lamp(g) }), x, 0, z);
    const soft = softLights(g), charge = new Map<string, number>();
    const lights = shoreLights(g,c,soft);
    const whale = whaleView(g,w,r,c,soft,title && c.level.landscape==='cape');
    const gateSignal = Array.from({length: 5}, (_,i) => {
        const bar=g.box(i===2?2.46:.095,i===2?.10:i%2?.28:2.78,.095,0xffc475);
        bar.visible=false;bar.glow=1.1;
        return bar;
    });
    const gates = Object.values(c.routes).map(route => {
        const [x, z] = route.points[0], [x2, z2] = route.points[1];
        const body = at(w.slot3d('gate', { id: 'gate-' + route.id, label: route[w.language], width: 2, height: 2.3, depth: .6, fallback: () => m.gate(g) }), x, 0, z);
        w.tag(body,{id:'gate-'+route.id,label:w.text('entryName',{id:route.id,name:route[w.language]}),role:'entrance'});
        body.rotationY = Math.atan2(x - x2, z - z2) * 180 / Math.PI;
        const markers = Array.from({ length: 3 }, (_, i) => {
            const t = (i + 1) * .58 / route.lengths[0];
            const light = g.box(.26, .035, .085, 0xffb453, { x: x + (x2 - x) * t, y: .19, z: z + (z2 - z) * t });
            light.rotationY = body.rotationY;
            light.glow = .85;
            return light;
        });
        return { body, id: route.id, x, z, markers };
    });
    const plots = c.plots.map(p => {
        const body = at(w.slot3d('plot', { id: p.id, width: 1.6, height: .35, depth: 1.6, fallback: () => m.foundation(g) }), p.x, 0, p.z);
        w.tag(body, { id: p.id, label: w.text('plotName', { n: c.plots.indexOf(p) + 1 }), role: 'build-site' });
        return body;
    });
    const recommended = openingPlot(c);
    const invitation = title ? harbourSignal(g) : null;
    if (invitation) g.lamp(0xffbf65,{x:recommended.x,y:1.05,z:recommended.z},{range:2.8,intensity:1.45});
    const towers = new Map<string, PlayThing3D>(), foes = new Map<number, PlayThing3D>(), arrows = new Map<number, PlayThing3D>();
    const collars = new Map<string, PlayThing3D[]>();
    const crowns = new Map<string,PlayThing3D>();
    const linked = new Map<string, {ring:PlayThing3D; pulse:PlayThing3D}>();
    const frost = new Map<number, PlayThing3D>();
    const footShadows=marchingShadows(g,false), wingShadows=marchingShadows(g,true);
    let whaleShadow: PlayThing3D | undefined;
    const plotById=new Map(c.plots.map(plot=>[plot.id,plot]));
    const typeById=new Map(c.towers.map(type=>[type.id,type]));
    const liveFoes=new Map<number,Run['foes'][number]>();
    const liveArrows=new Set<number>();
    const towerModels:Record<string,(g:Game)=>PlayThing3D> = {arrow:m.ballista,shell:m.mortar,chain:m.tesla,frost:m.ice,aura:m.support};
    const halo = g.cylinder(.98, .035, 0xedc574);
    halo.opacity = .25;
    const showRange=rangeMarkers(g);
    const showPaths=signalPaths(g,c), showSeal=commissioning(g);
    const mortars = new Map<string, ReturnType<typeof mortarMotion>>();
    const struck = new Map<number, ReturnType<typeof shellResponse> & {time:number}>();
    const ordnance = weaponView(g,w,soft,(x,z) => {
        const plot = c.plots.find(p => p.x === x && p.z === z);
        if (plot) return mortarMuzzle(towers.get(plot.id)?.node, crowns.get(plot.id)?.node);
    });
    const specialists = specialistView(g,w);
    let t = 0, bearing:number|undefined, bearingOffset=0, manualOrbit=false;
    const fixedObstacles=[...gates,{x:0,z:0},...c.level.lamps.map(([x,z])=>({x,z})),
        ...(c.level.landscape==='cape'?capePennants.map(([x,z])=>({x,z})):[])];
    let playerOrbit={...r.camera},drawnFrame=cameraFrame(r.camera,title,c.level.lens);
    function draw(dt: number, events: Fact[] = [], previewType=c.towers[0].id,volley?:VolleyShot,sight?:SitePreview) {
        t += dt;
        const sweep = w.tune('bossSweep', c.tuning.bossSweep);
        const motion = battleMotion(w.settings.values.calm, g.reducedMotion);
        const calm = motion.still;
        const lastGate = r.outcome === 'lost' && r.lastLeak ? c.routes[r.lastLeak]?.points[0] : null;
        const viewpoint = lastGate
            ? {...r.camera, yaw: Math.atan2(lastGate[0],lastGate[1])*180/Math.PI-30, pitch:44, distance:34}
            : r.camera;
        const player = r.selected && !title && r.outcome==='playing' && !w.autoplay && r.bossPhase!==1 && r.bossPhase!==4
            ? deploymentFrame(c, viewpoint, c.waves[r.wave].groups.length>2)
            : cameraFrame(viewpoint,title || r.outcome !== 'playing',c.level.lens);
        const arrival = r.bossPhase===1 && r.bossPose ? c.routes[r.bossPose.route] : null;
        liveFoes.clear();
        for(const foe of r.foes) liveFoes.set(foe.id,foe);
        const liveWhale=r.bossPose && liveFoes.get(r.bossPose.id);
        const pose=liveWhale??r.bossPose;
        const falling=r.bossPhase===4 && r.outcome==='playing';
        if(r.bossPhase===3 && !w.autoplay && (r.camera.yaw!==playerOrbit.yaw || r.camera.pitch!==playerOrbit.pitch || r.camera.distance!==playerOrbit.distance))
            manualOrbit=true;
        playerOrbit={...r.camera};
        const tracking=!manualOrbit && !r.selected && r.bossPhase===3 && liveWhale && liveWhale.hp<=liveWhale.maxHp*(w.autoplay ? .30 : .12);
        const close=pose && (tracking||falling) && !calm;
        if(close && bearing===undefined){
            const occupied=c.plots.filter(p=>r.towers.some(tower=>tower.plot===p.id));
            bearing=whaleBearing(pose,[...occupied,...fixedObstacles]);
            bearingOffset=bearing-pose.yaw*Math.PI/180;
        }
        if(close)bearing=pose.yaw*Math.PI/180+bearingOffset;
        const fall=r.bossPhase===4?r.bossClock/c.rules.fallSeconds:0;
        const whalePosition=r.bossPhase===4&&pose&&!calm?whaleFallPosition(c.routes[pose.route],pose,fall):pose;
        const whaleFrame=close && whalePosition ? whaleCamera(whalePosition,bearing!,fall,c.level.landscape==='cape'?capePennants:[]) : player;
        const cam = arrival ? arrivalCamera(player,...arrival.points[0],r.bossClock/sweep,calm,c.level.lens)
            : falling ? finaleCamera(whaleFrame,r.bossClock,calm,c.level.lens,c.rules.fallSeconds)
            : close ? whaleFrame : volley && !calm ? volleyCamera(player,volley.points,volley.kind==='chain',c.level.lens) : player;
        g.camera.fov = c.level.lens.fov;
        // A window taller than the design's keeps the island's whole width in view and shows more sky above and below.
        g.camera.keepWidthBelow = W/H;
        g.camera.x = cam.x;
        g.camera.y = cam.y;
        g.camera.z = cam.z;
        g.camera.lookAt(cam.tx, cam.ty, cam.tz);
        drawnFrame=cam;
        soft.begin(cam);
        // Only mask architecture crossing the whale's silhouette during its
        // close-up. It is all back in frame before the coast-wide light reveal.
        const clearsWhale=(x:number,z:number)=>{
            if(!close || (falling && r.bossClock>1.13))return true;
            const dx=x-whalePosition!.x,dz=z-whalePosition!.z,s=Math.sin(bearing!),cb=Math.cos(bearing!);
            const depth=dx*s+dz*cb;
            return depth < -13 || depth > 11 || Math.abs(dx*cb-dz*s)>3.25;
        };
        core.visible=clearsWhale(0,0) && !(volley?.kind==='chain' && !calm && volley.points.some(p=>Math.hypot(p.x,p.z)<2.7));
        if(!broken && core.visible){
            // The heart of the island lights the air and the paving round it.
            const breath=calm?1:1+.08*Math.sin(t*2);
            soft.halo(0,1.75,0,3.9*breath,0xffa93c,title ? .62 : .5);
            soft.pool(0,0,6.2*breath,0xff9f3a,.3);
        }
        lights(motion.lamps(r.litLamps,falling,r.bossClock,c.rules.lightDelay),falling?r.bossClock:t,falling,calm);
        whale(dt,t,events,sweep,whalePosition??undefined);
        if (!broken && !poseCrystal(core,t,dt,calm,title,r.phase==='march',events.some(e=>e.kind==='leak'))) {
            core.rotationY = title ? 115+14*Math.sin(t*.63) : t * 13;
            core.y = Math.sin(t * 2) * .045;
        }
        const selected = plotById.get(r.selected);
        const next = selected ?? (!r.towers.length ? recommended : undefined);
        halo.visible = !!next && r.outcome==='playing';
        if (next) {
            at(halo, next.x, .365, next.z);
            halo.scale = 1 + (calm ? 0 : .06 * Math.sin(t * 4));
        }
        if(invitation){
            at(invitation,recommended.x,.37+(calm?0:.035*Math.sin(t*3)),recommended.z);
            invitation.rotationY=viewpoint.yaw;
        }
        if(r.bossPose && r.bossPhase>=1 && r.bossPhase<=4){
            const pose=liveWhale??r.bossPose;
            whaleShadow??=contactShadow(g);
            const reveal=r.bossPhase===1?Math.min(1,r.bossClock/sweep*1.6):1;
            at(whaleShadow,whalePosition!.x+shadowX*.34,.187,whalePosition!.z+shadowZ*.34);
            whaleShadow.rotationY=pose.yaw;
            whaleShadow.scaleX=2.52*reveal;
            whaleShadow.scaleZ=2.88*reveal;
            whaleShadow.visible=reveal>.05;
        } else if(whaleShadow){
            whaleShadow.visible=false;
        }
        const rangePlot=title?undefined:selected;
        const selectedTower=rangePlot && r.towers.find(tower=>tower.plot===rangePlot.id);
        const radius=sight?.range ?? (rangePlot?effectiveRank(c,selectedTower??{type:previewType,level:1},r.research).range:0);
        showPaths(sight);
        showSeal(dt,calm,plotById.get(events.find(e=>e.kind==='build')?.plot));
        showRange(rangePlot,radius);
        gateSignal.forEach(b=>b.visible=false);
        for (const gate of gates) {
            gate.body.visible=clearsWhale(gate.x,gate.z);
            const active = c.waves[r.wave].groups.some(group => group.route === gate.id);
            if(arrival?.id===gate.id){
                const a=gate.body.rotationY*Math.PI/180;
                const progress=r.bossClock/sweep;
                gateSignal.forEach((bar,i)=>{
                    const sx=[-1.18,-1.18,0,1.18,1.18][i];
                    at(bar,gate.x+sx*Math.cos(a),[1.4,2.55,2.8,2.55,1.4][i],gate.z-sx*Math.sin(a));
                    bar.rotationY=gate.body.rotationY;
                    bar.visible=calm || progress<.64;
                    bar.opacity=calm ? .86 : (.64+.30*Math.cos(progress/.56*4*Math.PI))*Math.min(1,Math.max(0,(.64-progress)/.10));
                });
            }
            gate.body.scaleY = active && r.phase === 'prepare' && r.wait !== null && r.wait <= c.rules.warning ? 1 + .07 * Math.sin(t * 10) : 1;
            const alarm = r.outcome === 'lost' ? r.lastLeak === gate.id : active && r.outcome === 'playing' && !title;
            if (gate.body.visible && alarm) {
                // The two warning lamps burn on the side the wave comes from.
                const a=gate.body.rotationY*Math.PI/180, power=calm ? .6 : .5+.32*Math.sin(t*5);
                for (const side of [-.85,.85])
                    soft.halo(gate.x+side*Math.cos(a),2.05*gate.body.scaleY,gate.z-side*Math.sin(a),1.9,0xff6a35,power);
            }
            gate.markers.forEach((light, i) => {
                light.visible = gate.body.visible && (r.outcome === 'lost' ? r.lastLeak === gate.id : active);
                light.opacity = .48 + .40 * Math.sin(t * 5 - i * 1.9);
            });
        }
        for (const tower of r.towers) {
            let b = towers.get(tower.plot);
            const p = plotById.get(tower.plot)!;
            const kind = typeById.get(tower.type)!;
            if (!b) {
                const make = towerModels[kind.attack];
                b = at(w.slot3d('tower-' + kind.kit, { id: 'tower-' + p.id, label:kind[w.language],width:2,height:2.5,depth:2.2,fallback:()=>make(g) }), p.x,.32,p.z);
                w.tag(b,{id:'tower-'+p.id,label:kind[w.language],role:'tower'});
                towers.set(p.id, b);
                const shade=at(contactShadow(g),p.x+shadowX*.75,.03,p.z+shadowZ*.75);
                shade.scaleX=1.36;
                shade.scaleZ=1.64;
                shade.rotationY=Math.atan2(shadowX,shadowZ)*180/Math.PI;
                collars.set(p.id,[]);
                if (!calm && events.some(e => e.kind === 'build' && e.plot === p.id)) {
                    b.scaleY = .08;
                    g.tween(b).to({ scaleY: 1.13 }, .21, 'quadOut').to({scaleY:1},.12,'quadOut');
                    g.burst(p.x,.38,p.z,{color:0xffd460,count:12});
                    g.burst(p.x,1.1,p.z,{color:0xc1ffff,count:6});
                }
            }
            if (kind.attack === 'shell' && !tower.branch) {
                let track = mortars.get(p.id);
                if (!track) {
                    track = mortarMotion(tower);
                    mortars.set(p.id, track);
                }
                const pose = track(r,c,p,dt,calm);
                m.aimTower(b,pose.yaw);
                m.rockMortar(b,pose.pitch,pose.recoil);
            } else {
                if (mortars.delete(p.id)) m.rockMortar(b,0,0);
                m.aimTower(b,kind.attack==='aura' ? 180+t*21 : tower.yaw);
            }
            if(tower.branch){
                let top=crowns.get(p.id);
                if(!top){
                    const mount=kind.attack==='shell'?1.08:1.38;
                    // Lower the old mechanism into the turntable; the new gun is
                    // seated on it, and both construction bands remain visible.
                    b.scaleX=.79;b.scaleZ=.79;b.scaleY=kind.attack==='shell'?.49:.42;
                    top=at(w.slot3d('crown-'+tower.branch,{id:'crown-'+p.id,width:2.45,height:1.82,depth:2.66,fallback:()=>crown(g,tower.branch!)}),p.x,mount,p.z);
                    crowns.set(p.id,top);
                    if(events.some(e=>e.kind==='crown'&&e.plot===p.id)){
                        top.y=mount+.64;top.scale=.72;
                        g.tween(top).to({scale:1,y:mount},.32,'quadOut');
                        g.burst(p.x,mount,p.z,{color:0xfbd38a,count:11});
                    }
                }
                top.rotationY=b.rotationY;
            }
            const shine = towerLights[kind.attack];
            if (shine && b.visible) {
                const spent = Math.max(0, (charge.get(p.id) ?? 0) - dt * 4.5);
                charge.set(p.id, spent);
                const idle = calm ? 1 : 1 + .12 * Math.sin(t * 2.3 + p.x);
                soft.halo(p.x, tower.branch ? 2.25 : shine.y, p.z, shine.size * (idle + .5 * spent), shine.color, shine.strength * idle + .9 * spent);
            }
            const bands = collars.get(p.id)!;
            while(bands.length<tower.level-1) {
                const y=.75+bands.length*.28;
                const band=at(w.slot3d('tower-band',{id:'band-'+p.id+'-'+bands.length,width:1.62,height:.15,depth:1.62,fallback:()=>m.upgradeBand(g)}),p.x,y,p.z);
                if(events.some(e=>e.kind==='upgrade' && e.plot===p.id)){
                    band.y=y+.62;
                    g.tween(band).to({y},.32,'quadOut');
                    g.burst(p.x,y,p.z,{color:0xffcb75,count:8});
                }
                bands.push(band);
            }
            let link=linked.get(p.id);
            if((tower.boost??0)>0 && !link){
                const ring=at(statusMark(g,'linked'),p.x,.28,p.z);
                const pulse=g.sphere(.085,0xe1ef9c);
                pulse.glow=.56;
                link={ring,pulse};linked.set(p.id,link);
            }
            if(link){
                link.ring.visible=(tower.boost??0)>0;
                link.ring.rotationY=-t*18;
                link.ring.scale=1+.035*Math.sin(t*3);
                const source=r.towers.find(ally=>{
                    if(typeById.get(ally.type)?.attack!=='aura' || !link.ring.visible)return false;
                    const rank=effectiveRank(c,ally,r.research);
                    const origin=plotById.get(ally.plot)!;
                    return rank.boost===tower.boost && Math.hypot(origin.x-p.x,origin.z-p.z)<=rank.range;
                });
                link.pulse.visible=!!source;
                if(source){
                    const origin=plotById.get(source.plot)!;
                    const u=(t*.76+c.plots.indexOf(p)*.19)%1;
                    at(link.pulse,origin.x+(p.x-origin.x)*u,2.03-.75*u+.15*Math.sin(u*Math.PI),origin.z+(p.z-origin.z)*u);
                }
            }
            const clear=clearsWhale(p.x,p.z);
            b.visible=clear;
            const top=crowns.get(p.id);
            if(top)top.visible=clear;
            for(const band of bands)band.visible=clear;
            if(!clear && link){link.ring.visible=false;link.pulse.visible=false;}
        }
        for (const f of r.foes) {
            if(c.enemies[f.type].boss)continue;
            let b = foes.get(f.id);
            if (!b) {
                const skin=c.enemies[f.type].skin;
                const special=['healer','shield','cloak'].includes(skin);
                b = w.slot3d('enemy-' + skin, { id: 'foe-' + f.id, label: c.enemies[f.type][w.language], width: special?1.75:1.1, height: 1.35, depth: special?2.35:2, fallback: () => special?specialist(g,skin):m.creature(g, skin) });
                foes.set(f.id, b);
                b.scale=f.scale??1;
            }
            const species=c.enemies[f.type], step=Math.sin(f.travel*5);
            // Siblings share their mother's path distance. Draw them side by side inside the road.
            const shoulder=(f.scale??1)<1 ? (f.id%2 ? -.39 : .39) : 0;
            const heading=f.yaw*Math.PI/180;
            const bodyX=f.x+Math.cos(heading)*shoulder, bodyZ=f.z-Math.sin(heading)*shoulder;
            const air=species.airborne===true;
            at(b, bodyX, air ? .17+(species.height??1.5)+.13*Math.sin(t*4+f.id) : .17+.055*Math.abs(step), bodyZ);
            b.rotationY = f.yaw;
            b.rotationZ = air ? -8*Math.sin(t*4+f.id) : -step*3;
            const blow = struck.get(f.id);
            if (blow) {
                // The body banks away and plants its feet on the same moving path.
                const u = Math.min(1,(t - blow.time) / .32);
                if (calm || u >= 1) struck.delete(f.id);
                else {
                    const weight = Math.sin(Math.PI * Math.sqrt(u));
                    b.x += .14 * blow.x * weight;
                    b.z += .14 * blow.z * weight;
                    b.y += .22 * weight;
                    b.rotationZ += blow.side * 24 * weight;
                }
            }
            specialists.draw(f,b,t,species.skin);
            const elevation=air?.57:.13;
            const shadowScale=(f.scale??1)*(air?1.23:species.skin==='armor'||species.skin==='shield'?1.10:.85);
            (air?wingShadows:footShadows).place(bodyX+shadowX*elevation,bodyZ+shadowZ*elevation,heading,shadowScale);
            let mark=frost.get(f.id);
            const frozen=f.slows?.some(s=>s.remaining>0 && s.strength>0);
            if(frozen && !mark){
                mark=statusMark(g,'frost');
                frost.set(f.id,mark);
            }
            if(mark){
                mark.visible=!!frozen;
                at(mark,bodyX,.215,bodyZ);
                mark.rotationY=t*15;
                mark.scale=(f.scale??1)*(1+.09*Math.sin(t*8));
            }
        }
        footShadows.finish();
        wingShadows.finish();
        liveArrows.clear();
        for (const a of r.arrows) {
            liveArrows.add(a.id);
            let b = arrows.get(a.id);
            if (!b) {
                b = w.slot3d('shot-arrow', { id: 'bolt-' + a.id, width: .12, height: .12, depth: .68, fallback: () => m.bolt(g) });
                arrows.set(a.id, b);
            }
            at(b, a.x, a.y, a.z);
            const f = liveFoes.get(a.target);
            if (f) {
                b.rotationY = Math.atan2(f.x - a.x, f.z - a.z) * 180 / Math.PI;
                b.rotationX = -Math.atan2(a.y-.65-(c.enemies[f.type].height??0), Math.hypot(f.x - a.x, f.z - a.z)) * 180 / Math.PI;
            }
        }
        ordnance(r,c,dt,events,volley?.kind==='chain'?volley.id:undefined);
        for (const e of events) {
            specialists.event(e,foes);
            if (e.kind === 'shoot' && !calm) charge.set(e.plot!, 1);
            const raised = !calm && (e.kind === 'build' || e.kind === 'upgrade' || e.kind === 'crown') && plotById.get(e.plot!);
            if (raised) {
                soft.flash(raised.x, 1.35, raised.z, 4.4, 0xffc662, .95, .5);
                soft.flash(raised.x, .2, raised.z, 6, 0xffb14e, .7, .6, true);
            }
            if (e.kind === 'shoot') {
                const b = crowns.get(e.plot!) ?? towers.get(e.plot!);
                if (b) {
                    w.act(b, 'attack');
                    if (mortars.has(e.plot!)) continue;
                    if(r.towers.find(tower=>tower.plot===e.plot)?.branch==='mist'){
                        g.tween(b).to({scaleX:1.24,scaleZ:1.24,scaleY:.79},.075).to({scaleX:1,scaleZ:1,scaleY:1},.14);
                    }else g.tween(b).to({ scaleZ: .91 }, .045).to({ scaleZ: 1 }, .1);
                }
            }
            if (e.kind === 'hit' || e.kind === 'die') {
                const b = foes.get(e.id!);
                if (b)
                    w.act(b, e.kind);
                const blast = b && !calm && e.sourceId !== undefined
                    ? events.find(f => f.kind === 'impact' && f.id === e.sourceId) : undefined;
                if (blast && e.kind === 'hit' && liveFoes.has(e.id!)) {
                    struck.set(e.id!, {time:t, ...shellResponse(b,blast)});
                }
                if (!blast || e.kind === 'die') {
                    g.burst(e.x!, e.kind === 'die' ? .45 : .75, e.z!, {
                        color: e.kind === 'die' ? 0xd39761 : 0xffe4a1, count: blast ? 3 : e.kind === 'die' ? 8 : 4
                    });
                }
                if (e.kind === 'die' && b) {
                    if ((e.amount ?? 0) >= 6)
                        g.hitStop(.035);
                    foes.delete(e.id!);
                    struck.delete(e.id!);
                    if (blast) {
                        // Defeated units have left the run. Use the contact position,
                        // preserving the side-by-side lanes of split offspring.
                        if (b.scale === 1) at(b,e.x!,b.y,e.z!);
                        const {side,x,z} = shellResponse(b,blast);
                        g.tween(b).to({ x:b.x+.22*x, y:b.y+.32, z:b.z+.22*z, rotationZ:side*38 }, .10, 'quadOut')
                            .to({ y:.18, scale:.05, rotationZ:side*106 }, .18, 'quadIn').call(() => g.remove(b));
                    } else g.tween(b).to({ scale: .05, rotationZ: -68 }, .16, 'quadOut').call(() => g.remove(b));
                }
            }
            if (e.kind === 'leak') {
                if ((e.amount ?? 0) > 1)
                    g.hitStop(.04);
                w.act(core, 'hit');
                if (!calm) g.shake(.17, .16);
                if (!calm) g.flash(0x983d36, .1);
            }
            if (e.kind === 'split')g.burst(e.x!,.62,e.z!,{color:0xe5a5cd,count:9});
        }
        for (const [id, b] of foes)
            if (!liveFoes.has(id)) {
                g.remove(b);
                struck.delete(id);
                foes.delete(id);
            }
        for (const [id, b] of arrows)
            if (!liveArrows.has(id)) {
                g.remove(b);
                arrows.delete(id);
            }
        for(const [id,b] of frost)if(!foes.has(id)){g.remove(b);frost.delete(id);}
        specialists.clean(foes);
        soft.end(dt);
    }
    draw(0);
    if(title)prepareHarbour(g);
    return { draw, plots, core, frame:()=>drawnFrame, pick:(x:number,y:number)=>pickFramePlot(drawnFrame,c.plots,x,y,c.level.lens) };
}
