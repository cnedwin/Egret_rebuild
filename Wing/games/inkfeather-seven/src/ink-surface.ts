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

/** `grain` 0 leaves the dry-brush streaks out, for silk, skin and horn. */
export function wash(m:ModelBuilder,label:string,path:Section[],axis:Vec3,sides:number,color:Wash,grain=1) {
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
      coords.push(.025+.951*i/last,.5+.482*u*grain);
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

/** How a brush is pressed: what sets a plume from a torn hem is only these numbers. */
export interface Press {
  /** Which way the painted face looks. Up unless given. */
  readonly face?: Vec3;
  /** Bristles side by side; each keeps one tone, so more of them show more streaks. 5 unless given. */
  readonly bristles?: number;
  /** Where along the stroke the bristles part, 0 to 1. .62 unless given. */
  readonly part?: number;
  /** How unevenly they run dry, 0 for one clean end to 1 for a torn one. .3 unless given. */
  readonly dry?: number;
  /** The width left at the far end: 0 closes to a point, 1 stays open as cloth does. .3 unless given. */
  readonly spread?: number;
  /** The width at the root, as a share of the whole. .3 unless given. */
  readonly root?: number;
  /** How far it arches across its width, and how it is turned about its length, so a row overlaps like shingles. */
  readonly arch?: number;
  readonly roll?: number;
  /** 0 leaves out the fine streaks of a dry brush, for clean white plumes. 1 unless given. */
  readonly grain?: number;
  readonly seed?: number;
}
const wear=(n:number)=>{ const v=Math.sin(n*12.9898)*43758.5453; return v-Math.floor(v); };
const ease=(t:number)=>{ const k=Math.min(1,Math.max(0,t)); return k*k*(3-2*k); };

/** One press of a brush, from `a` to `b`: bristles that travel together, part, and run dry one after another.
 * It is a single painted face with no back, so a plume costs nine triangles a bristle and its torn end stays sharp
 * at any size. `paint` gives the ink of a bristle from its place along the stroke, across it, and a number of its own. */
export function bristle(m:ModelBuilder,label:string,a:Vec3,b:Vec3,bow:Vec3,across:Vec3,width:number,
    paint:(t:number,u:number,own:number)=>number,press:Press={}) {
  const { face=[0,1,0], bristles=5, part=.62, dry=.3, spread=.3, root=.3, arch=.5, roll=0, grain=1, seed=0 }=press;
  const points:number[]=[], normals:number[]=[], pigments:number[]=[], uv:number[]=[];
  const place=(t:number):Vec3=>{ const k=4*t*(1-t); return [0,1,2].map(i=>a[i]+(b[i]-a[i])*t+bow[i]*k) as Vec3; };
  const rib=(t:number)=>{
    const before=place(Math.max(0,t-.02)), after=place(Math.min(1,t+.02));
    const along=unit(after[0]-before[0],after[1]-before[1],after[2]-before[2]);
    let deep=normal(along,across);
    if(deep[0]*face[0]+deep[1]*face[1]+deep[2]*face[2]<0) deep=[-deep[0],-deep[1],-deep[2]];
    let wide=normal(deep,along);
    if(wide[0]*across[0]+wide[1]*across[1]+wide[2]*across[2]<0) wide=[-wide[0],-wide[1],-wide[2]];
    const c=Math.cos(roll), s=Math.sin(roll);
    return { at:place(t), half:width*(root+(1-root)*ease(t/.3))*(1-(1-spread)*ease((t-.42)/.58)),
      wide:wide.map((v,i)=>v*c+deep[i]*s) as Vec3, deep:deep.map((v,i)=>v*c-wide[i]*s) as Vec3 };
  };
  const corner=(r:ReturnType<typeof rib>,u:number,t:number,pigment:number)=>{
    const lift=arch*.5*r.half*(1-u*u), n=unit(...r.deep.map((v,i)=>v+r.wide[i]*arch*1.5*u) as Vec3);
    return { p:r.at.map((v,i)=>v+r.wide[i]*r.half*u+r.deep[i]*lift) as Vec3, n, pigment, uv:[.025+.951*t,.5+.482*u*grain] };
  };
  type Corner=ReturnType<typeof corner>;
  const face3=(one:Corner,two:Corner,three:Corner)=>{
    const [p,q,r]=[one.p,two.p,three.p];
    const nx=(q[1]-p[1])*(r[2]-p[2])-(q[2]-p[2])*(r[1]-p[1]);
    const ny=(q[2]-p[2])*(r[0]-p[0])-(q[0]-p[0])*(r[2]-p[2]);
    const nz=(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
    const order=nx*one.n[0]+ny*one.n[1]+nz*one.n[2]<0 ? [one,three,two] : [one,two,three];
    for(const v of order) { points.push(...v.p); normals.push(...v.n); pigments.push(v.pigment); uv.push(...v.uv); }
  };
  const shared=[0,.12,.32,part], ribs=shared.map(rib);
  for(let j=0;j<bristles;j++) {
    const own=wear(seed*7.31+j*3.17+1), left=-1+2*j/bristles, right=left+2/bristles, mid=(left+right)/2;
    const end=1-dry*(.12+.62*own+.26*Math.abs(mid));
    // Past the parting each bristle narrows about its own middle, so paper shows between them.
    const bend=part+(end-part)*.55, narrow=rib(bend), tip=rib(end);
    const edge=(r:ReturnType<typeof rib>,u:number,t:number)=>corner(r,u,t,paint(t,mid,own));
    for(let i=1;i<ribs.length;i++) {
      const [t,at]=[shared[i-1],shared[i]];
      const p=edge(ribs[i-1],left,t), q=edge(ribs[i-1],right,t), r=edge(ribs[i],left,at), s=edge(ribs[i],right,at);
      face3(p,q,r); face3(r,q,s);
    }
    const l=mid+(left-mid)*.74, k=mid+(right-mid)*.74;
    const p=edge(ribs[3],left,part), q=edge(ribs[3],right,part), r=edge(narrow,l,bend), s=edge(narrow,k,bend);
    face3(p,q,r); face3(r,q,s); face3(r,s,edge(tip,mid,end));
  }
  m.inkSurface(points,normals,pigments,uv,label);
}
