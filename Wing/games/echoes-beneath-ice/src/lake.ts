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
const SUN_YAW=Math.atan2(5.6,-3.6);
function ringPoint(r:number,a:number,y:number):P{return [r*Math.sin(a),y,r*Math.cos(a)];}

// 每岸从月色走向破晓，远景色阶已经含有空气透视，不再叠全局距离雾。
const hours = [
  [0x829fab,0x3f6178,0x1e3549],
  [0xa3b6bf,0x506e84,0x25394d],
  [0x829da9,0x405a71,0x203148],
  [0xb9a9ad,0x71647c,0x3e4159],
  [0xe2b9a2,0x85798c,0x475369],
  [0xf5cc98,0xbf8c82,0x53617a]
];
type Pigment = ReturnType<typeof batch>;
function skyDome(sky:Pigment,hour:number,moonAngle:number) {
  const [horizon, middle, zenith] = hours[hour];
  const moonHeight = 8.6+.37*hour;
  const skyColor = (a:number,y:number) => {
    const blue = y<12?mixHex(horizon,middle,(y-1)/11):mixHex(middle,zenith,(y-12)/13);
    const glow = Math.max(0,Math.cos(a-SUN_YAW))**4;
    const peach = mixHex(blue,0xffcb95,glow*(.24+hour*.062)*Math.max(0,1-Math.abs(y-4)/17));
    const delta = 2-2*Math.cos(a-moonAngle)+((y-moonHeight)/68)**2;
    return mixHex(peach,0xffeab8,.41*Math.exp(-delta*68));
  };
  const bands = [-20,0,3,6,9,12,16,25,80];
  for (let i=0;i<96;i++) {
    const a=tau*i/96,b=tau*(i+1)/96;
    for (let j=1;j<bands.length;j++) {
      const y=bands[j-1],h=bands[j];
      const l=ringPoint(72,a,y),r=ringPoint(72,b,y),tl=ringPoint(72,a,h),tr=ringPoint(72,b,h);
      const ca=skyColor(a,y),cb=skyColor(b,y),da=skyColor(a,h),db=skyColor(b,h);
      sky.tri(l,r,tr,ca,cb,db);
      sky.tri(l,tr,tl,ca,db,da);
    }
  }
  for (let i=0;i<128-hour*17;i++) {
    const a=i*2.39996,y=7.5+14*(.5+.5*Math.sin(i*8.191));
    if (Math.cos(a-moonAngle)>.99 && y<16) continue;
    const size=.046+.045*(i%5)/4;
    const hue=mixHex(skyColor(a,y),0xfff2d5,.4+.46*(i%3)/2);
    const t=ringPoint(70,a,y+size),b=ringPoint(70,a,y-size);
    sky.tri(t,b,ringPoint(70,a-size/70,y),hue);
    sky.tri(t,b,ringPoint(70,a+size/70,y),hue);
  }
  // 月沿的暖色散入冷天光。圆面朝向湖心，绕湖时月亮和山谷保持相对方位。
  const moon=ringPoint(66,moonAngle,moonHeight),radius=2.59;
  const ring = (i:number,r:number) => {
    const t=tau*i/64;
    return ringPoint(66,moonAngle+Math.cos(t)*radius*r*.92/66,moonHeight+Math.sin(t)*radius*r);
  };
  for (let i=0;i<64;i++) {
    const shade=mixHex(0xffedc3,0xfffcdf,.5+.5*Math.sin(tau*i/64));
    sky.tri(moon,ring(i,.87),ring(i+1,.87),0xffffe6,shade,shade);
    const edge=0xffdda0;
    sky.tri(ring(i,.87),ring(i,1),ring(i+1,1),shade,edge,edge);
    sky.tri(ring(i,.87),ring(i+1,1),ring(i+1,.87),shade,edge,shade);
  }
  // 同一条薄云用两三道长短不同的浅色笔触，不规则的破边掠过山口。
  for (let i=0;i<37;i++) {
    const a=i*2.39996,y=4.4+(i%12)*1.1;
    for (let j=0;j<2;j++) {
      const span=.16+.07*(i%5)-.063*j;
      const offset=a+j*.043;
      const point=(u:number,top:boolean) => ringPoint(62,offset+u*span,
        y+.41*j+.24*Math.sin(u*3.2+i)+(top?.22+.13*Math.cos(i):0)*Math.sin(Math.PI*u));
      const pigment=(u:number) => mixHex(skyColor(offset+u*span,y+.41*j),0xfff0ce,(j?.14:.24)*Math.sin(u*Math.PI));
      for (let k=0;k<6;k++) {
        const v=k/6,w=(k+1)/6;
        const left=pigment(v),right=pigment(w);
        sky.tri(point(v,false),point(w,false),point(w,true),left,right,right);
        sky.tri(point(v,false),point(w,true),point(v,true),left,right,left);
      }
    }
  }
}

function mountainInk(skyline:Pigment,hour:number,moonAngle:number) {
  const [horizon,middle]=hours[hour];
  const peaks=[2.1,3.0,2.6,6.8,4.5,3.2,2.9,5.5,4.3,3.1,3.3,6.4,4.2,5.1,3.3,2.4,4.1,4.7,3.2,8.4,5.7,4.0,7.2,5.8,3.6,5,3.3,2.8,4.7,3.8,2.7,3.4];
  const n=peaks.length*8;
  for (let layer=0;layer<3;layer++) {
    const r=57-9*layer;
    const back=mixHex([0xa9c2c9,0x668491,0x435966][layer],horizon,.21);
    const light=mixHex([0xfbeed9,0xd9e2dc,0xb7cbce][layer],horizon,.29);
    const shade=mixHex([0x8cabb6,0x4d707f,0x324a55][layer],middle,.19);
    const haze=mixHex(horizon,0x526f81,.22+layer*.19);
    // 各圈山肩错开，月下留一道较低的谷口。
    const ridge=Array.from({length:n},(_,j)=>{
      const a=(j+layer*3.1+hour*.61)*tau/n;
      const k=(Math.floor(j/8)+layer*7+hour*2)%peaks.length,u=(j%8)/8;
      const elevation=peaks[k]+(peaks[(k+1)%peaks.length]-peaks[k])*u;
      const shoulder=1+.16*Math.cos(a*3.0+layer*.9)-.67*Math.exp(-26*(1-Math.cos(a-moonAngle)));
      const fissure=.26*Math.sin(j*2.1+layer)+.15*Math.cos(j*3.1)+.43*Math.sin(j*.54+layer);
      const h=(elevation+1.61)*[1.18,.82,.39][layer]*shoulder+fissure*.69;
      return {a,h,r:r+.46*Math.sin(j*.59+layer)};
    });
    const profile=(i:number) => {
      const {a,h,r}=ridge[i%n];
      const slope=ridge[(i+2)%n].h-ridge[(i+n-2)%n].h;
      const tone=mixHex(shade,back,.44+slope*.34);
      const exposed=layer<2&&h>3.9&&slope>-.53;
      const snow=exposed?mixHex(back,light,.43+slope*.43):tone;
      const snowDepth=exposed?.10+.21*(.5+.5*Math.cos(i*2.07)):.045;
      return {
        tip:ringPoint(r,a,h), snow,
        shoulder:ringPoint(r-.62,a,h*(1-snowDepth)), tone,
        waist:ringPoint(r-1.67,a,h*.36),
        foot:ringPoint(r-3.2,a,-.72)
      };
    };
    const profiles = ridge.map((_,i)=>profile(i));
    for (let i=0;i<n;i++) {
      const p=profiles[i],q=profiles[(i+1)%n];
      skyline.tri(p.tip,q.tip,p.shoulder,p.snow,q.snow,p.snow);
      skyline.tri(q.tip,q.shoulder,p.shoulder,q.snow,q.tone,p.tone);
      skyline.tri(p.shoulder,q.shoulder,p.waist,p.tone,q.tone,back);
      skyline.tri(q.shoulder,q.waist,p.waist,q.tone,back,back);
      skyline.tri(p.waist,q.waist,p.foot,back,back,haze);
      skyline.tri(q.waist,q.foot,p.foot,back,haze,haze);
    }
  }
  // 远松的根收在低雾里，疏密由岸线的长波决定。
  const bank = (i:number) => {
    const a=tau*i/452;
    const grove=.34+.42*Math.cos(a*6)+.35*Math.sin(a*11+.47*hour);
    const r=31.5+1.2*Math.sin(a*8);
    const h=.35*grove-.21+.059*Math.sin(i*2.3);
    return {a,grove,r,h,edge:ringPoint(r,a,h),foot:ringPoint(r-.76,a,-.68)};
  };
  let q=bank(0);
  for (let i=0;i<452;i++) {
    const p=q;
    q=bank(i+1);
    const {a,r,grove}=p;
    if (Math.max(grove,q.grove)<-.21) continue;
    skyline.tri(p.edge,q.edge,q.foot,0x4d6773,0x4d6773,0x648a97);
    skyline.tri(p.edge,q.foot,p.foot,0x4d6773,0x648a97,0x648a97);
    if (grove<.24) continue;
    const h=grove*(.91+.81*Math.cos(i*2.3)**2);
    for (let j=0;j<3;j++) {
      const half=(.33-.076*j)*h/r, y=p.h-.095+.32*j*h;
      skyline.tri(ringPoint(r,a-half,y),ringPoint(r,a+half,y),ringPoint(r,a,y+.58*h),
        0x486975,0x536e75,0x3f5965);
    }
  }
}

export function winterAir(game:Play3DGame,shoreIndex:number) {
 const hour=Math.max(0,shoreIndex)%hours.length;
 const baseHorizon=hours[hour][0];
 const moonAngle=[-2.291,-2.198,-2.3,-2.26,-1.2,-2.72][hour];
 const sky=batch(),skyline=batch();
 skyDome(sky,hour,moonAngle);
 mountainInk(skyline,hour,moonAngle);
 const features=batch();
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
 const entries=[sky.finish('湖天渐层'),skyline.finish('套色木刻 · 远近三重雪脊',true,false),horizonMist(baseHorizon),features.finish('冰中留痕',false,true)];
 entries.forEach(e=>game.scene.addChild(e.mesh));
 return {onIce:entries[3].mesh,dispose(){entries.forEach(e=>e.dispose());}};
}

function horizonMist(shoreHorizon:number){
  const positions:number[]=[],colors:number[]=[],uvs:number[]=[];
  const segments=64;
  for(const [r,yLo,yHi,strength] of [[27,-1.46,3.11,.89],[41,-2.7,5.89,.97]] as const){
    for(let i=0;i<segments;i++){
      const a0=i*tau/segments,a1=(i+1)*tau/segments;
      const warm0=Math.pow(Math.max(0,Math.cos(a0-SUN_YAW)),2.6)*.38;
      const warm1=Math.pow(Math.max(0,Math.cos(a1-SUN_YAW)),2.6)*.38;
      const baseFog=mixHex(0x5e7d89,shoreHorizon,.73*strength);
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
    alphaMode:'blend',depthWrite:false,opacity:.46
  });
  const mesh=new Mesh3D(geometry,material);
  mesh.name='水天寒霭渐融层';mesh.receiveShadow=false;mesh.castShadow=false;
  return {mesh,dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
}
