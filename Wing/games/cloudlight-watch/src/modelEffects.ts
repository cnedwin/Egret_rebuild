import { createGeometryBuilder3D, createBoxGeometry3D, createSphereGeometry3D, createGeometry3D, createStandardMaterial3D, createUnlitMaterial3D, Mesh3D, InstancedMesh3D, type Geometry3D } from '@egret/3d';
import type { SitePreview } from './sitePreview.ts';
import type { Content } from './content.ts';
import type { Game } from './data.ts';
import { capePennants } from './islandTerrain.ts';

type V = [
    number,
    number,
    number
];
const shapes = new Map<string, Geometry3D>();

function shape(name: string, make: () => Geometry3D) {
    let g = shapes.get(name);
    if (!g) {
        g = make();
        shapes.set(name, g);
    }
    return g;
}
class Parts {
    builder = createGeometryBuilder3D();
    add(g: Geometry3D, p: V, s: V, color: number, rotation: V = [0, 0, 0]) { this.builder.add(g, { position: p, scale: s, color, rotation }); }
    box(p: V, s: V, col: number, rot: V = [0, 0, 0]) { this.add(shape('box', () => createBoxGeometry3D()), p, s, col, rot); }
    gem(p: V, s: V, col: number, rot: V = [0, 0, 0]) { this.add(shape('gem', () => createSphereGeometry3D({ radius: 1, widthSegments: 6, heightSegments: 3 })), p, s, col, rot); }
    facet(a: V, b: V, c: V, color: number) {
        this.builder.add(createGeometry3D({ positions: [...a, ...b, ...c] }).computeNormals(), { color });
    }
    beam(a: V, b: V, w: number, col: number) {
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz);
        this.box([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [w, l, w], col, [Math.atan2(dz, dy), 0, -Math.asin(dx / l)]);
    }
}
const cache = new Map<string, Geometry3D>();
const material = createStandardMaterial3D({ vertexColors: true, flatShading: true, roughness: .85, side: 'double' });
const contactInk = createUnlitMaterial3D({color:0x142c37,opacity:.27,alphaMode:'blend',depthWrite:false,side:'double'});
const signalLight = createUnlitMaterial3D({vertexColors:true,side:'double'});

function effectGeometry(key:string,draw:(p:Parts)=>void) {
    let geo = cache.get(key);
    if (!geo) {
        const p = new Parts();
        draw(p);
        geo = p.builder.build();
        cache.set(key, geo);
    }
    return geo;
}

export function effect(g: Game, key: string, draw: (p: Parts) => void, surfaceMaterial = material) {
    const mesh = new Mesh3D(effectGeometry(key,draw), surfaceMaterial);
    mesh.name = key;
    mesh.castShadow = surfaceMaterial === material;
    mesh.receiveShadow = surfaceMaterial === material;
    return g.add(mesh);
}

function footprint(p:Parts,x:number,z:number,rx:number,rz:number,y:number,turn=0) {
    const point=(a:number):V=>{
        const u=Math.cos(a)*rx,v=Math.sin(a)*rz;
        return [x+u*Math.cos(turn)-v*Math.sin(turn),y,z+u*Math.sin(turn)+v*Math.cos(turn)];
    };
    for(let i=0;i<10;i++) p.facet([x,y,z],point((i+1)*Math.PI/5),point(i*Math.PI/5),0xffffff);
}

function walkingShadow(p:Parts) {
    footprint(p,0,0,.51,.78,0);
    footprint(p,0,0,.28,.49,.002);
}

export function contactShadow(g:Game) {
    return effect(g,'moving-contact',walkingShadow,contactInk);
}

function wingShadow(p:Parts) {
    p.facet([.68,0,.25],[0,0,.35],[0,0,-.43],0x324447);
    p.facet([0,0,-.43],[0,0,.35],[-.68,0,.25],0x324447);
}

/** The two decal shapes keep their original opacity, scale and orientation.
 * Refill their visible instance ranges in marching order after each simulation step. */
export function marchingShadows(g:Game,air:boolean) {
    const geometry=air?effectGeometry('wing-contact',wingShadow):effectGeometry('moving-contact',walkingShadow);
    const batches:InstancedMesh3D[]=[];
    const capacity=32;
    let used=0;
    return {
        place(x:number,z:number,yaw:number,size:number) {
            const group=Math.floor(used/capacity);
            let mesh=batches[group];
            if(!mesh){
                mesh=new InstancedMesh3D(geometry,contactInk,capacity);
                mesh.name=air?'wing-shadows':'foot-shadows';
                mesh.castShadow=mesh.receiveShadow=false;
                mesh.frustumCulled=false;
                g.add(mesh);
                batches.push(mesh);
            }
            mesh.setTransformAt(used%capacity,[x,.178,z],[0,Math.sin(yaw/2),0,Math.cos(yaw/2)],size);
            used++;
        },
        finish() {
            for(let i=0;i<batches.length;i++){
                const n=Math.max(0,Math.min(capacity,used-i*capacity));
                batches[i].count=n;
                batches[i].visible=n>0;
            }
            used=0;
        }
    };
}

const rangeMarkerMaterial=createStandardMaterial3D({color:0xffda87,roughness:.75});
export function rangeMarkers(g:Game) {
    const mesh=new InstancedMesh3D(shape('range-tick',()=>createBoxGeometry3D({width:.16,height:.045,depth:.07})),rangeMarkerMaterial,32);
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.frustumCulled=false;
    const ring=g.add(mesh);
    let lastRadius=-1;
    return (plot:{x:number;z:number}|undefined,radius:number)=>{
        ring.visible=!!plot;
        if(!plot)return;
        ring.x=plot.x;ring.y=.19;ring.z=plot.z;
        if(radius===lastRadius)return;
        lastRadius=radius;
        for(let i=0;i<32;i++){
            const a=i*Math.PI/16,half=(-a-Math.PI/2)/2;
            mesh.setTransformAt(i,[radius*Math.cos(a),0,radius*Math.sin(a)],[0,Math.sin(half),0,Math.cos(half)]);
        }
    };
}

// One unlit instance stream per signal. The dark enamel border stays visible on
// sunlit paving. Forward chevrons point at the crystal, paired bars link allies.
export function signalPaths(g: Game, c: Content) {
    const routes = Object.values(c.routes);
    const capacity = routes.reduce((n, road) => n + road.lengths.reduce((k,d) => k + Math.ceil(d),0), 0);
    function batch(link: boolean, count: number) {
        const geometry = effectGeometry(link?'signal-link':'signal-lane', p => {
            if (link) {
                p.box([0,0,0],[.16,.024,1],0x2c4c40);
                p.box([0,.022,0],[.084,.02,.99],0xe9ff86);
            } else {
                p.box([0,0,0],[.56,.026,1],0x103849);
                p.box([0,.018,0],[.44,.018,1],0x05b4a5);
                for (const side of [-1,1]) {
                    p.beam([side*.18,.04,-.12],[0,.04,.12],.079,0xeaffca);
                }
            }
        });
        const mesh = new InstancedMesh3D(geometry, signalLight, Math.max(1,count));
        mesh.castShadow=mesh.receiveShadow=mesh.pickable=mesh.frustumCulled=mesh.visible=false;
        g.add(mesh);
        return mesh;
    }
    let lanes:InstancedMesh3D|undefined, links:InstancedMesh3D|undefined;
    let last:SitePreview|undefined;
    return (s?:SitePreview) => {
        if (last===s) return;
        last=s;
        let n=0;
        if (s?.lanes.length) {
            lanes ??= batch(false,capacity);
            for (const lane of s.lanes) for (const span of lane.spans) {
                const {x,z,dx,dz} = span, length = span.to-span.from;
                const steps = Math.ceil(length), size = length/steps, half = Math.atan2(dx,dz)/2;
                for (let i=0; i<steps; i++) {
                    const d = (i+.5)*size;
                    lanes.setTransformAt(n++, [x+dx*d,.212,z+dz*d], [0,Math.sin(half),0,Math.cos(half)], [1,1,size]);
                }
            }
        }
        if (lanes) { lanes.count=n; lanes.visible=n>0; }
        n=0;
        if (s?.allies.length) {
            links ??= batch(true,c.plots.length);
            for (const p of s.allies) {
                const dx=p.x-s.plot.x,dz=p.z-s.plot.z,half=Math.atan2(dx,dz)/2;
                links.setTransformAt(n++, [s.plot.x+dx/2,.41,s.plot.z+dz/2],
                    [0,Math.sin(half),0,Math.cos(half)], [1,1,Math.hypot(dx,dz)]);
            }
        }
        if (links) { links.count=n; links.visible=n>0; }
    };
}

// A single short-lived expanding seal, reused by the next construction.
export function commissioning(g:Game) {
    let seal: ReturnType<typeof effect>|undefined, elapsed=1;
    return (dt:number, calm:boolean, site?:{x:number;z:number})=>{
        if(site){
            seal ??= effect(g,'commissioning',p=>{
                for(let i=0;i<12;i++){
                    const a=i*Math.PI/6,b=a+.39;
                    p.beam([Math.sin(a),0,Math.cos(a)],[Math.sin(b),0,Math.cos(b)],.065,0xffd770);
                    if(i%3===0) p.gem([Math.sin(a)*1.12,.04,Math.cos(a)*1.12],[.09,.22,.09],0xc1fff1);
                }
            },signalLight);
            seal.x=site.x;seal.z=site.z;
            elapsed=0;
        }else elapsed+=dt;
        if(!seal || (!site && !seal.visible))return;
        seal.visible=elapsed<.46;
        if(!seal.visible)return;
        const u=calm ? 0 : elapsed/.46;
        seal.y=.39+.19*u;
        seal.scale=1+u*(2-u)*.81;
        seal.scaleY=1-u;
        seal.rotationY=u*25;
    };
}

export function harbourSignal(g:Game) {
    return effect(g,'harbour-signal',p=>{
        for(let i=0;i<8;i++){
            const a=i*Math.PI/4,b=a+.49;
            p.beam([Math.sin(a)*1.01,0,Math.cos(a)*1.01],[Math.sin(b)*1.01,0,Math.cos(b)*1.01],.076,0xffcf68);
        }
        for(const side of [-1,1]){
            p.beam([side*.24,.95,0],[0,.72,0],.095,0xffd079);
            p.beam([side*.24,1.18,0],[0,.95,0],.07,0xffecbc);
        }
    },signalLight);
}

/** Batch static receiver marks so that lamp sockets, piers and route kerbs
 * still sit on the surface on quality tiers without dynamic shadow maps. */
export function groundContacts(g:Game,c:Content) {
    const [sx,sy,sz]=c.level.light.sunFrom;
    const ox=-sx/sy,oz=-sz/sy;
    return effect(g,'island-contacts-'+JSON.stringify([c.level.landscape,c.level.lamps,c.plots,c.routes]),p=>{
        for(const plot of c.plots) footprint(p,plot.x+ox*.23,plot.z+oz*.23,.91,.87,.024);
        footprint(p,ox*.36,oz*.36,1.22,1.14,.027);
        for(const [x,z] of c.level.lamps) footprint(p,x+ox*.37,z+oz*.37,.44,.29,.024,Math.atan2(oz,ox));
        for(const route of Object.values(c.routes)){
            const [x,z]=route.points[0],[nx,nz]=route.points[1],l=route.lengths[0];
            const dx=(nx-x)/l,dz=(nz-z)/l;
            for(const side of [-1,1]){
                footprint(p,x+side*dz*.82+ox*.56,z-side*dx*.82+oz*.56,.32,.66,.025,Math.atan2(oz,ox)-Math.PI/2);
            }
        }
        if(c.level.landscape==='ring'){
            for(const [x,z] of [[-9.25,-.88],[-6.1,-.85],[-4.1,-3.95],[3.85,1.68],[7.55,2.6],[4.5,4.45]])
                footprint(p,x+ox*.2,z+oz*.2,.46,.42,.027);
        }
    },contactInk);
}
export function statusMark(g: Game, kind:'frost'|'linked') {
    return effect(g,'ground-mark-'+kind,p=>{
        const radius=kind==='frost'?.49:.87;
        for(let i=0;i<6;i++){
            const a=i*Math.PI/3,x=Math.sin(a),z=Math.cos(a);
            if(kind==='frost'){
                p.beam([x*.08,0,z*.08],[x*radius,0,z*radius],.054,0xc5f8ff);
                for(const side of [-1,1])p.beam([x*.28,0,z*.28],[x*.39+side*z*.1,0,z*.39-side*x*.1],.041,0x74c6d6);
            } else {
                const b=a+.77;
                p.beam([x*radius,0,z*radius],[Math.sin(b)*radius,0,Math.cos(b)*radius],.07,0xe0ed9e);
            }
        }
    });
}
