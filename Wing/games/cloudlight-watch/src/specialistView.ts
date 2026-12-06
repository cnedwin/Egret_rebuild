import type {PlayThing3D} from '@egret/3d';
import type {Game,Wing} from './data.ts';
import type {Enemy} from './state.ts';
import type {Fact} from './rules.ts';
import {indicator} from './specialists.ts';

interface Marks {shell?:PlayThing3D;lanterns?:PlayThing3D;eyes?:PlayThing3D;phase?:PlayThing3D}

export function specialistView(g:Game,w:Wing){
    const marks=new Map<number,Marks>();
    function follow(effect:PlayThing3D,body:PlayThing3D,height=0,forward=0){
        const a=body.rotationY*Math.PI/180;
        effect.x=body.x+forward*Math.sin(a);effect.y=body.y+height;effect.z=body.z+forward*Math.cos(a);
        effect.rotationY=body.rotationY;
    }
    function draw(f:Enemy,b:PlayThing3D,t:number,skin:string){
        if(skin!=='healer'&&skin!=='shield'&&skin!=='cloak')return;
        let fx=marks.get(f.id);
        if(!fx){fx={};marks.set(f.id,fx);}
        if(skin==='healer'){
            const lights=fx.lanterns??=indicator(g,'lanterns');
            follow(lights,b,.78,.60);
            lights.scaleY=f.windingUp?1.16+.14*Math.sin(19*t):.34;
            lights.scaleX=f.windingUp?1.22:.78;
            lights.rotationX=f.windingUp?-8:-36;
        }else if(skin==='shield'){
            const cage=fx.shell??=indicator(g,'shell');
            follow(cage,b);
            cage.visible=(f.shield??0)>0;
        }else{
            const hidden=!!f.hidden && !(f.revealedFor>0);
            const eyes=fx.eyes??=indicator(g,'eyes');
            const echo=fx.phase??=indicator(g,'phase');
            b.visible=!hidden;
            follow(echo,b);follow(eyes,b);
            echo.visible=hidden;eyes.visible=!hidden;
            eyes.scale=1+((f.revealedFor??0)>0?.30+.11*Math.sin(8*t):0);
        }
    }
    function pulse(x:number,y:number,z:number,col:number){
        const orb=g.sphere(.17,col,{x,y,z});
        orb.glow=.45;orb.opacity=.76;
        g.tween(orb).to({scale:3.4,opacity:0},.22,'quadOut').call(()=>g.remove(orb));
    }
    function event(e:Fact,foes:Map<number,PlayThing3D>){
        if(e.kind==='shieldHit'){
            const shell=marks.get(e.id!)?.shell;
            pulse(e.x!,.93,e.z!,0xabeeff);
            if(shell && !e.broken)g.tween(shell).to({scale:1.12},.055).to({scale:1},.12);
            if(e.broken)g.burst(e.x!,.86,e.z!,{color:0x90e1fa,count:12});
        }
        if(e.kind==='reveal'){
            pulse(e.x!,.69,e.z!,0xeaf1ba);
            g.burst(e.x!,.82,e.z!,{color:0xdceba0,count:5});
        }
        if(e.kind==='heal'){
            const caster=foes.get(e.sourceId!);
            if(caster)w.act(caster,'attack');
        }
    }
    function clean(foes:Map<number,PlayThing3D>){
        for(const [id,fx] of marks)if(!foes.has(id)){
            for(const piece of Object.values(fx))g.remove(piece);
            marks.delete(id);
        }
    }
    return {draw,event,clean};
}
