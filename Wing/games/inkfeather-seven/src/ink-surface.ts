// SPDX-License-Identifier: Apache-2.0
// A calligraphic stroke has pressure in two axes. Each section is swept
// perpendicular to its tangent. The two tips close with fans, not zero-area rings.
import type { ModelBuilder } from './kit/model3d.ts';

type Vec3 = [number,number,number];
export type Section = [x:number, y:number, z:number, halfWidth:number, halfDepth:number];
type Wash = number | ((t:number, u:number, v:number, i:number) => number);
const unit = (x:number,y:number,z:number):Vec3 => {
  const len = Math.hypot(x,y,z);
  if (len < 1e-10) throw Error('An ink stroke needs a tangent');
  return [x/len,y/len,z/len];
};
function normal(a:Vec3,b:Vec3):Vec3 {
  return unit(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]);
}
export function mix(a:number,b:number,t:number) {
  t = Math.min(1,Math.max(0,t));
  const channel = (n:number) => Math.round(((a>>n)&255)*(1-t)+((b>>n)&255)*t);
  return channel(16)<<16 | channel(8)<<8 | channel(0);
}

export function wash(m:ModelBuilder,label:string,path:Section[],axis:Vec3,sides:number,color:Wash) {
  const points:Vec3[] = [], colors:number[] = [], indices:number[] = [];
  const coords:number[]=[];
  const normals:Vec3[] = [];
  const last=path.length-1;
  let previous=0;
  for (let i=0;i<=last;i++) {
    const [x,y,z,r,h]=path[i], base=points.length;
    const a=path[Math.max(0,i-1)], b=path[Math.min(last,i+1)];
    const tangent=unit(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const deep=normal(tangent,axis), wide=normal(deep,tangent);
    const tip=i===0 || i===last;
    for (let j=0;j<(tip?1:sides);j++) {
      const angle=j*2*Math.PI/sides;
      const u=tip?0:Math.cos(angle), v=tip?0:Math.sin(angle);
      points.push([x+r*u*wide[0]+h*v*deep[0],y+r*u*wide[1]+h*v*deep[1],z+r*u*wide[2]+h*v*deep[2]]);
      coords.push(.025+.951*i/last,.5+.482*u);
      colors.push(typeof color==='number'?color:color(i/last,u,v,i));
      normals.push([0,0,0]);
    }
    if (i) for (let j=0;j<sides;j++) {
      const k=(j+1)%sides;
      if(i===1) indices.push(0,base+k,base+j);
      else if(i===last) indices.push(previous+j,previous+k,base);
      else indices.push(previous+j,previous+k,base+j,base+j,previous+k,base+k);
    }
    previous=base;
  }
  // Accumulate the area vector only within one stroke. Adjacent vanes keep
  // distinct edges even where their tips meet.
  for(let i=0;i<indices.length;i+=3) {
    const a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]];
    const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2];
    const vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
    for(let n=i;n<i+3;n++){
      const v=normals[indices[n]];
      v[0]+=uy*vz-uz*vy; v[1]+=uz*vx-ux*vz; v[2]+=ux*vy-uy*vx;
    }
  }
  const p:number[]=[],ns:number[]=[],cs:number[]=[],uv:number[]=[];
  const smooth=normals.map(v=>unit(...v));
  for(const index of indices) {
    p.push(...points[index]); ns.push(...smooth[index]); cs.push(colors[index]);
    uv.push(coords[index*2],coords[index*2+1]);
  }
  m.inkSurface(p,ns,cs,uv,label);
}

/** The bend is a midpoint offset. Width and value can change independently
 * from root to tip, leaving light along a quill without a second draw. */
export function stroke(m:ModelBuilder,label:string,a:Vec3,b:Vec3,bow:Vec3,axis:Vec3,
    width:number,depth:number,paint:Wash,rings=4,sides=6) {
  const path:Section[]=[];
  for(let i=0;i<=rings+1;i++) {
    const t=i/(rings+1), bend=4*t*(1-t);
    const d=(k:number)=>a[k]+(b[k]-a[k])*t+bow[k]*bend;
    const pressure=Math.sqrt(bend)*(1.17-.55*t);
    path.push([d(0),d(1),d(2),width*pressure,depth*pressure]);
  }
  wash(m,label,path,axis,sides,paint);
}
