import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { lamplight, softSpot } from './softLight.ts';

// Only the bundled Cen illustration has a matching joint layout. Keep custom
// skins, hot replacements and the other two keepers on Wing's slot player.
async function builtInPortrait(source: string, signal: AbortSignal) {
  try {
    if (!source.startsWith('data:') && new URL(source, document.baseURI).origin !== location.origin) return false;
    const data = new Uint8Array(await (await fetch(source, {signal})).arrayBuffer());
    return data.length === 202448 &&
      (data.reduce((n, b) => Math.imul(n ^ b, 16777619), 2166136261) >>> 0) === 2999239048;
  } catch { return false; }
}

export function lampwright(game: PlayGame, wing: WingContext, layer: Sprite, original: Sprite) {
  const source = wing.asset('hero-cen'), scope = wing.scenes.scope;
  const request = new AbortController();
  scope.use({dispose:() => request.abort()});
  const ink = 0x091622, boot = 0x432322, coat = 0xf2941b, sun = 0xffda58, brass = 0xef9b43;
  const salt = 0x8afff6, scarlet = 0xd63921;
  function joint(parent: Sprite, name: string, x: number, y: number) {
    const node = game.sprite(undefined, parent);
    Object.assign(node, {name: 'fog-' + name});
    node.x = x;
    node.y = y;
    node.touchEnabled = false;
    return node;
  }
  function cut(node: Sprite, color: number, xy: number[], edge = 0) {
    const p = node.graphics.lineStyle(edge, ink).beginFill(color).moveTo(xy[0], xy[1]);
    for (let i = 2; i < xy.length; i += 2) p.lineTo(xy[i], xy[i+1]);
    p.lineTo(xy[0], xy[1]).endFill().lineStyle();
  }
  const root = joint(layer, 'rig', 0, 0);
  root.visible = false;
  root.scaleX = root.scaleY = .71;
  let stock = false;
  const ready = source ? builtInPortrait(source,request.signal).then(ok => {
    stock = ok && scope.state === 'open' && source === wing.asset('hero-cen');
  }) : Promise.resolve();
  // Feet cross the water line at opposite phases. The two wakes are
  // drawn behind the boots, not in front of a contact or a pickup.
  const steps = [-1, 1].map(side => {
    const ring = joint(root,'foam-' + side,0,25);
    ring.graphics.lineStyle(1.8,0x98e8ec).drawArc(0,0,12,.15,2.6).endFill()
      .lineStyle(1.3,0xffda96).drawArc(0,0,17,2.4,3.35).endFill();
    return ring;
  });
  const hips = joint(root, 'hips', 0, 0);
  const cape = joint(hips, 'cape', -7, -13);
  cut(cape, 0x984721, [0,0,-17,14,-36,22,-21,23,-26,30,-8,25,7,29,10,12], 2);
  cut(cape, coat, [0,0,-17,14,-34,22,-16,20,-19,25,2,16]);
  cut(cape, sun, [-5,8,-19,17,-30,21,-18,19]);
  cape.graphics.lineStyle(1.4,0xffeb9d).drawArc(-9,23,5,Math.PI,2*Math.PI)
    .drawArc(1,23,5,Math.PI,2*Math.PI).endFill().lineStyle();
  function leg(side: number) {
    const near = side > 0;
    const thigh = joint(hips, near?'thigh':'rear-thigh', side*5, 0);
    cut(thigh, near?0x294859:ink, [-6,-4,6,-4,6,11,1,14,-5,11],2);
    const shin = joint(thigh, near?'shin':'rear-shin',0,10);
    cut(shin,near?boot:ink,[-5,-2,4,-2,4,8,11,11,10,15,-6,15],2);
    cut(shin, brass,[-5,0,5,0,5,3,-5,3]);
    cut(shin,0xb45a2a,[-5,11,9,12,9,14,-5,14]);
    return {thigh,shin};
  }
  const far = leg(-1), near = leg(1);
  const chest = joint(hips, 'chest', 0, 1);
  const sleeve = joint(chest,'outer-sleeve',5,-15);
  cut(sleeve, 0x8b4319,[-4,-3,9,-4,18,4,16,10,0,8],2);
  cut(chest,coat,[-13,-18,5,-23,12,-12,11,0,16,8,2,6,-2,9,-18,5,-11,-5],2);
  cut(chest,sun,[-6,-16,5,-19,9,-9,5,-3,-6,-7]);
  cut(chest,boot,[-12,-19,-7,-20,9,-6,10,-1]);
  cut(chest,ink,[-12,-4,11,-4,11,0,-12,0]);
  chest.graphics.beginFill(brass).drawRect(3,-5,6,6).endFill();
  const spool = joint(chest,'spool',-13,-10);
  spool.graphics.lineStyle(2.8,ink).beginFill(0x713221).drawCircle(0,0,12).endFill()
    .lineStyle(2,brass).drawCircle(0,0,9).endFill().lineStyle(2,sun).drawArc(0,0,11,3.4,5.5).endFill()
    .lineStyle().beginFill(salt).drawCircle(0,0,4).endFill();
  for(let i=0;i<6;i++){
    const theta=i*Math.PI/3, x=Math.cos(theta), y=Math.sin(theta);
    spool.graphics.lineStyle(1.5,brass).moveTo(4*x,4*y).lineTo(9*x,9*y).endFill();
  }
  const scarf = joint(chest,'streamer',-6,-22);
  cut(scarf,scarlet,[0,-3,-12,-6,-23,-2,-22,3,-12,1,0,5],1.3);
  const tip = joint(scarf,'streamer-tip',-21,0);
  cut(tip,0xff5632,[1,-3,-10,-2,-21,-6,-16,0,-20,3,-6,5,1,2],1.2);
  cut(tip,0xffb743,[-18,-4,-8,0,0,-1,-9,1]);
  const head = joint(chest,'hood',3,-23);
  cut(head,ink,[-13,-12,12,-13,12,-5,7,3,-5,4,-16,-1]);
  cut(head,coat,[-22,-3,-17,-11,-6,-23,-1,-24,7,-15,20,-9,21,-5,3,-7,-8,0,-9,5,-19,1],2);
  cut(head,sun,[-21,-4,-8,-19,-3,-22,3,-15,19,-8,1,-10,-9,-6]);
  cut(head,0xb04c1b,[-14,-6,-5,-19,-8,-8]);
  cut(head,0xffe8a0,[-5,-22,-2,-23,7,-14,18,-10,5,-13]);
  head.graphics.lineStyle(1.5,ink).beginFill(salt).drawCircle(11,-4,4).drawCircle(2,-3,5).endFill()
    .lineStyle().beginFill(0xf5ffff).drawCircle(1,-5,2).endFill();
  cut(head,scarlet,[-10,0,5,3,10,0,9,5,-7,7,-13,4],1);
  cut(head,0x854423,[-9,-7,3,-11,19,-8,23,-5,7,-8,-5,-6]);
  cut(head,0xffec99,[-9,-8,2,-12,21,-8,23,-6,2,-10]);
  // Salt-stiffened hood: a dark leeward fold, a copper keeper and a
  // double pennant mounted at the seam. Leave the goggle line clear.
  cut(head,0x77342a,[-21,-4,-14,-5,-8,-9,-10,1,-16,2]);
  cut(head,brass,[-20,-6,-14,-7,-8,-10,-12,-5,-19,-2]);
  const pennant = joint(head,'hood-tie',-15,-10);
  cut(pennant,0x0b5364,[1,-1,-11,-6,-22,-5,-15,-1,-23,1,-10,3,1,2],1.6);
  cut(pennant,salt,[-2,-1,-14,-4,-18,-4,-13,-2,-4,1]);
  head.graphics.lineStyle(1,ink).beginFill(sun).drawCircle(-14,-9,3).endFill();
  const arm = joint(chest,'elbow',1,-14);
  cut(arm,coat,[-5,-5,7,-5,14,0,12,9,0,8,-4,6],1.6);
  cut(arm,sun,[-3,-4,5,-4,13,0,1,1]);
  const hand = joint(arm,'wrist',11,3);
  cut(hand,boot,[-2,-4,12,-5,16,-2,13,3,0,5],1.6);
  cut(hand,brass,[0,-4,4,-4,5,4,2,4]);
  const lamp = joint(hand,'lamp',13,0);
  const halo = joint(lamp,'halo',0,12);
  const flame = joint(lamp,'wick',0,15);
  const cage = joint(lamp,'crown',0,0);
  softSpot(game,halo,lamplight,42,42,{strength:.85});
  lamp.graphics.lineStyle(1.6,ink).drawCircle(0,3,4).endFill()
    .beginFill(0xff8b0e).drawRoundRect(-6,5,12,15,4).endFill().lineStyle()
    .beginFill(0xfffbb8).drawRoundRect(-4,7,8,11,3).endFill()
    .beginFill(0x8c411c).drawRect(-7,4,14,3).drawRect(-7,18,14,3).endFill();
  cut(lamp,0xfffede,[-4,15,-2,10,1,8,1,12,4,11,2,16,-2,16]);
  cut(lamp,brass,[-9,6,-3,2,3,2,9,6],1);
  lamp.graphics.lineStyle(1.6,ink).moveTo(-6,7).lineTo(-6,17)
    .moveTo(6,7).lineTo(6,17).endFill().lineStyle()
    .beginFill(sun).drawCircle(0,23,1.9).endFill();
  // A second pivot lets the flame seek vertical while the housing swings.
  cut(flame,0xff8126,[-4,0,-5,-4,-2,-6,0,-17,4,-8,3,-6,5,-4,3,1]);
  cut(flame,0xfffce4,[-3,0,-1,-5,1,-9,3,-2,1,1]);
  cut(cage,0x673122,[-10,7,-5,2,0,0,5,2,10,7,6,8,-7,8],1.2);
  cut(cage,sun,[-9,6,-1,1,3,2,-2,5,9,6]);
  cut(cage,0x50272a,[-9,18,9,18,6,22,1,24,-4,23],1.2);
  cut(cage,brass,[-7,18,7,18,6,20,-5,20]);
  cage.graphics.lineStyle(1.4,ink).moveTo(-7,7).lineTo(-8,13).lineTo(-6,19)
    .moveTo(7,7).lineTo(8,13).lineTo(6,19).endFill();
  const drop = joint(cage,'plummet',0,23);
  cut(drop,salt,[0,-1,3,4,0,9,-3,4],1.2);
  let attack = 0, hurt = 0, floor = 0;
  return {ready, get active(){return stock;}, strike(){attack = 1;}, hurt(){hurt = 1;},
    draw(clock:number,dt:number,distance:number,walk:number,down:boolean,lift=0,litAge=Infinity) {
      if (stock && source !== wing.asset('hero-cen')) stock = false;
      root.visible = stock;
      original.visible = !stock;
      if (!stock) return;
      // Drive stance from actual travel. Hits and pauses cannot slide the feet.
      const calm = game.reducedMotion, phase = distance / 6;
      const pace = Math.sin(phase)*walk, impulse = calm ? 0 : attack;
      const pain = calm ? 0 : hurt, breath = calm ? 0 : Math.sin(clock*3);
      const swing = calm ? 0 : Math.sin(clock*6)*5 + pace*14;
      // Tuck the wrist on approach, then reach past the brim. A weapon strike
      // keeps priority over this gesture and the legs keep the player's stride.
      const free = calm || down ? 0 : 1-impulse;
      const drawBack = free*Math.max(lift,1-litAge/.15);
      const reach = free*Math.max(0,Math.min(litAge/.15,(.52-litAge)/.37));
      const follow = free*Math.max(0,Math.min((litAge-.10)/.17,(.71-litAge)/.44));
      const animate = (part:typeof near, side:number) => {
        part.thigh.rotation = pace*side*38 - 8*walk;
        part.shin.rotation = 4 + Math.max(0,side*Math.cos(phase))*walk*42;
      };
      animate(near,1);animate(far,-1);
      floor += ((down ? 1 : 0)-floor)*Math.min(1,dt*14);
      root.alpha = original.alpha;
      root.rotation = -68*floor;
      root.y = 9*floor;
      hips.y = -Math.abs(pace)*2.7+pain*3;
      chest.rotation = 7*walk - impulse*15 - pain*17 + breath*1.7 - 9*drawBack + 13*reach;
      head.rotation = -chest.rotation*.55 + pace*3 - 7*impulse;
      head.y = -23 + breath*.7;
      sleeve.rotation = 30+pace*37;
      for (let i=0; i<steps.length; i++) {
        const ring=steps[i], t=(phase/6.2831853+i*.5)%1;
        ring.visible=!calm && walk>.1 && t<.48 && !down;
        if (!ring.visible) continue;
        ring.x=7-t*43;
        ring.scaleX=.38+t*2.35;
        ring.scaleY=.18+t*.64;
        ring.alpha=(1-t/.48)*walk;
      }
      pennant.rotation=8+walk*14+swing*.7-impulse*24;
      spool.rotation = calm ? 0 : distance*2+120*(1-attack)**2;
      cape.rotation = 6+walk*21+swing*.6+17*follow;
      scarf.rotation = 8+walk*10+swing*.45+21*follow;
      tip.rotation = swing-28*follow;
      arm.x = 1+5*reach;
      arm.rotation = 16 - impulse*60 - pace*14 - 26*drawBack - 73*reach;
      hand.rotation = -20 - impulse*8 + pace*19 - 47*drawBack + 36*reach;
      lamp.rotation = -arm.rotation-hand.rotation-chest.rotation+swing*.65+impulse*16;
      const pendulum = calm ? 0 : Math.sin((1-attack)*2*Math.PI)*impulse;
      const sway = 19*(follow-reach);
      lamp.rotation += pendulum*33+sway;
      drop.rotation = -swing*.48 - pendulum*38 - sway*1.6;
      flame.scaleY = .78 + impulse*.74 + breath*.1 + .62*drawBack;
      flame.rotation = -swing*.55 - pendulum*22 - sway;
      halo.scaleX = halo.scaleY = 1+breath*.08+impulse*.62+.58*drawBack;
      attack = Math.max(0,attack-dt/.24);
      hurt = Math.max(0,hurt-dt/.19);
      return flame;
    }};
}

// One short-lived mark per contact group. Chain hits never multiply camera motion.
export function contactInk(game:PlayGame,layer:Sprite) {
  const sparks = game.sprite(g=>{
    for (let i=0;i<7;i++){
      const angle = i*2*Math.PI/7, x=Math.cos(angle), y=Math.sin(angle), tip=i%2?14:23;
      g.beginFill(i%2?0x82faff:0xffe090).moveTo(x*2,y*2).lineTo(x*7-y*2,y*7+x*2)
        .lineTo(x*tip,y*tip).lineTo(x*7+y*2,y*7-x*2).lineTo(x*2,y*2).endFill();
    }
    g.beginFill(0xfffdeb).drawCircle(0,0,4).endFill();
  },layer);
  Object.assign(sparks,{name:'fog-impact'});
  sparks.visible=false;
  let age=1,freeze=-1;
  return {
    hit(x:number,y:number,clock:number) {
      if (game.reducedMotion || age<.095) return;
      sparks.x=x;sparks.y=y-7;
      sparks.rotation=(clock*149)%360;
      age=0;
      if(clock-freeze>.42){
        game.hitStop(.018);
        freeze=clock;
      }
    },
    paint(dt:number) {
      sparks.visible=age<.16 && !game.reducedMotion;
      if (!sparks.visible) return;
      const f=age/.16;
      sparks.scaleX=sparks.scaleY=.55+1.1*f;
      sparks.alpha=1-f*f;
      age+=dt;
    }
  };
}

// Keep the rising damage label away from the keeper's face and raised lamp.
// All values are stage coordinates, including the camera-relative hit point.
export function damageLabelX(x:number, y:number, heroX:number, heroY:number, width:number):number {
  if(Math.abs(x-heroX)>=58 || y<heroY-92 || y>heroY+32) return x;
  const side=x<heroX?-1:1;
  const target=heroX+side*58;
  return target>=22 && target<=width-22 ? target : heroX-side*58;
}
