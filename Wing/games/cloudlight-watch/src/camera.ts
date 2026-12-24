import type { Camera } from './state.ts';
import type { Content, Lens, Plot, Standard } from './content.ts';
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function orbit(c: Camera, r: Standard, dx: number, dy: number, sensitivity: number) {
    c.yaw = ((c.yaw + dx * sensitivity + 180) % 360 + 360) % 360 - 180;
    c.pitch = clamp(c.pitch + dy * .16, r.minPitch, r.maxPitch);
}

export function zoom(c: Camera, r: Standard, distance: number) { c.distance = clamp(distance, r.minDistance, r.maxDistance); }

export function cameraFrame(c: Camera, title = false,lens:Lens) {
    const a = c.yaw * Math.PI / 180, b = c.pitch * Math.PI / 180, rightX = Math.cos(a), rightZ = -Math.sin(a);
    const shift=title?lens.frontShift:0, tx=lens.cx+rightX*shift,tz=lens.cz+rightZ*shift,ty=-.65;
    const distance=c.distance+(title?lens.frontDistance:0);
    return { x: tx + Math.sin(a) * Math.cos(b) * distance, y: ty + Math.sin(b) * distance, z: tz + Math.cos(a) * Math.cos(b) * distance, tx, ty, tz };
}
type Frame = ReturnType<typeof cameraFrame>;

// Fit the default orbit between the wave forecast and cards. Move eye and aim together
// along camera-up, leaving the saved orbit and the player's zoom controls untouched.
export function deploymentFrame(c: Content, camera: Camera, wide: boolean) {
    const lens = c.level.lens, focal = 270 / Math.tan(lens.fov * Math.PI / 360);
    const top = ((wide ? 122 : 100) - 270) / focal, bottom = (282 - 270) / focal;
    const a = camera.yaw * Math.PI / 180, b = camera.pitch * Math.PI / 180;
    const sx = Math.sin(a), sz = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
    const frame = cameraFrame(camera, false, lens);
    let low = -Infinity, high = Infinity;
    function fit(x: number, y: number, z: number) {
        const along = (x-frame.tx)*sx + (z-frame.tz)*sz, h = y-frame.ty;
        const depth = -along*cb - h*sb, up = h*cb - along*sb;
        low = Math.max(low, up + top*depth);
        high = Math.min(high, up + bottom*depth);
    }
    for (const p of c.plots) fit(p.x, .34, p.z);
    for (const road of Object.values(c.routes)) for (const [x,z] of road.points) fit(x, .18, z);
    const extra = Math.max(0, (low-high)/(bottom-top) - camera.distance);
    const shift = (low + high + (bottom+top)*(camera.distance+extra))/2;
    frame.tx -= shift*sx*sb;
    frame.ty += shift*cb;
    frame.tz -= shift*sz*sb;
    frame.x = frame.tx + sx*cb*(camera.distance+extra);
    frame.y = frame.ty + sb*(camera.distance+extra);
    frame.z = frame.tz + sz*cb*(camera.distance+extra);
    return frame;
}
export type CameraPoint = {x:number;y:number;z:number};
type Shot = [number,number,number,number,number,number];
const shot = (f:Frame):Shot=>[f.x,f.y,f.z,f.tx,f.ty,f.tz];
const frame = ([x,y,z,tx,ty,tz]:Shot):Frame=>({x,y,z,tx,ty,tz});
const wide = {yaw:24,pitch:46,distance:34};

/** The island edge and approach are always composed from the actual entrance coordinates. */
export function arrivalCamera(player:Frame, x:number, z:number, progress:number, calm:boolean,lens:Lens):Frame {
    if(calm)return cameraFrame(wide,false,lens);
    const {cx,cz}=lens;
    const polar=Math.atan2(player.x-cx,player.z-cz);
    const shortTurn=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
    const approach=polar+shortTurn(Math.atan2(x-cx,z-cz)-polar);
    const turn=approach>=polar?1:-1;
    const radius=Math.hypot(player.x-cx,player.z-cz);
    const home:Shot=[polar,radius,player.y,player.tx,player.ty,player.tz];
    // The eye travels on an annulus around the island. Interpolating its X/Z directly
    // would cut across the cliff on the way from the crystal to the opposite cape.
    const shots:Shot[]=[
        home,
        [polar+.07*turn,20.5,12.3,0,1.05,0],
        [approach-turn*1.10,36,2.7,cx,-.80,cz],
        [approach-turn*.69,22.8,6.6,x,1.38,z],
        [approach-turn*.60,18.8,5.35,x,1.57,z],
        home
    ];
    const stops=[0,.15,.45,.67,.80,1];
    const t=clamp(progress,0,1);
    const i=Math.min(shots.length-2,stops.findIndex((at,index)=>index>0&&at>=t)-1);
    const u=(t-stops[i])/(stops[i+1]-stops[i]);
    const s=u*u*(3-2*u);
    const [az,rad,y,tx,ty,tz]=shots[i].map((v,k)=>v+(shots[i+1][k]-v)*s);
    return {x:cx+Math.sin(az)*rad,y,z:cz+Math.cos(az)*rad,tx,ty,tz};
}

function blendFrame(start:Frame,end:Frame,fraction:number) {
    const u=clamp(fraction,0,1),s=u*u*(3-2*u), finish=shot(end);
    return frame(shot(start).map((v,i)=>v+(finish[i]-v)*s) as Shot);
}

// Fit a complete volley, including the top of the shell's parabola, into the
// window between the forecast and the command bar. Keep its long axis side-on.
export function volleyCamera(player:Frame,points:CameraPoint[],chain:boolean,lens:Lens):Frame {
    let a=points[0], b=a, span=0;
    for(const p of points)for(const q of points){
        const length=Math.hypot(p.x-q.x,p.z-q.z);
        if(length>span){a=p;b=q;span=length;}
    }
    const center=(key:keyof CameraPoint)=>(Math.max(...points.map(p=>p[key]))+Math.min(...points.map(p=>p[key])))/2;
    const tx=center('x'),ty=center('y'),tz=center('z');
    const side=(b.z-a.z)*(player.x-tx)-(b.x-a.x)*(player.z-tz)>=0?1:-1;
    const yaw=Math.atan2((b.z-a.z)*side,(a.x-b.x)*side),pitch=(chain?48:25)*Math.PI/180;
    const radius=Math.max(chain?3.3:3.65,...points.map(p=>Math.hypot(p.x-tx,p.y-ty,p.z-tz)));
    const distance=radius/Math.sin(lens.fov*Math.PI/360)*1.42;
    return {x:tx+Math.sin(yaw)*Math.cos(pitch)*distance,y:ty+Math.sin(pitch)*distance,z:tz+Math.cos(yaw)*Math.cos(pitch)*distance,tx,ty,tz};
}

// Choose a broadside view with a clear line through the built towers and gates.
// The selection is locked once the camera finds the whale, so a turn in the road
// never switches the lens to the opposite side during the fall.
export function whaleBearing(pose:{x:number;z:number;yaw:number},obstacles:{x:number;z:number}[]) {
    const yaw=pose.yaw*Math.PI/180;
    let best=yaw+Math.PI/2,score=Infinity;
    for(const side of [1,-1])for(const offset of [0,-.16,.16,-.32,.32,-.49,.49]){
        const a=yaw+side*Math.PI/2+offset,s=Math.sin(a),c=Math.cos(a);
        let cost=Math.abs(offset)*1.6;
        for(const obstacle of obstacles){
            const dx=obstacle.x-pose.x,dz=obstacle.z-pose.z;
            const depth=dx*s+dz*c, lateral=Math.abs(dx*c-dz*s);
            // In perspective a nearby tower occupies much more of the animal
            // than a distant one, even if their centres have equal clearance.
            if(depth>0 && depth<8.8)cost+=8*Math.max(0,1.2+2.65*(1-depth/9)-lateral);
            if(depth<=0 && depth>-16)cost+=Math.max(0,3.45-lateral)/(1-depth*.18);
            // Keep the central towers clear of the belly in the coast-wide shot too.
            const vertical=depth*.82+(1.65-.85)*.57;
            cost+=4*Math.max(0,1-Math.hypot(lateral/4,vertical/2.15));
        }
        if(cost<score){score=cost;best=a;}
    }
    return best;
}

export function whaleCamera(pose:{x:number;z:number},bearing:number,fall:number,pennants:readonly number[][]=[]):Frame {
    const u=clamp(fall,0,1),tx=pose.x,tz=pose.z,ty=1.83+.58*Math.sin(Math.PI*u)-.12*u;
    const sx=Math.sin(bearing),sz=Math.cos(bearing);
    let y=2.59;
    for(const [px,pz,height] of pennants){
        const dx=px-tx,dz=pz-tz;
        const along=(dx*sx+dz*sz)/9,side=Math.abs(dx*sz-dz*sx);
        if(along<=.18||along>=1||side>3)continue;
        // Clear the top of the cloth even at the lower edge of the belly.
        const above=.64+(height+.58-.64)/along;
        y=Math.max(y,2.59+(Math.min(4.2,above)-2.59)*clamp(3-side,0,1));
    }
    return {x:tx+sx*9,y,z:tz+sz*9,tx,ty,tz};
}

export function finaleCamera(close:Frame,elapsed:number,calm:boolean,lens:Lens,fallSeconds:number):Frame{
    if(calm)return cameraFrame(wide,false,lens);
    const bearing=Math.atan2(close.x-close.tx,close.z-close.tz);
    const wideView=cameraFrame({yaw:bearing*180/Math.PI,pitch:53,distance:lens.finalDistance},false,lens);
    // Follow the full roll before revealing the lamps. The final .40 s holds a
    // motionless wide shot before the result screen takes over.
    return blendFrame(close,wideView,(elapsed-fallSeconds)/.40);
}
// Same perspective basis and vertical field of view as the actual orbit camera.

export function screenPoint(c: Camera, x: number, y: number, z: number, title = false,lens:Lens, f = cameraFrame(c,title,lens)) {
    const a = c.yaw * Math.PI / 180, b = c.pitch * Math.PI / 180;
    const dx = x - f.x, dy = y - f.y, dz = z - f.z;
    const depth = -(dx * Math.sin(a) * Math.cos(b) + dy * Math.sin(b) + dz * Math.cos(a) * Math.cos(b));
    const k = 270 / (Math.tan(lens.fov * Math.PI / 360) * Math.max(.1, depth));
    return { x: 480 + (dx * Math.cos(a) - dz * Math.sin(a)) * k, y: 270 - (-dx * Math.sin(a) * Math.sin(b) + dy * Math.cos(b) - dz * Math.cos(a) * Math.sin(b)) * k };
}

/** Where a place in the world is on the stage, seen through any shot: one that follows the whale turns by itself. */
export function framePoint(f: Frame, x: number, y: number, z: number, lens: Lens) {
    const back = f.x - f.tx, up = f.y - f.ty, side = f.z - f.tz;
    const yaw = Math.atan2(back, side) * 180 / Math.PI, pitch = Math.atan2(up, Math.hypot(back, side)) * 180 / Math.PI;
    return screenPoint({ yaw, pitch, distance: 0 }, x, y, z, false, lens, f);
}

/** Cast the stage contact onto the brass surface, including the title's off-centre lens. */
export function pickPlot(c: Camera, plots: readonly Plot[], x: number, y: number, title = false, lens:Lens) {
    const f = cameraFrame(c, title, lens);
    return pickFramePlot(f,plots,x,y,lens);
}

export function pickFramePlot(f:Frame,plots:readonly Plot[],x:number,y:number,lens:Lens){
    const dx=f.x-f.tx,dyEye=f.y-f.ty,dz=f.z-f.tz;
    const a=Math.atan2(dx,dz),b=Math.atan2(dyEye,Math.hypot(dx,dz));
    const pixelsPerUnit = 270 / Math.tan(lens.fov * Math.PI / 360);
    const right = (x - 480) / pixelsPerUnit, up = (270 - y) / pixelsPerUnit;
    const dy = -Math.sin(b) + up * Math.cos(b);
    if (dy >= 0) return null;
    const distance = (.34 - f.y) / dy;
    const along = -Math.cos(b) - up * Math.sin(b);
    const wx = f.x + distance * (along * Math.sin(a) + right * Math.cos(a));
    const wz = f.z + distance * (along * Math.cos(a) - right * Math.sin(a));
    let nearest: string | null = null, best = Infinity;
    for (const plot of plots) {
        const fromCenter = Math.hypot(plot.x - wx, plot.z - wz);
        const px=plot.x-f.x,py=.34-f.y,pz=plot.z-f.z,alongEye=px*Math.sin(a)+pz*Math.cos(a);
        const depth=-alongEye*Math.cos(b)-py*Math.sin(b);
        if(depth<=0)continue;
        const sx=480+(px*Math.cos(a)-pz*Math.sin(a))*pixelsPerUnit/depth;
        const sy=270-(py*Math.cos(b)-alongEye*Math.sin(b))*pixelsPerUnit/depth;
        const pixels = Math.hypot(sx - x, sy - y);
        // Exact hits outrank the expanded 44px touch target of a neighbouring plot.
        const score = fromCenter <= .72 ? fromCenter / .72 : pixels <= 22 ? 1 + pixels / 22 : Infinity;
        if (score < best) { best = score; nearest = plot.id; }
    }
    return nearest;
}

export function openingPlot(c: Content) {
    const gun = c.level.battery?.[0]?.plot;
    const preferred = (gun && c.level.formations?.[0]?.[gun]) || gun;
    return c.plots.find(p => p.id === preferred) ?? c.plots[0];
}

/** The name pennant belongs to the same site as the ring. It can cover a more distant plot. */
export function harbourSiteAt(
    title: {visible:boolean; x:number; y:number}, width:number, site:string,
    x:number, y:number, pick:(x:number,y:number)=>string|null
) {
    if (title.visible && Math.abs(x-title.x) <= width/2 && Math.abs(y-title.y) <= 17) return site;
    return pick(x,y);
}
