import { battleMotion, shellFlight } from './motion.ts';
import {createBoxGeometry3D, createStandardMaterial3D, InstancedMesh3D, Object3D, type PlayThing3D} from '@egret/3d';
import type {Game,Wing} from './data.ts';
import type {Run} from './state.ts';
import type {Content} from './content.ts';
import type {Fact} from './rules.ts';
import {shell as makeShell, frostBolt} from './models.ts';
import {ribbon, ribbonMaterial, type SoftLights} from './softLight.ts';

interface Point3 {x:number;y:number;z:number}
function stretch(body:PlayThing3D,a:Point3,b:Point3) {
    const dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z;
    body.x=(a.x+b.x)/2; body.y=(a.y+b.y)/2; body.z=(a.z+b.z)/2;
    body.scaleZ=Math.max(.001,Math.hypot(dx,dy,dz));
    if(Math.hypot(dx,dy,dz)>.0001)body.node.lookAt(b.x,b.y,b.z);
}

// Each jump still has its five bends and two widths: a white core, and round it a violet light that fades across the
// width of a ribbon. All segments of one layer fade together, so they share one draw and one material.
const arcCoreGeometry=createBoxGeometry3D({width:.067,height:.067,depth:1});
const arcWidth=1.05;
function arcLayer(g:Game,outer:boolean,capacity:number) {
    const material=outer?ribbonMaterial(0x8a5cff,1.5)
        :createStandardMaterial3D({color:0xf6f0ff,emissive:0xf6f0ff,emissiveIntensity:1.2,roughness:.75,fog:false});
    const mesh=new InstancedMesh3D(outer?ribbon:arcCoreGeometry,material,capacity);
    mesh.receiveShadow=!outer;
    mesh.frustumCulled=false;
    g.add(mesh);
    if(outer)return {mesh,fade(opacity:number){material.opacity=opacity;}};
    return {mesh,fade(opacity:number){
        const opaque=opacity>=1;
        material.opacity=opacity;
        material.depthWrite=opaque;
        material.alphaMode=opaque?'opaque':'blend';
        material.blending=opaque?'normal':'additive';
        mesh.castShadow=opaque;
        material.touch();
    }};
}

export function weaponView(g:Game,w:Wing, soft:SoftLights, muzzleAt:(x:number,z:number)=>Point3 | undefined) {
    interface ShotView {ball:PlayThing3D; tail:PlayThing3D[]; ring:PlayThing3D[]; flight:ReturnType<typeof shellFlight>}
    const shots=new Map<number,ShotView>();
    const arcLifetime=.19;
    const pose=new Object3D();
    function arcPair(capacity:number) {
        return {outer:arcLayer(g,true,capacity),core:arcLayer(g,false,capacity)};
    }
    type ArcPair=ReturnType<typeof arcPair>;
    const idleArcs:ArcPair[]=[];
    const sparks:{age:number;life:number;pair:ArcPair;bead?:PlayThing3D}[]=[];
    // Reuse the exact strip and material for each colour and width. Detached
    // strips cost no scene traversal while waiting for the next volley.
    const spare=new Map<string,PlayThing3D[]>();
    const owner=new WeakMap<PlayThing3D,PlayThing3D[]>();
    function stroke(width:number,color:number) {
        const key=width+'-'+color;
        let pool=spare.get(key);
        if(!pool){pool=[];spare.set(key,pool);}
        const strip=pool.pop();
        if(strip){
            g.scene.addChild(strip.node);
            strip.visible=true;
            strip.opacity=1;
            return strip;
        }
        const made=g.box(width,width,1,color);
        made.glow=1.3;
        owner.set(made,pool);
        return made;
    }
    function releaseStrip(thing:PlayThing3D) {
        const pool=owner.get(thing);
        if(!pool){g.remove(thing);return;}
        thing.node.removeFromParent();
        pool.push(thing);
    }
    function arc(e:Fact, targetY:number,featured:boolean,segments:number) {
        const start={x:e.fromX!,y:e.fromY!,z:e.fromZ!}, end={x:e.x!,y:targetY,z:e.z!};
        const pair=idleArcs.pop()??arcPair(Math.max(segments,battleMotion(false,false).arcSegments));
        pair.outer.mesh.visible=pair.core.mesh.visible=true;
        pair.outer.mesh.count=pair.core.mesh.count=segments;
        pair.outer.fade(.65); pair.core.fade(1);
        let prev=start;
        const dx=end.x-start.x,dz=end.z-start.z,length=Math.hypot(dx,dz)||1;
        const side=(e.id??0)%2?1:-1;
        for(let i=1;i<=segments;i++){
            const u=i/segments,offset=i===segments?0:side*(i%2?1:-1)*Math.min(.30,length*.13);
            const next={x:start.x+dx*u-dz/length*offset,y:start.y+(end.y-start.y)*u+offset*.67,z:start.z+dz*u+dx/length*offset};
            pose.setPosition((prev.x+next.x)/2,(prev.y+next.y)/2,(prev.z+next.z)/2);
            const segmentLength=Math.hypot(next.x-prev.x,next.y-prev.y,next.z-prev.z);
            pose.setScale(1,1,Math.max(.001,segmentLength));
            if(segmentLength>.0001)pose.lookAt(next.x,next.y,next.z);
            pose.updateWorldMatrix();
            pair.core.mesh.setMatrixAt(i-1,pose.matrix);
            pose.setScale(arcWidth,arcWidth,Math.max(.001,segmentLength)*1.12);
            pose.updateWorldMatrix();
            pair.outer.mesh.setMatrixAt(i-1,pose.matrix);
            prev=next;
        }
        if(segments>1){
            g.burst(end.x,end.y,end.z,{color:0xd2baff,count:5});
            soft.flash(start.x,start.y,start.z,2.3,0xa98bff,.9,.24);
            soft.flash(end.x,end.y,end.z,2.1,0xb49aff,1,.26);
        }
        let bead:PlayThing3D|undefined;
        if(featured && segments>1){
            bead=g.sphere(.14,0xfbebff,end);
            bead.glow=1.6;
        }
        sparks.push({age:0,life:featured && segments>1?1.42:arcLifetime,pair,bead});
    }
    function frost(e:Fact,targetY:number) {
        const start={x:e.fromX!,y:e.fromY!,z:e.fromZ!},end={x:e.x!,y:targetY,z:e.z!};
        const shot=w.slot3d('shot-ice',{width:.32,height:.26,depth:.96,fallback:()=>frostBolt(g)});
        shot.x=start.x;shot.y=start.y;shot.z=start.z;
        shot.rotationY=Math.atan2(end.x-start.x,end.z-start.z)*180/Math.PI;
        shot.rotationX=-Math.atan2(start.y-end.y,Math.hypot(end.x-start.x,end.z-start.z))*180/Math.PI;
        g.tween(shot).to({x:end.x,y:end.y,z:end.z},.095,'quadOut').call(()=>{
            g.burst(end.x,end.y,end.z,{color:0xb9f3ff,count:6});g.remove(shot);
            if(!battleMotion(w.settings.values.calm,g.reducedMotion).still)soft.flash(end.x,end.y,end.z,1.7,0x8fe4ff,.75,.24);
        });
    }
    function heal(e:Fact,targetY:number){
        const start={x:e.fromX!,y:1.30,z:e.fromZ!},end={x:e.x!,y:targetY,z:e.z!};
        // Gold-green beads travel up the stitch while its curved thread fades.
        let previous=start;
        const points=[start];
        for(let i=1;i<=5;i++){
            const u=i/5,next={x:start.x+(end.x-start.x)*u,y:start.y+(end.y-start.y)*u+.39*Math.sin(Math.PI*u),z:start.z+(end.z-start.z)*u};
            const thread=stroke(.060,0x80e6a7);
            stretch(thread,previous,next);thread.glow=.55;thread.opacity=.84;
            g.tween(thread).to({opacity:0},.32).call(()=>releaseStrip(thread));
            points.push(next);previous=next;
        }
        const bead=g.sphere(.13,0xecffc1,start);
        bead.glow=.77;
        const flight=g.tween(bead);
        for(const p of points.slice(1))flight.to(p,.035);
        flight.call(()=>{g.burst(end.x,end.y,end.z,{color:0xbbf697,count:6});g.remove(bead);});
    }
    return (run:Run,content:Content,dt:number,events:Fact[],featuredChain?:number)=>{
        const motion=battleMotion(w.settings.values.calm,g.reducedMotion);
        for(let i=sparks.length-1;i>=0;i--){
            const spark=sparks[i];spark.age+=dt;
            if(spark.age>=spark.life){
                spark.pair.outer.mesh.visible=spark.pair.core.mesh.visible=false;
                idleArcs.push(spark.pair);
                if(spark.bead)g.remove(spark.bead);
                sparks.splice(i,1);
            }else{
                const power=1-.90*(spark.age/spark.life)**2;
                spark.pair.outer.fade(.7*power);
                spark.pair.core.fade(power);
                if(spark.bead)spark.bead.opacity=.7*power;
            }
        }
        for(const s of run.shells){
            let view=shots.get(s.id);
            if(!view){
                const ball=w.slot3d('shot-shell',{id:'shell-'+s.id,width:.5,height:.5,depth:.5,fallback:()=>makeShell(g)});
                const tail=Array.from({length:7},(_,i)=>{
                    const flare=stroke(.065+i*.035,i<3?0xf14a20:i<6?0xff812c:0xffc467);
                    flare.glow=.34+i*.095;
                    flare.opacity=.3+i*.105;
                    return flare;
                });
                ball.scale=1.28;
                const flight = shellFlight(s,muzzleAt(s.x,s.z),motion.still);
                const flash = flight.flash;
                if (flash) {
                    g.burst(flash.x,flash.y,flash.z,{color:0xffdc94,count:5});
                    soft.flash(flash.x,flash.y,flash.z,2.4,0xffa64b,1.1,.2);
                }
                const ring=Array.from({length:12},(_,i)=>{
                    // Copper reads against sunlit paving where additive yellow washes out.
                    const a=i*Math.PI/6, b=stroke(.085,i%3===0 ? 0xb4421c : 0xff8626);
                    b.x=s.endX+s.radius*Math.cos(a); b.y=.21; b.z=s.endZ+s.radius*Math.sin(a);
                    b.glow=0; b.rotationY=-a*180/Math.PI; b.opacity=.87;
                    return b;
                });
                view={ball,tail,ring,flight};shots.set(s.id,view);
            }
            const height=w.tune('shellArc', content.tuning.shellArc),span=w.tune('shellTrail', content.tuning.shellTrail);
            const {flight}=view;
            view.ball.visible=s.age>=flight.visibleFrom;
            const head=flight.point(s.age,height);
            view.ball.x=head.x;view.ball.y=head.y;view.ball.z=head.z;view.ball.rotationX=motion.still?0:s.age*430;
            const closing = motion.still ? 1 : (s.age / s.flight) ** 2;
            view.ring.forEach((b,i) => b.scaleZ = s.radius * (i%3===0 ? .40 : .16 + .22 * closing));
            view.tail.forEach((b,i)=>{
                const end=s.age-span*(6-i)/7;
                b.visible=motion.shellTrail && end>flight.visibleFrom;
                if(b.visible)stretch(b,flight.point(end-span/7,height),flight.point(end,height));
            });
        }
        for(const [id,view] of shots)if(!run.shells.some(s=>s.id===id)){
            const impact=events.find(e=>e.kind==='impact' && e.id===id);
            g.remove(view.ball);
            for(const segment of view.tail)releaseStrip(segment);
            for(const mark of view.ring){
                if(!impact || motion.still){releaseStrip(mark);continue;}
                g.tween(mark).to({scaleZ:.02,opacity:0},.20,'quadOut').call(()=>releaseStrip(mark));
            }
            shots.delete(id);
        }
        for(const e of events){
            if(e.kind==='arc'||e.kind==='frost'||e.kind==='heal'){
                const foe=run.foes.find(f=>f.id===e.id);
                const targetY=.75+(foe ? content.enemies[foe.type].height??0 : 0);
                if(e.kind==='arc')arc(e,targetY,e.sourceId===featuredChain,motion.arcSegments);
                else if(e.kind==='frost')frost(e,targetY);
                else heal(e,targetY);
            }
            if(e.kind==='impact'){
                g.burst(e.x!,.40,e.z!,{color:0xffa247,count:motion.still?2:7});
                if(!motion.still){
                    g.shake(.065,.09);
                    soft.flash(e.x!,.62,e.z!,3.7,0xff9b3d,1.15,.26);
                    soft.flash(e.x!,.19,e.z!,5.2,0xff7a26,.8,.36,true);
                }
            }
        }
    };
}
