import type { Game } from './data.ts';
import {createStandardMaterial3D} from '@egret/3d';
import { effect } from './modelEffects.ts';
import { forwardModel, jewel } from './carving.ts';

type V=[number,number,number];
const ghost = createStandardMaterial3D({
    vertexColors:true,flatShading:true,side:'double',alphaMode:'blend',opacity:.62,depthWrite:false
});

export function specialist(g:Game,id:string) {
    return forwardModel('enemy-'+id,p=>{
        if(id==='healer'){
            const belly=p.gem([0,.48,.07],[.20,.25,.69],0x446b60).name('abdomen');
            jewel(p.m,[.23,.21,.25],0x79a67a).beside(belly,'back',{y:.20}).sink(.175).name('head');
            p.pair(()=>{
                const root:V=[.10,.61,-.24],peak:V=[.69,1.24,.31],tail:V=[.53,.44,.83],point:V=[.86,.77,.41];
                p.facet(root,peak,point,0x8fd89c).name('forewing');
                p.facet(root,point,tail,0x4c897d).name('hindwing');
                p.beam(root,peak,.052,0xd1f0b1).name('vein');
                p.gem([.53,.90,.25],[.12,.18,.085],0xd5f2b4).name('wing-spot');
                p.gem([.14,.73,-.65],[.079,.081,.065],0xbef884).name('compound-eye');
                p.beam([.10,.77,-.60],[.30,1.00,-.87],.052,0xa9de91).name('antenna');
                for(const z of [-.28,.08,.43]){
                    p.beam([.12,.40,z],[.36,.25,z+.05],.068,0x978d67).name('thigh');
                    p.beam([.36,.25,z+.05],[.39,.03,z-.06],.047,0x786b51).name('shin');
                }
            });
        }else if(id==='shield'){
            const belly=p.gem([0,.43,.04],[.56,.29,.77],0x3d6768).name('body');
            jewel(p.m,[.28,.22,.36],0x678880).beside(belly,'back').sink(.038).name('head');
            p.drum([0,.53,.04],[.67,.17,.84],0xc29360,.92,8).name('bronze-rim');
            const top:V=[0,1.14,.06];
            for(let i=0;i<8;i++){
                const a=i*Math.PI/4,b=(i+1)*Math.PI/4;
                const l:V=[.64*Math.sin(a),.59,.04+.80*Math.cos(a)],r:V=[.64*Math.sin(b),.59,.04+.80*Math.cos(b)];
                const hi:V=[l[0]*.65,.94,.04+(l[2]-.04)*.65],hj:V=[r[0]*.65,.94,.04+(r[2]-.04)*.65];
                p.facet(l,r,hi,i%2?0x4a8394:0x659aa8).name('shell-lower');
                p.facet(r,hj,hi,i%2?0x94bac1:0x648fa7).name('shell-mid');
                p.facet(hi,hj,top,i%2?0x86c6cc:0xb8d8d6).name('shell-summit');
                p.gem(l,[.082,.074,.082],0xf2c177).name('rivet');
            }
            p.pair(()=>{
                p.gem([.17,.50,-.99],[.065,.052,.055],0xffd78c).name('eye');
                for(const z of [-.43,.43])p.gem([.51,.22,z],[.26,.20,.24],0x4b7469).name('flipper');
            });
        }else if(id==='cloak'){
            const body=p.gem([0,.57,.03],[.31,.32,.56],0x625179).name('body');
            const head=jewel(p.m,[.29,.31,.35],0x765e88).beside(body,'back',{y:.18}).sink(.16).name('mask');
            jewel(p.m,[.19,.16,.22],0xc3a5bd).beside(head,'back',{y:-.08}).sink(.137).name('muzzle');
            p.pair(()=>{
                p.drum([.20,1.02,-.40],[.14,.47,.16],0x886e9e,.015,3,[0,0,-.12]).name('ear');
                p.gem([.17,.81,-.72],[.081,.057,.064],0xf2e9d2).name('eye');
                for(const z of [-.31,.30])p.beam([.23,.48,z],[.27,.05,z+.09],.105,0x4c4261).name('paw');
                p.beam([.09,.60,.38],[.31,.91,.73],.22,0x6b527e).name('tail-base');
                p.beam([.31,.91,.73],[.50,.69,1.05],.23,0x9d80a8).name('tail-elbow');
                p.gem([.52,.78,1.16],[.14,.17,.28],0xb9a5c8,[-.43,.17,0]).name('tail-tip');
            });
            p.m.all().ground();
        }
    }).add(g);
}

// All three additions are spell indicators. They remain independent of replacement
// actors, so a replacement GLB cannot occlude a tell by lacking animated parts.
export function indicator(g:Game,kind:'shell'|'lanterns'|'phase'|'eyes'){
    return effect(g,'specialist-effect-'+kind,p=>{
        if(kind==='shell'){
            for(let i=0;i<6;i++){
                const a=i*Math.PI/3,b=(i+1)*Math.PI/3;
                const lo:V=[.83*Math.sin(a),.45,1.03*Math.cos(a)],hi:V=[lo[0]*.72,1.00,lo[2]*.72];
                p.beam(lo,[.83*Math.sin(b),.45,1.03*Math.cos(b)],.050,0x94eeff);
                p.beam(hi,[.60*Math.sin(b),1.00,.74*Math.cos(b)],.050,0xdbfdff);
                p.beam(lo,hi,.04,0x8bdfe9);
            }
        }else if(kind==='lanterns'){
            for(const s of [-1,1]){
                p.beam([s*.17,0,0],[s*.35,.52,.20],.062,0x96df98);
                p.gem([s*.35,.54,.20],[.12,.18,.12],0xf0ffc0);
            }
        }else if(kind==='phase'){
            // Sparse facets show where the untargetable fox is walking. The
            // gap between the separated tails reads even on the light roads.
            const mist=0x786c93;
            p.facet([0,.88,.83],[.29,.51,.49],[0,.68,-.46],mist);
            p.facet([0,.88,.83],[0,.68,-.46],[-.29,.51,.49],0x625b83);
            p.gem([0,.66,.64],[.18,.15,.26],0x77708f);
            for(const s of [-1,1]){
                p.facet([s*.14,.72,.42],[s*.24,1.04,.41],[s*.28,.61,.54],0x9b8da5);
                p.beam([s*.19,.55,.32],[s*.23,.12,.23],.063,mist);
                p.beam([s*.16,.56,-.30],[s*.23,.16,-.49],.056,mist);
                p.beam([s*.07,.61,-.33],[s*.32,.86,-.74],.105,mist);
                p.beam([s*.32,.86,-.74],[s*.50,.70,-1.12],.073,0xa998bb);
            }
        }else{
            for(const s of [-1,1])p.gem([s*.18,.81,.76],[.10,.069,.070],0xffffca);
        }
    },kind==='phase'?ghost:undefined);
}
