import { createUnlitMaterial3D, Mesh3D } from '@egret/3d';
import type { Game } from './data.ts';
import { effect } from './modelEffects.ts';

type P = [number, number, number];
const mist = createUnlitMaterial3D({ vertexColors:true, side:'double', fog:true });

// Below the playable shelf, above the cloud sea. The six outposts share one
// static mesh with baked face colours, no shadow pass and no pick surfaces.
export function skyReefs(g:Game) {
    const reefs = effect(g,'signal-reefs',p=>{
        function outpost(x:number, y:number, z:number, size:number, turn:number, beacon:boolean) {
            const cos=Math.cos(turn), sin=Math.sin(turn);
            const point=(u:number,h:number,v:number):P=>[x+(u*cos-v*sin)*size,y+h*size,z+(u*sin+v*cos)*size];
            const shore=[[-1.7,-.27],[-.87,-1.03],[.48,-1.05],[1.61,-.33],[1.42,.48],[.37,.91],[-.97,.7]];
            const rim=shore.map(([u,v])=>point(u,0,v));
            const rock=shore.map(([u,v],i)=>point(u*.91,-.39-(i%3)*.15,v*.95));
            const root=point(-.28,-2.4,.09);
            for(let i=0;i<rim.length;i++){
                const j=(i+1)%rim.length;
                p.facet(rim[i],rim[j],point(0,.13,0),[0x779c98,0x83aba3,0x96b7a6][i%3]);
                p.facet(rim[i],rim[j],rock[i],i%2?0x688b91:0x708f96);
                p.facet(rock[i],rim[j],rock[j],i%2?0x58778e:0x62829a);
                p.facet(rock[i],rock[j],root,[0x496884,0x587893,0x6385a1][i%3]);
            }
            function spire(u:number,v:number,h:number,r:number,height:number,sun:number,shade:number) {
                const tip=point(u,h+height,v);
                for(let i=0;i<5;i++){
                    const a=i*Math.PI*.4, b=a+Math.PI*.4;
                    p.facet(point(u+r*Math.sin(a),h,v+r*Math.cos(a)),point(u+r*Math.sin(b),h,v+r*Math.cos(b)),tip,i<2?sun:shade);
                }
            }
            for(const [u,v,h] of [[-.91,-.3,.93],[-.43,-.45,1.21],[-1.23,.02,.54],[.96,.23,.76]]) {
                spire(u,v,.02,.32,h*.76,0x477d81,0x41657c);
                spire(u,v,h*.38,.235,h*.62,0x75a59b,0x547f88);
            }
            if(beacon){
                const block=(h:number,r:number,height:number,color:number)=>
                    p.box(point(.32,h,-.15),[size*r,size*height,size*r],color,[0,-turn,0]);
                block(.5,.48,1,0xb6b7a6);
                block(.95,.64,.14,0x536e89);
                block(1.16,.38,.31,0xffde88);
                spire(.32,-.15,1.29,.55,.68,0xd59574,0x926b70);
            }
            // Narrow split waterfall with a bright sunward edge.
            for(const [u,w,drop] of [[-.32,.26,2.85],[.02,.095,1.9]]){
                const lip=point(u,.01,.93);
                const end=point(u+.24,-drop,1.05);
                p.facet(lip,point(u+w,0,.93),end,0x98d4df);
                p.facet(lip,point(u-.05,0,.93),end,0xd2eeeb);
            }
        }
        outpost(-21,-5.8,.25,1.62,-.5,true);
        outpost(-20,-8.6,-10.1,1.03,.35,false);
        outpost(9.8,-6.7,-16.3,1.43,.42,true);
        outpost(19.8,-7.6,2.2,1.8,1.72,false);
        outpost(4.2,-6.1,20.4,1.46,2.96,true);
        outpost(-14,-8.2,16.5,1.38,-2.27,false);
    },mist);
    if (reefs.node instanceof Mesh3D) reefs.node.pickable=false;
}
