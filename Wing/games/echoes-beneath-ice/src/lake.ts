import { Mesh3D, Texture3D, createGeometry3D, createUnlitMaterial3D, type Play3DGame } from '@egret/3d';
import {printPlate} from './woodcut.ts';

type P=[number,number,number];
function rgb(c:number){return [c>>16,(c>>8)&255,c&255].map(n=>{const v=n/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});}
function mixHex(a:number,b:number,t:number){
  const u=Math.max(0,Math.min(1,t));
  const ch=(s:number)=>Math.round(((a>>s)&255)*(1-u)+((b>>s)&255)*u);
  return (ch(16)<<16)|(ch(8)<<8)|ch(0);
}
let mistGradient:Texture3D|undefined;
function softMistTexture():Texture3D{
  if(mistGradient)return mistGradient;
  const w=8,h=64,data=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++){
    const v=(y+.5)/h;
    const alpha=Math.round(255*Math.pow(Math.sin(Math.PI*v),1.85));
    for(let x=0;x<w;x++){
      const o=(y*w+x)*4;
      data[o]=data[o+1]=data[o+2]=255;
      data[o+3]=alpha;
    }
  }
  mistGradient=new Texture3D({width:w,height:h,data},{wrapS:'repeat',wrapT:'clamp',mipmaps:false});
  return mistGradient;
}
function batch(){
  const positions:number[]=[],colors:number[]=[];
  return {tri(a:P,b:P,c:P,ca:number,cb=ca,cc=ca){
    positions.push(...a,...b,...c);colors.push(...rgb(ca),...rgb(cb),...rgb(cc));
  },finish(name:string,printed=false,useFog=false){
    const uvs:number[]=[];
    if(printed)for(let i=0;i<positions.length;i+=9){
      const angle=Math.atan2(positions[i],positions[i+2]);
      for(let j=i;j<i+9;j+=3){
        const a=Math.atan2(positions[j],positions[j+2])-angle;
        uvs.push((angle+Math.atan2(Math.sin(a),Math.cos(a)))*.47746,1-Math.min(.98,Math.max(.01,positions[j+1]/10.5)));
      }
    }
    const geometry=createGeometry3D({positions,colors,uvs:printed?uvs:undefined});
    const material=createUnlitMaterial3D({vertexColors:true,side:'double',fog:useFog,map:printed?printPlate('mountain'):undefined});
    const mesh=new Mesh3D(geometry,material);mesh.name=name;mesh.receiveShadow=false;mesh.castShadow=false;
    return {mesh,dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
  }};
}
const tau=Math.PI*2;
const SUN_YAW=Math.atan2(6.2,-3.6);
function ringPoint(r:number,a:number,y:number):P{return [r*Math.sin(a),y,r*Math.cos(a)];}
function horizonMist(shoreHorizon:number){
  const positions:number[]=[],colors:number[]=[],uvs:number[]=[];
  const segments=64;
  for(const [r,yLo,yHi,strength] of [[36,-1.1,3.2,.78],[48,-1.3,5.4,.94]] as const){
    for(let i=0;i<segments;i++){
      const a0=i*tau/segments,a1=(i+1)*tau/segments;
      const warm0=Math.pow(Math.max(0,Math.cos(a0-SUN_YAW)),2.6)*.38;
      const warm1=Math.pow(Math.max(0,Math.cos(a1-SUN_YAW)),2.6)*.38;
      const baseFog=mixHex(0x1f3644,shoreHorizon,.42*strength);
      const c0=mixHex(baseFog,0xd4a884,warm0),c1=mixHex(baseFog,0xd4a884,warm1);
      const bl=ringPoint(r,a0,yLo),br=ringPoint(r,a1,yLo),tl=ringPoint(r,a0,yHi),tr=ringPoint(r,a1,yHi);
      positions.push(...bl,...br,...tr, ...bl,...tr,...tl);
      colors.push(...rgb(c0),...rgb(c1),...rgb(c1), ...rgb(c0),...rgb(c1),...rgb(c0));
      uvs.push(0,0, 1,0, 1,1, 0,0, 1,1, 0,1);
    }
  }
  const geometry=createGeometry3D({positions,colors,uvs});
  const material=createUnlitMaterial3D({
    vertexColors:true,map:softMistTexture(),side:'double',fog:false,
    alphaMode:'blend',depthWrite:false,opacity:.58
  });
  const mesh=new Mesh3D(geometry,material);
  mesh.name='水天寒霭渐融层';mesh.receiveShadow=false;mesh.castShadow=false;
  return {mesh,dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
}
export function winterAir(game:Play3DGame,shoreIndex:number){
 const sky=batch();
 const horizonColors=[0x58768c,0x526987,0x465d78,0x675f73,0x394f6b,0x9e7266];
 const hour=Math.max(0,shoreIndex)%horizonColors.length;
 const baseHorizon=horizonColors[hour];
 const bands:[number,number][]=[[-20,0x182a34],[-2.2,0x1f3542],[0,baseHorizon],[3.6,0x466387],[12,0x273f63],[28,0x182d4f],[58,0x0f2242],[110,0x09162e]];
 for(let j=1;j<bands.length;j++)for(let i=0;i<64;i++){
   const a=i*tau/64,b=(i+1)*tau/64,[lo,c]=bands[j-1],[hi,d]=bands[j];
   const dawnLo=lo>=-3&&lo<=12?Math.pow(Math.max(0,Math.cos(a-SUN_YAW)),2.6)*(lo===0?.42:.18):0;
   const dawnLoB=lo>=-3&&lo<=12?Math.pow(Math.max(0,Math.cos(b-SUN_YAW)),2.6)*(lo===0?.42:.18):0;
   const dawnHi=hi>=-3&&hi<=12?Math.pow(Math.max(0,Math.cos(a-SUN_YAW)),2.6)*(hi===0?.42:.18):0;
   const dawnHiB=hi>=-3&&hi<=12?Math.pow(Math.max(0,Math.cos(b-SUN_YAW)),2.6)*(hi===0?.42:.18):0;
   const cA=mixHex(c,0xe6b48a,dawnLo),cB=mixHex(c,0xe6b48a,dawnLoB);
   const dA=mixHex(d,0xe6b48a,dawnHi),dB=mixHex(d,0xe6b48a,dawnHiB);
   const bl=ringPoint(70,a,lo),br=ringPoint(70,b,lo),tl=ringPoint(70,a,hi),tr=ringPoint(70,b,hi);
   sky.tri(bl,br,tr,cA,cB,dB);sky.tri(bl,tr,tl,cA,dB,dA);
 }
 // 月轮与薄云同在远方。没有镜头定位的平面背景，沿湖任意绕行仍可见连续地平线。
 const moon:P=[-19+hour*3.5,9.9+hour*.65,-60], radius=3.06;
 for(let i=0;i<56;i++){const a=i*tau/56,b=(i+1)*tau/56;
   sky.tri(moon,[moon[0]+radius*Math.cos(a),moon[1]+radius*Math.sin(a),moon[2]],[moon[0]+radius*Math.cos(b),moon[1]+radius*Math.sin(b),moon[2]],0xffe2ad);
 }
 // 风把云层拉成断续的长笔。云脚只比天色亮一档，山后的留白托住屋檐和兵器。
 for(let i=0;i<21;i++){
   const start=i*2.39996,span=.27+.035*(i%6),y=8+(i%7)*2.3;
   const tone=[0x425a7d,0x506b8f,0x5c7492][i%3];
   const edge=(u:number,upper:boolean)=>{
     const wave=Math.sin(u*Math.PI),rise=upper?wave*(.7+.16*(i%4)):0;
     return ringPoint(64,start+span*u,y+.74*Math.sin(3*u+i)+rise);
   };
   for(let j=0;j<8;j++){
     const a=j/8,b=(j+1)/8;
     sky.tri(edge(a,false),edge(b,false),edge(b,true),tone);
     sky.tri(edge(a,false),edge(b,true),edge(a,true),tone);
   }
 }
 const skyline=batch();
 // 三层可绕行的山脊。远层用软色，近层留硬朗的背阴切面，雪线沿真实脊面折转。
 const peaks=[2.1,3.0,2.6,6.8,4.5,3.2,2.9,5.5,4.3,3.1,3.3,6.4,4.2,5.1,3.3,2.4,4.1,4.7,3.2,8.4,5.7,4.0,7.2,5.8,3.6,5,3.3,2.8,4.7,3.8,2.7,3.4];
 for(let layer=0;layer<3;layer++){
   const n=peaks.length*9,r=58-layer*9;
   const hazeShare=[.52,.32,.16][layer];
   const light=mixHex([0xa8bcc2,0x8ea6ad,0x748d94][layer],baseHorizon,hazeShare*.55);
   const mist=mixHex([0x6b838c,0x556f79,0x425b66][layer],0x223a48,hazeShare);
   const dark=mixHex([0x435c68,0x344d59,0x263d49][layer],0x182a34,.38+hazeShare*.45);
   const footMist=mixHex(0x1c323f,baseHorizon,.24*(3-layer));
   const sample=(i:number)=>{
     const j=(i+n)%n,x=j/9,frac=x%1,k=(Math.floor(x)+layer*7+hour*2)%peaks.length;
     const a=(j+layer*2.85+hour*.9)*tau/n;
     const soft=frac*(.48+.52*frac*(3-2*frac));
     // 各岸的山谷、积雪山肩和裸露陡壁各成片，山头不会沿着水岸等距重复。
     const valley=Math.max(0,.72*Math.cos(a*2.0-hour*.19)+.39*Math.sin(a*3+layer*1.3));
     const massif=1+.20*Math.cos(a*3.0+layer*.90)-valley*.74;
     const height=(peaks[k]*(1-soft)+peaks[(k+1)%peaks.length]*soft)*(1.20-layer*.20)*massif;
     return {a,y:height+2.6-layer*.97+.37*Math.sin(j*1.39+layer)*Math.sin(frac*Math.PI)+.51*Math.sin(j*.33+layer),r:r+.62*Math.sin(j*.61+layer)};
   };
   for(let i=0;i<n;i++){
     const p=sample(i),q=sample(i+1),left=ringPoint(p.r,p.a,p.y),right=ringPoint(q.r,q.a,q.y);
     const ridge=ringPoint(p.r-1.02,p.a,p.y*.42+.25),ridge2=ringPoint(q.r-1.02,q.a,q.y*.42+.25);
     const foot=ringPoint(p.r-2.7,p.a,-.62),foot2=ringPoint(q.r-2.7,q.a,-.62);
     const tone=(j:number)=>{
       const slope=(sample(j+2).y-sample(j-2).y)*.33+.49,t=Math.max(0,Math.min(1,slope));
       const mixChannel=(shift:number)=>Math.round(((light>>shift)&255)*t+((dark>>shift)&255)*(1-t));
       return mixChannel(16)*65536+mixChannel(8)*256+mixChannel(0);
     };
     const near=tone(i),far=tone(i+1);
     skyline.tri(left,right,ridge,near,far,mist);skyline.tri(right,ridge2,ridge,far,mist,mist);
     skyline.tri(ridge,ridge2,foot,mist,mist,footMist);skyline.tri(ridge2,foot2,foot,mist,footMist,footMist);
     // 山脊背风雪肩柔和衔接山腹色调，避免生硬等距斜杠。
     if((i*59%47)<7&&q.y>=p.y-.08&&p.y>4.6){
       const edgeColor=mixHex(light,0xc2d1d4,.32),shadeColor=mixHex(mist,dark,.45);
       const run=.019+.013*(.5+.5*Math.sin(i*.67));
       const heights=[.92,.81,.71,.60],bends=[0,.48,.78,1.15];
       for(let h=1;h<heights.length;h++){
         const mark=(j:number,edge:number)=>{
           const angle=p.a+run*bends[j]+edge*(.0011+.0005*Math.sin(i+h));
           return ringPoint(r-3.10,angle,p.y*heights[j]+(edge>0?.035:0));
         };
         const a=mark(h-1,0),b=mark(h,0),c=mark(h-1,h%2?2.6:1.5),d=mark(h,h%2?1.5:.5);
         skyline.tri(a,b,c,edgeColor,mist,mist);skyline.tri(c,b,d,mist,mist,mist);
         skyline.tri(a,mark(h-1,-1.6),b,shadeColor,mist,shadeColor);
       }
     }
     if(q.y>p.y+.24&&i%7===0){
       const edge=ringPoint(p.r-.38,p.a+.013,p.y*.81);
       skyline.tri(left,right,edge,[0x9baba8,0x6e858a,0x566e74][layer],near,mist);
     }
     if(layer===2&&i%2===0&&Math.cos(p.a*5+hour*.41)+.5*Math.sin(p.a*11)>.03){
       const base=ringPoint(p.r-2.8,p.a,.02),h=.45+.74*(.5+.5*Math.sin(i*4.1));
       for(let j=0;j<3;j++){
         const a=p.a+j*.008,center=ringPoint(p.r-2.9,a,base[1]);
         const w=.23*(.75+j*.13),y=h*(.9+.18*j);
         skyline.tri([center[0]-w*Math.cos(a),.02,center[2]+w*Math.sin(a)],[center[0]+w*Math.cos(a),.02,center[2]-w*Math.sin(a)],[center[0],y,center[2]],0x304744,0x304744,0x394e49);
       }
     }
   }
 } const features=batch();
 // 裂纹为有分叉的窄冰脉，不规则偏移按场地固定。每条由内层暗缝和迎光的极细边缘组成。
 function line(x:number,z:number,xx:number,zz:number,width:number,color:number,y=.012){
   const dx=xx-x,dz=zz-z,d=Math.hypot(dx,dz)||1,ox=-dz/d*width,oz=dx/d*width;
   const a:P=[x+ox,y,z+oz],b:P=[xx+ox,y,zz+oz],c:P=[xx-ox,y,zz-oz],e:P=[x-ox,y,z-oz];
   features.tri(a,b,c,color);features.tri(a,c,e,color);
 }
 // All ground marks share the same mesh and leave with the first sheet of ice.
 // Keep the duel lane clear. The opaque top of a resting floe is at y=.000.
 for(let i=0;i<64;i++){
   const a=i*2.39996+hour*.25,r=2.32+(i*137%341)*.011;
   const x=Math.sin(a)*r,z=Math.cos(a)*r;
   if(i%3===0){
     // Pockets of frozen air: a pale rim around a recessed blue centre.
     for(let j=0;j<4;j++){
       const u=x+.097*j,v=z+.078*Math.sin(j*5+i),size=.058-.01*j;
       const p:P=[u,.007,v];
       for(let k=0;k<7;k++){
         const rim=(q:number):P=>[u+size*Math.sin(q*tau/7),.007,v+size*Math.cos(q*tau/7)];
         features.tri(p,rim(k),rim(k+1),0x284d66,k<3?0x83c9d6:0x46829b,0x5996af);
       }
     }
   }else{
     const span=.26+(i*41%23)/51;
     for(let j=0;j<4;j++){
       const w=span*(1-j*.19),u=x+.08*j,v=z+.055*j;
       features.tri([u-w,.008,v+.066],[u,.008,v-.012],[u+w,.008,v-.045],
                    0x47788b,j===1?0xbce1e4:0x669fb3,0x548798);
     }
   }
 }
 // Fan-shaped rime at the shore fades into the ice between warning arcs.
 for(let i=0;i<28;i++){
   const a=i*tau/28+.034*Math.sin(i*11),r=5.44+.48*Math.cos(i*13);
   const p=ringPoint(r,a,.011);
   for(let j=-2;j<=2;j++){
     const h=.36+.36*(.5+.5*Math.sin(i*11+j*1.8));
     const b=ringPoint(r-h,a+.036*j,.011);
     features.tri(p,b,[b[0]+.052,.011,b[2]-.034],0xb5e1e6,0x5797b1,0x64abc3);
     line(p[0],p[2],b[0],b[2],.009,0x8ebecd,.012);
   }
 }
 const paths=[
 [[-7.3,-1.9],[-5.9,-1.3],[-5.2,-1.45],[-4.01,-.68],[-3.28,-.9],[-2.64,-.2]],
 [[-5.2,-1.45],[-5.12,-2.15],[-4.73,-2.60]],
 [[-6.2,3.95],[-4.7,3.48],[-4.39,3.13],[-3.52,3.26],[-2.95,2.80],[-2.42,2.91]],
 [[-4.39,3.13],[-4.36,2.50],[-3.98,1.96]],
 [[6.60,1.81],[5.31,1.56],[4.85,.99],[3.80,1.02],[3.44,.46],[2.99,.61],[2.46,.31]],
 [[4.85,.99],[5.12,.23],[4.91,-.34]],
 [[1.82,-6.68],[1.97,-5.76],[1.41,-5.03],[1.51,-4.28],[1.15,-3.90]],
 [[2.46,5.95],[1.87,4.92],[1.44,4.99],[.80,4.15],[.21,4.05]],
 ];
 for(const pts of paths)for(let i=1;i<pts.length;i++){
   const [x,z]=pts[i-1],[xx,zz]=pts[i],w=.012*(1-i/(pts.length+2))+.003;
   line(x,z,xx,zz,w*2.7,0x193852,.014);
   line(x+.021,z+.015,xx+.021,zz+.015,w*.92,0x9bd4da,.016);
   if(i===1)line(xx,zz,xx+.14,zz-.39,.009,0x81b6c7,.015);
 }
 for(let i=0;i<120;i++){
   const a=i*2.39996,r=Math.sqrt((i+.5)/120)*6.75,x=Math.sin(a)*r,z=Math.cos(a)*r;
   const v=.03+((i*23)%35)/100;
   line(x,z,x+v,z-.17*v,.004+(i%4)*.002,[0x477079,0x62838a,0x345a65][i%3],.009);
 }
 const entries=[sky.finish('湖天渐层'),skyline.finish('套色木刻 · 远近三重雪脊',true,true),horizonMist(baseHorizon),features.finish('冰中留痕',false,true)];
 entries.forEach(e=>game.scene.addChild(e.mesh));
 return {onIce:entries[3].mesh,dispose(){entries.forEach(e=>e.dispose());}};
}
