// SPDX-License-Identifier: Apache-2.0
import {gameViewRuntime} from '@egret/engine/ui';

const {prepareConfirmCopy,planConfirmLayout}=gameViewRuntime;
const MAX_QUESTIONS=32;

/** Owns native questions with the existing modal session and browser-identical layout.
 * Retiring the game answers every pending question no; no queued dialog can attach later. */
export function createNativeViewConfirm(context,{screen,raster}) {
  const queue=[];let active,scheduled=false,retired=false;
  const measure=(words,size,bold)=>{
    const values=raster.measureText([{text:words,size,weight:bold?700:400,fontFamily:'sans-serif'}]);
    const value=values?.[0];
    if(!Array.isArray(values)||values.length!==1||!Number.isFinite(value)||value<0)throw RangeError('Native confirm returned invalid text measurement');
    return value;
  };
  const graphemes=words=>raster.graphemes(words);
  function settle(record,value,error) {
    if(active!==record)return;
    active=undefined;
    let failure=error;
    try{record.view?.close();}catch(cause){failure??=cause;}
    if(failure)record.reject(failure);else record.resolve(value);
    schedule();
  }
  function relayout(record){
    const {safe,scale}=screen(),width=safe.width/scale,height=safe.height/scale;
    // No CSS/DP projection is available to this native view owner. The planner's
    // conversion is the view-to-logical-stage scale only, not a second host scale.
    const cssScale=scale;
    const key=width+':'+height+':'+cssScale;if(record.layoutKey===key)return;
    const previous=record.view,focused=previous?.focused==='no'?'no':previous?.focused==='yes'?'yes':record.focused;
    let offset;try{offset=previous?.scroll('confirmCopy').offset;}catch{}
    const copy=record.copy;
    // Build the replacement before retiring the old modal; preserve focus and body offset.
    record.view=context.view(planConfirmLayout(copy,{width,height,cssScale},measure,graphemes),{
      initialFocus:focused,dismiss:()=>settle(record,false),bind:{
        question:{label:()=>copy.message},...(copy.title===undefined?{}:{confirmTitle:{label:()=>copy.title}}),
        no:{label:()=>copy.no,tap:()=>settle(record,false)},yes:{label:()=>copy.yes,tap:()=>settle(record,true)}
      }});
    record.layoutKey=key;
    if(offset!==undefined)try{record.view.scroll('confirmCopy').scrollTo(offset);}catch{}
    previous?.close();
  }
  function schedule(){
    if(retired||active||scheduled||!queue.length)return;scheduled=true;
    Promise.resolve().then(()=>{
      scheduled=false;if(retired||active||!queue.length)return;
      const record=active=queue.shift();
      try{relayout(record);}catch(cause){settle(record,false,cause);}
    });
  }
  function confirm(message,options={}){
    if(retired)return Promise.reject(Object.assign(Error('Native confirm owner retired'),{name:'AbortError'}));
    const copy=prepareConfirmCopy(message,options),focused=options.initialFocus??'yes';
    if(focused!=='yes'&&focused!=='no')throw TypeError('Native confirm initialFocus must be yes or no');
    if(queue.length+(active?1:0)>=MAX_QUESTIONS)throw RangeError('Native confirm pending question limit');
    const promise=new Promise((resolve,reject)=>queue.push({copy,focused,resolve,reject}));schedule();return promise;
  }
  return Object.freeze({confirm,get asking(){return active!==undefined;},isSelection(){return false;},tick(){},arrange(){
    if(active)try{relayout(active);}catch(cause){context.failed(cause);}
  },answerAll(){
    if(retired)return;retired=true;const pending=queue.splice(0);
    if(active)settle(active,false);for(const record of pending)record.resolve(false);
  },endHints(){}});
}
