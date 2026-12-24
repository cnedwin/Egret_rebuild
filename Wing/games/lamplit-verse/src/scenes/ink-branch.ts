import type { PlayGame, Sprite } from '@egret/2d';
import { fine, plain } from './pen.ts';

const gold = 0xf2cf88, bark = 0x503b2b;
type Slip = { id: string; season: string };

/** One brush study per season. The stem starts at the origin so the whole
 * spray can bend at the joint without detaching from its parent stroke. */
function foliage(g: Sprite['graphics'], season: string) {
  if (season === 'spring') {
    // A bowed willow switch with hanging, folded leaves.
    g.lineStyle(1.4,gold).moveTo(0,0).curveTo(3,-25,17,-16).lineStyle();
    for (const [x,y,w,h] of [[4,-11,-9,9],[7,-16,1,16],[11,-18,3,13],[16,-16,6,11]]) {
      g.beginFill(0x579174).moveTo(x,y).curveTo(x+w-6,y+6,x+w,y+h)
        .curveTo(x+w+2,y+4,x,y).endFill()
        .beginFill(0xd2dc91).moveTo(x,y).curveTo(x+w-2,y+5,x+w,y+h)
        .curveTo(x+w+3,y+5,x,y).endFill();
    }
    g.beginFill(0xffebac).drawCircle(11,-18,1.7).drawCircle(17,-16,1.1).endFill();
  } else if (season === 'summer') {
    // Turned lotus leaf and a three-petal cup.
    g.lineStyle(1.5,0x93b99a).moveTo(0,0).curveTo(7,-2,8,-12).moveTo(0,0)
      .lineTo(-2,-6).lineStyle().beginFill(0x418579).moveTo(-12,-7)
      .curveTo(-10,-13,0,-8).lineTo(-2,-6).lineTo(2,-7).curveTo(11,-3,5,-1)
      .curveTo(-10,-1,-12,-7).endFill()
      .beginFill(0xbad6ac).moveTo(-12,-7).curveTo(-9,-12,0,-8)
      .lineTo(-3,-7).curveTo(-7,-7,-12,-7).endFill()
      .beginFill(0xe88566).moveTo(9,-10).curveTo(2,-15,10,-24).curveTo(16,-15,9,-10).endFill()
      .beginFill(0xffd0ab).moveTo(9,-10).curveTo(2,-10,0,-19).curveTo(7,-18,9,-13)
      .curveTo(11,-17,18,-20).curveTo(17,-12,9,-10).endFill()
      .beginFill(0xfff5cd).moveTo(8,-11).curveTo(8,-16,16,-17).lineTo(8,-11).endFill()
      .beginFill(0xb94c37).drawCircle(8,-10,1.7).endFill();
  } else if (season === 'autumn') {
    // Split reed plumes, with a dry edge on the lee side.
    g.lineStyle(1.3,0xdba35e).moveTo(0,0).curveTo(2,-12,15,-19)
      .moveTo(0,0).curveTo(-4,-11,-2,-16).lineStyle()
      .beginFill(0xd27e42).moveTo(0,0).curveTo(7,-12,21,-7).curveTo(10,-8,0,0).endFill();
    for (const [x,y,w] of [[-2,-9,4],[5,-11,16]]) {
      g.beginFill(0xe7a450).moveTo(x,y).curveTo(x-2,y-8,x+w,y-12)
        .curveTo(x+w-3,y-3,x,y).endFill()
        .beginFill(0xffedbd).moveTo(x,y).curveTo(x,y-9,x+w+1,y-13)
        .lineTo(x+w*.48,y-6).lineTo(x+w*.85,y-8).lineTo(x,y).endFill();
    }
  } else {
    // Snow resting on the top planes of the bamboo.
    g.lineStyle(1.6,0x89aba1).moveTo(0,0).lineTo(6,-14).lineTo(14,-21).lineStyle()
      .beginFill(0x5b918b).moveTo(5,-11).curveTo(-4,-17,-9,-3).lineTo(5,-11)
      .curveTo(5,-20,-2,-23).lineTo(5,-11).endFill()
      .beginFill(0xaccdc2).moveTo(6,-13).curveTo(17,-16,21,-8).lineTo(6,-13)
      .curveTo(15,-10,12,2).lineTo(6,-13).endFill()
      .beginFill(0xfff6db).moveTo(6,-13).curveTo(11,-19,20,-10).lineTo(6,-13)
      .moveTo(-8,-6).curveTo(-2,-15,4,-12).lineTo(-8,-6).endFill();
  }
}

/** Painted once per changed slip. Each internode writes from the previous
 * joint, then the leaves unfurl and settle a little later than the wood. */
export function inkBranch(game: PlayGame, parent: Sprite, x: number, y: number, size: number, smooth=false) {
  const pen=smooth ? fine : plain;
  const root = game.sprite(undefined,parent);
  root.touchChildren = root.touchEnabled = false;
  root.x=x; root.y=y; root.scaleX=size; root.scaleY=Math.abs(size);
  const joints = [[0,0],[28,-6],[55,-4],[79,-10],[107,-7],[134,-11]];
  const parts: {stem: Sprite; leaves: Sprite; id: string; age: number}[] = [];
  function joint(i: number) {
    const [u,v] = joints[i], [a,b] = joints[i+1];
    const w=a-u, dy=b-v, r=3.5-i*.49;
    const stem = game.sprite(pen(g=>{
      g.beginFill(bark).moveTo(-1,r*.5).curveTo(7,2,w*.6,dy+r)
        .lineTo(w+1,dy+r*.45).lineTo(w,dy-1).lineTo(w*.52,dy)
        .curveTo(7,1,0,-r*.5).endFill()
        .beginFill(0xd5a059).moveTo(-1,0).curveTo(8,0,w*.55,dy-.8)
        .lineTo(w+3,dy-.8).lineTo(w*.53,dy+1.2).curveTo(6,2,-1,0).endFill()
        .beginFill(gold).moveTo(w-8,dy).lineTo(w+10,dy-6).lineTo(w+2,dy-.2)
        .lineTo(w+8,dy+2).lineTo(w-8,dy).drawCircle(w-3,dy-1,1.5).endFill();
    }),root);
    stem.x=u; stem.y=v;
    const leaves=game.sprite(undefined,stem);
    leaves.x=w; leaves.y=dy;
    return {stem,leaves,id:'',age:0};
  }
  function set(slips: readonly Slip[]) {
    let changed=false;
    for(let i=0;i<Math.max(parts.length,slips.length) && i<joints.length-1;i++) {
      const part=parts[i]??(parts[i]=joint(i)), slip=slips[i];
      if(!slip) {
        if(part.id)changed=true;
        part.id='';part.stem.visible=false;
        continue;
      }
      if(part.id!==slip.id) {
        changed=true;
        part.id=slip.id;
        pen(g=>foliage(g,slip.season))(part.leaves.graphics.clear());
      }
      // A reordered suffix grows from the last intact joint, even if its tip stayed put.
      if(!changed)continue;
      part.age=i?Math.min(0,parts[i-1].age-.44):0;
      part.stem.visible=false;
    }
    return changed;
  }
  let breeze=0;
  function tick(dt: number, calm: boolean) {
    breeze=calm?0:Math.max(0,breeze-dt);
    for(let i=0;i<parts.length;i++) {
      const p=parts[i];
      if(!p.id || (p.age===1 && !breeze && p.leaves.rotation===0))continue;
      p.age=calm?1:Math.min(1,p.age+dt/.32);
      if(p.age<=0)continue;
      const shoot=1-Math.max(0,1-p.age*2.3)**2;
      const open=Math.max(0,(p.age-.22)/.78);
      const fan=1-(1-open)**3;
      p.stem.visible=shoot>0;
      p.stem.scaleX=p.stem.scaleY=shoot;
      p.leaves.scaleX=p.leaves.scaleY=fan*(1+.13*Math.sin(Math.PI*open));
      p.leaves.rotation=-36*(1-fan)+8*Math.sin(Math.PI*open)
        +breeze*29*Math.sin((.46-breeze)*13-i*.48);
      if(p.age===1 && !breeze)p.leaves.rotation=0;
    }
  }
  return {root,set,tick, rustle(){ breeze=.46; }};
}

/** Both tips grow out from behind the pressed slip, never above the invitation. */
export function slipSpray(game: PlayGame, light: Sprite, season: string) {
  const stems = [-1,1].map(side=>{
    const stem=game.sprite(g=>{
      g.beginFill(0xc9924e).moveTo(0,1).curveTo(24,-18,14,-64)
        .curveTo(19,-24,0,-5).endFill()
        .lineStyle(1.2,gold).moveTo(3,-5).curveTo(19,-27,14,-64)
        .moveTo(14,-27).lineTo(21,-35).lineStyle();
      for(const [x,y] of [[9,-15],[14,-29],[16,-46]]) {
        g.beginFill(0xf5d592).moveTo(x,y).curveTo(x+9,y-2,x+12,y-11)
          .curveTo(x+1,y-6,x,y).endFill();
      }
    },light);
    stem.x=side*39;stem.y=30;stem.scaleX=side;
    const crown=game.sprite(g=>foliage(g,season),stem);
    crown.x=14;crown.y=-63;
    return stem;
  });
  light.touchEnabled=light.touchChildren=false;
  let t=0;
  return (dt:number, held:boolean, calm:boolean)=>{
    light.visible=held;
    if(!held){t=0;return;}
    t=calm?1:Math.min(1,t+dt/.26);
    for(const stem of stems) {
      stem.scaleY=1-.36*(1-t)**3;
      stem.rotation=stem.scaleX*(4*Math.sin(Math.PI*t)-6*(1-t)**2);
    }
  };
}
