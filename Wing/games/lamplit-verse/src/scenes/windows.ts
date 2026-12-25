import type { PlayGame, SkinBox, SkinPopup, SkinPopupMove, SkinUi, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sfx } from '../sound.ts';
import { gold } from './desk-art.ts';
import { softenBehind } from './depth.ts';
import { lacquerButton } from './paper-ui.ts';

interface Choice { node:Sprite; width:number; height:number; main:boolean; run():void }

/**
 * The sheets of paper that come in over a scene. The scene stays in sight, out of focus, and takes no touches. Escape, B
 * and a tap beside the sheet put it away; arrows go through its buttons and Enter or A presses the one with the gold
 * brackets. A scene makes one of these in setup and calls `keys` every frame.
 */
export class Windows {
  private readonly popups;
  private choices:Choice[]=[];
  private at=-1;
  private brackets?:Sprite;
  private sheet?:SkinPopup;
  private leaf?:SkinBox;
  /** Called when a sheet comes over the free scene, and again when the last one has gone. */
  onCover?:(covered:boolean)=>void;
  constructor(readonly game:PlayGame, readonly wing:WingContext, readonly ui:SkinUi) {
    this.popups=ui.popups({shade:0x071110,dim:.52});
  }
  get open() {return this.popups.stack.length>0;}
  private away(y:number, seconds:number, ease:SkinPopupMove['ease']):SkinPopupMove {
    return this.game.reducedMotion || this.wing.settings.values.calm ? {alpha:0,seconds:.1} : {scale:.94,alpha:0,y,seconds,ease};
  }
  /** A sheet in the middle of the screen. `gone` is called when it has been put away, by whatever way. */
  show(width:number, height:number, gone?:()=>void):SkinPopup {
    const first=!this.open;
    // Made with the scene, shown over whatever came after it, such as the pause button.
    this.popups.view.parent?.addChild(this.popups.view);
    this.clear();
    softenBehind('sheet',true);
    if(first) this.onCover?.(true);
    const popup=this.popups.open({width,height,enter:this.away(36,.26,'backOut'),leave:this.away(22,.15,'quadIn'),
      onClosed:()=>{
        if(this.sheet===popup) {this.sheet=undefined; this.clear();}
        gone?.();
        if(!this.open) {softenBehind('sheet',false); this.onCover?.(false);}
      }});
    this.sheet=popup;
    this.ui.picture({in:popup.body,width:'100%',height:'100%',picture:'panel-border'});
    return popup;
  }
  /** A fresh page on the open sheet, instead of the one that was on it. */
  page():SkinBox {
    const {body}=this.sheet!, first=!this.leaf || this.leaf.isDisposed || this.leaf.parent!==body;
    if(!first) this.game.remove(this.leaf!);
    this.clear();
    this.leaf=this.ui.box({in:body,width:'100%',height:'100%'});
    if(!first && !this.game.reducedMotion) {this.leaf.alpha=.3; this.game.tween(this.leaf).to({alpha:1},.14,'quadOut');}
    return this.leaf;
  }
  close() {this.popups.back();}
  back() {return this.popups.back();}

  /** Forgets the buttons of the page before. */
  private clear() {
    this.choices=[];
    this.at=-1;
    if(this.brackets && !this.brackets.isDisposed) this.game.remove(this.brackets);
    this.brackets=undefined;
  }
  /** A lacquer button with its middle at `x`, `y` of a box. */
  button(inside:SkinBox, words:string, x:number, y:number, width:number, run:()=>void,
      {main=false,height=main ? 64 : 54,enabled=true}:{main?:boolean; height?:number; enabled?:boolean}={}) {
    const control=this.ui.button({in:inside,x:x-width/2,y:y-height/2,width,height,text:words,enabled,
      skin:lacquerButton(this.game,width,height,main),onTap:run});
    if(enabled) this.choices.push({node:control,width,height,main,run});
    return control;
  }
  private mark(next:number) {
    const {choices}=this;
    this.at=(next+choices.length)%choices.length;
    const {node,width,height}=choices[this.at];
    if(this.brackets && !this.brackets.isDisposed) this.game.remove(this.brackets);
    const x=width+5, y=height+5;
    this.brackets=this.game.sprite(g=>{
      g.lineStyle(4,0x241a10,.8);
      for(let pass=0;pass<2;pass++) {
        for(const [cx,cy,sx,sy] of [[-5,-5,1,1],[x,-5,-1,1],[-5,y,1,-1],[x,y,-1,-1]])
          g.moveTo(cx+sx*15,cy).lineTo(cx,cy).lineTo(cx,cy+sy*13);
        g.lineStyle(2.2,gold);
      }
    },node);
    this.brackets.touchEnabled=false;
  }
  /** True while the keys and the pad belong to a sheet. `own` is asked first: a page may turn or scroll with them. */
  keys(own?:()=>boolean):boolean {
    if(!this.open) return false;
    // A control that the browser has in focus takes its own Enter and Space.
    if(typeof document!=='undefined' && document.activeElement?.closest('button,[role="button"]')) return true;
    if(!this.sheet || this.sheet.closing || own?.()) return true;
    const k=this.game.keys;
    if(k.pressed('Backspace','pad:b')) {this.close(); return true;}
    const step=Number(k.pressed('right','down','pad:right','pad:down','Tab'))-Number(k.pressed('left','up','pad:left','pad:up'));
    if(step && this.choices.length) this.mark(this.at<0 ? this.resting() : this.at+step);
    if(k.pressed('enter','space','pad:a') && this.choices.length) {
      sfx(this.game,'read');
      this.choices[this.at<0 ? this.resting() : this.at].run();
    }
    return true;
  }
  /** Where the brackets begin: on the main button, or on the last one. */
  private resting() {
    const main=this.choices.findIndex(choice=>choice.main);
    return main<0 ? this.choices.length-1 : main;
  }
}
