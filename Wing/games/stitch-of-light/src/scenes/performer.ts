import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { Rig, rigActor } from './puppet-rig.ts';

type Plates = ReturnType<typeof rigActor>;
type Joint = { x:number; y:number; rotation:number };
const ink=0x421919, amber=0xf8b553, silk=0xffe6a0;
const deg=Math.PI/180;

// A plate is rigid. Walk up its short chain in unscaled drawing coordinates;
// the camera, actor facing and playbill magnification all sit above this tree.
export function hinge(chain:readonly Joint[], x=0, y=0) {
  for (const link of chain) {
    const a=link.rotation*deg, c=Math.cos(a), s=Math.sin(a);
    const nx=link.x+c*x-s*y;
    y=link.y+s*x+c*y;
    x=nx;
  }
  return {x,y};
}

function bamboo(g:Graphics,heavy:boolean) {
  const w=heavy?1.45:1.08;
  g.lineStyle(w,0x341b19,.83).moveTo(0,0).lineTo(0,100);
  g.lineStyle(.44,amber,.72).moveTo(-w*.44,1).lineTo(-w*.44,100);
  g.lineStyle(2.18,ink,.9).moveTo(0,1).lineTo(0,6).moveTo(0,92).lineTo(0,99);
  g.lineStyle(1,amber).moveTo(-1,3).lineTo(1,3).moveTo(-1,94).lineTo(1,94);
}

function fasten(rod:Sprite,pin:{x:number;y:number},x:number,y:number) {
  rod.x=pin.x; rod.y=pin.y;
  rod.scaleY=Math.hypot(x-pin.x,y-pin.y)/100;
  rod.rotation=Math.atan2(pin.x-x,y-pin.y)/deg;
}

function eyelet(g:Graphics,r:number) {
  g.beginFill(ink).drawCircle(0,0,r).endFill()
    .beginFill(amber).drawCircle(0,0,.76*r).endFill()
    .beginFill(0x7c3119).drawCircle(.17,.22,.34*r).endFill()
    .beginFill(silk).drawCircle(-.27*r,-.4*r,.19*r).endFill();
}

// Two independently cut rails and three leaf veins. The spaces between
// the rails are open: the stage cloth, or the silk behind this one, shows through.
function streamer(g:Graphics,edge:number,fill:number) {
  g.lineStyle(.84,edge).beginFill(fill,.94).moveTo(1,-3)
    .curveTo(-7,-7,-17,-3).curveTo(-23,0,-32,-2)
    .curveTo(-25,4,-16,.6).curveTo(-9,-2,1,1).lineTo(1,-3).endFill();
  g.beginFill(fill,.9).moveTo(1,1).curveTo(-6,.1,-13,4)
    .curveTo(-18,8,-24,6).curveTo(-18,12,-10,6)
    .curveTo(-4,3,1,4).lineTo(1,1).endFill();
  g.lineStyle(.85,silk,.88).moveTo(-2,-2).curveTo(-7,-5,-18,-.8)
    .moveTo(-4,2).curveTo(-10,3,-15,7);
  g.lineStyle(.94,edge).moveTo(-6,-1).curveTo(-12,-1,-14,4)
    .curveTo(-9,4,-6,-1);
  g.lineStyle().beginFill(silk).drawCircle(-7,-3.5,1).drawCircle(-17,6.9,.85).endFill();
}

function sealFringe(g:Graphics) {
  for(const d of [-1,1]){
    g.lineStyle(2.3,ink).moveTo(0,0).lineTo(d*4,5).lineTo(0,10);
    g.lineStyle(1.15,amber).moveTo(0,0).lineTo(d*4,5).lineTo(0,10);
    g.lineStyle(1.6,ink).moveTo(d,10).lineTo(d*2.2,17);
    g.lineStyle(.95,amber).moveTo(d,10).lineTo(d*2.2,16);
  }
  g.lineStyle(1.7,0xba281c).moveTo(0,9).lineTo(0,18);
  g.lineStyle().beginFill(silk).drawCircle(0,5,1.45).drawCircle(0,10,1.24).endFill();
}

// The broad seal and its sleeve used to cover a crescent of missing waist.
// A pleated lining fixed at the belt keeps the two coat panels joined when raised.
export function lining(game:PlayGame,fit:Plates) {
  const hip=fit.joints.hip;
  const coat=game.sprite(g=>{
    g.lineStyle(1.3,0x261524).beginFill(0x192241)
      .moveTo(-11,-34).curveTo(-23,-25,-22,-12)
      .lineTo(-29,6).curveTo(-11,12,12,10).lineTo(14,-21)
      .lineTo(-11,-34).endFill();
    for(const x of [-26,-20,-14,-8,-2,4]){
      const u=.55*x;
      g.lineStyle(1.4,0x513632).moveTo(u,-20).lineTo(x,6);
      g.lineStyle(.78,0xe3a955).moveTo(u,-20).lineTo(x,6)
        .moveTo(x+.75,-2).lineTo(x+4,-5).lineTo(x+6,-2);
    }
    for(const dy of [0,2.3]){
      g.lineStyle(1.1,0xf6bd65).moveTo(-21,-13+dy).curveTo(-11,-9+dy,7,-8+dy);
    }
  },hip);
  hip.setChildIndex(coat,0);
}

function outfit(game:PlayGame,rig:Rig,fit:Plates) {
  const j=fit.joints, reed=rig.style==='sweep', weight=rig.style==='weight';
  if(weight)lining(game,fit);
  const sash=game.sprite(g=>{
    if(weight)sealFringe(g);
    else streamer(g,reed?0x6c371b:0x6d171d,reed?0xd47b24:0xb32d20);
  },weight?j.hand:reed?j.head:j.torso);
  // The trailing ribbons tuck under the original plate. The seal tassel hangs
  // from the wrist ring itself. The pins are drawn over, never baked into, the art.
  sash.x=weight?1:reed?-11:-9;
  sash.y=weight?1:reed?-11:-8;
  const pin=(node:Sprite,r:number)=>game.sprite(g=>eyelet(g,r),node);
  pin(j.arm,2.65); pin(j.hand,2.27);
  if(!weight)pin(j.forearm,1.85);
  const mount=reed?j.head:j.torso;
  return (sway:number,drag:number)=>{
    if(weight)sash.rotation=drag*19-(j.torso.rotation+j.arm.rotation+j.forearm.rotation+j.hand.rotation);
    else {
      // Atlas loading installs the printed plate at index zero.
      if(mount.getChildAt(0)!==sash)mount.setChildIndex(sash,0);
      sash.rotation=(reed?-17:-53)+sway*(reed?18:34)+drag*13;
    }
  };
}

export function dressLead(game:PlayGame,rig:Rig,fit:Plates) {
  const {tree,joints:j}=fit;
  const carrier=game.sprite(g=>bamboo(g,true),tree);
  const wrist=game.sprite(g=>bamboo(g,false),tree);
  tree.setChildIndex(carrier,0);
  tree.setChildIndex(wrist,1);
  const shoulder=[j.arm,j.torso,j.hip], hand=[j.hand,j.forearm,...shoulder];
  const left=[j.farFoot,j.farCalf,j.farThigh,j.hip];
  const right=[j.nearFoot,j.nearCalf,j.nearThigh,j.hip];
  const cloth=outfit(game,rig,fit);
  return (ground:boolean,sway:number,lag:number)=>{
    if(ground){
      // The two soles in the atlas end two pixels above its trim line.
      const sole=rig.style==='weight'?7.5:7.25;
      const base=Math.max(hinge(left,3,sole).y,hinge(right,4,sole).y);
      j.hip.y-=Math.min(7,Math.max(-7,base));
    }
    const pin=hinge(hand);
    const heavy=rig.style==='weight';
    fasten(carrier,hinge(shoulder),rig.width*(heavy ? .57 : -.51)-lag*5,8);
    fasten(wrist,pin,rig.width*(heavy ? -.61 : .57)+lag*10,9);
    cloth(sway,lag);
  };
}

// The bill is much larger than the moving sprite. Keep the handles on their
// two stage marks even as the puppeteer turns the figure through its bow.
export function billRods(game:PlayGame, layer:Sprite, weight:boolean) {
  const stick=()=>game.sprite(g=>{
    g.lineStyle(2.15,ink,.68).moveTo(0,0).lineTo(0,100);
    g.lineStyle(.82,amber,.9).moveTo(-.66,0).lineTo(-.66,100);
    g.lineStyle(3.05,ink,.8).moveTo(0,94).lineTo(0,100);
    g.lineStyle(1,amber).moveTo(-1.5,95).lineTo(1.5,95);
    g.lineStyle();
    eyelet(g,4);
  },layer);
  const back=stick(), wrist=stick();
  const tip=(node:Sprite)=>{
    const point=node.localToGlobal();
    return layer.globalToLocal(point.x,point.y);
  };
  let idle=false;
  return (fit?:Plates)=>{
    if(!fit?.matched){
      if(!idle){
        fasten(back,{x:-13,y:21},-74,163);
        fasten(wrist,{x:39,y:-46},82,166);
        idle=true;
      }
      return;
    }
    idle=false;
    const shoulder=tip(fit.joints.arm), hand=tip(fit.joints.hand);
    const sign=weight?-1:1;
    fasten(back,shoulder,-121*sign,163);
    fasten(wrist,hand,132*sign,166);
  };
}

// An entrance is performed on the actual eleven plates, with the feet on
// the same pegs. The two small portraits and the high-res resting print stay intact.
export function salute(fit:Plates,rig:Rig,bow:number) {
  const j=fit.joints;
  const weight=rig.style==='weight', reed=rig.style==='sweep';
  j.hip.x=fit.hip.x-bow*2;
  j.hip.y=fit.hip.y+bow*1.2;
  j.torso.rotation=bow*(weight?6:8);
  j.head.rotation=bow*(reed?11:8);
  j.arm.rotation=bow*(weight?-14:reed?-16:12);
  j.forearm.rotation=bow*(weight?17:reed?9:-19);
  j.hand.rotation=bow*(reed?9:-7);
  j.nearThigh.rotation=-bow*4;
  j.farThigh.rotation=bow*4;
  j.nearCalf.rotation=bow*4;
  j.farCalf.rotation=-bow*4;
}

export type Gesture = {
  stride:number; run:number; draw:number; release:number; lift:number; tuck:number;
  fall:number; landing:number; dodge:number; recoil:number; breath:number; reduced:boolean;
};

// A needle traces an arc with the wrist. The seal is driven from the hips.
// The reed anticipates with a high elbow and follows through on the toes.
export function leadingPose(fit:Plates,rig:Rig,pose:Gesture) {
  const j=fit.joints;
  const {stride,run,draw,release,lift,tuck,fall,landing,dodge,recoil,breath,reduced}=pose;
  const heavy=rig.style==='weight', reed=rig.style==='sweep';
  const swing=run*Math.sin(stride-.47);
  const hold=draw+release;
  j.hip.x+=release*(heavy?2:1)-draw*(heavy?3:1);
  j.torso.rotation+=swing*(heavy?2:4)-draw*(heavy?5:2)+release*(reed?5:2)
    +landing*(heavy?7:5)+tuck*3-lift*3;
  j.head.rotation+=-swing*3-landing*7+draw*6-release*4-lift*8+fall*6;
  j.arm.rotation+=tuck*(heavy?-13:-26)+fall*12-landing*12+draw*(heavy?-24:9)
    +release*(heavy?-21:reed?17:10)-lift*(heavy?12:4)+dodge*9;
  j.forearm.rotation+=tuck*(heavy?7:14)-fall*10+landing*8+release*(heavy?9:-8)
    -lift*(reed?14:6)+draw*(reed?6:-7);
  j.hand.rotation+=draw*(heavy?-6:12)+release*(heavy?12:reed?-19:-8)
    +lift*(heavy?15:-12)+tuck*5;
  if(heavy){
    // The seal's elbow sits behind the shoulder. Use the elbow for reach
    // and avoid tucking the entire upper sleeve behind the neckline.
    j.arm.rotation=Math.max(-36,Math.min(21,j.arm.rotation));
    j.forearm.rotation-=lift*12+release*9;
  }else if(!reed){
    j.arm.rotation=Math.max(-34,j.arm.rotation);
    j.hand.rotation+=lift*16;
  }
  // Move the near shin back under the robe instead of stretching the entire print.
  j.nearThigh.rotation+=dodge*8-landing*4;
  j.farCalf.rotation+=tuck*12+landing*6;
  j.farFoot.rotation+=tuck*11+lift*12;
  j.nearFoot.rotation-=tuck*7+fall*13;
  const drift=reduced?0:run*Math.sin(stride-1.06)*.44+breath*.105;
  return {
    sway:Math.min(1,run*.83+tuck*.8+lift*.62+dodge+.35*hold),
    lag:drift-.74*landing+.46*recoil-.43*draw+.63*release-.33*fall
  };
}
