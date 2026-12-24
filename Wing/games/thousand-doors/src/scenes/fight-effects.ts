import { Bitmap, type Graphics, type PlayGame, type Sprite } from '@egret/2d';
// 同一枚剪纸纹理交给粒子发射器重复取样。burstAtMany 在实碰坐标点火，帧步更新现有粒子。
import { createParticleEmitter, type ParticleEmitter } from '@egret/engine/particles';
import type { WingContext } from '@egret/wing/runtime';
import { content,type Point } from '../data.ts';
import { contactInk, inkLimits } from '../impact-frame.ts';
import { signatureTiming } from '../signature-timing.ts';
import { lampLight, makeBand } from './light.ts';

type TextureLease = Awaited<ReturnType<PlayGame['browser']['loadTexture']>>;
const cream = 0xffe5a1, amber = 0xffa838, white=0xfff6d8;

/** Between two colours, `k` of the way from the first. */
const blend=(from:number,to:number,k:number)=>[16,8,0].reduce((sum,shift)=>{
  const a=from>>shift&255,b=to>>shift&255;
  return sum|Math.round(a+(b-a)*k)<<shift;
},0);

/** The strokes of a flower of fire about (0, 0), cut as the fireworks in the picture of the street are: along every spoke
 * three strokes of a brush, red at the heart, then of its own colour, pale at the rim, and sparks beyond them. It is
 * drawn once and is sharp at any size. Every stroke is a fill of its own, two triangles. All in one fill, or with one
 * gradient over them, they would be cut against each other into thousands. */
function strokes(g:Graphics,color:number,petals:number,radius:number) {
  // Where a stroke begins, is widest and ends, on a spoke that is `long` or not. The spokes sink a little towards their
  // ends, as sparks do: `s` is a part of the way out, and `side` lies beside it.
  const spokes=Array.from({length:petals},(_,i)=>{
    const a=i*2*Math.PI/petals+.05*Math.sin(i*7),long=i%2===0,x=Math.cos(a),y=Math.sin(a);
    const r=radius*((long?.94:.7)+.05*Math.sin(i*11));
    return {i,r,long,at:(s:number,side:number):[number,number]=>[x*r*s-y*side,y*r*s+x*side+radius*.07*s*s]};
  });
  for(const {from,to,half,hue} of [
    {from:.08,to:.42,half:.014,hue:blend(color,0xd8242c,.55)},{from:.3,to:.76,half:.019,hue:blend(color,white,.14)},
    {from:.58,to:1.04,half:.021,hue:blend(color,white,.72)}
  ]) for(const {at,long} of spokes) {
    const n=radius*half*(long?1:.8),wide=to-(to-from)*.16;
    g.beginFill(hue).moveTo(...at(from,0)).lineTo(...at(wide,n)).lineTo(...at(to,0)).lineTo(...at(wide,-n)).lineTo(...at(from,0)).endFill();
  }
  for(const {i,r,long,at} of spokes) {
    if(long) continue;
    const [u,v]=at((.93+.06*Math.sin(i*5))*radius/r,0),s=radius*.027;
    g.beginFill(white).moveTo(u,v-s*1.5).lineTo(u+s*.5,v).lineTo(u,v+s*1.5).lineTo(u-s*.5,v).lineTo(u,v-s*1.5).endFill();
  }
}
/** A flower of fire, and the light that it throws on what is behind it: strong at night, faint over a bright picture. */
export function fireFlower(game:PlayGame,layer:Sprite,color:number,petals:number,radius:number,strength=.4) {
  const flower=lampLight(game,layer,0,0,radius*1.3,radius*1.3,strength,color);
  game.sprite(g=>strokes(g,color,petals,radius),flower);
  return flower;
}

/** The ring that a wide blast sends out: bright at its rim, with ten petals engraved in it. */
function rosette(game:PlayGame,layer:Sprite) {
  const ring=lampLight(game,layer,0,0,78,78,.42,0xff9a70);
  game.sprite(g=>{
    g.lineStyle(9,0xffa884,.3).drawCircle(0,0,60).lineStyle(3,0xffdcc4,.85).drawCircle(0,0,61).lineStyle(2,0xffc978,.9);
    for(let i=0;i<10;i++) {
      const a=i*Math.PI/5,b=a+Math.PI/10,c=a+Math.PI/5;
      g.moveTo(Math.cos(a)*23,Math.sin(a)*23).curveTo(Math.cos(b)*70,Math.sin(b)*70,Math.cos(c)*23,Math.sin(c)*23);
    }
    g.lineStyle();
  },ring);
  return ring;
}

/** The flash of a contact: white in the middle, gold around it, and orange where it ends. */
function flare(game:PlayGame,layer:Sprite) {
  const flash=lampLight(game,layer,0,0,42,42,.5,0xff8a2a);
  lampLight(game,flash,0,0,23,23,.8,0xffbe4e);
  lampLight(game,flash,0,0,12,12,1,white);
  return flash;
}

/** One arm of the fuse: a wide band of light, a bright one, and a white-hot thread in it. */
function fuse(game:PlayGame,layer:Sprite,across:boolean) {
  const bands=[{color:amber,reach:26,strength:.42},{color:0xffd36b,reach:8,strength:.9},{color:white,reach:3,strength:1}]
    .map(look=>({...look,band:makeBand(game,layer,look.color,across)}));
  return {
    show(x:number,y:number,length:number,strength:number) {
      for(const one of bands) {
        one.band.node.visible=strength>0;
        one.band.set(x,y,length,one.reach*(game.reducedMotion?.4:1),one.strength*strength);
      }
    }
  };
}

/** 舞台坐标以像素计，场景退出时归还火星与纸屑的纹理租约。
 * 用八档固定容量的加色粒子网格保留逐响变亮、变大的火星。
 * 光都来自 light.ts 的同一张柔光点图，叠加在街上，不占滤镜名额；烟花的笔画只画一次，之后只变位置、大小和透明度。 */
export function makeFightEffects(game:PlayGame, wing:WingContext) {
  const layer = game.sprite();
  const night = game.sprite(undefined,layer);
  const beam = game.sprite(undefined,layer);
  const sparks:ParticleEmitter[] = [];
  let paper:ParticleEmitter | undefined;
  const leases:TextureLease[] = [];
  const meshes:ParticleEmitter[] = [];
  const kernels:{node:Bitmap;life:number;fresh:boolean}[]=[];
  let kernelIndex=0;
  let closed = false;
  let show: { origin:Point; rowY:number; direction:number; age:number; erupted:number } | null = null;
  const crowns=content.saluteBlooms;
  /** Many of a kind, made with the street and hidden until they are called for. */
  const stock=<T>(count:number,make:(i:number)=>Sprite,rest:T)=>Array.from({length:count},(_,i)=>{
    const node=make(i);
    node.visible=false;
    return {node,...rest};
  });
  const blooms=stock(crowns.length,i=>fireFlower(game,layer,crowns[i].color,40,98),{});
  const rosettes=stock(inkLimits.rosettes,()=>rosette(game,layer),{age:1,radius:0});
  // The flash of a contact is larger and brighter with every chime.
  const flashes=stock(6,()=>flare(game,layer),{life:0,size:1});
  const arms={down:fuse(game,beam,false),along:fuse(game,beam,true)};
  // The burning end of the fuse.
  const end=lampLight(game,beam,0,0,48,48,.6,amber);
  lampLight(game,end,0,0,20,20,1,0xffe08a);
  lampLight(game,end,0,0,11,11,1,0xffffff);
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
  function drawShow(dt:number) {
    beam.visible=!!show;
    if(!show) return;
    show.age+=dt;
    const {age,origin,rowY,direction}=show;
    night.graphics.clear();
    for(const {node} of blooms) node.visible=false;
    if(age>=signatureTiming().saluteEnd){show=null;beam.visible=false;return;}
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
    arms.down.show(origin.x,origin.y,rowY-origin.y,fade);
    arms.along.show(origin.x,rowY,edge-origin.x,fade);
    end.visible=fade>0 && travel<1;end.x=edge;end.y=rowY;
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
      const b=blooms[i].node;
      b.visible=true;b.x=c.x;b.y=c.y+t*t*12;b.rotation=i*14+t*4;
      // It burns at full strength while it opens, and goes out in the second half.
      b.scaleX=b.scaleY=radius/98;b.alpha=Math.min(1,(1-t)/.55)**.8;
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
