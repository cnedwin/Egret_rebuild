import { gatePlates, forecastPulse } from './gateSignals.ts';
import { panel,label,amber,ivory,muted } from './interface.ts';
import { spare } from './edges.ts';
import type { Content } from './content.ts';
import type { Game } from './data.ts';
import type { Run } from './state.ts';

export function gateLabels(g:Game,c:Content,r:Run){
    const markers=Object.values(c.routes).map(route=>{
        const stem=panel(g,0,0,2,1,0xb5cbcb);
        const rim=panel(g,0,0,32,27,0xd3aa6a);
        const face=panel(g,0,0,29,24,0x132832,1);
        const letter=label(g,route.id,0,0,19,ivory,true,'center');
        for(const piece of [stem,rim,face,letter])piece.touchEnabled=false;
        return {id:route.id,stem,rim,face,letter};
    });
    let wave=-1, counts:number[]=[], flashes:number[]=[];
    return (dt:number,forecast:ReturnType<typeof label>[],visible:boolean,frame?:Parameters<typeof gatePlates>[2])=>{
        const groups=c.waves[r.wave].groups;
        if(wave!==r.wave){wave=r.wave;counts=groups.map(()=>0);flashes=counts.slice();}
        const pulses=groups.map((group,i)=>{
            const count=r.spawned[i]??0;
            const spawning=r.phase==='march' && count>counts[i];
            flashes[i]=spawning ? .32 : Math.max(0,flashes[i]-dt);
            counts[i]=count;
            const pulse=r.wait===null?0:forecastPulse(r.phase==='prepare',r.wait,c.rules.warning,group.at,flashes[i]);
            forecast[i].color=pulse>.15?ivory:amber;
            forecast[i].alpha=.8+.2*pulse;
            return pulse;
        });
        const edge=spare(g);
        const locations=visible?gatePlates(c,r,frame,edge):[];
        for(const [i,marker] of markers.entries()){
            for(const piece of [marker.stem,marker.rim,marker.face,marker.letter])piece.visible=visible;
            if(!visible)continue;
            const {cx,cy,anchor}=locations[i];
            const pulse=groups.reduce((power,group,j)=>group.route===marker.id?Math.max(power,pulses[j]):power,0);
            const active=groups.some(group=>group.route===marker.id);
            marker.rim.x=marker.face.x=marker.letter.x=cx;
            marker.rim.y=marker.face.y=cy;
            marker.letter.y=cy-12;
            marker.letter.color=pulse>.15?ivory:active?amber:muted;
            marker.rim.alpha=active?.55+.45*pulse:.25;
            marker.rim.scaleX=marker.rim.scaleY=1+.16*pulse;
            const ax=Math.max(2+edge.left,Math.min(958+edge.right,anchor.x)),ay=Math.max(75+edge.top,Math.min((r.selected?264:434)+edge.bottom,anchor.y));
            marker.stem.x=(cx+ax)/2;marker.stem.y=(cy+ay)/2;
            marker.stem.scaleY=Math.hypot(ax-cx,ay-cy);
            marker.stem.rotation=Math.atan2(cy-ay,cx-ax)*180/Math.PI-90;
        }
    };
}
