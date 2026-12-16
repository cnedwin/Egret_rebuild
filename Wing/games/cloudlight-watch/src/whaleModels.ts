import type { Object3D, PlayThing3D } from '@egret/3d';
import type { Game } from './data.ts';
import { forwardModel, type Carving, type V } from './carving.ts';

const navy=0x102c56, deep=0x154885, blue=0x216dbc, sky=0x50bde3;
const ivory=0xffefcf, gold=0xffbe57, bronze=0xa66432;
const rad=Math.PI/180;
const tier=(g:Game)=>g.app.quality==='low' ? '-low' : '';

// Nose to peduncle in carving space (-Z forward). Each station gives the
// beam, centre, depth and position of the lip on the section in degrees.
type Station=[number,number,number,number,number];
const stations:Station[]=[
    [-2.42,.101,.942,.124,86],[-2.36,.424,.953,.283,88],
    [-2.22,.713,.967,.462,94],[-1.99,.951,.988,.615,100],
    [-1.68,1.097,1.009,.743,103],[-1.34,1.178,1.02,.825,102],
    [-.99,1.218,1.029,.918,98],[-.61,1.231,1.04,.966,94],
    [-.23,1.214,1.048,.973,91],[.13,1.142,1.063,.94,89],
    [.47,1.019,1.075,.856,87],[.81,.853,1.089,.737,84],
    [1.1,.675,1.105,.592,81],[1.36,.516,1.135,.46,79],
    [1.518,.365,1.16,.346,81],[1.651,.204,1.182,.193,84],[1.708,.065,1.201,.071,84]
];

// Three separate saddles. Promote the middle skyline, keep the snout uncovered.
export const saddles=[
    {z:1.01,y:1.72,size:.79,side:-1},
    {z:.091,y:1.87,size:1.07,side:1},
    {z:-.811,y:1.684,size:.77,side:-1}
];

function skin([z,w,y,h,lip]:Station,u:number,relief=0):V {
    const a=(u<=1 ? u*lip : lip+(180-lip)*(u-1))*rad;
    return [(w+relief)*Math.sin(a),y+(h+relief)*Math.cos(a),z];
}

function panel(p:Carving,name:string,a:V,b:V,c:V,d:V,color:number,second=color){
    p.facet(a,d,b,color).name(name);
    p.facet(b,d,c,second).name(name);
}

function flank(p:Carving,low:boolean){
    const edge=low ? [0,.25,.47,.67,.84,.974,1.044,1.18,1.39,1.57,1.78,2]
        : [0,.14,.27,.4,.53,.65,.765,.86,.974,1.044,1.13,1.23,1.34,1.45,1.56,1.67,1.78,1.89,2];
    const top=low ? [deep,blue,0x287cd0,0x2059ad,deep]
        : [deep,0x185496,blue,0x287cc9,0x2067bd,0x2157a5,0x18488a,0x12376c];
    // Offset alternate rows along the spine. Adjacent panels share
    // the displaced edge, so the scales do not float above the skin.
    const grid=stations.map((q,k)=>edge.map((u,i)=>{
        const pleat=u>1.12 && u<2 && !low && i%2===0
            ? .026*Math.min(1,k/4,Math.max(0,(14-k)/4)) : 0;
        if(k<6 || k>12 || u<.26 || u>.78 || !(i%2))return skin(q,u,pleat);
        return skin(q.map((v,j)=>v*.67+.33*stations[k-1][j]) as Station,u);
    }));
    for(let j=1;j<stations.length;j++){
        const a=stations[j-1], b=stations[j];
        for(let i=0;i<edge.length-1;i++){
            const u=edge[i], v=edge[i+1];
            const A=grid[j-1][i], B=grid[j-1][i+1], C=grid[j][i+1], D=grid[j][i];
            const below=u>1, lip=u===.974;
            const color=lip ? (j<8 ? 0x112644 : 0x65cbd6) : below ?
                (j>=14 ? 0x85c5d6 : j>=12 ? 0xb1dbe1 : u<1.13 ? 0x99c8d5 : i%2 ? ivory : 0xe2dfcf) : top[i];
            if(!below && !lip && u>=.26 && u<.78 && j>=6 && j<=13){
                // The scallop is part of the skin. A folded trailing edge catches
                // the sun even when the camera looks along the back.
                const q=b.map((n,k)=>a[k]*.429+n*.571) as Station;
                const M=skin(q,(u+v)*.5,.028);
                const accent=(i+j)%3===0;
                p.facet(A,M,B,color).name('scale');
                p.facet(A,D,M,accent?0x3496cd:color).name('scale-back');
                p.facet(M,D,C,accent?0x56bad5:0x3073b8).name('scale-edge');
                p.facet(B,M,C,0x1b529b).name('scale-shadow');
            } else panel(p,lip?'smile':below?'ventral-fold':'mantle',A,B,C,D,color);
        }
        if(j===1 || j===stations.length-1){
            const q=j===1?a:b;
            for(let i=0;i<edge.length-1;i++){
                const A=skin(q,edge[i]),B=skin(q,edge[i+1]);
                p.facet(j===1?A:B,j===1?B:A,[0,q[2],q[0]],deep).name('cap');
            }
        }
    }

    // Inset orbital cup, amber iris and a continuous brow running into the scales.
    const cup=p.m;
    cup.ball(1,navy,low?0:1).scale(.098,.164,.245).turn(-8,-14,0).at(1.087,1.197,-1.56).name('orbit');
    cup.ball(1,gold).scale(.072,.112,.141).turn(-8,-14,0).at(1.154,1.21,-1.58).name('iris');
    cup.ball(1,0x102039,low?0:1).scale(.045,.089,.087).at(1.199,1.219,-1.61).name('pupil');
    if(!low)p.gem([1.232,1.259,-1.637],[.034,.031,.036],ivory).name('catchlight');
    const brow:V[]=[[.922,1.16,-2.012],[1.046,1.321,-1.697],
        [1.101,1.341,-1.443],[1.141,1.287,-1.191],[1.096,1.434,-.832]];
    for(let i=1;i<brow.length;i++)p.m.limb(brow[i-1],brow[i],i===1 ? .014:.035,
        i===4?sky:gold,{end:i===4 ? .008:.036,sides:4}).name('brow');
    for(let i=0;i<(low?2:5);i++){
        const q=stations[3+i],pos=skin(q,i%2 ? .39:.49,.008);
        p.gem(pos,[.044,.034,i%2 ? .048:.081],i%2?ivory:0x85e1eb).name('star');
    }
}

// Warm inlay follows the same lip radius as the closed animal.
export function whalePleats(g:Game){
    return forwardModel('whale-furnace-pleats'+tier(g),p=>{
        p.pair(()=>{
            for(let j=1;j<=13;j++){
                const a=stations[j-1],b=stations[j];
                panel(p,'lit-jaw',skin(a,.984,.016),skin(a,1.036,.016),
                    skin(b,1.036,.016),skin(b,.984,.016),j<6?0xffebb2:0xffa13a);
            }
            // The grooves taper into the throat rather than crossing the belly.
            const ribs=tier(g)?[1.19,1.55]:[1.2,1.42,1.64,1.86];
            for(const u of ribs){
                for(let j=3;j<=11;j++){
                    const line=(k:number,s:number)=>{
                        const w=.003+.014*Math.sin((k-2)*Math.PI/9);
                        return skin(stations[k],u+s*w,.031);
                    };
                    panel(p,'lit-pleat',line(j-1,-1),line(j-1,1),line(j,1),line(j,-1),
                        j<5||j>9?0xffc26a:0xffa543);
                }
            }
        });
        p.m.all().glow().apart();
    },{floats:true}).add(g);
}

// Cut lanterns slide out of the wells after their individual plates lift.
export function whaleLamp(g:Game){
    return forwardModel('whale-lantern',p=>{
        p.drum([0,.047,0],[.322,.165,.259],bronze,.93).name('copper-throat');
        p.drum([0,.137,0],[.309,.049,.245],gold).name('bezel');
        p.drum([0,.213,0],[.266,.13,.208],0xff9823,.87).name('honey-glass');
        p.drum([0,.35,0],[.236,.157,.188],0xffec91,.05).name('lantern-tip');
        for(const x of [-.121,.121]){
            p.m.limb([x,.177,-.188],[x*.71,.287,-.151],.026,0xfffbc1).name('shine');
        }
    },{floats:true}).add(g);
}

export function whaleHull(g:Game){
    const id=tier(g),low=!!id;
    const body=forwardModel('enemy-boss'+id,p=>{
        p.pair(()=>flank(p,low));
        for(const {z,y,size:r,side} of saddles){
            p.drum([0,y-.032,-z],[.612*r,.189,.459*r],navy,.94,10).name('socket');
            p.drum([0,y+.044,-z],[.485*r,.136,.36*r],bronze,1.04,10).name('vent-rim');
            p.drum([0,y+.11,-z],[.381*r,.12,.288*r],0xff932b,.87).name('vent');
            p.box([-side*.54*r,y-.034,-z],[.182*r,.173,.582*r],bronze).name('hinge-seat');
        }
    },{floats:true,budget:3000}).add(g);
    const stock=body.node.addChild(tailStock(low).object());
    stock.setPosition(0,1.135,-1.36);
    const fluke=stock.addChild(foil('fluke',low).object());
    fluke.setPosition(0,.269,-.875);
    tails.set(body.node,{stock,fluke});
    return body;
}

const tails=new WeakMap<Object3D,{stock:Object3D;fluke:Object3D}>();

export function swimTail(body:PlayThing3D,phase:number,dive:number,still:boolean){
    const rig=tails.get(body.node);
    if(!rig)return;
    const push=still?0:Math.sin(phase-.63),follow=still?0:Math.sin(phase-1.51);
    rig.stock.setRotation(.085+.247*push+.23*dive,.065*follow,.046*push);
    rig.fluke.setRotation(.098+.436*follow-.18*push-.21*dive,0,-.118*follow);
}

function tailStock(low:boolean){
    return forwardModel(low?'tail-stock-low':'tail-stock',p=>{
        const rings:Station[]=[
            [-.164,.327,-.023,.317,90],[.018,.461,0,.412,81],[.137,.413,.023,.382,82],
            [.255,.416,.042,.37,90],[.535,.286,.127,.28,90],
            [.826,.197,.245,.188,90],[.989,.116,.297,.09,90]
        ];
        const n=low?6:10;
        p.pair(()=>{
            for(let j=1;j<rings.length;j++){
                const a=rings[j-1],b=rings[j];
                for(let k=0;k<n;k++){
                    const u=2*k/n,v=2*(k+1)/n;
                    const color=u<.6?blue:u<1?deep:u<1.2?0x65cbd6:j<=3?0xb1dbe1:0x98ccde;
                    panel(p,'peduncle',skin(a,u),skin(a,v),skin(b,v),skin(b,u),color);
                }
            }
            const end=rings[rings.length-1];
            for(let k=0;k<n;k++)p.facet(skin(end,2*(k+1)/n),skin(end,2*k/n),
                [0,end[2],end[0]],sky).name('keel-end');
        });
    },{floats:true});
}

// A swept, cambered section. Leading edge, trailing edge and thickness
// vary independently so the flukes narrow into a deep fork, not a flat V.
function foil(kind:'fluke'|'whale-fin',low:boolean){
    const tail=kind==='fluke';
    const span=tail ? [
        [0,.012,-.17,.238,.093],[.215,.049,-.164,.427,.13],
        [.541,.106,-.117,.555,.128],[.848,.153,.015,.594,.095],
        [1.106,.224,.248,.681,.063],[1.287,.319,.543,.775,.035],
        [1.397,.401,.781,.829,.01]
    ] : [
        [-.22,.055,-.214,.179,.093],[.026,.007,-.378,.324,.164],
        [.376,-.062,-.351,.513,.156],[.784,-.098,-.254,.671,.132],
        [1.131,-.112,-.024,.778,.102],[1.408,-.129,.282,.933,.071],
        [1.609,-.101,.639,1.016,.041],[1.771,-.046,1.049,1.122,.013]
    ];
    const profile=low ? [[0,0],[.16,.79],[.44,1],[.86,.37],[1,0],[.45,-.58]]
        : [[0,0],[.082,.51],[.137,.706],[.32,1],[.635,.762],[.874,.377],
            [1,0],[.71,-.39],[.347,-.586],[.096,-.31]];
    const colors=low ? [gold,sky,blue,navy,ivory,0x85bed4]
        : [navy,gold,0x65cfe9,0x287ac5,0x1b59a7,deep,0xb1dae0,ivory,0x9ed4e5,blue];
    const at=(i:number,k:number):V=>{
        const [x,y,a,b,h]=span[i],[v,r]=profile[k];
        return [x,y+h*r+(tail ? .021:-.043)*v,a+v*(b-a)];
    };
    return forwardModel(kind+(low?'-low':''),p=>{
        function blade(){
            const end=span.length-1;
            for(let k=0;k<profile.length;k++){
                const next=(k+1)%profile.length;
                for(let i=1;i<=end;i++){
                    const pigment=(i===end||i===end-1&&k===2)?0x85e0e7:colors[k];
                    panel(p,'foil',at(i-1,k),at(i,k),at(i,next),at(i-1,next),pigment,
                        !low && k===4 && i%2 ? 0x3386bd : pigment);
                }
                if(k>0 && next!==0){
                    p.facet(at(end,0),at(end,k),at(end,next),sky).name('fin-tip');
                    if(!tail)p.facet(at(0,0),at(0,next),at(0,k),deep).name('fin-root');
                }
            }
            if(!low)for(let i=2;i<end-1;i++){
                const tip=at(i+1,5);
                p.m.limb(at(i,3),tip,.017,0x69b9db,{end:.006,sides:3}).name('fin-ray');
            }
        }
        if(tail)p.pair(blade);
        else blade();
    },{floats:true});
}

export function whaleFin(g:Game){
    return foil('whale-fin',!!tier(g)).add(g);
}

function crag(p:Carving,x:number,z:number,r:number,h:number,low:boolean){
    // Break the snow line at alternating heights and sweep the summit aft.
    const n=low?6:9;
    const ring=(i:number,f:number,y:number):V=>{
        const a=i*2*Math.PI/n;
        return [x+Math.cos(a)*f*r-y*r*.27,.253+y*h,z+Math.sin(a)*f*r*.88+y*r*.26];
    };
    const foot:V[]=[],ledge:V[]=[],snow:V[]=[];
    for(let i=0;i<n;i++){
        foot.push(ring(i,1+.12*Math.sin(i*5),0));
        ledge.push(ring(i,.617,.32+.077*Math.sin(i*4)));
        snow.push(ring(i,.321,.608+.122*(i%2)));
    }
    const summit=ring(0,0,1);
    for(let i=0;i<n;i++){
        const j=(i+1)%n;
        panel(p,'slate',foot[i],foot[j],ledge[j],ledge[i],i%2?0x43697b:0x365874,0x497984);
        panel(p,'escarpment',ledge[i],ledge[j],snow[j],snow[i],i%2?0x75969d:0x567790,0x567989);
        p.facet(snow[i],summit,snow[j],i%2?0xeaf4eb:0xaed9e6).name('snow');
    }
}

function watch(p:Carving,x:number,z:number,h:number,low:boolean){
    const y=.339+h;
    p.drum([x,.315+h*.5,z],[.129,h+.07,.129],ivory,.72,7).name('white-tower');
    p.drum([x,y,z],[.161,.069,.161],bronze,1,8).name('balcony');
    p.drum([x,y+.121,z],[.1,.173,.1],0xffc350,1,6).name('lantern');
    if(!low)for(const s of [-1,1]){
        p.box([x+.093*s,y+.113,z],[.026,.18,.028],deep).name('mullion');
        p.box([x,y+.11,z+.093*s],[.026,.18,.028],deep).name('mullion');
        p.box([x+.099*s,y-.127,z],[.041,.121,.054],navy).name('slit');
    }
    p.m.cone(.178,.221,0x126a83,7).at(x,y+.307,z).name('spire');
    p.m.limb([x,y+.334,z],[x,y+.518,z],.027,gold,{end:.004}).name('finial');
}

// An arcade carries the headland beacon. Its two faces follow the
// ledge so the windows survive a reverse orbit and the opening shot.
function arcade(p:Carving,x:number,z:number,low:boolean){
    p.box([x,.406,z],[.161,.224,.482],0xffdfa7).name('lighthouse-quay');
    p.box([x,.525,z],[.198,.05,.512],bronze).name('cornice');
    for(const s of [-1,1]){
        for(const dz of [-.149,0,.149]){
            p.box([x+s*.081,.403,z+dz],[.022,.106,.084],navy).name('arch');
            if(!low)p.m.prism(.046,.024,navy,8).turn(0,0,90)
                .at(x+s*.081,.449,z+dz).name('arch-head');
        }
    }
}

export function whaleRidge(g:Game,index=1){
    const id=tier(g),low=!!id;
    const {side}=saddles[index];
    return forwardModel('whale-ridge'+(index===1?'':'-'+index)+id,p=>{
        const n=low?8:11;
        const terrace=(i:number,y:number,f:number):V=>{
            const a=i*Math.PI*2/n,r=f*(1+.061*Math.sin(4*a+index));
            return [.691*r*Math.cos(a),y,.542*r*Math.sin(a)];
        };
        for(let i=0;i<n;i++){
            const j=(i+1)%n;
            const ring=(k:number)=>[terrace(k,-.069,.672),terrace(k,.145,1),
                terrace(k,.206,1.018),terrace(k,.326,.927)];
            const a=ring(i),b=ring(j);
            panel(p,'basalt',a[0],b[0],b[1],a[1],i%2?0x253e53:0x33495b,0x415769);
            panel(p,'ore',a[1],b[1],b[2],a[2],i%3?bronze:gold);
            panel(p,'verge',a[2],b[2],b[3],a[3],0x228077,0x3e916a);
            p.facet(a[3],[0,.354,0],b[3],i%2?0x6ca359:0x81b568).name('meadow');
            p.facet(a[0],b[0],[0,-.083,0],navy).name('underplate');
        }
        const axle=-side*.545;
        p.m.limb([axle,.015,-.34],[axle,.015,.34],.108,bronze,{sides:7}).name('trunnion');
        for(const s of [-1,1])p.m.limb([axle,.015,s*.205],[axle,.015,s*.288],.133,gold,{sides:7}).name('collar');
        if(index===1){
            crag(p,-.113,.053,.441,1.18,low);
            crag(p,.264,.131,.264,.632,low);
            watch(p,.361,-.159,.273,low);
        }else if(index===0){
            crag(p,-.241,.131,.309,.639,low);
            arcade(p,.241,.014,low);
            watch(p,.215,.011,.498,low);
        }else{
            crag(p,.071,.027,.392,.811,low);
            if(!low)crag(p,-.264,-.11,.234,.449,low);
            p.box([.273,.407,-.203],[.284,.174,.199],ivory).name('lodge');
            p.m.wedge(.355,.137,.258,0xc85737).at(.273,.558,-.203).name('tile-roof');
            p.box([.418,.408,-.201],[.02,.142,.081],deep).name('porch');
        }
        const grove:V[]=[[.488,.077,.34],[.302,.281,.248],[-.448,-.107,.353],
            [-.294,-.312,.267],[.106,-.377,.196],[-.414,.162,.249]];
        for(const [x,z,h] of grove.slice(0,low?3:6)){
            p.m.cone(h*.379,h*.88,0x145651,5).at(x,.303+h*.44,z).name('pine');
            if(!low)p.m.cone(h*.266,h*.723,0x35a377,5).at(x,.318+h*.73,z).name('pine-tip');
        }
    },{floats:true}).add(g);
}
