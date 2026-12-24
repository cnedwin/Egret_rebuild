import type { PlayGame, Sprite } from '@egret/2d';
import { cut } from './portrait-ink.ts';
import { fine } from './pen.ts';

const coal=0x181621,night=0x253348,iron=0x688092,sky=0xa9dcdb;
const wood=0x74332b, clay=0xc55f32, brass=0xf3ad4b, rim=0xffe4a2;
type Stroke=[number,string];

/** Small woodcuts face right in wrist space. The actor mirrors them once. */
function mount(g:PlayGame,parent:Sprite,x:number,y:number,...cuts:Stroke[]){
  const node=g.sprite(fine(p=>{for(const [color,path] of cuts)cut(p,color,path);}),parent);
  node.x=x;node.y=y;
  return node;
}

export function gateTool(g:PlayGame,hand:Sprite,id:string){
  const print=(...cuts:Stroke[])=>mount(g,hand,0,0,...cuts);
  if(id==='actor-smith'){
    // Two handles under the glove, pivot under the brass eye. The chipped
    // brow and lower tooth meet on a hot billet, not on the smith's cheek.
    const pin=g.sprite(undefined,hand);
    pin.x=24;pin.y=-9;
    const billet=mount(g,pin,24,0,
      [wood,'M -10 0 L -2 -9 L 13 -6 L 15 0 L 5 8 L -7 6 Z'],
      [0xff531a,'M -8 0 L 2 -7 L 14 -3 L 8 5 L -5 5 Z'],
      [0xffee83,'M -6 0 L 2 -6 L 13 -3 L 4 1 Z']);
    const jaw=mount(g,pin,0,0,
      [coal,'M -42 12 L -4 -4 L 7 -3 L 21 4 L 32 -1 L 29 8 L 15 12 L -4 4 L -39 18 Z'],
      [iron,'M -40 14 L 0 -1 L 20 6 L 29 2 L 25 7 L 16 9 L 0 2 Z'],
      [sky,'M 5 0 L 20 5 L 30 1 L 28 4 L 20 7 Z']);
    const brow=mount(g,pin,0,0,
      [coal,'M -39 20 L -6 0 L -7 -10 L -14 -22 L 2 -16 L 11 -25 L 13 -16 L 25 -13 L 35 -4 L 30 2 L 25 -5 L 20 -1 L 18 -6 L 9 -4 L 3 4 L -36 25 Z'],
      [brass,'M -36 20 L -3 0 L -5 -10 L -10 -18 L 2 -13 L 9 -20 L 11 -13 L 24 -10 L 32 -4 L 22 -6 L 9 -6 L 2 2 Z'],
      [night,'M -4 -13 L 7 -8 L 23 -9 L 29 -5 L 19 -6 L 10 -4 L 3 1 L -2 -2 Z'],
      [rim,'M 0 -14 L 10 -23 L 8 -15 L 21 -12 L 9 -11 Z'],
      [0xff6f2d,'M 4 -10 L 16 -9 L 9 -5 Z'],[0xfffed0,'M 6 -9 L 14 -9 L 10 -7 Z']);
    g.sprite(fine(p=>p.beginFill(coal).drawCircle(0,0,6.4).endFill()
      .beginFill(brass).drawCircle(0,0,4.7).endFill().beginFill(wood).drawCircle(0,0,2.4).endFill()
      .beginFill(rim).drawCircle(-1,-1,1.4).endFill()),pin);
    return (wind:number,hit:number,hurt:number,guard:number,trail:number)=>{
      brow.rotation=-7-21*wind+12*hit-13*hurt+7*guard;
      jaw.rotation=5+14*wind-10*hit+9*hurt-5*guard;
      billet.scaleY=1+.28*wind-.43*hit;
      billet.rotation=-8+12*trail;
      billet.alpha=.82+.18*wind;
    };
  }
  if(id==='actor-mason'){
    print([coal,'M -12 5 L 29 -16 L 36 -9 L -9 12 Z'],[brass,'M -10 7 L 30 -12 L 27 -9 Z']);
    const buckler=g.sprite(undefined,hand);
    buckler.x=35;buckler.y=-13;
    const leaves=[-1,1].map(s=>{
      const leaf=mount(g,buckler,0,0,
        [coal,'M 2 -17 L 23 -19 L 30 -25 L 28 -3 L 20 10 L 0 23 Z'],
        [clay,'M 9 -15 L 26 -20 L 25 -4 L 15 11 L 8 13 Z'],
        [brass,'M 9 -16 L 26 -20 L 22 -15 L 8 -11 Z M 13 -4 L 25 -9 L 23 -5 L 12 1 Z']);
      leaf.scaleX=s;
      return leaf;
    });
    mount(g,buckler,0,0,
      [coal,'M -21 -15 L 0 -27 L 21 -15 L 18 7 L 0 24 L -18 7 Z'],
      [brass,'M -18 -14 L 0 -23 L 18 -14 L 15 6 L 0 20 L -15 6 Z'],
      [wood,'M -16 -11 L 0 -18 L 16 -11 L 13 5 L 0 16 L -13 5 Z'],
      [night,'M -14 -10 L 0 -16 L 15 -10 L 11 5 L 0 13 L -11 5 Z'],
      [iron,'M -14 -9 L 0 -16 L 13 -10 L 0 -12 Z M -10 0 L 0 6 L 10 0 L 0 11 Z'],
      [brass,'M -14 -1 L -6 -10 L -2 -6 L 4 -14 L 13 -1 L 4 -7 L -1 0 L -6 -5 Z M -5 4 L 0 1 L 5 4 L 0 9 Z'],
      [rim,'M -17 -13 L 0 -24 L 17 -13 L 0 -20 Z M 0 1 L 5 4 L 0 6 Z']);
    return (wind:number,hit:number,hurt:number,guard:number,trail:number)=>{
      const brace=Math.max(hit,guard);
      buckler.rotation=3+13*wind-9*brace+16*hurt;
      buckler.y=-13-7*brace+5*hurt;
      leaves.forEach((leaf,i)=>{
        leaf.rotation=(2*i-1)*(27*(1-brace)+9*trail);
        leaf.scaleX=(2*i-1)*(.64+.36*brace);
      });
    };
  }
  if(id==='actor-boatman'){
    // A broad wave cut through the blade, a blue knot trailed from its throat.
    print([coal,'M -33 21 L 21 -13 Q 28 -28 57 -37 L 65 -37 L 55 -28 L 66 -29 Q 47 -8 26 -7 L -30 27 Z'],
      [wood,'M -30 22 L 24 -11 Q 28 -24 58 -34 L 48 -24 L 60 -27 Q 43 -10 26 -9 L -29 25 Z'],
      [brass,'M -32 21 L 24 -12 Q 35 -30 62 -36 L 46 -28 L 30 -15 Z'],
      [sky,'M 26 -11 Q 41 -27 53 -29 L 43 -19 L 57 -25 Q 48 -14 26 -11 Z'],
      [night,'M 30 -12 L 47 -22 L 42 -16 L 51 -19 Z'],
      [rim,'M 29 -14 Q 40 -24 52 -28 L 43 -21 Z']);
    const tie=mount(g,hand,20,-8,
      [night,'M -5 -4 L 0 -8 L 6 0 L 1 4 Q 4 13 -11 20 L -6 11 L -14 13 Q -1 6 -5 -4 Z'],
      [0x43bcc0,'M -4 -3 L 0 -5 L 4 0 L 0 2 Q 0 10 -9 12 L -4 6 Z'],
      [sky,'M -5 -2 L 1 -6 L 3 -3 L -3 1 Z']);
    return (wind:number,hit:number,hurt:number,guard:number,trail:number)=>{
      tie.rotation=-32*wind+43*hit-29*trail+18*hurt+14*guard;
    };
  }
}

/** The cover lantern's swept roof, brass ribs and bright wick in the playable crop. */
export function lampCage(g:PlayGame,lamp:Sprite){
  const cage=mount(g,lamp,0,0,
    [0x401826,'M -17 6 L -11 7 L 0 0 L 11 7 L 17 6 L 11 13 L -11 13 Z'],
    [brass,'M -16 7 L -9 8 L 0 2 L 9 8 L 16 7 L 9 11 L -9 11 Z'],
    [rim,'M -9 9 L 0 3 L 6 8 L 0 6 Z'],
    [brass,'M -11 10 L -7 11 L -7 28 L 0 33 L 7 28 L 7 11 L 10 11 L 10 29 L 0 36 L -10 29 Z']);
  const flame=mount(g,cage,0,26,[0xfffbd7,'M 0 1 Q -7 -2 -3 -9 L -1 -6 L 1 -13 Q 10 -4 0 1 Z']);
  return (lift:number)=>{flame.scaleY=1+.35*lift;};
}
