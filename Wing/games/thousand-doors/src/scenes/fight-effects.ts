import { Bitmap, type Graphics, type PlayGame } from '@egret/2d';
// 同一枚剪纸纹理交给粒子发射器重复取样。burstAtMany 在实碰坐标点火，帧步更新现有粒子。
import { createParticleEmitter, type ParticleEmitter } from '@egret/engine/particles';
import type { WingContext } from '@egret/wing/runtime';
import { content,type Point } from '../data.ts';
import { contactInk, inkLimits } from '../impact-frame.ts';
import { signatureTiming } from '../signature-timing.ts';

type TextureLease = Awaited<ReturnType<PlayGame['browser']['loadTexture']>>;
const cream = 0xffe5a1, amber = 0xffa838, white=0xfff6d8;

/** Between two colours, `k` of the way from the first. */
const blend=(from:number,to:number,k:number)=>[16,8,0].reduce((sum,shift)=>{
  const a=from>>shift&255,b=to>>shift&255;
  return sum|Math.round(a+(b-a)*k)<<shift;
},0);

/** A flower of fire about (0, 0), cut as the fireworks in the picture of the street are: along every spoke three strokes
 * of a brush, red at the heart, then of its own colour, pale at the rim, and sparks beyond them. It is drawn once and is
 * sharp at any size. Its sprite adds it to the night (`blendMode = 'add'`), so it lights what it covers.
 * Every stroke is a fill of its own, five triangles. All in one fill, or with one gradient over them, they would be cut
 * against each other into thousands, and a frame has room for 65,536. */
export function drawFlower(g:Graphics,color:number,petals:number,radius:number) {
  g.beginRadialGradientFill(0,0,radius*1.5,[{offset:0,color,alpha:.42},{offset:.3,color,alpha:.14},{offset:.65,color,alpha:.03},
    {offset:1,color,alpha:0}]).drawCircle(0,0,radius*1.5).endFill();
  const strokes=[
    {from:.13,to:.36,half:.011,hue:blend(color,0xc4222e,.62)},{from:.42,to:.68,half:.016,hue:color},
    {from:.74,to:1,half:.021,hue:blend(color,white,.64)}
  ];
  for(let i=0;i<petals;i++) {
    const a=i*2*Math.PI/petals+.05*Math.sin(i*7),long=i%2===0,x=Math.cos(a),y=Math.sin(a);
    const r=radius*((long?.94:.7)+.05*Math.sin(i*11));
    // `s` of the way out and `side` beside it. The spokes sink a little towards their ends, as sparks do.
    const at=(s:number,side:number):[number,number]=>[x*r*s-y*side,y*r*s+x*side+radius*.07*s*s];
    for(const {from,to,half,hue} of strokes) {
      const n=radius*half*(long?1:.8),wide=to-(to-from)*.22;
      g.beginFill(hue).moveTo(...at(from,0)).lineTo(...at(wide,n)).lineTo(...at(to-.012,n*.72)).lineTo(...at(to+.012,0))
        .lineTo(...at(to-.012,-n*.72)).lineTo(...at(wide,-n)).lineTo(...at(from,0)).endFill();
    }
    if(long) continue;
    const [u,v]=at((.93+.06*Math.sin(i*5))*radius/r,0),s=radius*.026;
    g.beginFill(white).moveTo(u,v-s*1.5).lineTo(u+s*.5,v).lineTo(u,v+s*1.5).lineTo(u-s*.5,v).lineTo(u,v-s*1.5).endFill();
  }
}

/** The ring that a wide blast sends out: bright at its rim, with ten petals engraved in it. */
function drawRosette(g:Graphics) {
  g.beginRadialGradientFill(0,0,72,[{offset:0,color:0xffa06a,alpha:.34},{offset:.5,color:0xfb8899,alpha:.08},
    {offset:.84,color:0xffc7b0,alpha:.75},{offset:1,color:0xffc7b0,alpha:0}]).drawCircle(0,0,72).endFill();
  g.lineStyle(2,0xffc978,.9);
  for(let i=0;i<10;i++) {
    const a=i*Math.PI/5,b=a+Math.PI/10,c=a+Math.PI/5;
    g.moveTo(Math.cos(a)*23,Math.sin(a)*23).curveTo(Math.cos(b)*70,Math.sin(b)*70,Math.cos(c)*23,Math.sin(c)*23);
  }
  g.lineStyle();
}

/** 舞台坐标以像素计，场景退出时归还火星与纸屑的纹理租约。
 * 用八档固定容量的加色粒子网格保留逐响变亮、变大的火星。
 * 光一律是渐变，用叠加混合画在街上，不占滤镜名额，也不用先烘成图片。 */
export function makeFightEffects(game:PlayGame, wing:WingContext) {
  const layer = game.sprite();
  const night = game.sprite(undefined,layer);
  const beam = game.sprite(undefined,layer);beam.blendMode='add';
  const sparks:ParticleEmitter[] = [];
  let paper:ParticleEmitter | undefined;
  const leases:TextureLease[] = [];
  const meshes:ParticleEmitter[] = [];
  const kernels:{node:Bitmap;life:number;fresh:boolean}[]=[];
  let kernelIndex=0;
  let closed = false;
  let show: { origin:Point; rowY:number; direction:number; age:number; erupted:number } | null = null;
  const crowns=content.saluteBlooms;
  function light(draw:(g:Graphics)=>void) {
    const node=game.sprite(draw,layer);
    node.blendMode='add';node.visible=false;
    return node;
  }
  const blooms=crowns.map(c=>light(g=>drawFlower(g,c.color,40,98)));
  const rosettes=Array.from({length:inkLimits.rosettes},()=>({node:light(drawRosette),age:1,radius:0}));
  // The flash of a contact: larger and brighter with every chime.
  const flashes=Array.from({length:6},()=>({node:light(g=>g.beginRadialGradientFill(0,0,40,[{offset:0,color:white,alpha:.95},
    {offset:.16,color:0xffd77c,alpha:.8},{offset:.48,color:amber,alpha:.26},{offset:1,color:0xff7a2a,alpha:0}])
    .drawCircle(0,0,40).endFill()),life:0,size:1}));
  let nextRosette=0,nextFlash=0;
  function bloom(x:number,y:number,radius:number) {
    const existing=rosettes.find(stamp=>stamp.age<.08 && Math.hypot(stamp.node.x-x,stamp.node.y-y)<12);
    const stamp=existing??rosettes[nextRosette++%rosettes.length];
    stamp.node.x=x;stamp.node.y=y;stamp.node.visible=true;
    stamp.radius=radius;stamp.age=0;
  }
  function flash(x:number,y:number,size:number) {
    if(game.reducedMotion) return;
    const one=flashes[nextFlash++%flashes.length];
    one.node.x=x;one.node.y=y;one.node.visible=true;
    one.size=size;one.life=.17;
  }

  async function mount(kind:'spark'|'confetti') {
    const url=kind==='spark'?wing.asset('fx-spark'):wing.asset('fx-confetti');
    if (!url) return;
    const lease=await game.browser.loadTexture(url);
    if(closed){lease.release();return;}
    leases.push(lease);
    if(kind==='confetti') {
      paper=createParticleEmitter({texture:lease,rate:0,running:false,maxParticles:inkLimits.paper,
        blendMode:'normal',seed:1109,lifetime:[.44,.82],speed:[32,140],angle:[195,344],
        gravity:{x:10,y:240},size:{width:8,height:9},rotation:[0,180],spin:[-310,320],
        startColor:0xffe5af,endColor:0xec7055,endScale:.65,endAlpha:0});
      meshes.push(paper); layer.addChild(paper.display);
    } else {
      const budgets=inkLimits.sparks;
      for(let i=0;i<budgets.length;i++){
        const emitter=createParticleEmitter({texture:lease,rate:0,running:false,maxParticles:budgets[i],
          blendMode:'add',seed:81+i,lifetime:[.07,.16],speed:[34+i*5,85+i*12],angle:[0,360],
          gravity:{x:0,y:75},size:3+i,startColor:cream,endColor:0xff8742,
          endScale:.25,rotation:[0,90],spin:[-75,75]});
        sparks.push(emitter); meshes.push(emitter); layer.addChild(emitter.display);
      }
      for(let i=0;i<6;i++) {
        const node=new Bitmap(lease);
        node.anchorOffsetX=node.naturalWidth/2;node.anchorOffsetY=node.naturalHeight/2;
        node.visible=false;layer.addChild(node);
        kernels.push({node,life:0,fresh:false});
      }
    }
  }
  // The play loop can start before texture decoding. The rail engravings, the light and actor reactions are visible
  // even before their spark texture is ready.
  void mount('spark').catch(()=>{});
  void mount('confetti').catch(()=>{});
  function spark(x:number,y:number,n:number,limit:number) {
    const {tier,count,diameter}=contactInk(n,limit);
    const emitter=sparks[tier];
    if(emitter && !game.reducedMotion) emitter.burstAtMany([{x,y,count}]);
    return diameter;
  }
  function contact(x:number,y:number,n:number,limit:number) {
    const diameter=spark(x,y,n,limit);
    flash(x,y,.34+.066*diameter);
    if(!kernels.length) return;
    const k=kernels[kernelIndex++%kernels.length];
    k.life=.13;k.fresh=true;
    const b=k.node;
    b.x=x;b.y=y;b.visible=true;b.alpha=1;
    b.scaleX=diameter/b.naturalWidth;b.scaleY=diameter/b.naturalHeight;
  }
  function confetti(x:number,y:number,n:number) {
    if(!game.reducedMotion && paper) paper.burstAtMany([{x,y,count:n}]);
  }
  function salute(origin:Point,rowY:number) {
    show={origin:{x:origin.x,y:origin.y},rowY,direction:origin.x<game.width/2?1:-1,age:0,erupted:0};
  }
  /** One arm of the fuse: a band of light with a white-hot thread in it, from (x, y) along one of the axes. */
  function arm(x:number,y:number,length:number,across:boolean,strength:number) {
    const reach=game.reducedMotion?9:26;
    const stops=[{offset:0,color:amber,alpha:0},{offset:.36,color:amber,alpha:.24*strength},{offset:.47,color:0xffd36b,alpha:.85*strength},
      {offset:.5,color:white,alpha:strength},{offset:.53,color:0xffd36b,alpha:.85*strength},{offset:.64,color:amber,alpha:.24*strength},
      {offset:1,color:amber,alpha:0}];
    const from=Math.min(0,length),far=Math.abs(length);
    if(across) beam.graphics.beginLinearGradientFill(0,y-reach,0,y+reach,stops).drawRect(x+from,y-reach,far,2*reach).endFill();
    else beam.graphics.beginLinearGradientFill(x-reach,0,x+reach,0,stops).drawRect(x-reach,y+from,2*reach,far).endFill();
  }
  function drawShow(dt:number) {
    if(!show) return;
    show.age+=dt;
    const {age,origin,rowY,direction}=show;
    night.graphics.clear();beam.graphics.clear();
    for(const b of blooms) b.visible=false;
    if(age>=signatureTiming().saluteEnd){show=null;return;}
    if(!game.reducedMotion) {
      // A brief ink wash over the whole street separates the fire from the engraved market.
      // The title, toolbar and intact airborne puppets are painted above this layer.
      const exposure=Math.min(1,age/.09,(signatureTiming().saluteEnd-age)/.45);
      const {x,y,width,height}=game.screen;
      night.graphics.beginFill(0x060b18,.55*exposure).drawRect(x-12,y-12,width+24,height+24).endFill();
    }
    const far=direction>0?game.width-16:16;
    const travel=game.reducedMotion?1:Math.min(1,age/signatureTiming().sweep);
    const edge=origin.x+(far-origin.x)*travel;
    const fade=Math.max(0,1-age/1.16)*(game.reducedMotion?.6:1);
    // A fixed elbow at the actual row, followed by a horizontal sweep across every
    // touched column. Its endpoints never track the actors as they fly away.
    if(fade>0) {
      arm(origin.x,origin.y,rowY-origin.y,false,fade);
      arm(origin.x,rowY,edge-origin.x,true,fade);
      if(travel<1) beam.graphics.beginRadialGradientFill(edge,rowY,46,[{offset:0,color:white},{offset:.2,color:0xffd36b,alpha:.9},
        {offset:.5,color:amber,alpha:.3},{offset:1,color:amber,alpha:0}]).drawCircle(edge,rowY,46).endFill();
    }
    if(game.reducedMotion) return;
    const flowerAge=age-signatureTiming().firstCrown+crowns[0].t;
    while(show.erupted<crowns.length && flowerAge>=crowns[show.erupted].t) {
      const crown=crowns[show.erupted++];
      spark(crown.x,crown.y,9,content.rules.maxBounces);
      flash(crown.x,crown.y,2.2);
    }
    for(const [i,c] of crowns.entries()){
      const t=(flowerAge-c.t)/.75;
      if(t<=0 || t>=1) continue;
      const radius=c.r*(1-(1-t)**2.4);
      const b=blooms[i];
      b.visible=true;b.x=c.x;b.y=c.y+t*t*12;b.rotation=i*14+t*4;
      b.scaleX=b.scaleY=radius/98;b.alpha=(1-t)**.6;
    }
  }
  return {spark,contact,confetti,salute,bloom,flash,update(dt:number,real:number) {
    for(const stamp of rosettes) if(stamp.node.visible) {
      const t=Math.min(1,stamp.age/.34);
      stamp.node.alpha=t<.45?1:(1-t)/.55;
      stamp.node.scaleX=stamp.node.scaleY=stamp.radius/62*(game.reducedMotion?1:.3+.7*Math.min(1,t/.45));
      stamp.node.visible=t<1;
      stamp.age+=dt;
    }
    drawShow(real);
    for(const one of flashes) if(one.node.visible) {
      const left=one.life/.17;
      one.node.alpha=left;one.node.scaleX=one.node.scaleY=one.size*(1.25-.25*left);
      one.node.visible=one.life>0;one.life=Math.max(0,one.life-dt);
    }
    for(const k of kernels) if(k.life>0) {
      if(k.fresh) {k.fresh=false;continue;}
      k.life=Math.max(0,k.life-dt);
      k.node.visible=k.life>0;k.node.alpha=k.life/.13;
    }
    for(const emitter of meshes) if(emitter.alive) {
      if(game.reducedMotion) emitter.clear(); else emitter.update(dt);
    }
  },dispose() {
    if(closed) return;
    closed=true;
    for(const k of kernels) k.node.dispose();
    for(const mesh of meshes) mesh.dispose();
    for(const lease of leases) lease.release();
    game.remove(layer);
  }};
}
