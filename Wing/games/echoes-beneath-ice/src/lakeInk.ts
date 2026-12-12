import { Mesh3D, createGeometry3D, createUnlitMaterial3D } from '@egret/3d';

export type IcePoint = readonly [number,number];
export interface IceStroke {
  path:readonly IcePoint[];
  /** Half-width in metres, optionally varying along the length of the brushstroke. */
  width:number|((u:number)=>number);
  color:number;
  begin?:number;
  end?:number;
  /** 连续界线在拐角处共用两侧的端点，宽描边不会在折角处断开。 */
  joined?:boolean;
}
export const clamp01=(v:number)=>Math.min(1,Math.max(0,v));
/** 同一根实界的午夜蓝底墨和浅色压线。两笔共用路径与一次绘制，中心线就是判定边界。 */
export function dangerEdge(path:readonly IcePoint[],color:number):IceStroke[]{
  return [{path,width:.15,color:0x101822,joined:true},{path,width:.064,color,joined:true}];
}
export function bow(r:number,from:number,to:number,steps=36):IcePoint[] {
  return Array.from({length:steps+1},(_,i)=>{
    const a=from+(to-from)*i/steps;
    return [r*Math.sin(a),r*Math.cos(a)];
  });
}
const channel=(x:number)=>{const c=x/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;};

/** 冰面用世界米作单位。每根线只更新一个共享位置缓冲；未到笔锋的三角形收拢，无需逐帧创建 Mesh。 */
export function iceInk(name:string,strokes:readonly IceStroke[],height=.045,additive=false,fog=false){
  const strips=strokes.map(s=>{
    const lengths=[0];
    const normals:IcePoint[]=[];
    for(let i=1;i<s.path.length;i++){
      const dx=s.path[i][0]-s.path[i-1][0],dz=s.path[i][1]-s.path[i-1][1],d=Math.hypot(dx,dz);
      lengths.push(lengths[i-1]+d);
      if(s.joined)normals.push([-dz/(d||1),dx/(d||1)]);
    }
    const last=s.path.length-1,closed=Math.hypot(s.path[0][0]-s.path[last][0],s.path[0][1]-s.path[last][1])<.00001;
    const joins=s.joined?s.path.map((_,i):IcePoint=>{
      const a=normals[i-1]??normals[closed?last-1:0],b=normals[i]??normals[closed?0:last-1];
      const x=a[0]+b[0],z=a[1]+b[1],den=Math.max(.30,1+a[0]*b[0]+a[1]*b[1]);
      return [x/den,z/den];
    }):undefined;
    return {s,joins,ends:lengths.map(d=>d/(lengths[lengths.length-1]||1))};
  });
  const segments=strips.reduce((n,strip)=>n+strip.s.path.length-1,0);
  const positions=new Float32Array(segments*18),colors=new Float32Array(positions.length);
  let index=0;
  for(const {s} of strips){
    const color=[channel(s.color>>16),channel((s.color>>8)&255),channel(s.color&255)];
    for(let i=1;i<s.path.length;i++){for(let k=0;k<6;k++){colors.set(color,index);index+=3;}}
  }
  const geometry=createGeometry3D({positions,colors,normals:new Float32Array(positions.length)});
  const material=createUnlitMaterial3D({vertexColors:true,fog,side:'double',alphaMode:'blend',blending:additive?'additive':'normal',depthWrite:false,toneMapped:fog});
  const mesh=new Mesh3D(geometry,material);
  mesh.name=name;mesh.castShadow=false;mesh.receiveShadow=false;mesh.frustumCulled=false;
  const attr=geometry.getAttribute('position')!;attr.dynamic=true;
  const points=attr.data;
  let old=-1;
  function reveal(progress:number){
    const amount=clamp01(progress);if(old===amount)return;old=amount;
    let offset=0;
    for(const {s,ends,joins} of strips){
      const start=s.begin??0,finish=s.end??1;
      const local=clamp01((amount-start)/Math.max(.001,finish-start));
      for(let i=1;i<s.path.length;i++){
        const a=s.path[i-1],b=s.path[i],u=ends[i-1],v=ends[i];
        const t=clamp01((local-u)/Math.max(.00001,v-u));
        const dx=b[0]-a[0],dz=b[1]-a[1],d=Math.hypot(dx,dz)||1;
        const nx=-dz/d,nz=dx/d;
        const w1=typeof s.width==='number'?s.width:s.width(u);
        const w2=typeof s.width==='number'?s.width:s.width(u+(v-u)*t);
        const x=a[0]+t*dx,z=a[1]+t*dz;
        const startX=joins?.[i-1][0]??nx,startZ=joins?.[i-1][1]??nz;
        const endX=joins?startX+(joins[i][0]-startX)*t:nx,endZ=joins?startZ+(joins[i][1]-startZ)*t:nz;
        const ax=a[0]+startX*w1,az=a[1]+startZ*w1,bx=a[0]-startX*w1,bz=a[1]-startZ*w1;
        const cx=x-endX*w2,cz=z-endZ*w2,ex=x+endX*w2,ez=z+endZ*w2;
        points.set([ax,height,az,bx,height,bz,cx,height,cz,ax,height,az,cx,height,cz,ex,height,ez],offset);
        offset+=18;
      }
    }
    attr.touch();
  }
  reveal(1);
  return {mesh,material,reveal,dispose(){mesh.removeFromParent();material.dispose();geometry.dispose();}};
}
