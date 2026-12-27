import { stageTexture } from './curtain-art.ts';
import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { peony } from './paper-stage.ts';
import { rows } from '../content.ts';
import { heroOf } from '../data.ts';
import { canLift, castTicks, eave, pinX, pinY } from '../silk-lift.ts';
import { currentLevel, state } from '../state.ts';

interface Cut { id:string; x:number; y:number; width:number; height:number }
const clamp = (n:number) => Math.max(0, Math.min(1,n));

/** Two planes on the same cloth. The hand of the large rear print pivots at
 * the knot; the foreground thread ends at the moving brass wrist pin. */
export async function hangThread(game:PlayGame, w:WingContext, world:Sprite, flap:Sprite) {
  const level=currentLevel(), knot=eave(level);
  if (!knot) return;
  const rear=game.sprite(undefined,world);
  world.setChildIndex(rear,world.getChildIndex(flap));
  rear.x=knot.x; rear.y=knot.y;
  const pool=game.sprite(g=>g.beginRadialGradientFill(-35,35,159,[
    {offset:0,color:0xfff6ca,alpha:.98},{offset:.54,color:0xffd168,alpha:.59},
    {offset:1,color:0xef992e,alpha:0}],139).drawEllipse(-194,-104,318,278).endFill(),rear);
  const shadow=game.sprite(undefined,rear);
  const hero=heroOf(state.heroId);
  const cut=rows<Cut>(w,'shadowParts').find(r=>r.id===hero.slot);
  if (cut) {
    const lease=await stageTexture(game,w,w.asset('shadow-atlas'));
    const plate=new Bitmap(lease);
    plate.sourceRect={x:cut.x,y:cut.y,width:cut.width,height:cut.height};
    const width=hero.id==='anvil'?152:133, height=156;
    plate.scaleX=width/cut.width; plate.scaleY=height/cut.height;
    // The three cutouts extend a different hand or tool to the right.
    const hand=hero.id==='anvil'?[.89,.43]:hero.id==='reed'?[.86,.27]:[.77,.25];
    plate.x=-width*hand[0]; plate.y=-height*hand[1];
    shadow.addChild(plate);
    game.sprite(g=>g.lineStyle(2,0x2b1c24).moveTo(-width*.42,30).lineTo(-width*.94,147)
      .moveTo(0,0).lineTo(-width*.18,128),shadow);
  }
  // The pierced bud gathers at the knot and opens fully on release.
  const flower=game.sprite(undefined,rear);
  const bloom=peony(game,flower);
  // A pair of piercings at the knot keeps the pale thread readable against the hand.
  game.sprite(g=>{
    for(const d of [-1,1]){
      g.lineStyle(1.7,0x73301d,.78).moveTo(0,-13).curveTo(13*d,-27,17*d,-13)
        .curveTo(19*d,-4,10*d,-4).curveTo(6*d,-10,13*d,-11);
      g.lineStyle(1,0xffe6a4).moveTo(0,-12).curveTo(12*d,-23,16*d,-13);
    }
  },rear);
  const front=game.sprite(undefined,world);
  // The loose and taut strokes are baked once. Only the mount changes length.
  function strand(sag:number) {
    return game.sprite(g=>{
      for (const [width,color] of [[5,0x702f19],[3.2,0xe19122],[1.5,0xfff7b3]]) {
        g.lineStyle(width,color).moveTo(0,0);
        if(sag) g.curveTo(90,sag,180,0);
        else g.lineTo(180,0);
      }
    },front);
  }
  const slack=strand(46), straight=strand(0);
  const rivet=game.sprite(g=>g.lineStyle(1.6,0x612824).beginFill(0xffce62)
    .drawCircle(0,0,5).endFill().beginFill(0x9e3322).drawCircle(0,0,2).endFill(),front);
  const loop=game.sprite(g=>{
    // A red double knot, a gilded eye, and three silk tails tied to the valance.
    g.lineStyle(3,0x7a3222).moveTo(-15,38).curveTo(-3,36,0,3).curveTo(4,36,15,38);
    g.lineStyle(1.5,0xffd467).moveTo(-15,38).curveTo(-3,36,0,3).curveTo(4,36,15,38);
    for (const d of [-1,1]) {
      g.lineStyle(2.5,0x922417).moveTo(0,0).curveTo(d*26,-16,d*21,0).curveTo(d*19,12,0,0);
      g.lineStyle(1.2,0xffdc77).moveTo(0,0).curveTo(d*24,-14,d*20,0).curveTo(d*18,10,0,0);
    }
    g.lineStyle(2,0x74241d).beginFill(0xffcf5a)
      .moveTo(0,-14).lineTo(12,0).lineTo(0,14).lineTo(-12,0).lineTo(0,-14).endFill()
      .beginFill(0x8e251e).drawCircle(0,0,6).endFill()
      .beginFill(0xfff9c3).drawCircle(0,0,2.7).endFill();
    for(const d of [-1,0,1]) g.lineStyle(2,0xb4351c).moveTo(d*2,14).lineTo(d*4,d?26:32);
  },front);
  loop.x=knot.x; loop.y=knot.y;
  const gleam=game.sprite(g=>g.beginFill(0xfff8ca)
    .moveTo(0,-13).lineTo(3,-3).lineTo(11,0).lineTo(3,3).lineTo(0,13)
    .lineTo(-3,3).lineTo(-11,0).lineTo(-3,-3).lineTo(0,-13).endFill(),front);

  let released=-Infinity;
  let threadTip:Sprite|undefined, travel=0, taut=false;
  // The game still pulls on the fixed simulation pin. Once the actor has
  // posed, draw the end of the cord at the moving wrist in stage coordinates.
  function tie(pin?:{x:number;y:number}){
    if(!threadTip)return;
    const x=pin?.x ?? state.player.x+pinX, y=pin?.y ?? state.player.y+pinY;
    rivet.x=threadTip.x=x;
    rivet.y=threadTip.y=y;
    const dx=knot.x-x, dy=knot.y-y, angle=Math.atan2(dy,dx);
    threadTip.rotation=angle*180/Math.PI;
    threadTip.scaleX=Math.hypot(dx,dy)/180;
    const bow=taut?0:92*travel*(1-travel);
    gleam.x=x+dx*travel-bow*Math.sin(angle);
    gleam.y=y+dy*travel+bow*Math.cos(angle);
  }
  function update(pressingDown:boolean) {
    const p=state.player, tick=p.liftTick ?? 0, t=state.elapsed, calm=game.reducedMotion;
    const ready=!pressingDown && p.facing>0 && !p.dodgeHeld && canLift(state,level);
    const age=t-released, fade=clamp(1-age/.36);
    const shown=!!tick || ready || fade>0;
    rear.visible=shown;
    front.visible=shown || (!state.secretRouteId && Math.abs(p.x-knot.x)<580);
    loop.alpha=shown ? 1 : .74;
    slack.visible=straight.visible=rivet.visible=gleam.visible=false;
    threadTip=undefined;
    if (!shown) return 0;

    const catchUp=calm?1:clamp(tick/castTicks), held=tick>castTicks;
    const strength=tick?catchUp:fade;
    const flick=calm?0:Math.sin(t*9);
    pool.alpha=.26+strength*.73;
    shadow.alpha=ready ? .33 : .62*strength;
    shadow.x=ready||fade||calm ? 0 : (p.x-knot.x)*(1-catchUp)*.48;
    shadow.y=ready||fade||calm ? 0 : (1-catchUp)*48;
    const recoil=fade>0 ? fade*Math.sin(age*19) : 0;
    shadow.rotation=calm?0:ready?-8+flick*.74:-9+strength*17+recoil*16;
    shadow.scaleY=calm?1:1+.087*strength-.083*recoil;
    flower.visible=fade>0 || !!tick;
    if(flower.visible){
      const open=calm ? 1 : fade ? 1-.56*fade**3 : catchUp*.44;
      bloom(open);
      flower.alpha=fade || .65*catchUp;
    }
    loop.scaleX=loop.scaleY=ready?1.14+.075*flick:1;
    loop.rotation=calm?0:fade?Math.sin(age*32)*13*fade:held?-7:0;
    if (tick || ready) {
      const line=held?straight:slack;
      line.visible=rivet.visible=true;
      threadTip=line;
      taut=held;
      line.alpha=tick?1:.78;
      travel=calm ? .76 : held ? clamp((tick-castTicks)/10) : tick ? catchUp : (t*1.8)%1;
      gleam.visible=true;
      gleam.scaleX=gleam.scaleY=held?1:.68;
    }
    return held ? 1 : tick ? .22+.78*catchUp : ready ? .22 : clamp(1-age/.19);
  }
  return {update,tie,get attached(){return !!threadTip;},release(){released=state.elapsed;}};
}
