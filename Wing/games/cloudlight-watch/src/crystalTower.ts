import { Object3D, type PlayThing3D } from '@egret/3d';
import type { Game } from './data.ts';
import { defineModel } from './kit/model3d.ts';
import { carved, type V } from './carving.ts';

const bronze=0xb56733, brass=0xf1ac43, gilt=0xffdc80;
const dark=0x193457, celadon=0x39a8a5, porcelain=0xfff1d7;
const turn=Math.PI*2;

function dais(low:boolean){
    return defineModel(low?'crystal-low':'crystal',m=>{
        // Fixed ten-sided plinth. Two deep reveals separate the brass and glaze.
        const band=(name:string,y:number,r:number,top:number,h:number,color:number)=>
            m.taper(r,top,h,color,10).at(0,y+h/2,0).name(name);
        band('keel',0,.987,1.063,.164,dark);
        band('shoe',.151,1.075,1.044,.099,bronze);
        band('porcelain-step',.243,1.048,.943,.101,porcelain);
        band('glaze',.336,.949,.872,.121,celadon);
        band('inset',.448,.847,.761,.083,dark);
        band('gold-lip',.514,.829,.78,.082,brass);
        band('pool',.589,.737,.744,.027,0x125574);
        band('lens',.608,.431,.364,.093,0x86eff0);
        band('light-well',.695,.292,.195,.069,gilt);
        m.ring(10,.955,i=>m.box(.122,.128,.15,i%2?brass:bronze)
            .turn(-26).at(0,.341,0).name('clasp'));
        if(!low)m.ring(10,.566,()=>m.box(.075,.034,.146,gilt).at(0,.617,0).name('dial'));
    });
}

function amber(low:boolean){
    return carved(low?'crystal-heart-low':'crystal-heart',p=>{
        // The same six corners run through all cuts. A broken girdle of
        // small triangles keeps one bright face at every orbit angle.
        const vertex=(i:number,r:number,y:number):V=>[Math.sin(i*turn/6)*r,y,Math.cos(i*turn/6)*r];
        const foot:V=[0,-.784,0], tip:V=[0,.852,0];
        for(let i=0;i<6;i++){
            const a=vertex(i,.441,-.199),b=vertex(i+1,.441,-.199);
            const c=vertex(i,.493,.215),d=vertex(i+1,.493,.215);
            const mid=vertex(i+.5,.482,.015);
            const e=vertex(i+.5,.272,.579),prev=vertex(i-.5,.272,.579);
            p.facet(foot,b,a,i%2?0xf2751d:0xff9c17).name('pavilion');
            p.facet(a,b,mid,0xff9f14).name('girdle');
            p.facet(b,d,mid,i%2?0xffcf34:0xff890e).name('table');
            p.facet(d,c,mid,i%2?0xffdc55:0xffed90).name('table');
            p.facet(c,a,mid,0xffb626).name('table');
            p.facet(c,d,e,0xffce44).name('shoulder');
            p.facet(prev,c,e,i%2?0xfff2a2:0xffde50).name('shoulder');
            p.facet(prev,e,tip,0xfff0a1).name('crown');
            if(!low || i%2===0){
                p.m.limb(c,a,.016,0xfff9bf,{end:.009,sides:4}).name('flash');
                p.m.limb(c,e,.018,0xffffde,{end:.008,sides:4}).name('glint');
            }
        }
    },{floats:true});
}

function vane(low:boolean){
    return carved(low?'porcelain-fin-low':'porcelain-fin',p=>{
        // Each vane grows from a horizontal pin. The ridge shifts to one
        // side of the leading edge like the long fins on the mother whale.
        const ribs=[
            [0,0,0,.117,.095],[.046,.21,.093,.159,.113],
            [.106,.43,.173,.229,.152],[.197,.677,.23,.254,.152],
            [.281,.917,.249,.18,.103],[.268,1.24,.106,.012,.022]
        ];
        const strip=([x,y,z,w,d]:number[]):V[]=>[
            [x-w,y,z],[x-w*.65,y,z+d*.77],[x+w*.137,y,z+d],
            [x+w,y,z],[x+w*.19,y,z-d],[x-w*.67,y,z-d*.65]
        ];
        let a=strip(ribs[0]);
        for(let j=1;j<ribs.length;j++){
            const b=strip(ribs[j]);
            for(let i=0;i<6;i++){
                const k=(i+1)%6;
                const color=j===1 ? bronze : j===2 ? brass :
                    [brass,0xfffbdd,porcelain,0xfffcdf,0x9fe0dd,brass][i];
                p.facet(a[i],a[k],b[k],color).name('quill');
                p.facet(b[k],b[i],a[i],color).name('quill');
            }
            if(!low && j>=2)p.m.limb(a[2],b[2],.017,gilt,{sides:4}).name('spine');
            a=b;
        }
        for(let i=1;i<5;i++)p.facet(a[0],a[i],a[i+1],gilt).name('nib');
        p.m.limb([-.184,0,0],[.184,0,0],.122,bronze,{sides:8}).name('pivot');
        for(const s of [-1,1]){
            p.m.limb([s*.16,0,0],[s*.211,0,0],.088,gilt,{sides:8}).name('rivet');
        }
        // A shorter trailing feather leaves a V of sky at the end.
        const A:V=[.056,.372,.209],B:V=[-.062,.653,.246];
        const C:V=[-.209,.946,.167],D:V=[.144,.807,.273],E:V=[.013,.664,.328];
        p.facet(A,B,E,0x63abae).name('barb');
        p.facet(B,C,E,porcelain).name('barb');
        p.facet(C,D,E,0xc9f4ef).name('barb');
        p.facet(D,A,E,0x8dd3ce).name('barb');
        p.facet(A,D,B,bronze).name('barb-back');
        p.facet(B,D,C,gilt).name('barb-back');
    },{floats:true});
}

type Rig={heart:Object3D;vanes:Object3D[];opening:number;hit:number};
const crystals=new WeakMap<Object3D,Rig>();

export function crystalTower(g:Game){
    const low=g.app.quality==='low';
    const root=dais(low).object();
    // Leave the adjacent site cross clear in the default deployment frame.
    root.setScale(.862,.875,.862);
    const heart=root.addChild(amber(low).object());
    heart.setPosition(0,1.62,0);
    const leaf=vane(low);
    const vanes=[0,1,2].map(i=>{
        const hinge=root.addChild(new Object3D());
        hinge.setRotation(0,turn*i/3+.39,0);
        const blade=hinge.addChild(leaf.object());
        blade.setPosition(0,.598,.568);
        return blade;
    });
    crystals.set(root,{heart,vanes,opening:.61,hit:0});
    return g.add(root);
}

// Keep the slot root grounded. Replaced files still receive the original
// whole-object motion in world.ts, and never acquire the procedural rig.
export function poseCrystal(core:PlayThing3D,t:number,dt:number,calm:boolean,title:boolean,march:boolean,hit:boolean){
    const rig=crystals.get(core.node);
    if(!rig || !core.node.visible)return false;
    const target=title ? .74:march?1:.22;
    rig.opening=calm ? target : target+(rig.opening-target)*Math.exp(-dt*6);
    rig.hit=calm?0:hit?1:Math.max(0,rig.hit-2.45*dt);
    const breathe=calm?0:Math.sin(2*t);
    const lift=.076*rig.opening-.068*rig.hit+.038*breathe;
    rig.heart.setPosition(0,1.593+lift,0);
    rig.heart.setRotation(0,calm ? .38:t*.52+.38,0);
    const spread=-.121+.464*rig.opening-.168*rig.hit+.051*breathe;
    for(const blade of rig.vanes)blade.setRotation(spread,0,0);
    return true;
}
