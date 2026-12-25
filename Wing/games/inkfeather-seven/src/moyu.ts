// SPDX-License-Identifier: Apache-2.0
// Moyu, a calligraphic egret: a white neck in one breath, ink wings in single presses of a brush, jade ribbons.
// The neck and the ribbons are the engine's soft sweeps (`sdfSweep`), every plume is a `bristle` from ink-surface.ts.
// All of it is vertex colour: no external mesh, no picture to load.
import { sdfEllipsoid, sdfPattern, sdfSweep, sdfUnion } from '@egret/3d';
import { defineModel, type ModelBuilder } from './kit/model3d.ts';
import { bristle, mix, wash } from './ink-surface.ts';
type Vec3 = [number,number,number];

const sides = [-1,1] as const;
const pearl=0xf3f1e8, paper=0xfffdf6, moon=0xc3d0d1, fog=0x7f9195;
const jade=0x55d8c6, lake=0x14807a, night=0x18222a, ink=0x0b1116, slate=0x3d4c56;
const across:Vec3=[1,0,0];
const sin=Math.sin;
const on=(a:Vec3,b:Vec3,k:number):Vec3=>[a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];

/** A point on the smooth curve through a row of points, `t` from 0 at the first to 1 at the last. */
function curve(row:readonly Vec3[],t:number):Vec3 {
  const k=Math.min(.99999,Math.max(0,t))*(row.length-1), i=Math.floor(k), f=k-i;
  const [a,b,c,d]=[row[Math.max(0,i-1)],row[i],row[i+1],row[Math.min(row.length-1,i+2)]];
  return [0,1,2].map(n=>.5*(2*b[n]+(c[n]-a[n])*f+(2*a[n]-5*b[n]+4*c[n]-d[n])*f*f+(3*b[n]-a[n]-3*c[n]+d[n])*f*f*f)) as Vec3;
}

/** Ink that dries towards its end: most bristles stay dark, a few run pale and let the paper through, and the bristle
 * at one edge is always a little lighter, so that each feather is told from the next. */
const dryInk=(deep:number,pale:number,share=.3)=>(t:number,u:number,own:number)=>
  u>.7 ? mix(deep,pale,(.20+.45*own)*(.45+.55*t)) :
    mix(deep,own<share ? pale : mix(deep,pale,.22),own<share ? .25+.75*t : .15+.5*t*t);
/** White plumes greying where they thin out. */
const plume=(tip:number)=>(t:number,_u:number,own:number)=>mix(own>.72 ? moon : paper,tip,.75*t*t);

function head(m:ModelBuilder,sash:number) {
  // One line from the breast to the crown. The radius is the pressure of the brush, the colours are its load of ink.
  m.sculpt(sdfUnion([
    sdfSweep([[0,1.12,.02],[0,1.32,.25],[-.02,1.52,.45],[-.055,1.71,.49],[-.085,1.90,.35],[-.09,2.08,.17],
      [-.05,2.26,.10],[.02,2.41,.16],[.08,2.475,.30]],[.17,.235,.178,.134,.111,.098,.095,.108,.116],
      {colors:[fog,pearl,paper,paper,pearl,moon,pearl,paper,paper]}),
    sdfEllipsoid([.110,.104,.19],{at:[.098,2.487,.37],color:paper}),
    sdfSweep([[.10,2.475,.48],[.094,2.452,.60],[.086,2.425,.74]],[.092,.062,.03],{colors:[paper,slate,ink]})
  ],{smooth:.05}),'玉颈',{resolution:44,triangles:1300});
  wash(m,'剑喙',[[.094,2.452,.58,0,0],[.09,2.438,.66,.05,.052],[.072,2.386,.92,.034,.038],[.03,2.302,1.27,.018,.022],
    [-.022,2.214,1.62,0,0]],across,8,(_t,_u,v)=>mix(ink,slate,Math.max(0,v)),0);
  for(const s of sides) {
    // One long stroke starts on the bill, runs under the eye and leaves by the nape.
    bristle(m,'墨眼线',[.094+s*.048,2.448,.70],[.05+s*.120,2.50,-.06],[s*.066,-.016,0],[0,1,0],.030,
      dryInk(ink,slate,.2),{face:[s,.15,0],bristles:3,root:.25,spread:.1,arch:.2});
    m.ball(.043,0xf0b02c,1).at(.098+s*.100,2.508,.440).scale(.5,1,1.2).name('鎏金眼');
    m.ball(.022,ink,1).at(.098+s*.117,2.509,.450).name('瞳');
    m.ball(.008,paper,0).at(.098+s*.136,2.520,.460).name('眼中天光');
    bristle(m,'眼先一点青',[.094+s*.050,2.472,.62],[.094+s*.104,2.476,.50],[s*.010,.004,0],[0,1,0],.018,
      ()=>sash,{face:[s,.1,0],bristles:1,root:.5,spread:.4});
  }
  // The crown streams back as if into wind: two long white plumes at the middle, short inked ones beside them.
  for(let i=0;i<7;i++) {
    const l=(i-3)/3, inked=i===1 || i===5, far=inked ? 1.12 : (i%2 ? .80 : 1.08)*(1-.34*Math.abs(l));
    bristle(m,'风冠 '+i,[.095+.06*l,2.578-.04*Math.abs(l),.36],[.03+.26*l,2.47-.16*Math.abs(l)+.06*sin(i*2.4),.34-1.15*far],
      [.05*l,.17-.05*Math.abs(l),.02],across,inked ? .021 : .036,inked ? ()=>night : plume(slate),
      {bristles:3,part:.4,dry:.35,spread:.4,root:.6,grain:0,seed:i});
  }
}

/** A silk ribbon through a few points: flat, a little twisted, drawn to a point at both ends. */
function ribbon(m:ModelBuilder,label:string,row:readonly Vec3[],width:number,color:number) {
  const steps=14;
  wash(m,label,Array.from({length:steps+1},(_,i)=>{
    const t=i/steps, [x,y,z]=curve(row,t), w=i===0 || i===steps ? 0 : width*Math.min(1,.45+t*4)*(1-t**4)*(.86+.14*sin(t*11));
    return [x,y,z,w,w*.16] as [number,number,number,number,number];
  }),[1,.35,0],6,(t,u,v)=>mix(lake,color,.80+.24*sin(t*13+.6)+.16*u+.16*v),0);
}

function mantle(m:ModelBuilder,sash:number) {
  // White where the neck comes down, ink below the waist: the coat itself is only strokes hung on this.
  m.sculpt(sdfPattern(sdfUnion([sdfEllipsoid([.265,.27,.30],{at:[0,1.27,.07]}),
    sdfEllipsoid([.20,.20,.40],{at:[0,1.13,-.24],rotation:[.42,0,0]})],{smooth:.14,color:paper}),
    {kind:'gradient',color:ink,axis:'y',from:1.20,to:.98}),'鹭身',{resolution:32,triangles:520});
  for(const s of sides) {
    // Breast plumes hang from the neck and open towards the shoulder.
    for(let i=0;i<5;i++) {
      const t=i/4;
      bristle(m,'胸前蓑羽 '+i,[s*(.03+.06*t),1.57-.02*t,.545-.10*t],[s*(.04+.27*t),.80+.24*t,.33-.20*t],
        [s*.06,.02,.17-.06*t],[1,0,-s*.5*t],.078,plume(moon),
        {face:[s*.4*t,.1,1],bristles:4,part:.40,dry:.52,spread:.55,root:.55,grain:0,seed:20+i+s});
    }
    // The coat: three long torn presses a side, a paler one showing under them.
    for(let i=0;i<4;i++) {
      const t=i/3, under=i===1;
      bristle(m,'墨衣长摆 '+i,[s*(.07+.17*t),1.40-.05*t,-.16+.24*t],
        [s*(.13+.60*t),.36+.26*t+(under ? -.10 : 0),-1.52+1.02*t*t],[s*.12,.06,-.16],[1,.1*s,.55*s*t],.215-.02*t,
        under ? dryInk(slate,moon,.35) : dryInk(ink,fog,.22),
        {face:[s*(.2+.6*t),.55,-.8],bristles:6,part:.5,dry:.42,spread:.85,root:.62,arch:.6,seed:31+i*3+s});
    }
    m.articulated(s<0?'step-left':'step-right',[s*.128,.886,-.17],()=>{
      m.limb([s*.109,.94,-.19],[s*.186,.621,-.177],.115,night,{end:.045,sides:8}).name('腿羽');
      m.limb([s*.186,.623,-.177],[s*.158,.074,s*.075],.036,ink,{end:.022,sides:7}).name('跗骨');
      for(const j of [-1,0,1,2])m.limb([s*.158,.074,s*.075],[s*.16+(j===2?0:.129*j),.018,
        s*.075+(j===2?-.109:.285-.065*Math.abs(j))],.022,night,{end:.006,sides:5}).name('趾');
    });
  }
  // Aigrettes: the loose white plumes an egret grows on its back. They cross the black coat towards the camera.
  for(let i=0;i<9;i++) {
    const l=(i-4)/4, far=1-.36*Math.abs(l)-.10*(i%2);
    bristle(m,'背上蓑羽 '+i,[.15*l,1.60-.05*Math.abs(l),.03],[.50*l+.04*sin(i*4),1.13-.46*far+.05*sin(i*5),-.30-1.00*far],
      [.06*l,.17,-.10],across,.062,plume(moon),{face:[.3*l,1,-.5],bristles:4,part:.36,dry:.5,spread:.62,root:.7,grain:0,seed:50+i});
  }
  m.articulated('ink-streamers',[0,1.256,-.51],()=>{
    for(const s of sides) for(let i=0;i<3;i++) {
      const l=i/2;
      bristle(m,'长墨尾 '+i,[s*(.05+.06*l),1.24,-.42],[s*(.10+.34*l),.52+.13*l,-2.05+.55*l],[s*.06,.10,-.10],[1,.2*s,0],
        .125-.02*l,dryInk(ink,i===1 ? moon : fog,.3),{face:[s*.2,1,-.3],bristles:5,part:.5,dry:.4,spread:.5,root:.5,seed:70+i*2+s});
    }
    m.ball(.062,sash,1).scale(1.25,.8,.8).at(0,1.35,-.40).name('青绦结');
    ribbon(m,'长青绦',[[.03,1.34,-.36],[.17,1.36,-.70],[.29,1.20,-1.04],[.21,1.03,-1.44],[.33,1.05,-1.84],[.60,.93,-2.18],[.66,.78,-2.66]],.072,sash);
    ribbon(m,'短青绦',[[-.03,1.34,-.36],[-.17,1.29,-.74],[-.33,1.24,-1.10],[-.33,1.02,-1.48],[-.20,.88,-1.80],[-.36,.80,-2.24]],.066,sash);
  });
}

/** A wing is an arm and what hangs from it. `t` runs from the shoulder to the tip of the hand. */
function wing(m:ModelBuilder,s:number,outer:boolean) {
  const p=(x:number,y:number,z:number):Vec3=>[x*s,y,z];
  // Shoulder, elbow, wrist, hand: the bend at the wrist is what makes a wing of a fan.
  const arm:Vec3[]=[p(.14,1.36,.05),p(.50,1.53,-.10),p(.88,1.76,-.07),p(1.22,1.93,.02),p(1.60,2.06,-.05),p(1.94,2.10,-.21)];
  const ends:Vec3[]=[p(.30,1.03,-.96),p(.56,.99,-1.13),p(.90,.98,-1.27),p(1.30,1.04,-1.34),p(1.76,1.17,-1.32),
    p(2.20,1.38,-1.21),p(2.58,1.66,-1.00),p(2.80,1.95,-.72),p(2.78,2.20,-.46),p(2.52,2.33,-.27)];
  const up=(t:number):Vec3=>[-.35*s*(1-.6*t),1,.12];
  const span=(t:number):Vec3=>{ const a=curve(arm,t-.03), b=curve(arm,t+.03); return on(b,a,-1); };
  const quills=19, inner=11;
  for(let i=outer?inner:0;i<(outer?quills:inner);i++) {
    const q=i/(quills-1), hand=i>=inner, t=.05+.93*q**1.08;
    const a=curve(arm,t), b=curve(ends,q+.012*sin(i*5.3)), lift=.006*i;
    // The hand's quills stand apart like fingers. Those of the arm close into one dark sail.
    bristle(m,(hand?'初级飞羽 ':'次级飞羽 ')+i,on(a,up(t),lift),on(b,up(t),lift),p(.03-.10*q,.13-.10*q,-.02),
      span(t),hand ? .092-.012*(q-.6) : .128,dryInk(i%4===2 ? night : ink,i%3===0 ? moon : fog,.24),
      {face:up(t),bristles:5,part:hand ? .60 : .66,dry:hand ? .34 : .26,spread:hand ? .16 : .34,root:.42,arch:.7,roll:-s*.10,seed:100+i});
  }
  // Coverts: a second, shorter press over the roots, its bristles ending in broken white.
  const rows=13;
  for(let i=outer?8:0;i<(outer?rows:8);i++) {
    const q=i/(rows-1), t=.03+.92*q, a=curve(arm,t), far=curve(ends,q), reach=.50-.10*q+.05*sin(i*3.1);
    const b:Vec3=[a[0]+(far[0]-a[0])*reach,a[1]+(far[1]-a[1])*reach+.02,a[2]+(far[2]-a[2])*reach];
    bristle(m,'覆羽 '+i,on(a,up(t),.045),on(b,up(t),.05),p(.02,.07,0),span(t),.118-.03*q,dryInk(night,i%2 ? moon : fog,.36),
      {face:up(t),bristles:4,part:.5,dry:.42,spread:.5,root:.6,arch:.8,roll:-s*.12,seed:140+i});
  }
  // The shoulder is white in long strokes along the arm. They break up over the ink before they reach the wrist.
  const swoosh=outer ? [] : [0,1,2,3,4,5];
  for(const i of swoosh) {
    const from=.01+.045*i, to=.44+.075*i-.05*(i%2), back=.03+.055*i;
    const a=on(curve(arm,from),[-.02*s,-.02,-1],back*.8), b=on(curve(arm,to),[0,-.26,-1],back*1.35);
    bristle(m,'肩上白锋 '+i,on(a,up(from),.10-.006*i),on(b,up(to),.075),p(.0,.10,.03),[0,.25,1],.092-.006*i,
      plume(i>3 ? slate : fog),{face:up(from),bristles:5,part:.42,dry:.55,spread:.5,root:.55,arch:.8,grain:0,seed:170+i});
  }
  const bone=(outer ? [.60,.72,.86,1] : [0,.12,.28,.45,.66]).map((t,i,all)=>{
    const [x,y,z]=curve(arm,t), r=(i===0 || i===all.length-1) ? 0 : .062-.042*t;
    return [x+up(t)[0]*.03,y+.03,z+.012,r,r*.8] as [number,number,number,number,number];
  });
  wash(m,'翼骨一笔',bone,[0,0,1],7,t=>outer ? mix(slate,ink,t*1.6) : mix(paper,moon,t),0);
}

export function moyuPlumage(snow:boolean) {
  const sash=snow ? 0x7fc3f0 : jade;
  return defineModel(snow?'moyu-snow-plumage':'hero-moyu',m=>{
    mantle(m,sash);
    m.articulated('ink-nape',[0,1.283,.223],()=>head(m,sash));
    for (const s of sides) {
      m.articulated(s<0?'pinion-left':'pinion-right',[s*.19,1.25,-.06],()=>wing(m,s,false));
      m.articulated(s<0?'quills-left':'quills-right',[s*1.205,1.87,-.036],()=>wing(m,s,true));
    }
    m.all().ground();
  },{shade:.10,brush:true,budget:12500});
}
