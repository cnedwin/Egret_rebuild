import type {Game} from './data.ts';
import {forwardModel} from './carving.ts';

type Point = [number, number, number];
const slate = 0x314653, teal = 0x506d74, bone = 0xb1b9a9, bronze = 0xcd9455;

/** The exposed furnace shines through the pleats of the animal, tracing the
 * long jaw and forked flukes even after the camera retreats to the lamps. */
export function whalePleats(g:Game) {
    return forwardModel('whale-furnace-pleats',p=>{
        p.pair(()=>{
            const pt=(x:number,y:number,z:number):Point=>[x,y,z];
            const line=[pt(.19,.74,-2.27),pt(.81,.69,-2.06),pt(1.07,.77,-1.43),
                pt(1.16,.80,-.55),pt(1.06,.86,.37),pt(.73,.91,1.13),
                pt(.35,1.02,1.95),pt(.15,1.29,2.48)];
            for(let i=1;i<line.length;i++)p.beam(line[i-1],line[i],.075,i<4?0xffe7ab:0xffac5d).name('jaw-light');
            for(const [x,y,z] of [[.95,.57,-1.54],[1.03,.53,-1.15],[1.05,.50,-.77]]){
                p.beam(pt(x,y,z),pt(.68,.25,z+.16),.072,0xffad63).name('throat-light');
                p.beam(pt(.68,.25,z+.16),pt(.19,.19,z+.22),.058,0xffd894).name('belly-light');
            }
            p.beam(pt(.13,1.43,2.24),pt(.80,1.58,2.30),.075,0xffc776).name('fluke-light');
            p.beam(pt(.80,1.58,2.30),pt(1.28,1.71,2.92),.072,0xffe5a4).name('fluke-tip-light');
        });
        // Isolated luminous stripes sit on the moving hull, visible only after rupture.
        p.m.all().glow().apart();
    },{floats:true}).add(g);
}

/** The prow, belly and tail stock share one continuous eight-sided hull. The finished hull faces +Z. */
export function whaleHull(g: Game) {
    return forwardModel('enemy-boss', p => {
        // z, breast width, centre height, vertical radius
        const sections = [
            [-2.25, .22, .75, .20], [-2.06, .79, .81, .49],
            [-1.43, 1.06, .91, .71], [-.55, 1.19, 1.00, .89],
            [.37, 1.09, 1.04, .79], [1.13, .73, 1.06, .57],
            [1.95, .33, 1.12, .38], [2.57, .14, 1.35, .18]
        ];
        const rings = sections.map(([z, width, y, height]) =>
            Array.from({length: 10}, (_, i): Point => {
                const a = i * Math.PI / 5;
                return [width * Math.sin(a), y + height * Math.cos(a), z];
            }));
        const skin = [0x405763,0x536e77,0x456470,0x91a9a8,bone,0xc4c7af,0x92a8a5,0x456370,0x4e6b74,0x354a59];
        for (let j = 1; j < rings.length; j++) {
            for (let i = 0; i < 10; i++) {
                const k = (i + 1) % 10;
                const a = rings[j-1][i], b = rings[j-1][k], c = rings[j][k], d = rings[j][i];
                p.facet(a,b,d,skin[i]).name('hull-strake');
                p.facet(d,b,c,skin[i]).name('hull-strake');
            }
        }
        for(const i of [0,rings.length-1]) {
            const [z,,y] = sections[i];
            for(let k=0;k<10;k++) p.facet(rings[i][k],rings[i][(k+1)%10],[0,y,z],i===0?teal:slate).name('end-cap');
        }
        // Jaw line and pale ventral pleats give the broad bow a recognisable whale profile.
        p.pair(()=>{
            const point=(x:number,y:number,z:number):Point=>[x,y,z];
            p.beam(point(.16,.72,-2.25),point(.77,.67,-2.06),.065,slate).name('jaw');
            p.beam(point(.77,.67,-2.06),point(1.01,.74,-1.44),.055,slate).name('lip');
            p.gem(point(1.025,1.05,-1.42),[.07,.12,.19],slate).name('eye-socket');
            p.gem(point(1.075,1.06,-1.44),[.055,.073,.105],0xffd176).name('eye');
            for(let i=0;i<3;i++) {
                const z=-1.46+i*.25;
                p.beam(point(.73,.44,z),point(.38,.27,z+.16),.041,0x737f7c).name('belly-pleat');
            }
            const root=point(.03,1.36,2.18), leading=point(.78,1.56,2.28);
            const tip=point(1.28,1.68,2.91), trailing=point(.56,1.41,2.73);
            const notch=point(.05,1.39,2.59), mid=point(.56,1.61,2.49);
            for(const [a,b,col] of [[root,leading,slate],[leading,tip,teal],[tip,trailing,0x64828a],[trailing,notch,teal],[notch,root,slate]] as [Point,Point,number][]) {
                p.facet(a,mid,b,col).name('fluke-top');
                p.facet(a,b,point(.53,1.40,2.48),0x7f9796).name('fluke-bottom');
            }
        });
        // A deeply inset row of amber furnace windows is revealed by the raised basalt.
        for(const [z,y] of [[-.99,1.61],[-.07,1.78],[.80,1.56]]) {
            p.gem([0,y,z],[.48,.22,.37],bronze).name('furnace-frame');
            p.gem([0,y+.105,z],[.34,.19,.28],0xffb245).name('furnace');
            p.gem([0,y+.21,z],[.15,.09,.18],0xffe2a2).name('flame');
        }
    },{floats:true}).add(g);
}

/** One hand-faceted volcanic peak; its lowest point and its central axle are at local y=0. */
export function whaleRidge(g: Game) {
    return forwardModel('whale-ridge', p => {
        const foot:Point[]=[[-.69,.06,-.38],[-.24,.02,-.60],[.50,.05,-.37],[.71,.04,.16],[.21,.055,.59],[-.64,.07,.41]];
        const ledge:Point[]=[[-.55,.32,-.27],[-.24,.39,-.39],[.42,.43,-.29],[.51,.27,.15],[.17,.39,.44],[-.44,.33,.30]];
        const snow:Point[]=[[-.31,.64,-.045],[-.17,.82,-.14],[.13,.62,-.15],[.25,.69,.11],[.035,.79,.26],[-.30,.69,.22]];
        const peak:Point=[-.14,1.09,.18];
        const shale=[0x35444e,0x586269,0x48586a,0x354952,0x5e6670,0x40525b];
        for(let i=0;i<foot.length;i++){
            const k=(i+1)%foot.length;
            p.facet(foot[i],foot[k],ledge[i],shale[(i+2)%6]).name('basalt-foot');
            p.facet(foot[k],ledge[k],ledge[i],shale[i]).name('basalt-foot');
            p.facet(ledge[i],ledge[k],snow[i],shale[(i+1)%6]).name('basalt-ledge');
            p.facet(ledge[k],snow[k],snow[i],shale[i]).name('basalt-ledge');
            p.facet(snow[i],snow[k],peak,[0xa6bab1,0xc6ccba,0xdae0c9,0xa1b2aa,0xcfd4c1,0x91a5a2][i]).name('snowcap');
            p.facet(foot[k],foot[i],[0,0,0],0x9f633e).name('sole');
        }
        p.beam([-.54,.16,-.38],[-.22,.25,-.47],.055,bronze).name('copper-seam');
        p.beam([-.22,.25,-.47],[.36,.19,-.40],.045,0xeab36c).name('ore-vein');
    },{floats:true}).add(g);
}

/** A swept pectoral hydrofoil, centered about its own chord to allow mirroring and flapping. */
export function whaleFin(g:Game){
    return forwardModel('whale-fin',p=>{
        const root:Point=[-.77,.03,-.37],tip:Point=[1.09,-.13,.72],heel:Point=[-.66,.01,.31];
        const leading:Point=[.37,.058,-.12],trailing:Point=[.46,-.08,.55],mid:Point=[.02,.17,.12];
        const rim=[root,leading,tip,trailing,heel];
        for(let i=0;i<rim.length;i++){
            const j=(i+1)%rim.length;
            p.facet(rim[i],mid,rim[j],[teal,0x688b91,slate,0x3e5964,teal][i]).name('fin-back');
            p.facet(rim[j],[.02,-.10,.12],rim[i],0xa4b6ad).name('fin-belly');
        }
        p.beam([-.42,.11,-.24],[.33,.084,-.09],.052,bronze).name('fin-rib');
        p.beam([.33,.084,-.09],[.86,-.058,.51],.043,bone).name('fin-tip');
    },{floats:true}).add(g);
}
