import type {Game,Wing} from './data.ts';
import {effectiveRank, topRank, type Content, type Rank} from './content.ts';
import {rankPrice} from './research.ts';
import type {Run} from './state.ts';
import {action,availability,arenaArt,bundled,change,figures,panel,label,amber,muted,ivory,ink,type Piece} from './interface.ts';
import {corner} from './edges.ts';
import {sitePreview, type SitePreview} from './sitePreview.ts';
import {crownPalette} from './crownPalette.ts';

export const paletteTop = 288;

function advice(s: SitePreview, zh: boolean) {
    if (s.support) {
        const boost = zh ? '加速 '+s.allies.length+' 座塔' : 'Boosts '+s.allies.length+' tower'+(s.allies.length===1?'':'s');
        if (s.lanes.length) return boost + (zh?' · 显形 ':' · Reveals on ') + s.lanes.map(l=>l.id).join(' / ');
        if (s.allies.length) return boost;
        return zh ? '此处无加速目标 · 靠近攻击塔' : 'No boost here · Move near an attack tower';
    }
    if (!s.lanes.length) {
        if (s.hiddenInReach) return zh ? '隐身敌人途经射程 · 支援塔可显形' : 'Cloaked route · Try a signal tower';
        if (s.groundOnly) return zh ? '无可拦截地面目标 · 试试对空塔' : 'No ground targets here · Try air defence';
        return zh ? '拦不到本波 · 换个塔基试试' : 'Out of reach · Try another site';
    }
    const lanes = s.lanes.map(l=>l.id+' '+(l.fraction<.01?'<1':Math.round(l.fraction*100))+'%').join('   ');
    const condition = s.groundOnly ? (zh?' · 仅地面':' · Ground only') : s.cloaked ? (zh?' · 仅显形时':' · Visible only') : '';
    return (zh?'本波覆盖  ':'Route coverage  ')+lanes+condition;
}

const numerals=['','Ⅰ','Ⅱ','Ⅲ'];
const tierName=(n:number)=>numerals[n] ?? String(n);
const value=(n:number)=>String(Number(n.toFixed(2)));

export function buildPalette(g:Game,w:Wing,c:Content,run:Run,buy:(type:string)=>void,refit:(level:number)=>void,crown:(id:string)=>void,close:()=>void,nextSite:()=>void) {
    // The panel keeps to the middle of the foot, above a phone's home bar.
    const foot=corner(g,'middle','bottom');
    const back=panel(g,12,paletteTop,936,528-paletteTop,ink,.88,foot);
    const heading=label(g,'',27,290,22,ivory,true,'left',{layer:foot});
    const detail=label(g,'',932,291,18,muted,false,'right',{layer:foot});
    const comparison=figures(g,230,350,{layer:foot,size:27});
    const trait=figures(g,230,392,{layer:foot,size:21});
    const footer=label(g,'',175,450,17,muted,false,'left',{layer:foot});
    const dismiss=action(g,w,w.text('close'),72,477,106,close,'text',foot);
    const move=action(g,w,w.text('focusPlot'),190,477,122,nextSite,'secondary',foot);
    const crowns=crownPalette(g,w,c,run,show,foot);
    const pageSize=5;
    let index=0;
    let sight:SitePreview|undefined, lastWave=-1, checkedAt=-Infinity;
    function forecast() {
        if (!run.selected || towerAtSite()) return sight=undefined;
        const type=c.towers[index].id;
        if (sight?.plot.id!==run.selected || sight.type!==type || lastWave!==run.wave || run.elapsed-checkedAt>=.125) {
            sight=sitePreview(c,run,c.plots.find(p=>p.id===run.selected)!,type);
            lastWave=run.wave;
            checkedAt=run.elapsed;
            detail.text=advice(sight,w.language==='zh');
            detail.color=sight.lanes.length || sight.allies.length ? 0x91ffdc : amber;
        }
        return sight;
    }
    const towerAtSite=()=>run.towers.find(t=>t.plot===run.selected);
    function confirm() {
        if (!run.selected) return;
        if (commit.disabled) {w.ui.toast(commit.why);return;}
        const tower=towerAtSite();
        if(!tower) buy(c.towers[index].id);
        else if(tower.level<topRank(c,tower.type)) refit(tower.level);
        else if(!tower.branch && crowns.current()) crown(crowns.current()!.id);
        else close();
    }
    const commit=action(g,w,w.text('build',{name:c.towers[0][w.language]}),742,477,386,confirm,'primary',foot);
    const page=c.towers.length>pageSize ? action(g,w,w.text('nextTowerPage'),274,477,200,()=>{
        index=(Math.floor(index/pageSize)+1)*pageSize;
        if(index>=c.towers.length)index=0;
        show();
    },'secondary',foot):null;
    const views=c.towers.map((type,i)=>{
        const x=22+(i%pageSize)*184;
        const select=()=>{if(!towerAtSite()){index=i;g.sfx.play('focus');show();}};
        const tile=g.button(type[w.language],{x:x+89,y:369,width:178,height:94,size:21,color:0x213e4b,textColor:ivory},()=>{g.sfx.play('button');select();});
        foot.addChild(tile);
        tile.label.x=25;
        tile.label.y=-21;
        const stripe=panel(g,x,322,178,4,type.accent,.95,foot);
        const cost=label(g,'',x+57,373,17,muted,false,'left',{layer:foot});
        for(const n of [cost,stripe])n.touchEnabled=false;
        const v={type,x,tile,stripe,cost,icon:null as Awaited<ReturnType<typeof arenaArt>>};
        void arenaArt(g,back,w.asset('card-'+type.kit)??bundled('card-'+type.kit),x+28,370,49).then(icon=>{
            if(!icon || back.isDisposed)return;
            v.icon=icon;
            w.tag(icon,{id:'card-'+type.kit,label:type[w.language],role:'build-card'});
            show();
        });
        return v;
    });
    let cardBack:Awaited<ReturnType<typeof arenaArt>>=null;
    void arenaArt(g,back,w.asset('card-back')??bundled('card-back'),111,369,178,94).then(img=>{
        if(!img || back.isDisposed)return;
        cardBack=img;
        show();
    });
    function show() {
        const open=!!run.selected, tower=towerAtSite();
        const max=!!tower && tower.level===topRank(c,tower.type);
        const crownMode=max && c.branches.some(b=>b.tower===tower!.type);
        const chose=crowns.show(crownMode?tower:undefined);
        back.visible=heading.visible=detail.visible=commit.sprite.visible=open;
        dismiss.sprite.visible=open && !tower?.branch && !(max&&!crownMode);
        if(page)page.sprite.visible=open && !tower;
        move.sprite.visible=open && (!!tower || !page);
        footer.x=264;
        footer.y=tower?450:432;
        if(tower)detail.color=muted;
        comparison.row.visible=trait.row.visible=open && !!tower && !crownMode;
        footer.visible=open && (!page || !!tower);
        if(cardBack)cardBack.visible=false;
        views.forEach((v,i)=>{
            const visible=open && !crownMode && (tower?v.type.id===tower.type:Math.floor(i/pageSize)===Math.floor(index/pageSize));
            for(const n of [v.tile,v.stripe,v.cost,v.icon])if(n)n.visible=visible;
            if(!visible)return;
            const x=tower?22:v.x;
            v.tile.x=v.stripe.x=x+89;
            v.tile.touchEnabled=!tower;
            v.cost.x=x+57;
            if(v.icon)v.icon.x=x+28;
            const rank=effectiveRank(c,{type:v.type.id,level:1},run.research);
            v.cost.text=tower?w.text('levelOf',{n:tierName(tower.level)}):w.text('cost',{n:rank.price});
            v.stripe.alpha=tower || i===index?1:.35;
            v.tile.label.color=!tower && i===index?amber:ivory;
            v.stripe.scaleY=!tower && i===index?2:1;
            if(cardBack && (tower||i===index)){
                cardBack.x=x+89;
                cardBack.visible=true;
                const layer=v.tile.parent;
                if(layer && cardBack.parent===layer) {
                    const base=layer.getChildIndex(v.tile);
                    layer.setChildIndex(cardBack,base+(layer.getChildIndex(cardBack)>base?1:0));
                    // Show the chosen copper frame without covering the card's own label.
                    cardBack.alpha=.16;
                }
            }
        });
        if(!open)return;
        const type=tower?c.towers.find(t=>t.id===tower.type)!:c.towers[index];
        const rank=effectiveRank(c,tower??{type:type.id,level:1},run.research);
        heading.text=w.text('plotName',{n:c.plots.findIndex(p=>p.id===run.selected)+1})+' · '+(tower?type[w.language]+' '+tierName(tower.level):w.text('previewTower',{name:type[w.language]}));
        let price=0;
        if(!tower) {
            price=rank.price;
            const power=type.attack==='aura'?w.text('hintSupport',{n:Math.round(100*(rank.boost??0))}):w.text('damage',{n:value(rank.damage)});
            const targets=type.attack==='aura'?w.text('supportAura'):type.attack==='shell'?w.text('targetGround'):w.text('targetGround')+' / '+w.text('targetAir');
            const trait=type[w.language==='zh'?'traitZh':'traitEn'];
            const range=w.text('range',{n:value(rank.range)});
            footer.text=type.attack==='aura' ? targets+' · '+range+'\n'+power :
                (type.attack==='arrow'||type.attack==='shell'?trait:trait+' · '+targets)+'\n'+range+' · '+power+'\n'+w.text('reload',{n:value(rank.reload)});
            forecast();
            commit.text=w.text('build',{name:type[w.language]})+' · '+w.text('cost',{n:price});
        } else if(crownMode && chose) {
            detail.text=w.text(tower.branch?'lockedCrown':'chooseCrown');
            footer.text=chose.branch[w.language]+' · '+w.text('range',{n:value(effectiveRank(c,{...tower,branch:chose.branch.id},run.research).range)});
            price=tower.branch?0:chose.price;
            commit.text=tower.branch?w.text('close'):w.text('chooseCrown')+' · '+w.text('cost',{n:price});
        } else {
            const next=max?undefined:effectiveRank(c,{type:tower.type,level:tower.level+1},run.research);
            // The figure the upgrade buys is the one that is large and lit: "Power 18 → 27".
            const compare=(words:string,n:number,m:number|undefined,after='')=>change(words,value(n),m===undefined?undefined:value(m),amber,after);
            const effect=(r:Rank)=>Math.round(100*(r.boost??r.slow??0));
            comparison.set(type.attack==='aura'?compare(w.text('hintSupport',{n:'{n}'}),effect(rank),next&&effect(next)):
                compare(w.text('damage',{n:'{n}'}),rank.damage,next?.damage));
            const quiet=(pieces:Piece[])=>pieces.map(piece=>piece.strong?piece:{...piece,color:muted});
            const traits=type[w.language==='zh'?'traitZh':'traitEn'];
            trait.set(quiet([
                ...compare(w.text('range',{n:'{n}'}),rank.range,next?.range,' · '+traits),
                ...(type.attack==='frost'?compare('{n}',effect(rank),next&&effect(next),'%'):[])
            ]));
            detail.text=next?w.text('upgrade',{n:tierName(next.level)}):w.text('maxed');
            price=next?rankPrice(next,run.research):0;
            commit.text=next?detail.text+' · '+w.text('cost',{n:price}):w.text('close');
            footer.text=w.text('sand')+' · '+run.sand;
        }
        footer.scaleX=Math.min(1,268/Math.max(1,footer.width));
        availability(commit,price>run.sand?w.text('missingSand',{n:price-run.sand}):'');
    }
    show();
    let lastX=NaN,lastY=NaN;
    return {show,forecast,type:()=>c.towers[index].id,confirm,
        focusCrown:(id:string)=>{show();crowns.focus(id);show();},
        cycle:(d:number)=>{if(towerAtSite())crowns.cycle(d);else index=(index+d+views.length)%views.length;show();},
        preview:()=>{
            const x=g.pointer.x-foot.x,y=g.pointer.y-foot.y;
            if(x===lastX && y===lastY)return;
            lastX=x;lastY=y;
            if(!run.selected || y<322 || y>416 || x<22 || x>936)return;
            const tower=towerAtSite();
            if(tower){if(crowns.hover(x))show();return;}
            const i=Math.floor(index/pageSize)*pageSize+Math.floor((x-22)/184);
            if(i<views.length && i!==index){index=i;show();}
        }};
}
