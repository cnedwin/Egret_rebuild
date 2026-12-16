import { Object3D } from '@egret/3d';
import type { ModelBuilder, ModelKind, Vec3 } from './kit/model3d.ts';

// 每圈按高、横半径、纵半径、前移、横移裁片。沿用 v2 的环面拓扑、封口及材质合批。
// 只在建模时改截面，所有实例共用裁好的网格。
type Section = readonly [y:number, rx:number, rz:number, z?:number, x?:number];
type Cut = (row:number, side:number, front:number) => number;
export function shell(m:ModelBuilder, name:string, color:number, rows:Section[], sides=10, fold?:Cut) {
  const skin=m.lathe(rows.map((_,i)=>[1,i] as const),color,sides).name(name);
  const points=skin.partsOf()[0].points;
  for(let i=0;i<points.length;i+=3){
    const k=Math.round(points[i+1]+(rows.length-1)*.5);
    const [height,width,depth,z=0,x=0]=rows[k];
    const side=points[i],front=points[i+2];
    points[i]=x+side*width;
    points[i+1]=height+(fold?fold(k,side,front):0);
    points[i+2]=z+front*depth;
  }
  return skin;
}

export function joint(parent:Object3D, kind:ModelKind | null, x=0,y=0,z=0) {
  const node=kind?kind.object():new Object3D();
  parent.addChild(node);
  node.setPosition(x,y,z);
  return node;
}

export function piping(m:ModelBuilder, name:string, path:Vec3[], r:number, color:number, sides=5) {
  for(let i=1;i<path.length;i++) m.limb(path[i-1],path[i],r,color,{sides}).name(name);
}

export function unit(value:number) { return Math.max(0,Math.min(1,value)); }
export function ease(value:number) {
  const t=unit(value);
  return t*t*(3-2*t);
}
