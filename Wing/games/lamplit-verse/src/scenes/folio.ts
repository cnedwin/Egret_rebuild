import type { PlayGame, SkinBox, SkinList, SkinPopup, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data, type Pattern, type Seal } from '../data.ts';
import { currentPlayLimit, prospectiveScore } from '../rules.ts';
import { sfx } from '../sound.ts';
import { state, type Bill } from '../state.ts';
import { evaluateVerse, patternStats } from '../verse.ts';
import { text } from '../words.ts';
import { cardOf, gold, hair, ink, localized, pale, plate, slip, squeeze, teal, words } from './desk-art.ts';
import { lamplit, onPaper, sumInks, tint } from './ink-words.ts';
import { formRow, inkedLine, sealRow } from './paper-ui.ts';
import type { Windows } from './windows.ts';

const rust=0x863c30, olive=0x6f573a, width=426;
type Shelf='forms'|'seals';
/** Which rows of the lists are in sight, kept while a page is read and until the folio is opened again. */
const kept:Record<Shelf,number>={forms:0,seals:0};

/**
 * The folio of the verse forms and the seals, shared by the desk and the shop. Its two lists make only the rows that
 * are in sight. The comparison of a form keeps the ordered slips, the ordered stones and the rules of the seat the same
 * on both sides.
 */
class Folio {
  private readonly popup:SkinPopup;
  private readonly height:number;
  private readonly game:PlayGame;
  private readonly wing:WingContext;
  private list?:SkinList<Pattern> | SkinList<Seal>;
  private open?:(index:number)=>void;
  private turn?:(step:number)=>void;
  private contents?:()=>void;
  private readonly forms=[...data.patterns].sort((a,b)=>b.priority-a.priority);
  closed=false;
  constructor(private readonly windows:Windows, onClose:()=>void, private readonly selected:readonly string[], patternId?:string) {
    this.game=windows.game; this.wing=windows.wing;
    this.height=Math.max(730,Math.min(900,this.game.safe.height-70));
    this.popup=windows.show(width,this.height,()=>{this.closed=true; onClose();});
    const first=this.forms.findIndex(form=>form.id===patternId);
    if(first>=0) this.formPage(first);
    else if(selected.length) this.linePage(selected,this.liveKey);
    else this.shelf('forms');
  }
  private get liveKey() {return state.phase==='shop' ? 'folio_receipt' : 'folio_live';}
  private label(id:string, vars?:Record<string,number|string>) {return text(this.wing,id,vars);}
  close() {if(!this.closed) this.popup.close();}

  /** The keys while the folio is open. A list is read with the arrows; L and R change the list or turn the page. */
  update() {
    if(this.wing.pause.paused || this.closed) return;
    this.windows.keys(()=>{
      const k=this.game.keys;
      if(k.pressed('g')) {this.close(); return true;}
      const back=k.pressed('Backspace','pad:b');
      if(back && this.contents) {this.contents(); return true;}
      const {list}=this;
      if(list) {
        const step=Number(k.pressed('down','pad:down'))-Number(k.pressed('up','pad:up'));
        const leaf=5*(Number(k.pressed('PageDown'))-Number(k.pressed('PageUp')));
        if(step || leaf) {
          const count=list.items.length;
          const next=list.selected<0 ? 0 : leaf ? Math.max(0,Math.min(count-1,list.selected+leaf)) : (list.selected+step+count)%count;
          list.selected=next;
          list.scrollToItem(next,this.game.reducedMotion ? 0 : .16,'center');
          sfx(this.game,'read');
          return true;
        }
        if(list.selected>=0 && k.pressed('enter','space','pad:a')) {this.open?.(list.selected); return true;}
      }
      const step=Number(k.pressed('right','pad:right','pad:r1'))-Number(k.pressed('left','pad:left','pad:l1'));
      if(step && this.turn) {sfx(this.game,'read'); this.turn(step); return true;}
      return false;
    });
  }

  private fresh() {
    this.list=this.open=this.turn=this.contents=undefined;
    return this.windows.page();
  }
  /**
   * The groups of a page, which keep the numbers they were drawn with. On a taller sheet they share the height it has to
   * spare: 0 stays under the upper edge and 1 stands over the buttons.
   */
  private groups(page:SkinBox, ...shares:number[]) {
    return shares.map(share=>{
      const pane=this.game.sprite(undefined,page);
      pane.x=width/2; pane.y=361+(this.height-730)*share;
      return pane;
    });
  }
  /** A page whose lines are counted from its middle. */
  private middle(page:SkinBox) {
    const pane=this.game.sprite(undefined,page);
    pane.x=width/2; pane.y=this.height/2;
    return pane;
  }
  private fit(layer:Sprite, label:string, x:number, y:number, maxWidth:number, size:number, color=ink,
      align:'left'|'center'|'right'='left', strong=false) {
    const field=words(this.game,layer,label,x,y,size,color,align,strong);
    squeeze(field,label,maxWidth,size,strong);
    return field;
  }
  private rack(pane:Sprite, ids:readonly string[], y:number, edits:Record<string,string>={}) {
    ids.forEach((id,i)=>{
      const x=(i-(ids.length-1)/2)*76;
      const piece=slip(this.game,this.wing,pane,id,true,edits[id]);
      piece.x=x; piece.y=y;
      if(this.wing.language==='en') this.fit(pane,cardOf(id).en,x,y+43,72,14,ink,'center');
    });
  }
  /** What a rule says, with what it does to the count in colour. */
  private rule(pane:Sprite, said:string, y:number, size:number, lines=3) {
    this.windows.ui.label({in:pane,x:-181,y,width:362,size,color:ink,lineSpacing:3,wordWrap:true,maxLines:lines,text:tint(said,onPaper)});
  }
  private sum(pane:Sprite, said:string, x:number, y:number, room:number, size:number, inks=onPaper, align:'left'|'center'|'right'='left', brush=false) {
    return inkedLine(this.windows.ui,pane,sumInks(said,inks),align==='left' ? x : align==='right' ? x-room : x-room/2,y,
      {size,width:room,align,brush,color:inks===onPaper ? olive : pale});
  }

  /** The contents: the forms, or the seals. */
  private shelf(which:Shelf) {
    const {wing,windows,height}=this, {ui}=windows, page=this.fresh();
    const named=which==='forms' ? wing.text('desk_guide') : wing.text('seal_index',{n:data.seals.length});
    words(this.game,page,named,24,41,31,ink,'left',true);
    if(which==='forms') {
      windows.button(page,this.label(this.liveKey),195,41,136,()=>this.linePage(this.selected,this.liveKey),
        {height:48,enabled:this.selected.length>0});
      windows.button(page,this.label('folio_model'),338,41,136,()=>this.linePage(data.runRules[0].openingCards,'folio_model'),{height:48});
    }
    const tabs:[Shelf,string][]=[['forms',wing.text('desk_guide')],['seals',wing.text('seal_index',{n:data.seals.length})]];
    tabs.forEach(([id,name],i)=>{
      const chosen=id===which;
      const tab=ui.button({in:page,x:20+i*196,y:76,width:190,height:48,text:name,onTap:()=>{if(!chosen) this.shelf(id);},
        skin:(skin,root)=>{
          const face=skin.shape({in:root,width:'100%',height:'100%',radius:7});
          const label=skin.label({in:root,centerX:0,centerY:0,size:18,bold:chosen,color:chosen ? 0xfff1cf : ink,maxLines:1});
          return {label,show:press=>face.set({color:chosen ? 0x9c3a22 : press==='down' ? 0xd9c394 : 0xe9d8ae,stroke:1,strokeColor:hair,strokeAlpha:.7})};
        }});
      tab.sound=chosen ? false : undefined;
    });
    this.turn=()=>this.shelf(which==='forms' ? 'seals' : 'forms');
    const note=which==='forms' ? wing.text('desk_priority') : '';
    if(note) this.fit(page,note,24,142,width-48,15,olive);
    const area=ui.scroll({in:page,left:16,right:16,top:note ? 160 : 136,bottom:88,horizontal:false});
    const open=(index:number)=>{kept[which]=index; if(which==='forms') this.formPage(index); else this.sealPage(index);};
    this.open=open;
    this.list=which==='forms'
      ? ui.list<Pattern>({in:area,items:this.forms,gap:8,item:formRow(this.game,wing),onTap:(_row,index)=>open(index)})
      : ui.list<Seal>({in:area,items:data.seals,gap:8,item:sealRow(this.game,wing),onTap:(_row,index)=>open(index)});
    if(kept[which]) this.list.scrollToItem(kept[which],0,'center');
    windows.button(page,wing.text('desk_close'),width/2,height-46,236,()=>this.close(),{main:true});
  }

  private formPage(index:number) {
    const i=(index+this.forms.length)%this.forms.length;
    this.linePage(this.forms[i].exampleIds,'desk_guide',i);
  }
  /** Back to the list, and one form or seal on: the same three buttons under every page. */
  private pages(page:SkinBox, y:number, at:number, turn:(step:number)=>void, shelf:Shelf) {
    const {wing,windows}=this;
    this.turn=turn;
    this.contents=()=>{kept[shelf]=Math.max(0,at); this.shelf(shelf);};
    windows.button(page,wing.text('desk_prev'),width/2-129,y,112,()=>turn(-1));
    windows.button(page,wing.text('desk_contents'),width/2,y,116,()=>this.contents?.());
    windows.button(page,wing.text('desk_next'),width/2+129,y,112,()=>turn(1));
  }

  private linePage(ids:readonly string[], source:string, index?:number) {
    const {game,wing}=this;
    // prospectiveScore uses the receipt's turn flags in the shop and the live
    // desk's flags in play; passing empty crafts and books strips only upgrades.
    const before=prospectiveScore(ids,state.sealOrder,{},{});
    const after=prospectiveScore(ids,state.sealOrder,state.cardEdits,state.bookLevels);
    const bare=evaluateVerse(ids,[])!;
    if(!before || !after) {
      if(!bare || ids.length<=currentPlayLimit()) {this.shelf('forms'); return;}
      const page=this.fresh(), pane=this.middle(page), form=this.forms.find(f=>f.id===bare.patternId)!;
      this.fit(pane,localized(form,wing),-180,-250,360,29,ink,'left',true);
      this.rule(pane,wing.language==='zh' ? form.descriptionZh : form.descriptionEn,-218,17);
      this.rack(pane,ids,-80,state.cardEdits);
      this.windows.ui.label({in:pane,x:-180,y:6,width:360,size:18,color:rust,lineSpacing:3,wordWrap:true,
        text:this.label('desk_discard_only',{n:currentPlayLimit()})});
      this.sum(pane,this.label('folio_rule_sum',{b:bare.base,m:bare.multiplier,n:bare.total}),-180,92,360,18);
      const at=index ?? this.forms.indexOf(form);
      this.pages(page,this.height-118,at,step=>this.formPage(at+step),'forms');
      this.windows.button(page,wing.text('desk_close'),width/2,this.height-46,236,()=>this.close(),{main:true});
      return;
    }
    const form=this.forms.find(f=>f.id===after.patternId)!;
    const book=data.books.find(b=>b.patternId===form.id)!;
    const level=state.bookLevels[form.id] ?? 0;
    const page=this.fresh(), [head,line,sums,pane]=this.groups(page,.08,.36,.62,.86);
    const loc=(key:string,vars?:Record<string,string|number>)=>this.label(key,vars);
    this.fit(head,loc(source)+(index===undefined ? '' : '  ·  '+(index+1)+' / '+this.forms.length),-180,-331,195,16,olive);
    this.fit(head,loc('folio_level',{n:level,max:book?.maxLevel ?? 0}),180,-331,165,16,olive,'right');
    this.fit(head,localized(form,wing),-181,-293,359,32,ink,'left',true);
    this.rule(head,wing.language==='zh' ? form.descriptionZh : form.descriptionEn,-265,17,2);
    this.fit(line,loc('folio_letters'),-179,-196,361,15,olive);
    this.rack(line,ids,-146,state.cardEdits);
    const oldWords=before.steps.filter(s=>s.kind==='card');
    after.steps.filter(s=>s.kind==='card').forEach((step,i)=>{
      const old=oldWords[i], x=(i-(ids.length-1)/2)*76;
      const prev=old.base-old.beforeBase, now=step.base-step.beforeBase;
      this.fit(line,prev===now ? '+'+now : prev+' → '+now,x,-78,72,18,prev===now ? onPaper.base : rust,'center',true);
      const bump=step.multiplier-step.beforeMultiplier;
      if(bump) this.fit(line,loc('folio_wick_beat',{n:bump}),x,-59,73,13,onPaper.multiplier,'center');
    });
    game.rect(0,-43,362,1,hair,sums);
    this.sum(sums,loc('folio_rule_sum',{b:bare.base,m:bare.multiplier,n:bare.total}),-180,-22,362,18);
    const stones=after.steps.filter(step=>step.kind==='seal').map(step=>{
      const name=localized(data.seals.find(s=>s.id===step.sealId)!,wing);
      return step.frozen ? name+' ('+loc('desk_frozen')+')' : name;
    }).join(' › ');
    this.windows.ui.label({in:sums,x:-180,y:-2,width:362,size:15,color:ink,lineSpacing:2,wordWrap:true,maxLines:3,
      text:[{text:loc('folio_stones')+'  ',color:olive},stones || '—']});
    this.compared(pane,-94,loc('folio_plain'),before,form,0);
    this.compared(pane,94,loc('folio_current'),after,form,level);
    const more=after.total-before.total;
    if(more>0) {
      const tag=plate(game,pane,150,60,58+9*String(more).length,28,0xa3381f,1,0xf0c987,6);
      this.fit(tag,'+'+more,0,0,60+9*String(more).length,19,0xfff1c9,'center',true);
    }
    const next=!book ? '' : level>=book.maxLevel ? loc('folio_mastered') : loc('folio_next',{b:form.base+(level+1)*book.basePerLevel,
      m:form.multiplier+(level+1)*book.multiplierPerLevel});
    this.sum(pane,next,180,210,361,18,onPaper,'right');
    const at=index ?? this.forms.indexOf(form);
    this.pages(page,this.height-118,at,step=>this.formPage(at+step),'forms');
    this.windows.button(page,wing.text('desk_close'),width/2,this.height-46,236,()=>this.close(),{main:true});
  }
  /** One side of the comparison. The run's own side is in lacquer. */
  private compared(pane:Sprite, x:number, title:string, bill:Bill, form:Pattern, level:number) {
    const own=x>0, panel=plate(this.game,pane,x,132,178,122,own ? teal : 0xdfcfac,1,hair,4), inks=own ? lamplit : onPaper;
    this.fit(panel,title,own ? -80 : 0,-43,own ? 100 : 164,15,own ? pale : ink,own ? 'left' : 'center');
    const raw=patternStats(form,level).multiplier;
    const m=bill.initialMultiplier===raw ? String(raw) : '('+raw+' → '+bill.initialMultiplier+')';
    this.sum(panel,this.label('folio_form_start',{b:bill.initialBase,m}),0,-19,164,16,inks,'center');
    const cap=bill.preSealBaseCap;
    if(cap && cap.beforeBase>cap.base)
      this.fit(panel,this.label('desk_cap',{a:cap.beforeBase,b:cap.base}),0,2,164,14,own ? gold : rust,'center');
    this.sum(panel,bill.base+' × '+bill.multiplier,0,18,164,20,inks,'center',true);
    this.fit(panel,String(bill.total),0,44,164,28,inks.points,'center',true);
  }

  private sealPage(index:number, reverse=false) {
    const {game,wing,windows}=this, seal=data.seals[index], sample=seal.sample;
    const page=this.fresh(), [head,line,pane]=this.groups(page,.08,.42,.7);
    const ids=reverse ? [...sample.sealIds].reverse() : sample.sealIds;
    const bill=evaluateVerse(sample.cardIds,ids,sample)!;
    this.fit(head,wing.text('seal_index',{n:data.seals.length})+'  ·  '+(index+1)+' / '+data.seals.length,-178,-331,250,15,olive);
    this.fit(head,localized(seal,wing),-180,-291,256,34,ink,'left',true);
    windows.ui.picture({in:head,x:88,y:-338,width:96,height:96,picture:seal.slot});
    this.rule(head,wing.language==='zh' ? seal.descriptionZh : seal.descriptionEn,-240,18);
    this.rack(line,sample.cardIds,-126);
    const edited=sample.cardIds.find(id=>sample.cardEdits?.[id]);
    if(edited) this.fit(line,wing.text('seal_edited',{word:localized(cardOf(edited),wing)}),-176,-56,360,15,0x866239);
    const steps=bill.steps.filter(step=>step.kind==='seal');
    steps.forEach((step,i)=>{
      const row=data.seals.find(s=>s.id===step.sealId)!, y=-22+i*50;
      if(i%2===0) game.rect(0,y,366,48,0xcdb584,pane).alpha=.26;
      windows.ui.picture({in:pane,x:-178,y:y-20,width:40,height:40,picture:row.slot});
      this.fit(pane,localized(row,wing),-128,y,118,wing.language==='zh' ? 19 : 16,row.id===seal.id ? rust : ink,'left',true);
      if(step.triggered===false) this.fit(pane,wing.text('mkt_trial_skip'),178,y,180,17,0x746d5d,'right');
      else this.sum(pane,step.base+' × '+step.multiplier+' = '+step.subtotal,178,y,200,19,onPaper,'right');
    });
    this.sum(pane,wing.text('desk_form_product',{b:bill.base,m:bill.multiplier,n:bill.total}),0,150,362,31,onPaper,'center',true);
    this.pages(page,this.height-118,index,step=>this.sealPage((index+step+data.seals.length)%data.seals.length),'seals');
    windows.button(page,wing.text('seal_reverse'),width/2,this.height-46,250,()=>{sfx(game,'seal'); this.sealPage(index,!reverse);},{main:true});
  }
}

/** Opens the folio over the scene: at its contents, at the line the player has chosen, or at one form. */
export function openFolio(windows:Windows, onClose:()=>void, ids:readonly string[]=[], patternId?:string) {
  return new Folio(windows,onClose,ids,patternId);
}
