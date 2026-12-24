import type {Content, Branch} from './content.ts';
import {effectiveRank} from './content.ts';
import {crownPrice} from './research.ts';
import type {Run,Tower} from './state.ts';
import type {Game,Wing} from './data.ts';
import {action,arenaArt,bundled,label,panel,amber,muted,ivory} from './interface.ts';
import type {Layer} from './edges.ts';

export function crownPalette(g:Game,w:Wing,c:Content,run:Run,refresh:()=>void,foot:Layer){
    let index=0, active:Tower|undefined;
    const alternatives=()=>c.branches.filter(b=>b.tower===active?.type);
    const current=()=>active?.branch?alternatives().find(b=>b.id===active!.branch):alternatives()[index];
    function describe(branch:Branch,tower:Tower) {
        const rank=effectiveRank(c,{...tower,branch:branch.id},run.research);
        const display=(n:number)=>String(Number(n.toFixed(4)));
        const tokens:Record<string,string>={
            targets:String(rank.targets??1),
            multiplier:String(branch.modifiers.damageMultiplier??1),
            percent:String(Math.round(100*(branch.modifiers.damageMultiplier??1))),
            armor:String(Math.round(100*(rank.armorPierce??0))),
            splash:String(rank.splash??0),reload:display(rank.reload),
            slow:String(Math.round(100*(rank.slow??0))),duration:display(rank.duration??0),
            area:String(rank.area??0),links:String(rank.links??0),jump:String(rank.jumpRange??0),
            shield:String(rank.shieldMultiplier??1),range:display(rank.range),reveal:display(rank.reveal??0),
            boost:String(Math.round(100*(rank.boost??0)))
        };
        return branch[w.language==='zh'?'descriptionZh':'descriptionEn'].replace(/\{(\w+)\}/g,(_,key)=>tokens[key]??'');
    }
    const tiles=[0,1].map(column=>{
        const x=22+column*460;
        const stripe=panel(g,x,319,448,4,amber,.95,foot);
        const title=label(g,'',x+75,325,22,ivory,true,'left',{layer:foot});
        const description=label(g,'',x+75,355,17,muted,false,'left',{layer:foot});
        for(const n of [stripe,title,description])n.touchEnabled=false;
        const base=g.button(w.text('chooseCrown'),{x:x+224,y:369,width:448,height:99,size:21,color:0x213e4b,textColor:ivory},()=>{
            g.sfx.play('button');
            if(!active)return;
            if(active.branch){w.ui.toast(w.text('lockedCrown'));return;}
            index=Math.floor(index/2)*2+column;
            g.sfx.play('focus');
            refresh();
        });
        base.label.alpha=0;
        foot.addChildAt(base,foot.getChildIndex(stripe));
        return {x,base,stripe,title,description};
    });
    const badges=new Map<string,Awaited<ReturnType<typeof arenaArt>>>();
    const more=c.towers.some(t=>c.branches.filter(b=>b.tower===t.id).length>2)?
        action(g,w,w.text('nextTowerPage'),272,477,200,()=>{
            index=(Math.floor(index/2)+1)*2;
            if(index>=alternatives().length)index=0;
            refresh();
        },'secondary',foot):null;
    function show(tower?:Tower){
        if(active?.plot!==tower?.plot)index=0;
        active=tower;
        if(more)more.sprite.visible=!!tower && !tower.branch && alternatives().length>2;
        const options=tower?.branch?[current()]:alternatives().slice(Math.floor(index/2)*2,Math.floor(index/2)*2+2);
        for(const img of badges.values())if(img)img.visible=false;
        tiles.forEach((tile,i)=>{
            const branch=options[i];
            for(const n of [tile.base,tile.stripe,tile.title,tile.description])n.visible=!!branch;
            if(!tower || !branch)return;
            tile.base.touchEnabled=!tower.branch;
            tile.base.label.text=branch[w.language];
            tile.stripe.alpha=branch===current()?1:.35;
            tile.title.text=branch[w.language];
            const words=describe(branch,tower);
            tile.description.text=w.language==='en'?words.replace(/^(.{1,29})\s(?=.{4})/,'$1\n'):words;
            const icon=badges.get(branch.id);
            if(icon){icon.x=tile.x+38;icon.visible=true;}
            else if(!badges.has(branch.id)){
                badges.set(branch.id,null);
                void arenaArt(g,tile.base,w.asset('badge-'+branch.id)??bundled('badge-'+branch.id),tile.x+38,368,60).then(image=>{
                    if(!image || tile.base.isDisposed)return;
                    badges.set(branch.id,image);
                    w.tag(image,{id:'badge-'+branch.id,label:branch[w.language],role:'crown'});
                    refresh();
                });
            }
        });
        const branch=current();
        return branch?{branch,price:crownPrice(branch,run.research)}:undefined;
    }
    return {show,current,focus:(id:string)=>{index=Math.max(0,alternatives().findIndex(b=>b.id===id));},
        cycle:(d:number)=>{const n=alternatives().length;if(n && !active?.branch)index=(index+d+n)%n;},
        hover:(x:number)=>{if(!active || active.branch)return false;
            const i=Math.floor(index/2)*2+(x>=482?1:0);
            if(i===index || i>=alternatives().length)return false;
            index=i;return true;
        }};
}
