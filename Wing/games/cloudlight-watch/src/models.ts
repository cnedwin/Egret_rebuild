import type { Content, Point } from './content.ts';
import type { Game } from './data.ts';
import { capePennants, deckTriangles, type IslandTerrain } from './islandTerrain.ts';
import { defineModel } from './kit/model3d.ts';
import { carved, forwardModel, jewel, spar, type Carving, type V } from './carving.ts';
import { crystalTower } from './crystalTower.ts';
import { registerMortar } from './motion.ts';
import { Object3D } from '@egret/3d';

const stone = 0x526478, slate = 0x25394d, brass = 0xd29a54, gold = 0xffcb63;

const outline = [[-10.8, 4.3], [-11.0, 1.6], [-8.7, -1.4], [-5.2, -3.6], [-4.1, -6.5], [.7, -9.8], [4.8, -10.1], [6, -7.3], [4.9, -4.1], [6, 0.4], [5, 3.1], [1, 4.7], [-3.2, 6.3], [-6.1, 6.15], [-9.3, 5.5]];

type Ground = ReturnType<Carving['facet']>[];
/** Rain has ribbed the cliffs. The ground they carry is only a little uneven, so that roads, towers and enemies on it
 * stay easy to tell apart. */
function weathered(p: Carving, ground: Ground) {
    p.m.all().surface('bark');
    p.m.group(...ground).surface('plaster');
}

function surface(p: Carving) {
    const cx = -2, cz = -1.4;
    const upper: V[] = outline.map(([x, z]) => [x, 0, z]);
    const middle: V[] = outline.map(([x, z], i) => [cx + (x - cx) * (1.02 + i % 2 * .028), -.82 - i % 3 * .24, cz + (z - cz) * 1.035]);
    const lower: V[] = outline.map(([x, z], i) => [cx + (x - cx) * (.69 + i % 3 * .045), -3.4 - i % 4 * .59, cz + (z - cz) * .76]);
    const inner: V[] = outline.map(([x, z], i) => [cx + (x - cx) * .55, -.02, cz + (z - cz) * (.47 + i % 3 * .04)]);
    const turf = [0x34514f, 0x37574e, 0x426157, 0x526850, 0x355554], rock = [0x445366, 0x344355, 0x283b51, 0x576474, 0x384c5a];
    const ground: Ground = [];
    for (let i = 0; i < upper.length; i++) {
        const j = (i + 1) % upper.length, k = i % 5;
        ground.push(p.facet(upper[j], upper[i], inner[i], turf[k]).name('草坡'),
            p.facet(upper[j], inner[i], inner[j], turf[(k + 1) % 5]).name('草坡'),
            p.facet(inner[j], inner[i], [cx, -.01, cz], turf[(k + 3) % 5]).name('草坡'));
        p.facet(upper[i], upper[j], middle[i], 0x627565).name('崖缘');
        p.facet(upper[j], middle[j], middle[i], 0x50615d).name('崖缘');
        p.facet(middle[i], middle[j], lower[i], rock[k]).name('崖壁');
        p.facet(middle[j], lower[j], lower[i], rock[(k + 2) % 5]).name('崖壁');
        p.facet(lower[i], lower[j], [cx, -6.5, cz], rock[(k + 1) % 5]).name('岛底');
        // Thin broken mineral seams lie on the cliff planes, never across the road.
        if(i%3!==1 && i!==2){
            const seam=(t:number,v:number):V=>{
                const a=middle[i], b=middle[j], d=lower[i];
                const x=a[0]+(b[0]-a[0])*t+(d[0]-a[0])*v;
                const z=a[2]+(b[2]-a[2])*t+(d[2]-a[2])*v;
                return [cx+(x-cx)*1.008,a[1]+(b[1]-a[1])*t+(d[1]-a[1])*v,cz+(z-cz)*1.008];
            };
            p.facet(seam(.08,.26),seam(.64,.22),seam(.10,.32),i%2?0x708782:0x627c7f).name('矿脉');
        }
    }
    weathered(p, ground);
}

/** The island carries the same spring as the whale on the chart. Cut it into the static
 * island mesh, outside the two approach roads, without another water pass or texture. */
function capeSpring(p: Carving) {
    // Each section runs from the near bank to the far bank in x. The stream follows
    // the southern cliff, tips over the lip and breaks into three unequal ribbons.
    const banks: [V,V][] = [
        [[-.32,.018,.55],[.08,.018,.55]],
        [[-.96,.025,1.45],[.06,.025,1.45]],
        [[-.9,.018,2.3],[.44,.018,2.3]],
        [[-.33,.027,3.12],[.71,.027,3.12]],
        [[-.68,.014,3.98],[.58,.014,3.98]],
        [[-1.11,.025,5.51],[.16,.025,5.03]],
        [[-1.17,-.34,5.78],[.18,-.34,5.27]],
        [[-1.16,-2.25,5.99],[.07,-2.08,5.57]],
        [[-.97,-4.65,6.19],[-.02,-4.11,5.81]],
    ];
    function along([l,r]: [V,V], t: number): V {
        return [l[0]+(r[0]-l[0])*t, l[1]+(r[1]-l[1])*t, l[2]+(r[2]-l[2])*t];
    }
    const pool = [0x287984,0x409c9d,0x317d91,0x8ed9c7];
    const veil = [0x70cfdd,0xb5ecde,0x438eaa,0x86cfe2];
    for (let i=1; i<banks.length; i++) {
        const cuts = [0,.13,.49,.82,1];
        const colors = i>=6 ? veil : pool;
        for (let b=0; b<4; b++) {
            const a=along(banks[i-1],cuts[b]), d=along(banks[i-1],cuts[b+1]);
            const l=along(banks[i],cuts[b]), r=along(banks[i],cuts[b+1]);
            if (i===8 && b===2) continue;
            p.facet(d,a,l,colors[b]).name('鲸背泉');
            if (i!==8) p.facet(d,l,r,colors[(b+i%2)%4]).name('碎浪');
        }
    }
    for (const [x,z,size] of [[-1.15,1.62,.4],[-1.26,2.01,.24],[.75,2.6,.34],
        [-.6,3.06,.2],[.61,4.06,.27],[.4,4.32,.16],[-1.26,4.74,.39]]) {
        p.gem([x,.055,z],[size,size*.72,size*.87],0x637479,[0,z,.17]).name('溪石');
    }
    // Low, wind-bent sprays echo the warm sail flags without hiding any build site.
    for (const [x,z] of [[-1.8,1.92],[-2.37,2.19],[.82,3.7],[1.29,3.54],[-1.38,4.3],
        [-6.8,-.67],[-6.28,-.83],[3.42,-2.38],[3.03,-2.02],[-4.6,5.35],[-.89,-7.63]]) {
        for (let i=0; i<5; i++) {
            const u=x+i*.124, v=z+.26*Math.sin(x+i*1.8);
            const tip:V=[u+.14,.19+.11*(i%3),v+.11];
            p.facet([u-.11,0,v],[u+.11,0,v-.06],tip,i%2 ? 0x92b65a : 0xdcc65a).name('麦叶');
            p.facet([u+.11,0,v-.06],[u+.15,0,v+.21],tip,0x70914c).name('麦叶');
            if (i%2) p.facet(tip,[tip[0]+.18,tip[1],v],[tip[0]+.11,tip[1]+.17,v+.1],
                i===1 ? 0xffc464 : 0xe47839).name('金穗');
        }
    }
}

export function island(g: Game, c: Content) {
    if(c.level.terrain) return carved('island-'+c.level.id,p=>archipelago(p,c.level.landscape,c.level.terrain!),{floats:true}).add(g);
    return carved('island-cape', p => {
        surface(p);
        // The spring is laid on after the ground has its grain and stays clear water.
        capeSpring(p);
        // Shored piers, copper cleats and two ruined signal masts mark the headlands.
        const pier=defineModel('cape-pier',m=>{
            function rail(){
                const posts=m.row(3,[0,0,.7],()=>{
                    const post=m.box(.12,.76,.12,0x755c46).ground().move(.78).surface('wood').name('栈柱');
                    const cleat=m.prism(.095,.07,brass,5).on(post).sink(.015).name('系缆钉');
                    return m.group(post,cleat);
                });
                const bar=m.box(.06,.075,1.6,0xa58463).at(.78,.56,0).name('栏杆');
                return m.group(posts,bar);
            }
            const right=rail();
            m.mirror('x',right);
            m.box(1.6,.07,.12,0x755c46).ground().name('枕木');
        });
        for(const [x,z,a] of [[-9.1,3,Math.PI/2],[3,-8.6,0]]) p.m.instance(pier,[x,0,z],undefined,a);
        const pennant=defineModel('cape-pennant',m=>{
            const shoe=m.taper(.48,.41,.36,stone,6).ground().name('桅座');
            const mast=m.box(.10,1.6,.10,brass).on(shoe).sink(.09).name('桅杆');
            m.box(.48,.55,.045,0x94564a).turn(0,7.45,-6.3).beside(mast,'right',{y:.58}).sink(.055).name('港旗');
        });
        for(const [x,z,h] of capePennants) p.m.instance(pennant,[x,0,z],[1,h/1.6,1]);
        const grass = [[2.8, 2.7], [-5.8, 5.2], [-8.45, -.74], [3.5, -8], [-3.1, 3.8], [-6.6, .6], [.4, -6.2], [3.3, -2.6], [1.9, 3.2], [-4.9, -1.8]];
        const tuft=defineModel('cape-grass',m=>{
            m.row(4,[.115,0,0],i=>m.cone(.11,.33+i%2*.12,i%2?0x809168:0x677d59,3)
                .turn(i*5.7,0,-i*6.9).ground().move(0,0,Math.sin(i)*.11).name('草叶'));
        });
        for(const [x,z] of grass) p.m.instance(tuft,[x+.195,0,z]);
        // Broken rock spines frame the bay while the road shoulders stay clear.
        const crags = [[-8, 3, -2.6], [-5, 2.5, -4.4], [4.7, 3, -5.2], [4.8, 2.2, 1.2], [-4.4, 2.8, 5.2], [-9, 1.5, 4.9]];
        const crag=carved('cape-crag',q=>{
            const spine=q.gem([0,.28,0],[.67,.82,.55],0x52636a,[.1,.5,.2]).name('岩脊');
            jewel(q.m,[.42,.38,.39],0x798375).beside(spine,'right',{y:-.18,z:.12}).sink(.50).name('矮石');
        },{floats:true,surface:'bark'});
        for(const [x,h,z] of crags) p.m.instance(crag,[x,0,z],[1,h/2.4,1]);
        for (const [x, z, h] of [[-8, -.8, 1.5], [-7.5, -1.3, 1.1], [4.8, -6.3, 1.75], [4.3, -5.8, 1.1], [3.8, 2.1, 1.4], [-4.4, 5.7, 1.1], [-2.5, 4.7, .9], [.3, -8.5, 1.1]]) {
            p.m.instance(pine('cape',0x294e49,0x486958),[x,0,z],[h,h/1.3,h]);
        }
        for (const [x, z, h] of [[-8, 2, 3.2], [-4, 5.4, 3.5], [2.3, -8, 3], [4.5, .8, 2.6]]) {
            p.drum([x, -3.3, z], [.6, h, .7], 0x3c4f61, 1.8, 5).surface('bark').name('hanging-spine');
            p.gem([x, -3.6, z + .84], [.22, 1.15, .18], 0x6d9292).name('mineral');
        }
    },{floats:true}).add(g);
}

function pine(id:string,dark:number,light:number){
    return defineModel('pine-'+id,m=>{
        const trunk=m.taper(.11,.098,.58,0x594839,5).ground().name('松干');
        const skirt=m.cone(.36,1.15,dark,5).on(trunk).sink(.31).name('下层松冠');
        m.cone(.26,.85,light,5).on(skirt).sink(.63).name('上层松冠');
    });
}

function archipelago(p:Carving,id:string,s:IslandTerrain) {
    const [cx,cz]=s.center, ring=id==='ring';
    const vertex=([x,z]:Point,height:number,scale=1):V=>[cx+(x-cx)*scale,height,cz+(z-cz)*scale];
    const keelScale=ring?.91:.64;
    const ground:Ground=[];
    for(const triangle of deckTriangles(s)){
        const [a,b,c]=triangle;
        const tone=Math.floor((a[0]+b[0]+c[0]+90)/10+(a[1]+b[1]+c[1]+90)/12)%4;
        ground.push(p.facet(vertex(a,0),vertex(b,0),vertex(c,0),s.turf[tone===2?3:0]).name('turf'));
        p.facet(vertex(c,-s.depth,keelScale),vertex(b,-s.depth,keelScale),vertex(a,-s.depth,keelScale),s.rock[tone]).name('keel');
    }
    const cliffs=[s.coast,...s.windows].map((points,contour)=>points.map((pt,i)=>[
            vertex(pt,0),
            vertex(pt,-.48-.13*(i%3),contour?1:1.018),
            vertex(pt,-1.18-.36*(i%3),ring?.995:.93),
            vertex(pt,-s.depth,keelScale)
        ]));
    // An arch has both a vertical sea window and a side opening through the
    // cliff. Its stone soffit joins the outside lip to the cave wall.
    const portals=ring?[{window:1,coast:[2,3,4],inside:[1,2,3]},{window:2,coast:[18,19,20],inside:[4,5,6]}]:[];
    for(const [contour,layers] of cliffs.entries()){
        for(let i=0;i<layers.length;i++){
            const a=layers[i],b=layers[(i+1)%layers.length];
            for(let j=0;j<3;j++){
                if(j===2 && portals.some(port=>contour===0?port.coast.slice(0,2).includes(i):port.window===contour && port.inside.slice(0,2).includes(i)))continue;
                const colors=j===0?s.rim:s.rock;
                p.facet(a[j],b[j],a[j+1],colors[(i+j)%colors.length]).name('cliff');
                p.facet(a[j+1],b[j],b[j+1],colors[(i+j+1)%colors.length]).name('cliff');
            }
        }
    }
    for(const port of portals){
        const outer=port.coast.map(i=>cliffs[0][i]),inner=port.inside.map(i=>cliffs[port.window][i]);
        for(let i=0;i<2;i++){
            p.facet(outer[i][2],outer[i+1][2],inner[i][2],s.rock[1]).name('soffit');
            p.facet(inner[i][2],outer[i+1][2],inner[i+1][2],s.rock[2]).name('soffit').name('崖缘');
        }
        for(const i of [0,2]){
            p.facet(outer[i][2],inner[i][2],outer[i][3],s.rock[2]).name('cave-wall');
            p.facet(inner[i][2],inner[i][3],outer[i][3],s.rock[3]).name('cave-wall').name('崖缘');
        }
    }
    if(ring) {
        // The piers follow the mouths of the two sea windows. Their bronze
        // caps and transverse struts read from the low boss-arrival camera.
        const pier=carved('ring-pier',q=>{
            const post=q.drum([0,-1.6,0],[.34,3.35,.34],0x617a7b,.91,6).surface('brick').name('桥墩');
            q.m.prism(.39,.16,0xa9885e,6).at(0,-.82,0).name('铜箍');
            q.m.taper(.39,.343,.26,0x84918a,6).on(post).sink(.075).name('墩帽');
        },{floats:true});
        for(const [x,z] of [[-9.25,-.88],[-6.1,-.85],[-4.1,-3.95],[3.85,1.68],[7.55,2.6],[4.5,4.45]]){
            p.m.instance(pier,[x,0,z]);
        }
        const railing=defineModel('ring-railing',m=>{
            const legs=m.row(2,[1.68,0,0],()=>m.box(.11,.54,.12,0xa38963).ground().name('栏柱'));
            m.box(1.84,.09,.12,0x93836d).on(legs).sink(.12).name('扶手');
        });
        for(const [x,z,a] of [[-8,-.96,.04],[5.54,1.78,-.09],[-2.24,-8.06,1.57]]){
            p.m.instance(railing,[x,0,z],undefined,a);
        }
    } else {
        // Four buttressed heads have a different height profile. All playable
        // tracks and lantern sockets remain on the level inset causeways.
        const buttress=defineModel('crown-buttress',m=>{
            const head=m.taper(1,.89,1,0x646671,6).ground().name('台头');
            m.prism(.91,.09,0x8a897d,6).on(head).name('压顶石');
        },{surface:'stone'});
        for(const [x,z,width,length,height,turn] of [[-1.47,-10.18,.90,.56,.34,-.13],[2.73,-9.74,.65,.69,.44,.26],[-2.79,10.3,.72,.67,.71,.21],[1.81,10.25,.55,.66,.48,-.12]]){
            p.m.instance(buttress,[x,0,z],[width,height,length],turn);
        }
        const spire=carved('crown-rock-spire',q=>{
            const foot=q.drum([0,.17,0],[.76,.34,.66],0x5b6069,.82,5).name('柱脚');
            const rock=q.drum([0,0,0],[.50,.68,.46],0x626774,.58,5,[.10,0,.10])
                .on(foot).sink(.04).name('岩柱');
            q.drum([0,0,0],[.32,.10,.31],0xae9577,.83,5,[.10,0,.10])
                .on(rock,{x:.04}).sink(.05).name('岩帽');
        },{surface:'stone'});
        for(const [x,z,h,a] of [[-9.85,3.45,1.0,.0],[-8.95,3.65,.62,.25],[-1.35,-10.05,1.70,.12],[2.52,-9.75,2.05,-.12],[11.08,-2.75,1.26,-.14],[9.65,-3.00,.80,-.35],[-2.7,10.1,2.3,.18],[1.77,10.12,1.42,-.30],[-4.8,6.1,1.06,.24],[5.52,-5.9,1.13,-.25]]){
            p.m.instance(spire,[x,0,z],[1,h,1],a);
        }
        p.drum([0,.055,0],[1.54,.11,1.54],0xb69768,.985,10).name('dais');
        p.drum([0,.117,0],[1.34,.045,1.34],0x686459,1,10).name('platform');
    }
    weathered(p,ground);
    const outcrops=ring?[[-4.9,1,1.6,1.32],[-2.32,-5.8,1.64,1.23],[3.6,-2.3,1.87,1.21],[-3.9,5.0,1.25,.85],[7.6,-.6,1.32,1.05]]:
        [[-7.3,.22,2.12,1.16],[-2.42,-4.48,1.9,1.2],[2.5,-7.1,1.53,1.53],[5.45,-1.15,1.89,1.36],[3.6,4.18,1.48,1.25],[-2.0,6.95,1.63,1.01],[-2,1.27,1.7,1.3]];
    for(const [i,[x,z,rx,rz]] of outcrops.entries()){
        const slab:V[]=[[-1,-.15],[-.63,-.79],[.42,-.83],[1.02,.08],[.44,.72],[-.48,.93]].map(([u,v])=>[x+u*rx,.012,z+v*rz]);
        slab.forEach((v,j)=>p.facet(slab[(j+1)%slab.length],v,[x,.012,z],s.turf[1+(i+j%3)%3]).surface('plaster').name('苔地'));
    }
    const groves=ring?[[-10.45,-2.2,.83],[-7.15,-4.15,1.35],[-4.4,-7.9,1.05],[-.1,-7.25,1.32],[5.65,-5.75,1.55],[8.3,-1.55,1.1],[8.25,3.35,1.03],[1.55,4.45,.93],[-5.4,6.1,1.33],[-8,3.42,.97]]:
        [[-8.65,-2.42,.97],[-5.13,-5.82,1.13],[-2.35,-7.42,1.21],[3.02,-8.25,.79],[5.6,-4.38,1.4],[9.0,-2.82,.92],[8.95,1.65,1.25],[4.54,4.75,.93],[2.42,6.8,1.36],[-2.8,8.55,.9],[-5.1,5.47,1.35],[-7.1,3.47,1.1]];
    const tree=pine(id,ring?0x30594e:0x2e4c4b,ring?0x4d7460:0x415e56);
    const verge=carved('verge-'+id,q=>{
        const sod=q.drum([0,.021,0],[.84,.04,.45],s.turf[2],.94,6).name('苔垫');
        jewel(q.m,[.42,.24,.27],ring?0x7a8e83:0x787c83).on(sod,{x:.35,z:.14}).sink(.04).name('卵石');
        q.m.row(3,[.10,0,-.10],j=>q.m.cone(.08,.32,ring?0x8b9a70:0x9a956f,3)
            .turn(6,0,10*j).on(sod,{x:.47,z:-.20}).sink(.04).name('草叶'));
    });
    const shard=defineModel('crown-stone',m=>jewel(m,[.25,.57,.25],0x90979a).turn(9,0,11).ground().name('石笋'));
    for(const [i,[x,z,h]] of groves.entries()){
        p.m.instance(verge,[x,0,z],undefined,i*.73);
        if(ring || i%3!==1) p.m.instance(tree,[x,0,z],[h,.72+.28*h,h],i*.5);
        else p.m.instance(shard,[x-.18,-.11,z],[1,h,1],i*.45);
    }
    const roots=ring?[[-9,1,2.4],[-3.4,-8.2,2.7],[8.5,.8,2.1],[-3.7,5.2,2.65]]:[[-7.65,1.35,2.5],[.7,-7.45,3.0],[7.7,-1.2,2.35],[-.8,7.65,3.5],[.55,.55,2.55]];
    for(const [x,z,h] of roots){
        p.drum([x,-s.depth+.25,z],[.45,h*.9,.68],s.rock[2],2.6,5,[.07,.64,-.09]).surface('bark').name('keel-root');
        p.gem([x+.38,-s.depth-.38,z+.38],[.19,h*.4,.19],ring?0x6baba9:0xa99a82,[.08,.32,-.17]).name('hanging-mineral');
    }
}

export function crystal(g: Game, broken=false) {
    if(!broken)return crystalTower(g);
    return defineModel('crystal-broken',m=>{
        const base=m.taper(1.1,1.034,.36,slate,10).ground().name('石台');
        const seat=m.taper(.89,.872,.15,brass,10).on(base).sink(.025).name('铜座');
        m.ring(3,.63,()=>spar(m,[0,.45,.12],[0,1.18,-.12],.21,brass).name('托爪'));
        m.ring(10,.99,i=>m.box(.12,.12,.23,i%2?0xa9784a:0xe6b66d).at(0,.28,0).name('座边铜饰'));
        jewel(m,[.28,.17,.51],0x534e51).turn(11,23,0).on(seat,{x:.35,z:.32}).sink(.12).name('暗晶碎块');
        jewel(m,[.24,.24,.37],0x756351).on(seat,{x:-.4,z:-.22}).sink(.17).name('裂晶碎块');
    }).add(g);
}

export function foundation(g:Game) {
    return defineModel('plot',m=>{
        const base=m.taper(.8,.744,.25,0x3b4c59,8).ground().surface('brick').name('八角塔基');
        const rim=m.prism(.68,.065,brass,8).on(base).sink(.027).name('黄铜缘');
        const cap=m.prism(.56,.05,0x374c52,8).on(rim).sink(.013).name('嵌板');
        m.box(.43,.04,.10,0xdac292).on(cap).sink(.005).name('横标');
        m.row(2,[0,0,.265],()=>m.box(.10,.04,.165,0xdac292).on(cap).sink(.005).name('纵标'));
    }).add(g);
}

export function gate(g:Game) {
    return defineModel('gate',m=>{
        function pier(){
            const shoe=m.taper(.33,.3,.30,stone,6).ground().move(.85).name('门墩');
            const post=m.box(.28,1.65,.35,slate).turn(0,0,4.87).on(shoe).sink(.14).surface('brick').name('斜门柱');
            const cap=m.box(.4,.15,.46,brass).on(post).sink(.12).name('灯台');
            const light=jewel(m,[.21,.28,.21],0xff8051).on(cap).sink(.085).glow().name('警灯');
            return m.group(shoe,post,cap,light);
        }
        const right=pier();
        m.mirror('x',right);
        // The buried sill ties the two free-standing gateposts below the road paving.
        m.box(1.7,.045,.16,stone).ground().name('门槛');
    }).add(g);
}

export function lamp(g:Game) {
    return defineModel('beacon',m=>{
        const foot=m.taper(.16,.12,.805,slate,6).ground().name('灯柱');
        const rim=m.prism(.23,.09,brass,6).on(foot).sink(.09).name('灯托');
        const glass=m.taper(.22,.187,.32,0x263844,6).on(rim).sink(.05).name('暗玻璃');
        m.ring(3,.183,()=>m.box(.038,.29,.038,0x7e705d).on(rim).sink(.012).name('窗棂'),{start:90});
        m.taper(.28,.014,.19,0x8e7455,6).on(glass).sink(.005).name('风帽');
    }).add(g);
}

// The slot root owns both meshes, so building, hiding and replacing a tower
// carries its entire assembly. Only the mechanism follows its aiming angle.
const batteries = new WeakMap<Object3D, {base: Object3D; carriage: Object3D}>();
function battery(g:Game,id:string,foot:(p:Carving)=>void,gun:(p:Carving)=>void) {
    const root=new Object3D();
    const base=root.addChild(carved('tower-'+id+'-foot',foot).object());
    const carriage = root.addChild(forwardModel('tower-'+id+'-turntable',gun,{floats:true}).object());
    const tower=g.add(root);
    batteries.set(tower.node, {base, carriage});
    return tower;
}
export function aimTower(tower:ReturnType<Game['add']>,yaw:number) {
    if(tower.rotationY===yaw) return;
    tower.rotationY=yaw;
    batteries.get(tower.node)?.base.setRotation(0,-yaw*Math.PI/180,0);
}

// Rock the carriage about the top of the brass bearing. Its cheeks slide
// back into the seat, while the stone foot and upgrade bands stay planted.
export function rockMortar(tower: ReturnType<Game['add']>, pitch: number, recoil: number) {
    const gun = batteries.get(tower.node)?.carriage;
    if (!gun) return;
    const angle = pitch * Math.PI / 180;
    const seat = .59;
    gun.setRotation(angle, 0, 0);
    gun.setPosition(0, seat * (1 - Math.cos(angle)) - .18 * recoil, -seat * Math.sin(angle) - .23 * recoil);
}

export function ballista(g:Game) {
    return battery(g,'arrow',p=>{
        const m=p.m;
        const base=m.taper(.7,.574,.9,slate,8).ground().surface('brick').name('石塔脚');
        const shaft=m.taper(.55,.49,.65,stone,8).on(base).sink(.105).surface('brick').name('塔身');
        m.prism(.64,.14,brass,8).on(shaft).sink(.08).name('转盘座');
        m.mirror('x',m.box(.13,.72,.36,0x7f715d).beside(shaft,'right').sink(.09).surface('wood').name('侧撑'));
        m.mirror('x',m.box(.15,.38,.06,0x1a3444).at(.23,.43,-.59).name('箭孔'));
        const flag=m.box(.35,.68,.055,0xba6850).beside(shaft,'back').sink(.015).name('旗幅');
        m.box(.07,.43,.025,0xf4c071).beside(flag,'back',{y:-.07}).sink(.006).name('旗纹');
    },p=>{
        const m=p.m;
        // The turntable aims by turning, and its planks turn with it: the grain lies in the model's own coordinates.
        const stock=m.box(.64,.45,.68,0x684733).at(0,1.68,0).surface('wood').name('弩座');
        const rail=m.box(.27,.23,1.65,brass).turn(-6.3).on(stock,{z:-.07}).sink(.04).name('箭槽');
        const arm=p.beam([0,2.1,-.48],[.84,2.07,-.15],.12,0xe3b77a).name('弓臂');
        const tip=p.beam([.84,2.07,-.15],[.99,2.01,.22],.10,0xac713e).name('弓梢');
        const string=p.beam([.99,2.01,.22],[0,2.02,.52],.035,0xf5ddae).name('弓弦');
        m.mirror('x',arm,tip,string);
        const bolt=m.box(.08,.08,1.6,0xebe0c1).turn(-6.3).on(rail,{z:-.24}).sink(.185).name('弩矢');
        jewel(m,[.1,.1,.22],gold).beside(bolt,'back').sink(.16).name('箭镞');
    });
}

export function creature(g: Game, id: string) {
    if (id === 'flier') return forwardModel('enemy-flier', p => {
        const body=p.gem([0,.04,-.09],[.27,.24,.74],0xaaa1a3).name('flight-body');
        jewel(p.m,[.23,.14,.35],0xd8c4a5).beside(body,'back',{y:.03}).sink(.27).name('bill');
        p.pair(()=>{
            const root:V=[.12,.12,-.40], shoulder:V=[.57,.30,-.16];
            const tip:V=[1.36,.17,-.67], trailing:V=[.85,.01,.45], hip:V=[.13,0,.56];
            p.facet(root,shoulder,tip,0xc65353).name('leading-wing');
            p.facet(shoulder,trailing,tip,0x8f454f).name('wingtip');
            p.facet(root,trailing,shoulder,0x92879a).name('wing-panel');
            p.facet(root,hip,trailing,0x5c617c).name('trailing-wing');
            p.gem([.13,.12,-.83],[.063,.045,.088],0xffd36f).name('eye');
        });
        p.beam([0,.03,.42],[0,-.08,1.29],.094,0x796478).name('tail-quill');
        p.gem([0,-.04,1.32],[.09,.07,.23],0xcb6661).name('tail-fan');
    },{floats:true}).add(g);
    if (id === 'splitter') return forwardModel('enemy-splitter', p => {
        const abdomen=p.gem([0,.47,.04],[.58,.38,.59],0x65405f).name('abdomen');
        p.gem([0,.68,.05],[.10,.30,.57],0xffab6b).name('seam');
        jewel(p.m,[.31,.20,.31],0x67425e).beside(abdomen,'back',{y:-.10}).sink(.115).name('head');
        const half=p.gem([.29,.64,.10],[.33,.38,.60],0xa86a9a,[0,.11,-.21]).name('shell-half');
        p.m.mirror('x',half).color(0x865890);
        p.pair(()=>{
            p.gem([.14,.41,-.77],[.085,.069,.07],0xffc478).name('eye');
            for(let i=0;i<4;i++) {
                const z=-.43+.29*i, flare=(i-1.5)*.19;
                const joint:V=[(.68+.15*Math.sin(i)),.46,z+flare*.6];
                p.beam([.27,.44,z],joint,.12,0xa67f94).name('thigh');
                p.beam(joint,[(.88+.11*Math.sin(i)),.035,z+flare],.09,0x493950).name('shin');
            }
        });
    }).add(g);
    return forwardModel('enemy-' + id, p => {
        const heavy = id === 'armor', body = heavy ? 0x414d67 : 0xb04f45, w = heavy ? .60 : .32, h = heavy ? .65 : .48;
        const torso=p.gem([0, h, 0], [w, h, .83], body).name('body');
        jewel(p.m,[w*.74,h*.73,.45],heavy?0x60758e:0xbe6b53).beside(torso,'back',{y:.14}).sink(.34).name('head');
        p.pair(()=>{
            for (const z of [-.46, .48])
                p.beam([w * .7, h, z], [w * .86, .07, z + .12], heavy ? .21 : .105, heavy ? 0x384557 : 0x65444c).name('leg');
            p.gem([w * .43, h + .23, -.94], [.065, .06, .05], 0xffdc79).name('eye');
            if (!heavy)
                p.drum([.19, h + .59, -.54], [.14, .38, .15], 0xc35e58, .015, 3, [0, 0, -.14]).name('ear');
        });
        if (heavy) {
            for (const z of [-.27, .15, .55])
                p.gem([0, .88, z], [.65, .47, .37], z < 0 ? 0x8090a2 : 0x54677f).name('back-plate');
            p.drum([0, .83, -1.06], [.14, .49, .13], 0xedcf97, .02, 5, [-.44, 0, 0]).name('horn');
        }
        else {
            p.gem([0, .72, .98], [.19, .22, .63], 0x974852, [-.38, 0, 0]).name('tail');
            p.gem([0, .96, 1.44], [.13, .16, .30], 0xe9b48c, [-.5, 0, 0]).name('brush-tip');
        }
    }).add(g);
}

export function bolt(g:Game) {
    return defineModel('shot-arrow',m=>{
        const shaft=m.box(.06,.06,.52,0xf6dc9c).name('矢杆');
        jewel(m,[.075,.065,.17],0xffefae).beside(shaft,'front').sink(.14).name('箭头');
    },{floats:true}).add(g);
}

export function distant(g:Game) {
    const shoal=defineModel('far-shoal',m=>{
        const shelf=m.taper(1,1.05,.17,0x334d56,6).apart().name('远礁顶');
        m.taper(.24,.99,1,0x293f50,6).under(shelf).sink(.015).apart().name('悬岩');
    },{floats:true});
    const watch=defineModel('far-watch',m=>{
        const stem=m.taper(.23,.19,1.12,0x475c64,4).ground().apart().name('望柱');
        m.cone(.32,.25,0x526566,4).on(stem).sink(.045).apart().name('尖顶');
    });
    return defineModel('outer-shoals',m=>{
        for(let i=0;i<13;i++){
            const a=i*2.399,reach=39+i%4*7,x=Math.sin(a)*reach,z=Math.cos(a)*reach,y=-7.6-i%4;
            const width=2.8+i%3*.85,h=2.8+i%4*.6;
            m.instance(shoal,[x,y-.29,z],[width,h,width*.65],a);
            if(i%3===0)m.instance(watch,[x+.2,y-.03,z]);
        }
    },{floats:true}).add(g);
}

export function mortar(g:Game) {
    const tower = battery(g,'cannon',p=>{
        const base=p.m.taper(.9,.756,.44,slate,8).ground().surface('brick').name('矮炮座');
        p.m.taper(.73,.70,.16,brass,8).on(base).sink(.01).name('转盘');
    },p=>{
        const m=p.m;
        const cheek=m.box(.24,.65,.65,stone).at(.50,.82,.04).surface('brick').name('耳轴架');
        const pin=jewel(m,[.15,.23,.22],brass).beside(cheek,'right',{y:.18,z:-.02}).sink(.12).name('铜耳轴');
        m.mirror('x',cheek,pin);
        const tube=m.taper(.42,.496,1.26,0x384055,10).ground().name('炮管');
        const rim=m.prism(.54,.19,brass,10).on(tube).sink(.09).name('炮口箍');
        const bore=m.prism(.40,.035,0x562e28,10).on(rim).sink(.018).name('炮膛');
        const ember=m.prism(.25,.035,0xff7a35,10).on(bore).sink(.019).glow().name('膛火');
        m.group(tube,rim,bore,ember).turn(-39).at(0,1.23,-.14);
    });
    registerMortar(tower.node,'cannon');
    return tower;
}
export function tesla(g:Game) {
    return battery(g,'tesla',p=>{
        p.drum([0,.24,0],[.76,.48,.76],slate,.82,8).surface('brick').name('plinth');
    },p=>{
        p.drum([0,1.03,0],[.34,1.38,.34],0x38375b,.92,8).name('insulator');
        p.m.row(4,[0,.29,0],i=>p.drum([0,1.045,0],[.53-i*.035,.14,.53-i*.035],i%2?0x8472ad:0x5e548c,.8,8).name('coil'));
        for(const side of [-1,1]){
            const h=side<0?2.62:2.88;
            p.beam([0,1.65,0],[side*.47,1.97,0],.18,brass).name('fork');
            p.beam([side*.47,1.97,0],[side*.35,h,0],.14,0xe1bb78).name('electrode');
            p.gem([side*.35,h,0],[.15,.20,.15],0xe6dcff).glow().name('terminal');
        }
    });
}
export function shell(g:Game) {
    return carved('shot-shell',p=>{
        p.gem([0,0,0],[.24,.24,.24],0x444052).name('iron-shot');
        p.drum([0,0,0],[.24,.085,.24],0xff9a41,1,8).name('hot-band');
    },{floats:true}).add(g);
}

export function ice(g: Game) {
    return battery(g,'ice',p=>{
        p.drum([0,.26,0],[.72,.52,.72],slate,.83,6).surface('brick').name('foot');
        p.drum([0,.57,0],[.60,.14,.60],brass,.9,6).name('bearing');
    },p=>{
        p.drum([0,1.03,0],[.43,.91,.43],0x527682,.73,6).name('socket');
        p.m.ring(3,.47,()=>{
            const claw=p.beam([0,.86,-.13],[0,1.68,.13],.20,0x52a9ad).name('claw');
            const crystal=p.gem([0,1.76,.09],[.17,.32,.17],0xbaedf0,[.20,0,0]).name('frost-crystal');
            return p.m.group(claw,crystal).at(0,undefined,0);
        });
        p.gem([0,1.88,-.04],[.235,.30,.93],0xa8e7ff,[-.12,0,0]).name('needle');
        p.gem([0,1.96,-.52],[.142,.15,.55],0xedffff,[-.12,0,0]).name('spear-tip');
    });
}

export function support(g: Game) {
    return battery(g,'support',p=>{
        p.drum([0,.17,0],[.72,.34,.72],slate,.91,6).surface('brick').name('foot');
        p.m.ring(3,.395,()=>p.beam([0,.3,.175],[0,1.35,-.175],.19,0xb88a52).surface('wood').name('tripod'));
    },p=>{
        p.drum([0,1.35,0],[.62,.21,.62],brass,.90,8).name('lamp-tray');
        p.gem([0,1.77,0],[.42,.38,.42],0xd9e886).glow().name('lantern');
        p.m.ring(6,.475,()=>p.beam([0,1.43,.005],[0,2.12,-.005],.072,0x80654e).name('window-bar'));
        p.drum([0,2.19,0],[.66,.25,.66],0x597166,.48,6).name('roof');
        p.gem([0,2.40,0],[.16,.23,.16],gold).name('finial');
    });
}

export function frostBolt(g: Game) {
    return forwardModel('shot-ice',p=>{
        p.gem([0,0,0],[.13,.13,.48],0xd4faff).name('ice-needle');
        p.m.mirror('x',p.gem([.11,0,.15],[.06,.07,.23],0x6acbea,[0,.34,0]).name('barb'));
    },{floats:true}).add(g);
}

/** Upgrade bands are separate fixtures so replaceable tower models can keep aiming. */
export function upgradeBand(g:Game) {
    return defineModel('tower-band',m=>{
        const r=.73, angle=Math.PI/8;
        m.ring(8,r*Math.cos(angle),()=>m.box(2*r*Math.sin(angle),.13,.13,0xd68d4e).name('铜箍边'),{start:22.5});
        m.ring(8,r,()=>m.box(.16,.15,.16,0xffcb79).move(0,.008).name('铆钉'));
    },{floats:true}).add(g);
}

export function roads(g: Game, c: Content) {
    const palette=c.level.landscape==='ring'?[0xc0c7bc,0xbac1b8,0xaab9b7]:c.level.landscape==='crown'?[0xc1b3a1,0xb6afa3,0xcaba9d]:[0xc1aa82,0xc5ae8a,0xb59f7d];
    return defineModel('roads-'+c.level.id+JSON.stringify(Object.values(c.routes).map(r=>r.points)),m=>{
        const paved=new Set<string>();
        for (const route of Object.values(c.routes)) {
            for (let i = 0; i < route.lengths.length; i++) {
                const [x, z] = route.points[i], [ex, ez] = route.points[i + 1], l = route.lengths[i], a = Math.atan2(ex - x, ez - z);
                const segment=[[x,z].join(','),[ex,ez].join(',')].sort().join('/');
                if(paved.has(segment))continue;
                paved.add(segment);
                const roadbed=m.box(1.14,.12,l+.32,0x57625d).name('路床');
                const steps=Math.ceil(l/.84);
                const stones=m.row(steps,[0,0,l/steps],j=>
                    m.box(.96,.09,l/steps-.04,palette[(j+i)%3]).on(roadbed).sink(.025).name('铺路石'));
                m.group(roadbed,stones).turn(0,a*180/Math.PI).move((x+ex)/2,.035,(z+ez)/2);
            }
        }
    },{floats:true,surface:'stone'}).add(g);
}
