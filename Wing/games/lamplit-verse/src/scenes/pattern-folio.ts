import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { currentPlayLimit, prospectiveScore } from '../rules.ts';
import { sfx } from '../sound.ts';
import { state } from '../state.ts';
import { evaluateVerse, patternStats } from '../verse.ts';
import { text } from '../words.ts';
import { cardOf, gold, hair, ink, localized, pale, paper, paragraph, plate, slip, squeeze, teal, words } from './desk-art.ts';
import { paperBacking } from './desk-paper.ts';
import { showSealIndex } from './seal-book.ts';

const rust=0x863c30, olive=0x6f573a;
const equation=(b:number,m:number)=>b+' × '+m;

/** Read-only sheets shared by the desk and the shop. The comparison keeps the
 * ordered slips, ordered stones and seat rules identical on both sides. */
class PatternFolio {
  pane?:Sprite;
  mask:Sprite;
  buttons:WingUiButton[]=[];
  folioTurn?: (direction:number)=>void;
  forms=[...data.patterns].sort((a,b)=>b.priority-a.priority);
  closed=false;
  constructor(readonly game:PlayGame,readonly wing:WingContext,parent:Sprite,readonly onClose:()=>void,
    readonly selected:readonly string[],patternId?:string){
    this.mask=plate(game,parent,225,400,450,800,0x12201f,.88,undefined,0);
    this.mask.hitArea={x:-225,y:-400,width:450,height:800};
    game.onTap(this.mask,()=>this.close());
    const first=this.forms.findIndex(form=>form.id===patternId);
    if(first>=0)this.formPage(first);
    else if(selected.length)this.linePage(selected,state.phase==='shop'?'folio_receipt':'folio_live');
    else this.indexPage();
  }
  label(id:string,vars?:Record<string,number|string>){return text(this.wing,id,vars);}
  clear(){
    for(const b of this.buttons)b.remove();
    this.buttons=[];
    this.folioTurn=undefined;
    if(this.pane)this.game.remove(this.pane);
  }
  close(){
    if(this.closed)return;
    this.closed=true;this.clear();this.game.remove(this.mask);this.onClose();
  }
  closePopup(){this.close();}
  update(){
    if(this.wing.pause.paused || this.closed)return;
    const k=this.game.keys;
    // Escape and a pad's Start reach the folio through the screen's `wing.pause.back`, which closes it.
    if(k.pressed('g','pad:b')){this.close();return;}
    if(document.activeElement?.closest('button,[role="button"]'))return;
    if(k.pressed('left','arrowleft','pad:left'))this.folioTurn?.(-1);
    if(k.pressed('right','arrowright','pad:right'))this.folioTurn?.(1);
  }
  pagePane(h:number){
    this.clear();
    const pane=this.pane=plate(this.game,this.mask,0,0,416,h,paper,1,hair);
    paperBacking(this.game,this.wing,pane,416,h);
    this.game.onTap(pane,e=>e.stopPropagation());
    return pane;
  }
  pageButton(layer:Sprite,label:string,x:number,y:number,width:number,tap:()=>void,primary=false){
    this.buttons.push(this.wing.ui.button(label,{layer,x,y,width,height:primary?68:56,
      size:this.wing.language==='zh'?18:16,role:primary?'primary':'secondary'},()=>{
      sfx(this.game,'read');tap();
    }));
  }
  fit(layer:Sprite,label:string,x:number,y:number,maxWidth:number,size:number,color=ink,
    align:'left'|'center'|'right'='left',strong=false){
    const field=words(this.game,layer,label,x,y,size,color,align,strong);
    squeeze(field,label,maxWidth,size,strong);
    return field;
  }
  exampleRack(pane:Sprite,ids:readonly string[],y:number,edits:Record<string,string>={}){
    ids.forEach((id,i)=>{
      const x=(i-(ids.length-1)/2)*76;
      const piece=slip(this.game,this.wing,pane,id,true,edits[id]);
      piece.x=x;piece.y=y;
      if(this.wing.language==='en')this.fit(pane,cardOf(id).en,x,y+43,72,14,ink,'center');
    });
  }
  indexPage(page=0){
    const {game,wing}=this, pane=this.pagePane(702);
    words(game,pane,wing.text('desk_guide'),-180,-295,30,ink,'left',true);
    this.pageButton(pane,wing.text('seal_index',{n:data.seals.length}),113,-292,144,()=>showSealIndex(this));
    const live=this.selected.length>0;
    const liveKey=state.phase==='shop'?'folio_receipt':'folio_live';
    this.buttons.push(wing.ui.button(this.label(liveKey),{layer:pane,x:-96,y:-226,width:177,height:56,
      size:16,role:'secondary',disabled:!live,why:wing.text('desk_empty')},()=>this.linePage(this.selected,liveKey)));
    this.pageButton(pane,this.label('folio_model'),96,-226,177,()=>this.linePage(data.runRules[0].openingCards,'folio_model'));
    this.fit(pane,wing.text('desk_priority'),-179,-181,360,15,olive);
    const perPage=12, pages=Math.ceil(this.forms.length/perPage);
    const at=(page+pages)%pages;
    this.forms.slice(at*perPage,(at+1)*perPage).forEach((form,i)=>{
      const level=state.bookLevels[form.id]??0;
      const label=localized(form,wing)+(level?' · '+level:'');
      const x=i%2?96:-96,y=-134+Math.floor(i/2)*61;
      this.buttons.push(wing.ui.button(label,{layer:pane,x,y,width:183,height:56,role:'secondary',
        size:wing.language==='zh'?19:16},()=>{sfx(game,'read');this.formPage(at*perPage+i);}));
    });
    if(pages>1) {
      this.folioTurn=d=>this.indexPage(at+d);
      this.pageButton(pane,wing.text('desk_prev'),-135,274,95,()=>this.indexPage(at-1));
      this.pageButton(pane,wing.text('desk_next'),135,274,95,()=>this.indexPage(at+1));
    }
    this.pageButton(pane,wing.text('desk_close'),0,274,pages>1?146:233,()=>this.close(),true);
  }
  formPage(index:number){
    const i=(index+this.forms.length)%this.forms.length;
    this.linePage(this.forms[i].exampleIds,'desk_guide',i);
  }
  linePage(ids:readonly string[],source:string,index?:number){
    const {game,wing}=this;
    // prospectiveScore uses the receipt's turn flags in the shop and the live
    // desk's flags in play; passing empty crafts and books strips only upgrades.
    const before=prospectiveScore(ids,state.sealOrder,{},{});
    const after=prospectiveScore(ids,state.sealOrder,state.cardEdits,state.bookLevels);
    const bare=evaluateVerse(ids,[])!;
    if(!before||!after){
      if(bare && ids.length>currentPlayLimit()){
        const pane=this.pagePane(640), form=this.forms.find(f=>f.id===bare.patternId)!;
        this.fit(pane,localized(form,wing),-180,-250,360,29,ink,'left',true);
        paragraph(game,pane,wing.language==='zh'?form.descriptionZh:form.descriptionEn,-180,-194,360,17,ink,wing.language);
        this.exampleRack(pane,ids,-80,state.cardEdits);
        paragraph(game,pane,this.label('desk_discard_only',{n:currentPlayLimit()}),-180,20,360,18,rust,wing.language);
        this.fit(pane,this.label('folio_rule_sum',{b:bare.base,m:bare.multiplier,n:bare.total}),-180,92,360,16,olive);
        const at=index??this.forms.indexOf(form);
        this.folioTurn=d=>this.formPage(at+d);
        this.pageButton(pane,wing.text('desk_prev'),-127,173,108,()=>this.formPage(at-1));
        this.pageButton(pane,wing.text('desk_contents'),0,173,112,()=>this.indexPage());
        this.pageButton(pane,wing.text('desk_next'),127,173,108,()=>this.formPage(at+1));
        this.pageButton(pane,wing.text('desk_close'),0,251,233,()=>this.close(),true);
      }else this.indexPage();
      return;
    }
    const form=this.forms.find(f=>f.id===after.patternId)!;
    const book=data.books.find(b=>b.patternId===form.id)!;
    const level=state.bookLevels[form.id]??0;
    const pane=this.pagePane(722);
    const loc=(key:string,vars?:Record<string,string|number>)=>this.label(key,vars);
    const sourceText=loc(source)+(index===undefined?'':'  ·  '+(index+1)+' / '+this.forms.length);
    this.fit(pane,sourceText,-180,-322,195,16,olive);
    this.fit(pane,loc('folio_level',{n:level,max:book?.maxLevel ?? 0}),180,-322,165,16,olive,'right');
    this.fit(pane,localized(form,wing),-181,-284,359,30,ink,'left',true);
    paragraph(game,pane,wing.language==='zh'?form.descriptionZh:form.descriptionEn,-180,-246,360,16,ink,wing.language,19);
    this.fit(pane,loc('folio_letters'),-179,-184,361,15,olive);
    this.exampleRack(pane,ids,-133,state.cardEdits);
    const oldWords=before.steps.filter(s=>s.kind==='card');
    after.steps.filter(s=>s.kind==='card').forEach((step,i)=>{
      const old=oldWords[i], x=(i-(ids.length-1)/2)*76;
      const prev=old.base-old.beforeBase, now=step.base-step.beforeBase;
      this.fit(pane,prev+' → '+now,x,-65,72,17,prev===now?ink:rust,'center',true);
      const bump=step.multiplier-step.beforeMultiplier;
      if(bump)this.fit(pane,loc('folio_wick_beat',{n:bump}),x,-47,73,12,rust,'center');
    });
    game.rect(0,-31,362,1,hair,pane);
    this.fit(pane,loc('folio_rule_sum',{b:bare.base,m:bare.multiplier,n:bare.total}),-180,-11,362,16,olive);
    const stones=after.steps.filter(step=>step.kind==='seal').map(step=>{
      const name=localized(data.seals.find(s=>s.id===step.sealId)!,wing);
      return step.frozen?name+' ('+loc('desk_frozen')+')':name;
    }).join(' › ');
    this.fit(pane,loc('folio_stones'),-180,19,358,15,olive);
    // Wrap long English names by actual glyph widths into two lines.
    paragraph(game,pane,stones,-180,42,360,14,ink,wing.language,17);
    const stat=(x:number,label:string,bill:typeof before,active:boolean)=>{
      const panel=plate(game,pane,x,132,176,113,active?teal:0xdfcfac,1,hair,3);
      const fg=active?pale:ink, highlight=active?gold:rust;
      this.fit(panel,label,0,-38,164,15,fg,'center');
      const rawMultiplier=patternStats(form,active?level:0).multiplier;
      const m=bill.initialMultiplier===rawMultiplier?String(rawMultiplier):'('+rawMultiplier+' → '+bill.initialMultiplier+')';
      this.fit(panel,loc('folio_form_start',{b:bill.initialBase,m}),0,-14,163,14,fg,'center');
      const cap=bill.preSealBaseCap;
      if(cap && cap.beforeBase>cap.base)
        this.fit(panel,loc('desk_cap',{a:cap.beforeBase,b:cap.base}),0,5,163,14,highlight,'center');
      this.fit(panel,equation(bill.base,bill.multiplier)+' = '+bill.total,0,25,165,20,highlight,'center',true);
    };
    stat(-94,loc('folio_plain'),before,false);
    stat(94,loc('folio_current'),after,true);
    const next=!book ? '' : level>=book.maxLevel?loc('folio_mastered'):loc('folio_next',{b:form.base+(level+1)*book.basePerLevel,
      m:form.multiplier+(level+1)*book.multiplierPerLevel});
    this.fit(pane,next,180,206,361,15,rust,'right');
    const at=index??this.forms.indexOf(form);
    this.folioTurn=d=>this.formPage(at+d);
    this.pageButton(pane,wing.text('desk_prev'),-127,251,108,()=>this.formPage(at-1));
    this.pageButton(pane,wing.text('desk_contents'),0,251,112,()=>this.indexPage());
    this.pageButton(pane,wing.text('desk_next'),127,251,108,()=>this.formPage(at+1));
    this.pageButton(pane,wing.text('desk_close'),0,321,233,()=>this.close(),true);
  }
}

export function openPatternFolio(game:PlayGame,wing:WingContext,parent:Sprite,onClose:()=>void,ids:readonly string[]=[],patternId?:string){
  return new PatternFolio(game,wing,parent,onClose,ids,patternId);
}
