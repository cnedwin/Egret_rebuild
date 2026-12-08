import { Attribute3D, Texture3D, type Geometry3D } from '@egret/3d';

// 用固定刻刀方向制版。材质在世界／骨骼局部坐标取样，角色转身、冰板翻起时版纹跟着物件走。
type Plate='ice'|'cloth'|'reed'|'mountain';
const plates=new Map<Plate,Texture3D>();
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
  ctx.fillStyle=kind==='ice'?'#d3dedc':kind==='mountain'?'#d3d3bf':kind==='reed'?'#e4d5b5':'#f3e9d8';
  ctx.fillRect(0,0,s,s);
  // 每组刀痕有共同的曲率、入刀端和散开的尾梢。复制越界笔画以保持板间连续。
  const groups=kind==='ice'?39:kind==='mountain'?38:49;
  for(let i=0;i<groups;i++){
    const ox=rand()*s,oy=rand()*s;
    const angle=kind==='ice'?-.18+.25*Math.sin(oy*.023):kind==='mountain'?1.12+.49*Math.sin(ox*.047):kind==='reed'?1.52+.12*Math.sin(ox*.025):.98+.27*Math.sin(ox*.025);
    const len=(kind==='ice'?46:25)+rand()*(kind==='mountain'?143:82);
    const lines=3+Math.floor(rand()*9),pitch=2.7+rand()*4.5,arc=(rand()-.47)*(kind==='ice'?38:49);
    for(let j=0;j<lines;j++){
      const x=ox+(rand()-.50)*22,y=oy+j*pitch;
      const length=len*(.45+.66*rand()),width=(kind==='ice'?1.25:1.6)+rand()*2.9;
      const dark=rand()<.53;
      ctx.fillStyle=kind==='ice'?(dark?'#919f98':'#fbfcf4'):kind==='reed'?(dark?'#786f51':'#fff0cb'):dark?'#706f66':'#fff2d7';
      ctx.globalAlpha=kind==='cloth'?.50:kind==='mountain'?.69:.8;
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
    // 细霜脉以整张版的宽度衔接，低对比冷白与招式的高亮预兆分开。
    const vein=[[0,185],[82,156],[143,164],[216,123],[287,144],[350,127],[429,169],[512,185]];
    const strokes=[vein,[[143,164],[122,206],[80,229]],[[287,144],[321,102],[328,78]]];
    ctx.strokeStyle='#f3eee0';ctx.globalAlpha=.62;
    for(const points of strokes){
      ctx.lineWidth=points===vein?3:1.5;
      ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
      for(const [x,y] of points.slice(1))ctx.lineTo(x,y);
      ctx.stroke();
    }
  }
  ctx.globalAlpha=.36;
  for(let i=0;i<6000;i++){
    ctx.fillStyle=i%3?'#edf0d9':'#34454c';
    ctx.fillRect(rand()*s,rand()*s,rand()*2.9+.6,rand()*1.45+.4);
  }
  const texture=new Texture3D(canvas,{wrapS:'repeat',wrapT:'repeat',mipmaps:true,anisotropy:4,colorSpace:'srgb'});
  plates.set(kind,texture);return texture;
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
