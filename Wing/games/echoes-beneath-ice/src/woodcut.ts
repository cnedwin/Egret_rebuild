import { Attribute3D, Texture3D, type Geometry3D } from '@egret/3d';

// 用固定刻刀方向制版。材质在世界／骨骼局部坐标取样，角色转身、冰板翻起时版纹跟着物件走。
type Plate='ice'|'cloth'|'reed'|'mountain';
const plates=new Map<Plate,Texture3D>();
let iceNormals:Texture3D|undefined;
let iceHeightCanvas:HTMLCanvasElement|undefined;
let mountainSource='';
/** 从本作原画的无人雪岭取套色，不带地图的路线与建筑。源图尚未解码时，山体仍使用程序刻版。 */
export function landscapePigment(source:string|null){
  if(!source||mountainSource===source)return;
  mountainSource=source;
  const image=new Image();
  image.crossOrigin='anonymous';
  image.onload=()=>{
    if(mountainSource!==source)return;
    const paper=document.createElement('canvas');paper.width=1024;paper.height=256;
    const ctx=paper.getContext('2d')!;
    // 左上角只有雪岭、岩壁和松树。合版时两端镜接，绕湖一周没有断口。
    const cut=[image.width*.033,image.height*.018,image.width*.442,image.height*.147] as const;
    ctx.drawImage(image,...cut,0,0,512,256);
    ctx.translate(1024,0);ctx.scale(-1,1);ctx.drawImage(image,...cut,0,0,512,256);
    const sheet=ctx.getImageData(0,0,1024,256),pixels=sheet.data;
    for(let i=0;i<pixels.length;i+=4){
      const luma=pixels[i]*.28+pixels[i+1]*.54+pixels[i+2]*.18;
      pixels[i]=112+luma*.48;pixels[i+1]=130+luma*.43;pixels[i+2]=138+luma*.40;
    }
    ctx.putImageData(sheet,0,0);printPlate('mountain').setSource(paper);
  };
  image.src=source;
}
export function printPlate(kind:Plate){
  const existing=plates.get(kind);
  if(existing)return existing;
  const canvas=document.createElement('canvas'),s=512;
  canvas.width=canvas.height=s;
  const ctx=canvas.getContext('2d')!;
  let seed=kind==='ice'?42:kind==='cloth'?85:103;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  ctx.fillStyle=kind==='ice'?'#c7dadf':kind==='mountain'?'#d3d3bf':kind==='reed'?'#e4d5b5':'#f3e9d8';
  ctx.fillRect(0,0,s,s);
  if(kind==='ice'){
    // 深层幽蓝冻水脉络，衬托表层清透霜花与裂纹层次。
    for(let k=0;k<18;k++){
      const gx=rand()*s,gy=rand()*s,gr=70+rand()*110;
      for(const dx of [-s,0,s])for(const dy of [-s,0,s]){
        const xx=gx+dx,yy=gy+dy;
        if(xx<-gr||xx>s+gr||yy<-gr||yy>s+gr)continue;
        const grad=ctx.createRadialGradient(xx,yy,4,xx,yy,gr);
        grad.addColorStop(0,k%2?'rgba(46,92,118,0.34)':'rgba(198,228,236,0.28)');
        grad.addColorStop(1,'rgba(120,164,180,0)');
        ctx.fillStyle=grad;
        ctx.fillRect(xx-gr,yy-gr,gr*2,gr*2);
      }
    }
  }
  // 每组刀痕有共同的曲率、入刀端和散开的尾梢。复制越界笔画以保持板间连续。
  const groups=kind==='ice'?34:kind==='mountain'?38:49;
  for(let i=0;i<groups;i++){
    const ox=rand()*s,oy=rand()*s;
    const angle=kind==='ice'?-.18+.32*Math.sin(oy*.023+i*.4):kind==='mountain'?1.12+.49*Math.sin(ox*.047):kind==='reed'?1.52+.12*Math.sin(ox*.025):.98+.27*Math.sin(ox*.025);
    const len=(kind==='ice'?52:25)+rand()*(kind==='mountain'?143:86);
    const lines=3+Math.floor(rand()*9),pitch=2.7+rand()*4.5,arc=(rand()-.47)*(kind==='ice'?36:49);
    for(let j=0;j<lines;j++){
      const x=ox+(rand()-.50)*22,y=oy+j*pitch;
      const length=len*(.45+.66*rand()),width=(kind==='ice'?1.15:1.6)+rand()*2.6;
      const dark=rand()<.53;
      ctx.fillStyle=kind==='ice'?(dark?'#5f8596':'#f3fbfd'):kind==='reed'?(dark?'#786f51':'#fff0cb'):dark?'#706f66':'#fff2d7';
      ctx.globalAlpha=kind==='cloth'?.50:kind==='mountain'?.69:kind==='ice'?.30:.8;
      for(const dx of [-s,0,s])for(const dy of [-s,0,s]){
        const xx=x+dx,yy=y+dy;
        if(xx < -180||xx>s+160||yy< -180||yy>s+160)continue;
        ctx.save();ctx.translate(xx,yy);ctx.rotate(angle);
        ctx.beginPath();ctx.moveTo(0,0);
        ctx.quadraticCurveTo(length*.42,arc+j*.43,length,arc*.53);
        ctx.quadraticCurveTo(length*.41,arc+j*.43+width,0,0);
        ctx.fill();ctx.restore();
      }
    }
  }
  if(kind==='ice'){
    // 深浅交织的冰裂网络与细密霜晶簇，赋予冰面通透层次而不过亮抢戏。
    const vein=[[0,185],[82,156],[143,164],[216,123],[287,144],[350,127],[429,169],[512,185]];
    const subVein=[[0,392],[74,368],[156,388],[244,352],[336,374],[426,348],[512,392]];
    const strokes=[vein,subVein,[[143,164],[122,206],[80,229]],[[287,144],[321,102],[328,78]],[[244,352],[214,308],[182,292]],[[336,374],[368,418],[402,436]]];
    for(const points of strokes){
      const major=points===vein||points===subVein;
      ctx.strokeStyle='#2f556b';ctx.globalAlpha=.33;ctx.lineWidth=major?3.8:2.2;
      ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]+1.5);
      for(const [x,y] of points.slice(1))ctx.lineTo(x,y+1.5);
      ctx.stroke();
      ctx.strokeStyle='#eef9fc';ctx.globalAlpha=.52;ctx.lineWidth=major?1.9:1.05;
      ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
      for(const [x,y] of points.slice(1))ctx.lineTo(x,y);
      ctx.stroke();
    }
    // A few pockets of trapped air sit below the sharp ice scratches. Keep them away from the tile seams.
    for(let i=0;i<9;i++){
      const ox=28+rand()*(s-56),oy=22+rand()*(s-44);
      for(let j=0;j<8;j++){
        const x=ox+(rand()-.5)*42,y=oy+(rand()-.5)*27,r=1+rand()**3*4;
        ctx.beginPath();
        ctx.ellipse(x,y,r,r*.72,-.15,0,2*Math.PI);
        ctx.fillStyle='#497789';ctx.globalAlpha=.22;ctx.fill();
        ctx.beginPath();
        ctx.ellipse(x,y-.4,r,r*.69,-.15,Math.PI*.67,Math.PI*1.76);
        ctx.strokeStyle='#f0faff';ctx.lineWidth=1.2;ctx.globalAlpha=.47;ctx.stroke();
      }
    }
    // 六瓣霜花微晶散布于冰面暗处。
    ctx.strokeStyle='#e8f6fa';
    for(let f=0;f<28;f++){
      const fx=rand()*s,fy=rand()*s,fr=4+rand()*7,fa=rand()*Math.PI;
      ctx.globalAlpha=.22+rand()*.24;ctx.lineWidth=.9;
      for(const dx of [-s,0,s])for(const dy of [-s,0,s]){
        const xx=fx+dx,yy=fy+dy;
        if(xx<-20||xx>s+20||yy<-20||yy>s+20)continue;
        for(let b=0;b<3;b++){
          const a=fa+b*Math.PI/3;
          ctx.beginPath();
          ctx.moveTo(xx-Math.cos(a)*fr,yy-Math.sin(a)*fr);
          ctx.lineTo(xx+Math.cos(a)*fr,yy+Math.sin(a)*fr);
          ctx.stroke();
        }
      }
    }
  }
  ctx.globalAlpha=kind==='ice'?.18:.36;
  for(let i=0;i<6000;i++){
    ctx.fillStyle=kind==='ice'?(i%3?'#eef9fb':'#2d4d5c'):(i%3?'#edf0d9':'#34454c');
    ctx.fillRect(rand()*s,rand()*s,rand()*2.9+.6,rand()*1.45+.4);
  }
  if(kind==='ice')iceHeightCanvas=canvas;
  const texture=new Texture3D(canvas,{wrapS:'repeat',wrapT:'repeat',mipmaps:true,anisotropy:4,colorSpace:'srgb'});
  plates.set(kind,texture);return texture;
}

/** 从冰版裂纹与霜晶纹路派生的无缝切线空间法线贴图，让破晓低角度侧逆光在冰裂边缘切出细腻冰晶高光。 */
export function iceNormalPlate():Texture3D{
  if(iceNormals)return iceNormals;
  if(!iceHeightCanvas)printPlate('ice');
  const source=iceHeightCanvas!,s=source.width;
  const pixels=source.getContext('2d')!.getImageData(0,0,s,s).data;
  const height=new Float32Array(s*s);
  for(let i=0;i<s*s;i++){
    height[i]=(pixels[i*4]*.299+pixels[i*4+1]*.587+pixels[i*4+2]*.114)/255;
  }
  const out=new Uint8Array(s*s*4);
  const strength=1.80;
  for(let y=0;y<s;y++){
    const ym=((y-1+s)%s)*s,yc=y*s,yp=((y+1)%s)*s;
    for(let x=0;x<s;x++){
      const xm=(x-1+s)%s,xp=(x+1)%s;
      const dx=(height[ym+xp]+2*height[yc+xp]+height[yp+xp])-(height[ym+xm]+2*height[yc+xm]+height[yp+xm]);
      const dy=(height[yp+xm]+2*height[yp+x]+height[yp+xp])-(height[ym+xm]+2*height[ym+x]+height[ym+xp]);
      const nx=-dx*strength,ny=-dy*strength,nz=1;
      const inv=1/Math.hypot(nx,ny,nz);
      const o=(yc+x)*4;
      out[o]=Math.round((nx*inv*.5+.5)*255);
      out[o+1]=Math.round((ny*inv*.5+.5)*255);
      out[o+2]=Math.round((nz*inv*.5+.5)*255);
      out[o+3]=255;
    }
  }
  iceNormals=new Texture3D({width:s,height:s,data:out},{wrapS:'repeat',wrapT:'repeat',mipmaps:true,anisotropy:4});
  return iceNormals;
}

/** Seamless along the crest, faded towards both shores. The height of the foam varies along each stroke. */
export function wavePlate():Texture3D{
  const width=256,height=64,pixels=new Uint8Array(width*height*4);
  const sat=(v:number)=>Math.max(0,Math.min(1,v));
  const sin=Math.sin;
  for(let x=0;x<width;x++){
    const a=2*Math.PI*(x+.5)/width;
    const shift=.026*sin(3*a)+.018*sin(8*a)+.007*sin(33*a);
    for(let y=0;y<height;y++){
      const v=(y+.5)/height-.5;
      const u=a+.39*v+.042*sin(a*2-v*13);
      const teeth=sin(15*u+sin(8*u))+.55*sin(26*u)+.44*sin(47*u-.5);
      const lip=sat(1.46-Math.abs(v-shift)*13+teeth*.53);
      const thread=sat(teeth-5*Math.abs(v))*sat(1.5-3*Math.abs(v));
      const bubbles=sat(sin(u*58+v*21)*sin(v*91+u*8)*4-2.5)*sat(1-4*Math.abs(v));
      const foam=sat(lip+thread+bubbles),n=(y*width+x)*4;
      pixels[n]=129+Math.round(126*foam);
      pixels[n+1]=187+Math.round(68*foam);
      pixels[n+2]=206+Math.round(49*foam);
      pixels[n+3]=Math.round(255*sat(1.98-Math.abs(v)*3.72)*(.83+.17*foam));
    }
  }
  return new Texture3D({width,height,data:pixels},{wrapS:'repeat',wrapT:'clamp',mipmaps:true,colorSpace:'srgb'});
}

/** A tilted bead with a cold rim and a single white glint. One texture serves the whole spray. */
export function sprayPlate():Texture3D{
  const side=24,data=new Uint8Array(side*side*4);
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const v=(y+.5)/side*2-1,u=(x+.5)/side*2-1-.17*v;
    const dist=Math.hypot(u*(1.54-.31*v),v*1.1);
    const glint=Math.exp(-((u+.19)**2+(v+.32)**2)*23);
    const opacity=Math.min(1,Math.max(0,7*(1-dist)))*Math.min(1,.42+.35*dist+.65*glint);
    const n=(y*side+x)*4;
    data[n]=158+glint*97;
    data[n+1]=219+glint*36;
    data[n+2]=255;
    data[n+3]=Math.round(opacity*255);
  }
  return new Texture3D({width:side,height:side,data},{mipmaps:true,colorSpace:'srgb'});
}

export function groundPrintUVs(geometry:Geometry3D,cx:number,cz:number){
  const p=geometry.getAttribute('position')!;
  const uv=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++){
    uv[i*2]=(p.data[i*3]+cx)/6.7;
    uv[i*2+1]=(p.data[i*3+2]+cz)/6.7;
  }
  geometry.setAttribute('uv',new Attribute3D(uv,2));
}
