import type {Point} from './content.ts';

export const capePennants=[[-7.9,-.3,1.5],[4.4,-4.6,1.9]];

export interface IslandLight {
    background:number; sky:number; ground:number; light:number;
    sun:number; sunFrom:[number,number,number]; sunIntensity:number; fog:number;
}

// Clockwise coastlines in X/Z. The ring's two interior outlines cut through the
// entire rock shelf, so the cloud sea can be seen through them at any yaw.
export interface IslandTerrain {
    coast: Point[];
    windows: Point[][];
    center: Point;
    depth: number;
    turf: number[];
    rim: number[];
    rock: number[];
}

type Edge = [Point, Point];
function edges(polygon:Point[]):Edge[] {
    return polygon.map((a,i)=>[a,polygon[(i+1)%polygon.length]]);
}
function cut([a,b]:Edge,z:number):number {
    return a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1]);
}

/** Fill each strip between consecutive shoreline latitudes in even–odd pairs.
 * Each pair is a convex trapezoid; open water stays empty even at concave bays. */
export function deckTriangles(shape:IslandTerrain):Point[][] {
    const contours=[shape.coast,...shape.windows], lines=contours.flatMap(edges);
    const heights=[...new Set(contours.flat().map(p=>p[1]))].sort((a,b)=>a-b);
    const triangles:Point[][]=[];
    for(let row=1;row<heights.length;row++){
        const lo=heights[row-1],hi=heights[row],mid=(lo+hi)/2;
        const hits=lines.filter(([a,b])=>(a[1]>mid)!==(b[1]>mid)).sort((a,b)=>cut(a,mid)-cut(b,mid));
        for(let i=0;i<hits.length;i+=2){
            const left=hits[i],right=hits[i+1];
            const ll:Point=[cut(left,lo),lo],lr:Point=[cut(right,lo),lo],ul:Point=[cut(left,hi),hi],ur:Point=[cut(right,hi),hi];
            if(lr[0]-ll[0]>1e-6)triangles.push([ll,ul,lr]);
            if(ur[0]-ul[0]>1e-6)triangles.push([lr,ul,ur]);
        }
    }
    return triangles;
}
