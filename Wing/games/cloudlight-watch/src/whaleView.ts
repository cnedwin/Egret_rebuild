import {createSphereGeometry3D,createStandardMaterial3D,InstancedMesh3D,type PlayThing3D} from '@egret/3d';
import type {Game, Wing} from './data.ts';
import type {Content} from './content.ts';
import type {Run} from './state.ts';
import type {Fact} from './rules.ts';
import type {SoftLights} from './softLight.ts';

import {whaleHull, whaleFin, whaleRidge, whalePleats, whaleLamp, saddles, swimTail} from './whaleModels.ts';

const lanternFlame=createSphereGeometry3D({radius:1,widthSegments:12,heightSegments:8});

/** The shore lanterns: a small bright flame in each, a halo in the air round it and the pool it throws on the ground. */
export function shoreLights(g:Game,c:Content,soft:SoftLights){
    const lamps=c.level.lamps;
    const material=createStandardMaterial3D({color:0xffdf89,emissive:0xffdf89,emissiveIntensity:2.1,roughness:.75,fog:false});
    const flame=new InstancedMesh3D(lanternFlame,material,Math.max(1,lamps.length));
    flame.name='岸灯灯焰';
    flame.visible=flame.frustumCulled=false;
    flame.castShadow=true;
    lamps.forEach(([x,z],i)=>flame.setTransformAt(i,[x,.94,z]));
    g.add(flame);
    let shown=0,firstLight=0,lastFlame=-1;
    return (lit:number,t:number,falling:boolean,calm:boolean)=>{
        if(!lit && !shown)return;
        if(lit!==shown){
            flame.visible=lit>0;
            flame.count=Math.min(lamps.length,lit);
        }
        if(lit>shown){
            firstLight=falling?c.rules.lightDelay:t-.30;
            if(falling)g.sfx.play('lights');
            for(let i=shown;i<lit && i<lamps.length;i++){
                const [x,z]=lamps[i];
                g.lamp(0xffba68,{x,y:1.04,z},{range:3.0,intensity:1.65});
            }
        }
        const rise=calm?1:Math.max(0,Math.min(1,(t-firstLight)/.15));
        const glow=rise*rise*(3-2*rise);
        // The lamp flares as it catches, then burns with a slow breath.
        const ignition=calm?0:Math.max(0,1-(t-firstLight)/.32);
        const r=.245*(.32+.68*glow);
        for(let i=0;i<lit && i<lamps.length;i++){
            const [x,z]=lamps[i];
            const breath=calm?1:1+.07*Math.sin(t*2.6+i*1.7);
            soft.halo(x,.97,z,(1.9+1.3*ignition)*breath,0xffb457,(.74+.7*ignition)*glow);
            soft.pool(x,z,4.1*breath,0xffa648,(.46+.4*ignition)*glow);
            if(r!==lastFlame || i>=shown)flame.setTransformAt(i,[x,.94,z],undefined,[r,1.34*r,r]);
        }
        material.emissiveIntensity=(2.1+ignition*.68)*glow;
        lastFlame=r;shown=lit;
    };
}

export function whaleView(g:Game,w:Wing,r:Run,c:Content,soft:SoftLights,harbour=false){
    function spawn(){
        const species=c.enemies[r.foes.find(f=>f.id===r.bossPose?.id)?.type] ?? Object.values(c.enemies).find(row=>row.boss)!;
        const body=w.slot3d('enemy-'+species.skin,{id:'mountain-whale',label:species[w.language],width:2.56,height:2.1,depth:5.16,fallback:()=>whaleHull(g)});
        w.tag(body,{id:'mountain-whale',label:species[w.language],role:'boss'});
        const ridges=[0,1,2].map(i=>w.slot3d('whale-ridge',{id:'whale-ridge-'+i,width:1.4,height:1.09,depth:1.19,fallback:()=>whaleRidge(g,i)}));
        const fins=[0,1].map(i=>w.slot3d('whale-fin',{id:'whale-fin-'+i,width:1.86,height:.30,depth:1.09,fallback:()=>whaleFin(g)}));
        const fires=saddles.map(()=>whaleLamp(g));
        const pleats=whalePleats(g);
        return {body,ridges,fins,fires,pleats};
    }
    const point=[0,0,0];
    // A replaced slot follows its stand-in's world coordinates. Keep these
    // actors at the scene root so both GLB and procedural versions follow.
    function mount(body:PlayThing3D,part:PlayThing3D,x:number,y:number,z:number){
        body.node.localToWorld(point,[x,y,z]);
        part.x=point[0];part.y=point[1];part.z=point[2];
        part.rotationX=body.rotationX;part.rotationY=body.rotationY;part.rotationZ=body.rotationZ;
    }
    let actor:ReturnType<typeof spawn>, openTime=-1;
    return (dt:number,t:number,events:Fact[],sweep:number,position?:{x:number;z:number})=>{
        // The harbour fly-by is cosmetic. It never spawns a foe or advances a wave.
        const calm=w.settings.values.calm || g.reducedMotion;
        if(calm)t=0;
        const pose=harbour ? {id:'harbour-whale',x:-6.5+1.4*Math.sin(.32*t),
            z:-8.8-.7*Math.sin(.32*t),yaw:110+8*Math.sin(.52*t)} :
            r.bossPose && (r.foes.find(f=>f.id===r.bossPose.id)??r.bossPose);
        if(!pose || (!harbour && (!r.bossPhase || r.bossPhase===5))){
            if(actor)for(const part of [actor.body,actor.pleats,...actor.fins,...actor.ridges,...actor.fires])part.visible=false;
            return;
        }
        actor??=spawn();
        const {body,ridges,fins,fires,pleats}=actor;
        const arrival=r.bossPhase===1, down=r.bossPhase===4;
        const u=Math.min(1,r.bossClock/sweep);
        const emergence=arrival&&!calm?1-Math.min(1,u/.72):0;
        const yaw=pose.yaw*Math.PI/180;
        const fall=down?(calm?1:Math.min(1,r.bossClock/c.rules.fallSeconds)):0;
        const dive=fall*fall*(3-2*fall);
        body.x=(position?.x??pose.x)-Math.sin(yaw)*2.5*emergence;
        body.z=(position?.z??pose.z)-Math.cos(yaw)*2.5*emergence;
        // Lift into the lethal hit, roll against the distant sky, then settle
        // onto the road. The hull and mounted fins stay above the island deck.
        const heave=fall>0?1.06*Math.sin(Math.PI*fall):0;
        const assembled=body.node.visible;
        if(harbour)body.scale=assembled?1.19:1.4;
        const scale=body.scale;
        const stroke=t*2.15;
        swimTail(body,stroke,dive,calm);
        body.y=(harbour ? -.52 : .41)+.115*Math.sin(t*2.1)-emergence*3.2+heave+dive*1.117;
        body.rotationY=pose.yaw;
        body.rotationZ=-2.8*Math.sin(stroke)*(1-dive)-dive*75;
        body.rotationX=2.1*Math.sin(t*1.42+.7)*(1-dive)-emergence*13-dive*1.5;
        body.node.updateWorldMatrix();
        const opened=r.bossPhase>=3;
        mount(body,pleats,0,0,0);
        // A complete file replacement already carries its fins and skyline.
        pleats.visible=opened && assembled;
        pleats.scale=scale;
        if(opened && openTime<0)openTime=events.some(e=>e.kind==='bossRupture')?0:1;
        if(opened)openTime+=dt;
        ridges.forEach((part,i)=>{
            const {z,y,size,side}=saddles[i];
            const a=opened ? (calm?1:Math.max(0,Math.min(1,(openTime-i*.09)/.38))) : 0;
            const s=a*a*(3-2*a);
            // Rotate each island around the outer trunnion, keeping the axle
            // seated through the full stroke, including in the falling shot.
            const angle=s*(i===1?59:64)+dive*4;
            const sin=Math.sin(angle*Math.PI/180),loss=1-Math.cos(angle*Math.PI/180);
            mount(body,part,side*size*(.545*loss-.015*sin),y+size*(.545*sin+.015*loss),z);
            part.rotationZ-=side*angle;
            part.scale=size*scale;
            part.visible=assembled;
            const fire=fires[i];
            mount(body,fire,-side*.138*size,y+.097,z);
            fire.visible=a>.05;
            fire.scale=size*scale*s*(1.11+.08*Math.sin(t*6+i));
            fire.scaleY=fire.scale*1.14;
            if(fire.visible)soft.halo(fire.x,fire.y+.25*fire.scale,fire.z,2.5*fire.scale,0xffa437,.8*s*(1-.55*dive));
        });
        fins.forEach((part,i)=>{
            const side=i===0?-1:1;
            const sweep=calm?0:Math.sin(stroke+.42+side*.24);
            const flap=(-3+16*sweep)*(1-dive)+(side<0?79:12)*dive;
            mount(body,part,-side*1.057,.916,.532);
            part.visible=assembled;
            part.scaleX=side*scale;
            part.scaleY=part.scaleZ=scale;
            part.rotationZ-=side*flap;
        });
        for(const e of events){
            if(!calm && e.kind==='hit' && e.id===pose.id)w.act(body,'hit');
            if(e.kind==='bossRupture'){
                g.burst(pose.x,body.y+1.8,pose.z,{color:0xffcb73,count:calm?2:17});
                w.act(body,'attack');
            }
            if(e.kind==='bossDown'){
                if(!calm)w.act(body,'die');
                g.burst(pose.x,body.y+1.72,pose.z,{color:0xffdb93,count:calm?2:24});
            }
        }
    };
}
