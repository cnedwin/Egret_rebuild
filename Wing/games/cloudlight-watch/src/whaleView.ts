import {createSphereGeometry3D,createCylinderGeometry3D,createStandardMaterial3D,InstancedMesh3D,type Geometry3D,type PlayThing3D} from '@egret/3d';
import type {Game, Wing} from './data.ts';
import type {Content} from './content.ts';
import type {Run} from './state.ts';
import type {Fact} from './rules.ts';

import {whaleHull, whaleFin, whaleRidge, whalePleats} from './whaleModels.ts';

// A lantern is only a few pixels across in the coast-wide reveal. The two
// light volumes keep their round silhouette and share one mesh per layer.
const lanternSphere=createSphereGeometry3D({radius:1,widthSegments:12,heightSegments:8});
const lanternPool=createCylinderGeometry3D({radiusTop:.97,radiusBottom:.97,height:.018,radialSegments:18});

export function shoreLights(g:Game,c:Content){
    const lamps=c.level.lamps;
    function layer(name:string,geometry:Geometry3D,color:number,intensity:number,opacity:number,y:number){
        const solid=opacity===1;
        const material=createStandardMaterial3D({color,emissive:color,emissiveIntensity:intensity,
            roughness:.75,fog:false,opacity,alphaMode:solid?'opaque':'blend',
            blending:solid?'normal':'additive',depthWrite:solid});
        const mesh=new InstancedMesh3D(geometry,material,Math.max(1,lamps.length));
        mesh.name=name;
        mesh.castShadow=solid;
        mesh.receiveShadow=true;
        mesh.visible=false;
        mesh.frustumCulled=false;
        lamps.forEach(([x,z],i)=>mesh.setTransformAt(i,[x,y,z]));
        g.add(mesh);
        return {mesh,material};
    }
    const flame=layer('岸灯灯焰',lanternSphere,0xffdf89,2.1,1,.94);
    const halo=layer('岸灯光晕',lanternSphere,0xffbe60,.82,.2,.97);
    const pool=layer('岸灯照地',lanternPool,0xf5ad55,.5,.18,.115);
    let shown=0,firstLight=0,lastFlame=-1,lastHalo=-1;
    return (lit:number,t:number,falling:boolean,calm:boolean)=>{
        if(!lit && !shown)return;
        if(lit!==shown){
            for(const {mesh} of [flame,halo,pool]){
                mesh.visible=lit>0;
                mesh.count=Math.min(lamps.length,lit);
            }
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
        const ignition=calm?0:Math.max(0,1-(t-firstLight)/.32);
        const h=.43*(.96+(calm?0:.06*Math.sin(t*3))+ignition*.64)*(.4+.6*glow);
        const r=.245*(.32+.68*glow);
        if(lit && (h!==lastHalo || r!==lastFlame || lit!==shown)){
            for(let i=0;i<lit && i<lamps.length;i++){
                const [x,z]=lamps[i];
                if(h!==lastHalo || i>=shown)halo.mesh.setTransformAt(i,[x,.97,z],undefined,h);
                if(r!==lastFlame || i>=shown)flame.mesh.setTransformAt(i,[x,.94,z],undefined,[r,1.34*r,r]);
            }
        }
        halo.material.opacity=(.20+ignition*.17)*glow;
        flame.material.emissiveIntensity=(2.1+ignition*.68)*glow;
        pool.material.opacity=.21*glow;
        lastHalo=h;lastFlame=r;shown=lit;
    };
}

export function whaleView(g:Game,w:Wing,r:Run,c:Content,harbour=false){
    function spawn(){
        const species=c.enemies[r.foes.find(f=>f.id===r.bossPose?.id)?.type] ?? Object.values(c.enemies).find(row=>row.boss)!;
        const body=w.slot3d('enemy-'+species.skin,{id:'mountain-whale',label:species[w.language],width:2.56,height:2.1,depth:5.16,fallback:()=>whaleHull(g)});
        w.tag(body,{id:'mountain-whale',label:species[w.language],role:'boss'});
        const ridges=[0,1,2].map(i=>w.slot3d('whale-ridge',{id:'whale-ridge-'+i,width:1.4,height:1.09,depth:1.19,fallback:()=>whaleRidge(g)}));
        const fins=[0,1].map(i=>w.slot3d('whale-fin',{id:'whale-fin-'+i,width:1.86,height:.30,depth:1.09,fallback:()=>whaleFin(g)}));
        const fires=[0,1,2].map(()=>{const f=g.sphere(.28,0xffc45e);f.glow=1.12;return f;});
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
        if(harbour)body.scale=body.node.visible?1:1.4;
        body.y=(harbour ? -.52 : .41)+.115*Math.sin(t*2.1)-emergence*3.2+heave+dive*.93;
        body.rotationY=pose.yaw;
        body.rotationZ=-2.8*Math.sin(t*2.15)-dive*76;
        body.rotationX=2.1*Math.sin(t*1.42+.7)-emergence*13-dive*18;
        body.node.updateWorldMatrix();
        const opened=r.bossPhase>=3;
        mount(body,pleats,0,0,0);
        // The complete mesh includes fins and ridges. Keep the removable parts
        // on the fallback until the slot has actually switched to the loaded mesh.
        const assembled=body.node.visible;
        pleats.visible=opened && assembled;
        if(opened && openTime<0)openTime=events.some(e=>e.kind==='bossRupture')?0:1;
        if(opened)openTime+=dt;
        const spine=[[1.05,1.54,.82],[.10,1.72,1.10],[-.93,1.43,.72]];
        ridges.forEach((part,i)=>{
            const [z,y,scale]=spine[i],side=i===1?1:-1;
            const a=opened?Math.max(0,Math.min(1,(openTime-i*.09)/.38)):0;
            const s=a*a*(3-2*a);
            mount(body,part,side*(s*.48+dive*.06*i),y+s*.06-dive*.09*i,z-dive*i*.08);
            part.rotationZ+=side*(-48*s-6*dive);
            part.rotationX+=i===2?-10:0;
            part.scale=scale;
            part.visible=assembled;
            const fire=fires[i];
            mount(body,fire,0,y+.26,z);
            fire.visible=a>.05;
            fire.scale=scale*a*(.92+.08*Math.sin(t*6+i));
            fire.scaleY=fire.scale*.60;
        });
        fins.forEach((part,i)=>{
            const side=i===0?-1:1;
            const flap=13*Math.sin(t*2.15+.4)-18*dive;
            mount(body,part,-side*1.53,.71+.15*Math.sin(t*2.15+.4),.42);
            part.visible=assembled;
            part.scaleX=side;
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
