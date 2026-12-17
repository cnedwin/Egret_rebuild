import type { Game } from './data.ts';
import { forwardModel } from './carving.ts';
import { bloomRimY, meteorEmber, registerMortar } from './motion.ts';

type V = [number,number,number];
const bronze=0xb37c45, bright=0xf1bb72, iron=0x39475a, coal=0x343748;

// The brass socket is the common mounting datum. Each assembly has its own profile
// above y=0 so the same piece can sit on a matched tower or a workshop turntable.
export function crown(g:Game,id:string) {
    const top=forwardModel('crown-'+id,p=>{
        const shoe=p.m.taper(.62,.57,.24,iron,8).ground().name('shoe');
        const bearing=p.m.prism(.59,.10,bright,8).on(shoe).sink(.02).name('bearing');
        if(id==='piercer'){
            p.m.box(.37,.29,2.12,bronze).turn(-5.16).on(bearing,{z:-.23}).sink(.14).name('rail');
            p.box([0,.69,-.36],[.135,.11,2.14],0xffebc2,[-.09,0,0]).name('quarrel');
            p.gem([0,.76,-1.47],[.23,.16,.42],0xe8e6cc).name('head');
            p.pair(()=>{
                p.beam([0,.55,-.52],[1.09,.53,-.26],.23,bright).name('bow-arm');
                p.beam([1.09,.53,-.26],[1.03,.51,.08],.16,iron).name('bow-tip');
                p.beam([1.03,.51,.08],[0,.55,.58],.065,0xeed3a2).name('string');
            });
        }else if(id==='twin'){
            for(const s of [-1,1]){
                const x=s*.47,z=s*.28;
                p.box([x,.45,z],[.28,.32,1.56],bronze).name('stock');
                p.box([x,.66,z-.13],[.082,.10,1.68],0xffda8d).name('bolt');
                p.gem([x,.66,z-1.01],[.13,.12,.24],0xf6db97).name('broadhead');
                for(const j of [-1,1]){
                    p.beam([x,.57,z-.43],[x+j*.44,.54,z-.04],.13,bright).name('bow-limb');
                    p.beam([x+j*.44,.54,z-.04],[x,.58,z+.39],.05,0xf1dec4).name('string');
                }
            }
        }else if(id==='meteor'){
            const a:V=[-.60,0,0];
            p.drum([0,.77,-.16],[.57,1.03,.57],coal,1.05,8,a).name('barrel');
            p.drum([0,.97,-.35],[.73,.30,.73],bronze,.97,8,a).name('breech');
            p.drum([0,1.21,-.50],[.65,.25,.65],bright,1,8,a).name('muzzle');
            p.drum([0,1.33,-.59],[.49,.035,.49],coal,1,8,a).name('bore');
            p.drum(meteorEmber,[.27,.035,.27],0xff8d41,1,8,a).name('ember');
        }else if(id==='bloom'){
            p.drum([0,.49,0],[.35,.65,.35],bronze,1.28,8).name('socket');
            p.gem([0,.74,0],[.33,.43,.33],0xffa83e).name('chamber');
            for(let i=0;i<6;i++){
                const a=i*Math.PI/3,x=Math.sin(a),z=Math.cos(a);
                const root:V=[x*.23,.38,z*.23],tip:V=[x*.84,bloomRimY,z*.84];
                const l:V=[x*.51-z*.18,.82,z*.51+x*.18],r:V=[x*.51+z*.18,.82,z*.51-x*.18];
                p.facet(root,l,tip,0x9e5445).name('petal-left');p.facet(root,tip,r,0xdf8755).name('petal-right');
                p.beam(l,tip,.075,bright).name('petal-rib');p.beam(r,tip,.075,bright).name('petal-rib');
            }
        }else if(id==='deep'){
            p.drum([0,.97,0],[.34,1.55,.34],0xa2f2ff,.01,5).name('spire');
            p.drum([0,.47,0],[.24,.60,.24],0x4b9fc3,1.45,5).name('collar');
            p.m.ring(3,.35,()=>p.gem([0,.62,0],[.20,.52,.24],0x3c729c,[.33,0,0]).name('shard'));
        }else if(id==='mist'){
            p.gem([0,.58,0],[.29,.36,.29],0xe2ffff).name('frost-heart');
            p.m.ring(8,.57,i=>p.gem([0,.50,0],[.27,.12,.44],i%2?0x8be4e7:0xbff7f5,[.20,0,.15]).name('mist-blade'));
        }else if(id==='prism'){
            for(let i=0;i<3;i++){
                const a=i*2*Math.PI/3,x=Math.sin(a),z=Math.cos(a);
                p.beam([x*.18,.27,z*.18],[x*.56,.64,z*.56],.14,bright).name('conductor');
                p.gem([x*.57,.99,z*.57],[.24,.57,.22],i===0?0xdbc0fc:0xae98e1,[z*.33,a,-x*.33]).name('prism');
            }
            p.gem([0,.69,0],[.20,.27,.20],0xfff1ff).apart().name('spark');
        }else if(id==='short'){
            p.pair(()=>{
                p.beam([.40,.28,0],[.63,.76,0],.32,bronze).name('lower-jaw');
                p.beam([.63,.76,0],[.49,1.04,0],.30,bright).name('elbow');
                p.beam([.49,1.04,0],[.17,.96,0],.21,iron).name('contact');
            });
            p.gem([0,.97,0],[.22,.13,.12],0xe9daff).name('spark');
        }else if(id==='scope'){
            const a:V=[-1.29,0,0];
            p.drum([0,.59,0],[.22,.64,.22],bronze,1,6).name('pivot');
            p.drum([0,.87,-.07],[.31,1.65,.31],0x536f69,1.21,8,a).name('scope');
            p.drum([0,1.09,-.85],[.43,.38,.43],bright,1.1,8,a).name('bell-rim');
            p.drum([0,1.15,-1.05],[.32,.04,.32],0xddfdbc,1,8,a).name('objective');
            p.drum([0,.67,.66],[.26,.23,.26],bronze,1,8,a).name('eyepiece');
        }else if(id==='bell'){
            p.m.mirror('x',p.beam([.60,.23,0],[.56,1.41,0],.13,iron).name('trestle'));
            p.beam([-.67,1.41,0],[.67,1.41,0],.18,bright).name('crossbar');
            p.drum([0,.85,0],[.40,.78,.40],bronze,.42,8).name('bell');
            p.drum([0,.55,0],[.54,.22,.54],bright,.67,8).name('skirt');
            p.gem([0,.38,0],[.14,.19,.14],bronze).name('clapper');
            p.beam([.54,1.08,0],[.75,.78,-.13],.08,iron).name('hammer-arm');
            p.gem([.72,.73,-.13],[.15,.16,.14],bright).name('hammer');
        }
    }).add(g);
    if(id==='meteor'||id==='bloom') registerMortar(top.node,id);
    return top;
}
