import { Bitmap, type PlayGame } from '@egret/2d';
// 同一枚剪纸纹理交给粒子发射器重复取样。burstAtMany 在实碰坐标点火，帧步更新现有粒子。
import { createParticleEmitter, type ParticleEmitter } from '@egret/engine/particles';
import type { WingContext } from '@egret/wing/runtime';
import { content,type Point } from '../data.ts';
import { contactInk, inkLimits } from '../impact-frame.ts';
import { signatureTiming } from '../signature-timing.ts';

type TextureLease = Awaited<ReturnType<PlayGame['browser']['loadTexture']>>;
const cream = 0xffe5a1, amber = 0xffb53e, coral = 0xfb6858;

/** 舞台坐标以像素计，场景退出时归还火星、纸屑、花冠与范围印花的纹理租约。
 * 用八档固定容量的加色粒子网格保留逐响变亮、变大的火星。
 * 纸屑单用一层，开花和满响图案都用同一纹理的多个四边形。 */
export function makeFightEffects(game:PlayGame, wing:WingContext) {
  const layer = game.sprite();
  const firework = game.sprite(undefined,layer);
  const sparks:ParticleEmitter[] = [];
  let paper:ParticleEmitter | undefined;
  const leases:TextureLease[] = [];
  const meshes:ParticleEmitter[] = [];
  const kernels:{node:Bitmap;life:number;fresh:boolean}[]=[];
  let kernelIndex=0;
  let closed = false;
  let show: { origin:Point; rowY:number; direction:number; age:number; erupted:number } | null = null;
  const crowns=content.saluteBlooms;
  const blooms=new Map<number,Bitmap>();
  const rosettes=Array.from({length:inkLimits.rosettes},()=>{
    const node=game.sprite(g=>g.lineStyle(2.2,cream).moveTo(0,-20).lineTo(14,0)
      .lineTo(0,20).lineTo(-14,0).lineTo(0,-20),layer);
    node.visible=false;
    return {node,age:1,radius:0};
  });
  let nextRosette=0;
  async function prepareRosette() {
    // 把十瓣曲线印一次，震荡圈和整片烟花共用四枚可复用的贴花。
    const sheet=document.createElement('canvas');
    sheet.width=sheet.height=144;
    const g=sheet.getContext('2d');
    if(!g) return;
    g.translate(72,72);
    g.fillStyle='rgba(251,136,153,.12)';
    g.strokeStyle='#ffc7b0';g.lineWidth=1.8;
    g.beginPath();g.arc(0,0,64,0,Math.PI*2);g.fill();g.stroke();
    g.strokeStyle='#ffc978';g.lineWidth=2;
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5,b=a+Math.PI/10,c=a+Math.PI/5;
      g.beginPath();g.moveTo(Math.cos(a)*23,Math.sin(a)*23);
      g.quadraticCurveTo(Math.cos(b)*70,Math.sin(b)*70,Math.cos(c)*23,Math.sin(c)*23);g.stroke();
    }
    const lease=await game.browser.textureFromCanvas(sheet);
    if(closed){lease.release();return;}
    leases.push(lease);
    for(const stamp of rosettes) {
      stamp.node.graphics.clear();
      const bitmap=new Bitmap(lease);bitmap.anchorOffsetX=bitmap.anchorOffsetY=72;
      stamp.node.addChild(bitmap);
    }
  }
  void prepareRosette().catch(()=>{});
  function bloom(x:number,y:number,radius:number) {
    const existing=rosettes.find(stamp=>stamp.age<.08 && Math.hypot(stamp.node.x-x,stamp.node.y-y)<12);
    const stamp=existing??rosettes[nextRosette++%rosettes.length];
    stamp.node.x=x;stamp.node.y=y;stamp.node.visible=true;
    stamp.radius=radius;stamp.age=0;
  }
  // Each chrysanthemum is a single two-triangle texture. Its engraved rays and
  // glowing tips are rasterized once; its expansion stays continuous on the GPU.
  async function prepareBloom(color:number) {
    const size=208,center=size/2;
    const sheet=document.createElement('canvas');
    sheet.width=sheet.height=size;
    const g=sheet.getContext('2d');
    if(!g) return;
    const tone='#'+color.toString(16).padStart(6,'0');
    const mist=g.createRadialGradient(center,center,0,center,center,60);
    mist.addColorStop(0,tone+'77');mist.addColorStop(.43,tone+'28');mist.addColorStop(1,tone+'00');
    g.fillStyle=mist;g.fillRect(0,0,size,size);
    g.lineCap='round';
    for(let j=0;j<40;j++){
      const angle=j*Math.PI/20+.08*Math.sin(j*7), outer=j%2===0;
      const r=(outer?94:63)+5*Math.sin(j*11);
      const dx=Math.cos(angle)*r,dy=Math.sin(angle)*r;
      const a=center+dx*.24,b=center+dy*.24;
      const x=center+dx,y=center+dy+5;
      const tail=g.createLinearGradient(a,b,x,y);
      tail.addColorStop(0,tone+'00');tail.addColorStop(.42,tone+'99');tail.addColorStop(.8,tone);tail.addColorStop(1,'#fff1b5');
      g.beginPath();g.strokeStyle=tail;g.lineWidth=outer?4.4:2.7;
      g.moveTo(a,b);g.quadraticCurveTo(center+dx*.78,center+dy*.78,x,y);g.stroke();
      if(outer) {
        // A solid rice-paper petal at the tip reads clearly on a phone.
        const nx=-Math.sin(angle)*4.5,ny=Math.cos(angle)*4.5;
        g.fillStyle=tone;g.beginPath();g.moveTo(center+dx*.64,center+dy*.64);
        g.quadraticCurveTo(center+dx*.84+nx,center+dy*.84+ny,x,y);
        g.quadraticCurveTo(center+dx*.84-nx,center+dy*.84-ny,center+dx*.64,center+dy*.64);g.fill();
      }
      g.fillStyle=outer?'#fff4c2':tone;
      g.beginPath();g.ellipse(x,y,outer?3.7:2.4,outer?2.1:1.5,angle,0,Math.PI*2);g.fill();
      g.fillStyle=tone+'bb';g.fillRect(center+dx*.8,center+dy*.8,1.9,1.9);
    }
    const lease=await game.browser.textureFromCanvas(sheet);
    if(closed){lease.release();return;}
    leases.push(lease);
    for(const [i,c] of crowns.entries()) if(c.color===color) {
      const bitmap=new Bitmap(lease);
      bitmap.anchorOffsetX=bitmap.anchorOffsetY=center;
      bitmap.visible=false;
      layer.addChild(bitmap);blooms.set(i,bitmap);
    }
  }
  for(const color of new Set(crowns.map(c=>c.color))) void prepareBloom(color).catch(()=>{});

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
  // The play loop can start before texture decoding. The rail engravings, rosette outlines and actor reactions are visible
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
    if(!show) return;
    show.age+=dt;
    const {age,origin,rowY,direction}=show;
    const g=firework.graphics; g.clear();
    for(const b of blooms.values()) b.visible=false;
    if(age>=signatureTiming().saluteEnd){show=null;return;}
    if(!game.reducedMotion) {
      // A brief ink wash separates the gold silhouettes from the engraved market.
      // The title, toolbar and intact airborne puppets are painted above this layer.
      const exposure=Math.min(1,age/.09,(signatureTiming().saluteEnd-age)/.45);
      g.lineStyle(0).beginFill(0x0a1224,.42*exposure).drawRect(0,145,game.width,485).endFill();
    }
    const far=direction>0?game.width-16:16;
    const travel=game.reducedMotion?1:Math.min(1,age/signatureTiming().sweep);
    const edge=origin.x+(far-origin.x)*travel;
    const fade=Math.max(0,1-age/1.16);
    // A fixed elbow at the actual row, followed by a horizontal sweep across every
    // touched column. Its endpoints never track the actors as they fly away.
    g.lineStyle(game.reducedMotion?4:12,0x291c28,.86*fade).moveTo(origin.x,origin.y)
      .lineTo(origin.x,rowY).lineTo(edge,rowY);
    g.lineStyle(7,amber,.88*fade).moveTo(origin.x,origin.y).lineTo(origin.x,rowY).lineTo(edge,rowY);
    g.lineStyle(3.1,0xfff5cb,fade).moveTo(origin.x,origin.y).lineTo(origin.x,rowY).lineTo(edge,rowY);
    if(travel<1) g.lineStyle(2.2,0x2c1c22).beginFill(0xfff4bc).drawCircle(edge,rowY,8).endFill();
    if(game.reducedMotion) return;
    const flowerAge=age-signatureTiming().firstCrown+crowns[0].t;
    while(show.erupted<crowns.length && flowerAge>=crowns[show.erupted].t) {
      const crown=crowns[show.erupted++];
      spark(crown.x,crown.y,9,content.rules.maxBounces);
    }
    for(const [i,c] of crowns.entries()){
      const t=(flowerAge-c.t)/.75;
      if(t<=0 || t>=1) continue;
      const radius=c.r*(1-(1-t)**2.4);
      const b=blooms.get(i);
      if(b){
        b.visible=true;b.x=c.x;b.y=c.y+t*t*12;b.rotation=i*14+t*4;
        b.scaleX=b.scaleY=radius/98;b.alpha=(1-t)**.6;
      }
    }
  }
  return {spark,contact,confetti,salute,bloom,update(dt:number,real:number) {
    for(const stamp of rosettes) if(stamp.node.visible) {
      const t=Math.min(1,stamp.age/.34);
      stamp.node.alpha=t<.45?.86:.86*(1-t)/.55;
      stamp.node.scaleX=stamp.node.scaleY=stamp.radius/64*(game.reducedMotion?1:.3+.7*Math.min(1,t/.45));
      stamp.node.visible=t<1;
      stamp.age+=dt;
    }
    drawShow(real);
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
    for(const b of blooms.values()) b.dispose();
    for(const k of kernels) k.node.dispose();
    for(const mesh of meshes) mesh.dispose();
    for(const lease of leases) lease.release();
    game.remove(layer);
  }};
}
