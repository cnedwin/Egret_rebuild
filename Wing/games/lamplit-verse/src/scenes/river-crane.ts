import type { PlayGame, Sprite } from '@egret/2d';
import { inkBranch } from './ink-branch.ts';
import { fine, plain } from './pen.ts';

const ink=0x172b30, slate=0x435355, gold=0xc28b4f, pearl=0xfffae9, shade=0xd6bd91;
const radians=Math.PI/180;

/** A smaller, folded silhouette in the margin. The feet stay planted on
 * the same stroke that puts out leaves. Positive X points towards the poem. `smooth` is for the one that stands large
 * beside the preview: it costs four times the triangles, which a small one that flutters by need not. */
export function writingCrane(game: PlayGame, parent: Sprite, x: number, y: number, size: number, smooth=false) {
  const pen=smooth ? fine : plain;
  const root=game.sprite(undefined,parent);
  root.x=x;root.y=y;root.scaleX=size;root.scaleY=Math.abs(size);
  root.touchEnabled=root.touchChildren=false;
  const branch=inkBranch(game,root,47,0,1,smooth);
  const perch=game.sprite(pen(g=>{
    g.beginFill(0x91613e).moveTo(0,4).lineTo(16,-2).lineTo(31,0)
      .lineTo(52,-2).lineTo(38,2).lineTo(14,3).endFill()
      .beginFill(0xf3c674).moveTo(0,1).lineTo(17,-3).lineTo(26,-1)
      .lineTo(55,-2).lineTo(36,1).lineTo(16,-1).endFill()
      .lineStyle(1.5,0xedbe78).moveTo(24,-11).lineTo(23,-7).lineTo(24,-1)
      .lineTo(28,-1).moveTo(29,-11).lineTo(30,-6).lineTo(29,0).lineTo(33,0);
  }),root);
  const chest=game.sprite(pen(g=>{
    g.lineStyle(1,ink).beginFill(shade).moveTo(-13,-1)
      .curveTo(1,-11,11,-3).curveTo(13,6,2,7).curveTo(-5,8,-13,-1).endFill()
      .lineStyle().beginFill(pearl).moveTo(-7,0).curveTo(2,-9,11,-3)
      .curveTo(10,5,0,5).endFill();
  }),perch);
  chest.x=25;chest.y=-15;
  const wing=game.sprite(pen(g=>{
    g.beginFill(0x101d25).moveTo(6,-2).curveTo(-14,-10,-24,4)
      .lineTo(-18,3).lineTo(-22,7).lineTo(-16,6).lineTo(-17,9)
      .curveTo(-2,8,6,-2).endFill()
      .beginFill(0xd6b985).moveTo(7,-2).curveTo(-5,-12,-21,2)
      .lineTo(-12,1).lineTo(-16,5).curveTo(-3,5,7,-2).endFill()
      .beginFill(pearl).moveTo(8,-2).curveTo(-4,-13,-21,1)
      .lineTo(-9,-2).lineTo(-14,2).lineTo(-5,0)
      .curveTo(-7,3,0,4).curveTo(5,3,8,-2).endFill();
  }),chest);
  const neck=game.sprite(pen(g=>{
    g.beginFill(0x111e21).moveTo(-1,5).curveTo(11,1,7,-9)
      .curveTo(5,-22,17,-20).curveTo(25,-20,23,-15)
      .curveTo(10,-17,13,-8).curveTo(16,2,4,5).endFill()
      .beginFill(pearl).moveTo(-4,2).curveTo(6,2,5,-9)
      .curveTo(3,-21,18,-20).lineTo(18,-17)
      .curveTo(7,-18,9,-9).curveTo(12,2,2,5).endFill()
      .beginFill(0xe94926).moveTo(12,-19).curveTo(17,-25,23,-19).endFill()
      .beginFill(0xffca63).moveTo(22,-18).lineTo(36,-14).lineTo(22,-15).endFill()
      .beginFill(pearl).drawCircle(19.5,-17.5,1.25).endFill();
  }),chest);
  neck.x=6;
  const silk=game.sprite(pen(g=>{
    g.lineStyle(1.5,0xeb6542).moveTo(0,0).curveTo(-9,5,-5,12).lineStyle()
      .beginFill(0xf49959).moveTo(-5,10).lineTo(-2,15).lineTo(-7,15).endFill();
  }),neck);
  silk.x=35;silk.y=-14;
  let count=0, age=1, lift=false;
  let oldWing=0, oldNeck=0, oldSilk=0, oldY=chest.y;
  perch.visible=false;
  function gesture(raising: boolean) {
    // A new note can arrive before the previous bow has resolved.
    oldWing=wing.rotation; oldNeck=neck.rotation;
    oldSilk=silk.rotation; oldY=chest.y;
    age=0; lift=raising;
  }
  function set(slips: readonly {id:string;season:string}[]) {
    count=slips.length;
    perch.visible=count>0;
    if(branch.set(slips))gesture(false);
  }
  function tick(dt: number, calm: boolean) {
    branch.tick(dt,calm);
    if(!count || age===1)return;
    age=calm?1:Math.min(1,age+dt/.4);
    const bow=Math.sin(age*Math.PI*1.45)*(1-age)**1.5;
    const lag=Math.sin(age*Math.PI*2)*(1-age);
    const blend=Math.min(1,age*5);
    const tilt=(count<3?13:2)+(lift?-12:32)*bow;
    chest.y=oldY+(-15+(lift?-2:2)*bow-oldY)*blend;
    wing.rotation=oldWing+((lift?36:14)*lag+(count>=3?9:0)-oldWing)*blend;
    neck.rotation=oldNeck+(tilt-oldNeck)*blend;
    silk.rotation=oldSilk+(-tilt+34*lag-oldSilk)*blend;
  }
  return {root,set,tick, rustle(){gesture(true);branch.rustle();}};
}

/** In the folio the crane is only 70 units high. Group the primaries into
 * large broken fans and keep the long dark throat legible against the sun. */
export function riverCrane(game: PlayGame, paper: Sprite) {
  const bird=game.sprite(undefined,paper);
  bird.touchChildren=bird.touchEnabled=false;

  const legs=game.sprite(g=>{
    g.lineStyle(1.7,ink).moveTo(-18,4).lineTo(-52,9).lineTo(-78,10)
      .moveTo(-21,6).lineTo(-49,12).lineTo(-74,15).lineStyle()
      .beginFill(ink).drawCircle(-52,9,1.55).drawCircle(-49,12,1.5)
      .moveTo(-77,9).lineTo(-87,9).lineTo(-79,10).lineTo(-86,12).lineTo(-76,11)
      .moveTo(-73,14).lineTo(-83,15).lineTo(-76,16).lineTo(-82,18).lineTo(-72,16).endFill();
  },bird);
  const far=game.sprite(g=>{
    g.beginFill(ink).moveTo(-13,1).curveTo(-2,-27,24,-37)
      .lineTo(45,-41).lineTo(32,-34).lineTo(43,-36).lineTo(27,-26)
      .lineTo(38,-30).curveTo(31,-22,18,-18).lineTo(27,-21)
      .curveTo(15,-9,2,2).endFill()
      .beginFill(0xc5ac84).moveTo(-12,0).curveTo(-2,-29,34,-37)
      .lineTo(22,-29).lineTo(30,-32).lineTo(15,-21).lineTo(23,-24)
      .curveTo(15,-10,3,2).endFill()
      .beginFill(0xffedc4).moveTo(-11,-1).curveTo(-2,-29,35,-37)
      .curveTo(21,-32,10,-20).lineTo(17,-24).curveTo(6,-12,1,-2).endFill()
      .lineStyle(1,gold).moveTo(0,-5).curveTo(6,-18,26,-31)
      .moveTo(8,-10).lineTo(20,-22).lineStyle();
  },bird);
  game.sprite(g=>{
    g.beginFill(ink).moveTo(-6,-8).curveTo(-36,-9,-58,6)
      .lineTo(-40,4).lineTo(-53,10).lineTo(-33,8).lineTo(-42,13)
      .curveTo(-24,12,-8,8).endFill()
      .beginFill(slate).moveTo(-16,-5).curveTo(-36,-5,-49,4).lineTo(-19,0).endFill()
      .lineStyle(1.2,0x714e36).beginFill(0xe5cfaa).moveTo(-46,-1)
      .curveTo(-14,-15,4,-7).curveTo(14,-3,17,4)
      .curveTo(4,17,-28,6).lineTo(-37,6).lineTo(-31,3).lineTo(-46,-1).endFill()
      .lineStyle().beginFill(pearl).moveTo(-43,-1).curveTo(-2,-18,15,3)
      .curveTo(9,9,-14,5).lineTo(-8,7).lineTo(-29,2).lineTo(-23,1).endFill();
  },bird);

  const neck=game.sprite(g=>{
    // The neck pivots inside the breast. Crown, eye and upper mandible share its axis.
    g.beginFill(ink).moveTo(4,-5).curveTo(19,2,34,-11)
      .curveTo(47,-25,58,-16).curveTo(62,-10,52,-10)
      .curveTo(45,-10,37,-3).curveTo(18,11,7,8).endFill()
      .beginFill(pearl).moveTo(0,-6).curveTo(19,1,35,-13)
      .curveTo(47,-23,57,-16).lineTo(46,-15)
      .curveTo(38,-11,33,-5).curveTo(18,7,2,6).endFill()
      .beginFill(0xf1ce8b).moveTo(34,-10).curveTo(42,-21,56,-16)
      .curveTo(44,-17,34,-10).endFill()
      .beginFill(0xbb281c).moveTo(41,-16).curveTo(48,-25,58,-16)
      .curveTo(51,-18,41,-16).endFill()
      .beginFill(ink).moveTo(46,-14).lineTo(57,-16).lineTo(81,-12)
      .lineTo(55,-11).endFill()
      .beginFill(0xe4ab54).moveTo(56,-15).lineTo(80,-12).lineTo(58,-13).endFill()
      .beginFill(0xffdf82).drawCircle(53,-14,1.8).endFill()
      .beginFill(ink).drawCircle(53.4,-14.2,1.1).endFill();
  },bird);

  const wing=game.sprite(g=>{
    g.beginFill(ink).moveTo(8,4).curveTo(-11,5,-33,-4)
      .lineTo(-26,-5).lineTo(-45,-10).lineTo(-35,-11).lineTo(-51,-17)
      .curveTo(-37,-29,-17,-25).curveTo(-1,-15,8,4).endFill()
      .beginFill(slate).moveTo(-12,-4).lineTo(-42,-12).lineTo(-18,-10).endFill()
      .beginFill(shade).moveTo(8,5).curveTo(-16,3,-41,-18)
      .lineTo(-27,-26).curveTo(-4,-20,8,5).endFill();
  },bird);
  wing.x=-4;wing.y=-2;
  const fan=game.sprite(g=>{
    g.lineStyle(1.1,0x755439).beginFill(pearl)
      .moveTo(5,9).curveTo(7,-13,-24,-30).curveTo(-23,-24,-15,-18)
      .curveTo(-26,-27,-37,-28).curveTo(-33,-21,-22,-16)
      .curveTo(-34,-22,-46,-21).curveTo(-40,-13,-26,-10)
      .lineTo(-42,-13).curveTo(-26,4,-4,9).lineTo(5,9).endFill().lineStyle()
      .beginFill(ink).moveTo(-9,-5).curveTo(-26,-14,-46,-20)
      .curveTo(-40,-12,-26,-10).curveTo(-40,-16,-50,-13)
      .curveTo(-44,-8,-28,-6).curveTo(-36,-8,-44,-5)
      .curveTo(-31,2,-4,6).endFill()
      .beginFill(slate).moveTo(-45,-13).lineTo(-18,-6).curveTo(-25,-10,-45,-13).endFill()
      .beginFill(shade).moveTo(-25,-11).lineTo(-15,-5).lineTo(-29,-7)
      .curveTo(-15,4,3,6).lineTo(-10,-5).endFill()
      .beginFill(0xe3bf87).moveTo(-22,-27).curveTo(-12,-21,-4,-8)
      .curveTo(-6,-15,-22,-27).moveTo(-33,-26).curveTo(-17,-21,-7,-10)
      .curveTo(-12,-18,-33,-26).moveTo(-36,-19).curveTo(-17,-15,-5,-5)
      .curveTo(-16,-16,-36,-19).endFill()
      .beginFill(pearl).moveTo(5,5).curveTo(-14,1,-26,-8).lineTo(-14,-8)
      .curveTo(-25,-11,-28,-16).lineTo(-9,-10).lineTo(-15,-19)
      .curveTo(-2,-15,5,5).endFill();
  },wing);
  fan.x=-22;fan.y=-19;
  game.sprite(g=>{
    g.lineStyle(1.15,0x886540).moveTo(8,3).curveTo(-1,-19,-23,-26)
      .lineStyle().beginFill(pearl).moveTo(8,5).curveTo(0,-18,-24,-26)
      .lineTo(-19,-18).lineTo(-32,-24).lineTo(-22,-14).lineTo(-36,-19)
      .curveTo(-28,-8,-8,2).lineTo(-13,1).curveTo(-2,7,8,5).endFill();
    // Gild the folded edges with one broad wash and a row of small coverts.
    for(const [x,y,w] of [[-17,-21,14],[-23,-19,16],[-28,-16,17],[-27,-12,15],[-19,-10,15]]) {
      g.beginFill(0xcf9956,.85).moveTo(x,y).curveTo(x+1,y+7,x+w,y+10)
        .curveTo(x+6,y+5,x,y).endFill()
        .beginFill(pearl).moveTo(x,y).curveTo(x+5,y+7,x+w,y+9)
        .curveTo(x+10,y+1,x,y).endFill();
    }
    g.beginFill(shade).moveTo(-13,-14).curveTo(-1,-10,5,3)
      .curveTo(-1,-7,-13,-14).endFill()
      .beginFill(pearl).moveTo(7,5).curveTo(6,1,-9,-4).curveTo(-3,6,7,5).endFill();
  },wing);

  const silk=game.sprite(g=>{
    g.lineStyle(1.5,0xab4d27).moveTo(0,0).curveTo(36,11,85,-26)
      .lineStyle(1,0xffedac).moveTo(0,-1).curveTo(36,10,85,-27);
  },bird);
  const thread=game.sprite(g=>{
    g.lineStyle(1.65,0xaf281e).moveTo(0,0).curveTo(-2,12,-15,15)
      .curveTo(-25,18,-24,24).lineStyle()
      .beginFill(0xb3361c).moveTo(0,0).curveTo(0,-8,6,-5)
      .curveTo(9,0,0,0).endFill()
      .beginFill(0xffdf8c).drawCircle(3,-3,1.15).endFill();
  },bird);
  const knot=game.sprite(g=>{
    g.beginFill(0xaf2a1b).moveTo(0,-3).lineTo(3,0).lineTo(0,3).lineTo(-3,0).endFill()
      .beginFill(0xc6381d).moveTo(0,1).lineTo(4,10).lineTo(0,8)
      .lineTo(-4,10).endFill().beginFill(0xffdb82).drawCircle(0,0,1.25).endFill();
  },thread);
  knot.x=-24;knot.y=24;

  // The downstroke precedes the rise of the breast. Flight feathers, feet and
  // knot lag behind, then a last shallow check leaves a still reading pose.
  return (t: number, rest: number) => {
    const beat=Math.sin(t*Math.PI);
    const drift=1-(1-rest)**3;
    const brake=Math.sin(rest*Math.PI*2)*(1-rest)**2;
    const rise=Math.sin(Math.PI*t*t*(2-t));
    bird.x=-75+330*t+300*t**3*(1-t)+17*drift;
    bird.y=332-7*rise-5*brake;
    wing.rotation=-1-30*beat-20*(1-drift)+9*brake;
    fan.rotation=9*Math.sin(t*Math.PI*2)+16*brake;
    // Foreshorten instead of sweeping the far primaries through the throat.
    far.rotation=2+6*beat+3*(1-drift)+10*brake;
    far.scaleX=1-.34*beat-.07*(1-drift);
    far.scaleY=1-.12*beat-.09*(1-drift)-.22*brake;
    legs.rotation=3*rise-5*brake;
    neck.rotation=2-5*rise-3*drift+5*brake;
    const a=neck.rotation*radians;
    thread.x=silk.x=80*Math.cos(a)+12*Math.sin(a);
    thread.y=silk.y=80*Math.sin(a)-12*Math.cos(a);
    thread.rotation=18*beat+10*(1-drift)-11*brake;
    knot.rotation=14*Math.sin(t*Math.PI*2)-30*brake;
    silk.scaleX=(10+430*t-bird.x-silk.x)/85;
    silk.alpha=Math.min(1,8*(1-t));
  };
}
