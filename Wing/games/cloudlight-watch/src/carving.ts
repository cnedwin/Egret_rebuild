import { defineModel, type ModelBuilder, ModelPiece, type ModelOptions } from './kit/model3d.ts';

export type V = [number, number, number];
const degrees = 180 / Math.PI;

// The old jewels have two hexagonal belts and pointed ends. Retain that profile
// for armour, eyes, lantern glass and crystals, including the elongated cuts.
export function jewel(m: ModelBuilder, size: V, color: number) {
    return m.lathe([[0,-1],[.8660254,-.5],[.8660254,.5],[0,1]],color,6)
        .scale(...size);
}

export function spar(m: ModelBuilder, a: V, b: V, width: number, color: number) {
    const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
    const length=Math.hypot(dx,dy,dz);
    return m.box(width,length,width,color)
        .turn(0,0,-Math.asin(dx/length)*degrees).turn(Math.atan2(dz,dy)*degrees)
        .at((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2);
}

export function carving(m: ModelBuilder) {
    function place(piece:ModelPiece, point:V, rotation:V=[0,0,0]) {
        return piece.turn(rotation[0]*degrees,rotation[1]*degrees,rotation[2]*degrees).at(...point);
    }
    return {
        m,
        pair(makeRight:()=>void) {
            const first=m.partsOf().length;
            makeRight();
            return m.mirror('x',new ModelPiece(m.partsOf().slice(first)));
        },
        box(point:V, size:V, color:number, rotation?:V) {
            return place(m.box(...size,color),point,rotation);
        },
        drum(point:V, size:V, color:number, top=1, sides=8, rotation?:V) {
            return place(m.taper(1,top,size[1],color,sides).turn(0,-180/sides).scale(size[0],1,size[2]),point,rotation);
        },
        gem(point:V, size:V, color:number, rotation?:V) {
            return place(jewel(m,size,color),point,rotation);
        },
        beam:(a:V,b:V,width:number,color:number)=>spar(m,a,b,width,color),
        facet:(a:V,b:V,c:V,color:number)=>m.facet(a,b,c,color)
    };
}
export type Carving = ReturnType<typeof carving>;

// These profiles are laid out from nose to tail. Bake them into Wing's +Z
// forward frame about the mount origin, including asymmetric overhangs.
export function forwardModel(id:string, make:(parts:Carving)=>void, options?:ModelOptions) {
    return carved(id,p=>{
        make(p);
        const assembly=p.m.all();
        const [x,,z]=assembly.middle;
        assembly.turn(0,180,0).at(-x,undefined,-z);
    },options);
}

export function carved(id:string, make:(parts:Carving)=>void, options?:ModelOptions) {
    return defineModel(id,m=>make(carving(m)),options);
}
