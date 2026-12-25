import { gameRows } from '../data.ts';
import { createUiSemantics } from '@egret/engine/ui/semantics';
import type { SemanticNode } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { shifts } from './screen-fit.ts';

// Wing projects this same engine tree onto the canvas for VoiceOver, TalkBack
// and switch controls. A status is published only when its actual text changes.
export const reading = createUiSemantics({maxNodes:1024});
let status:SemanticNode|undefined;
const aimControls:SemanticNode[]=[];

// Browsers dispatch Enter/Space to a focused semantic button themselves. Do
// not also route the same key through the canvas's gameplay shortcut.
export function readerHasFocus() {
  return typeof document!=='undefined' && !!document.activeElement?.closest('button,[role="button"]');
}

export function readScene(w:WingContext, words?:()=>string) {
  status?.remove();
  for(const control of aimControls.splice(0)) control.remove();
  status=words?reading.add({
    id:'watch-status',role:'status',
    describe:()=>({name:words(),hidden:w.pause.paused,order:-1,
      bounds:{x:24,y:101+shifts().head,width:402,height:46}})
  }):undefined;
}

export function readAimButton(side:number,x:number,name:()=>string,enabled:()=>boolean,hidden:()=>boolean,tap:()=>void) {
  aimControls.push(reading.add({id:side<0?'aim-left':'aim-right',role:'button',
    describe:()=>({name:name(),bounds:{x:x-32,y:636+shifts().foot,width:64,height:64},disabled:!enabled(),hidden:hidden()}),
    onActivate:tap}));
}

export function aimWords(w:WingContext) {
  const row=gameRows<{id:string;leftZh:string;leftEn:string;rightZh:string;rightEn:string;
    angleZh:string;angleEn:string}>(w,'strings').find(r=>r.id==='hintDrag')!;
  return w.language==='en'?{left:row.leftEn,right:row.rightEn,angle:row.angleEn}:
    {left:row.leftZh,right:row.rightZh,angle:row.angleZh};
}
