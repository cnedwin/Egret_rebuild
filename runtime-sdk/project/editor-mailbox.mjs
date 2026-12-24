// SPDX-License-Identifier: Apache-2.0

const canceled = '{"status":"canceled"}';

function limitText(value, options) {
  let text = options.digitsOnly ? value.replace(/[^0-9]/g,'') :
    options.multiline ? value : value.replace(/\r\n?|\n/g,' ');
  if (text.length <= options.maxLength) return text;
  text = text.slice(0, options.maxLength);
  // Never return half of a surrogate pair when clipping UTF-16 to the contract limit.
  const last = text.charCodeAt(text.length-1);
  return last >= 0xd800 && last <= 0xdbff ? text.slice(0,-1) : text;
}

function optionsFrom(json) {
  const value = JSON.parse(json);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw TypeError('Invalid editor request');
  const {text='',multiline=false,digitsOnly=false,password=false,maxLength=8192,inputMode='text',editorId=0}=value;
  if (typeof text !== 'string' || text.length>8192 ||
      typeof multiline !== 'boolean' || typeof digitsOnly !== 'boolean' ||
      typeof password !== 'boolean' || (password&&multiline) ||
      !['text','tel'].includes(inputMode) ||
      !Number.isInteger(editorId) || editorId<0 || editorId>0x7fffffff)
    throw TypeError('Invalid editor request');
  if (!Number.isInteger(maxLength)||maxLength<1||maxLength>8192)
    throw RangeError('Invalid editor length');
  const options = {text,multiline,digitsOnly,maxLength,inputMode,editorId,...(password&&{password})};
  options.text=limitText(text,options);
  return options;
}

// One native editor belongs to one host request. Replacing, aborting or hiding
// the UI retires that identity before any callback can settle a later dialog.
export function createNativeEditorMailbox(notify, event) {
  let current, active=true, closed=false;
  const cancellations = new Set();
  const replies = new Map();

  function finish(job, response, tellNative) {
    if (current!==job) return false;
    current=undefined;
    if (tellNative&&job.pulled) cancellations.add(job.id);
    if (response!==undefined) {
      replies.set(job.id,response);
      try {notify(job.id,true);}
      finally {replies.delete(job.id);}
    }
    return true;
  }
  // What a game writes into its open field follows the words that it was told last. The host takes it over where the
  // field still has those. Of two that the host has not asked for yet the last one counts.
  function write(id,json){
    const {editorId,text,was}=JSON.parse(json)??{};
    if(typeof text!=='string'||typeof was!=='string'||text.length>8192||was.length>8192)throw TypeError('Invalid editor text');
    const job=current;
    if(active&&job?.focused&&job.options.editorId===editorId)job.draft={text:limitText(text,job.options),was:job.draft?.was??was};
    replies.set(id,'null');
    try {notify(id,true);}
    finally {replies.delete(id);}
    return true;
  }

  return {
    bridge:{
      hostStart(id,action,json){
        if(action==='egret.setEditorText')return write(id,json);
        if(action!=='egret.editText')return false;
        if(!active||closed)throw Error('Editor requires a foreground game');
        const options=optionsFrom(json);
        if(current)finish(current,canceled,true);
        current={id,options,pulled:false,focused:false};
        return true;
      },
      hostCancel(id){if(current?.id===id)finish(current,undefined,true);},
      hostTake(id){const reply=replies.get(id);replies.delete(id);return reply;}
    },
    pull(){
      if(closed)return [];
      const pending=Array.from(cancellations,id=>({id,cancel:true}));
      cancellations.clear();
      if(active&&current&&!current.pulled){
        current.pulled=true;
        pending.push({id:current.id,options:current.options});
      }
      if(active&&current?.draft){
        pending.push({id:current.id,...current.draft});
        current.draft=undefined;
      }
      return pending;
    },
    deliver(id,confirmed,text){
      const job=current;
      if(!active||!job?.pulled||job.id!==id||typeof confirmed!=='boolean'||typeof text!=='string'||text.length>8192)return false;
      const response=confirmed?JSON.stringify({status:'confirmed',text:limitText(text,job.options)}):canceled;
      return finish(job,response,false);
    },
    event(id,type,text){
      const job=current;
      if(!active||!job?.pulled||job.id!==id||!job.options.editorId)return false;
      if(type==='focus'&&!job.focused){
        job.focused=true;
        event(Object.freeze({type:'editorFocus',id:job.options.editorId}));
        return true;
      }
      if(type==='change'&&job.focused&&typeof text==='string'&&text.length<=8192){
        job.draft=undefined;
        event(Object.freeze({type:'editorChange',id:job.options.editorId,text:limitText(text,job.options)}));
        return true;
      }
      return false;
    },
    pause(){active=false;if(current)finish(current,canceled,true);},
    resume(){if(!closed)active=true;},
    close(){closed=true;active=false;current=undefined;cancellations.clear();replies.clear();}
  };
}
