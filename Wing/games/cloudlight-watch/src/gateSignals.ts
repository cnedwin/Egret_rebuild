import type { Content, Point } from './content.ts';
import { screenPoint, type cameraFrame } from './camera.ts';
import type { Run } from './state.ts';

/** How far the window reaches past the design on each side, as `spare` in edges.ts tells it. */
export interface Spare { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
const none: Spare = {left:0,right:0,top:0,bottom:0};

/** Position the plate above the lintel; keep its lettering inside the tactical viewport. */
export function gatePlates(c: Content, r: Run, frame?: ReturnType<typeof cameraFrame>, edge = none) {
    const placed:Point[]=[];
    const rowEnd=(c.waves[r.wave].groups.length>2?123:90)+edge.top;
    const bottom=(r.selected?249:417)+edge.bottom;
    return Object.values(c.routes).map(route=>{
        const [x,z]=route.points[0];
        const anchor=screenPoint(r.camera,x,2.35,z,false,c.level.lens,frame);
        const cx=Math.max(22+edge.left,Math.min(938+edge.right,anchor.x));
        const desired=Math.max(rowEnd,Math.min(bottom,anchor.y-18));
        const near=placed.filter(([px])=>Math.abs(px-cx)<38);
        // Pick the closest free edge of the occupied labels, even when zoomed in.
        const candidates=[desired,rowEnd,bottom,...near.flatMap(([,py])=>[py-30,py+30])];
        const cy=candidates.filter(y=>y>=rowEnd && y<=bottom && near.every(([,py])=>Math.abs(y-py)>=29.99))
            .sort((a,b)=>Math.abs(a-desired)-Math.abs(b-desired))[0]??desired;
        placed.push([cx,cy]);
        return {cx,cy,anchor};
    });
}

export function forecastPulse(preparing:boolean,wait:number,warning:number,start:number,flash:number) {
    if(!preparing)return Math.max(0,Math.min(1,flash/.32));
    const until=wait+start;
    return until<=warning ? .55+.45*Math.cos(until*2*Math.PI) : 0;
}
