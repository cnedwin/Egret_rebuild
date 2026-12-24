// SPDX-License-Identifier: Apache-2.0
import {Bitmap,Sprite,createAssetRef,createAssetType,createImageData2D,copyImageData2DPixels,createTexture,isTexture,createSharedMaterial2D} from '@egret/engine';
import {createTextRasterCache} from '@egret/engine/text';

let registryId=0;
const GAP=2;
/** The longest side of the picture of a text, and so of a page. */
const LONGEST=4096;
const DEFAULTS=Object.freeze({text:'',fontFamily:'sans-serif',fontSize:24,fontWeight:400,
  italic:false,lineHeight:0,color:0xffffff,strokeWidth:0,strokeColor:0,locale:'en',direction:'ltr'});
const rgb=value=>'#'+value.toString(16).padStart(6,'0');
const emptyBounds=()=>Object.freeze({x:0,y:0,width:0,height:0});
function cancel(signal) {if(signal.aborted)throw signal.reason;}

/** Feed native whole-run measurement/painting into the existing explicit-line text plan. */
export function createNativeTextRasterProvider(raster) {
  if(!['measureTextInk','drawText'].every(name=>typeof raster?.[name]==='function'))
    throw TypeError('Native atlas text requires the whole-run raster service');
  const plans=new WeakMap();
  const run=(request,source,density)=>({
    text:request.text.slice(source.start,source.end),fontFamily:request.fontFamily,
    size:request.fontSize*density,weight:request.fontWeight,italic:request.fontStyle==='italic'
  });
  const inkOf=runs=>{
    const metrics=raster.measureTextInk(runs);
    if(!Array.isArray(metrics)||metrics.length!==runs.length||metrics.some(value=>!value||
      !['width','ascent','descent','left','top','right','bottom'].every(key=>Number.isFinite(value[key]))||
      value.width<0||value.ascent<0||value.descent<0||value.left>value.right||value.top>value.bottom))
      throw Error('Invalid native atlas text metrics');
    return metrics;
  };
  return Object.freeze({
    identity:'egret-native-run-raster-v1',profile:'canvas-explicit-lines-v1',supportsStroke:true,
    async measure(request,context) {
      cancel(context.signal);
      if(request.direction!=='ltr')throw TypeError('Explicit native atlas direction must be ltr');
      const density=request.density,stroke=request.strokeWidth??0;
      const metrics=inkOf(request.sourceLines.map(source=>run(request,source,density)));
      const lines=metrics.map(item=>{
        const hasInk=item.right>item.left&&item.bottom>item.top;
        return {advance:item.width/density,hasInk,
          inkLeft:hasInk?item.left/density-stroke:0,inkTop:hasInk?item.top/density-stroke:0,
          inkRight:hasInk?item.right/density+stroke:0,inkBottom:hasInk?item.bottom/density+stroke:0};
      });
      // Use the very same logical alphabetic baseline as the browser explicit
      // line provider; the native drawing API accepts a top, not a baseline.
      const plan=context.createPlan({baselineOffset:request.fontSize,lines});
      plans.set(plan,metrics);cancel(context.signal);return plan;
    },
    async rasterize(plan,context) {
      cancel(context.signal);
      const issued=plans.get(plan),{request,metrics:{lines,raster:placement}}=plan;
      if(!issued)throw Error('Native atlas text plan was not issued');
      if(!placement)return undefined;
      // The density of the plan: the one that was asked for, or a lower one when the words would not fit a picture at it.
      const {density}=placement;
      const metrics=density===request.density?issued:inkOf(lines.map(line=>run(request,line.source,density)));
      const runs=[];
      for(const [index,line] of lines.entries()) {
        const info=metrics[index];
        if(info.width<=0||!line.inkBounds)continue;
        runs.push({...run(request,line.source,density),x:-placement.pixelLeft,
          y:line.baselineY*density-placement.pixelTop-info.ascent,
          maxWidth:Math.min(LONGEST,Math.max(1,info.width)),color:rgb(request.fillColor),
          strokeWidth:(request.strokeWidth??0)*density,strokeColor:rgb(request.strokeColor??0)});
      }
      const image=raster.drawText(placement.width,placement.height,runs);cancel(context.signal);return image;
    },
    release(plan){plans.delete(plan);}
  });
}

/**
 * Pages for these pictures, the highest ones first. A page is `edge` wide and high. Lines longer than that stand below
 * each other in one as wide as the longest: a page of its own for each would take, for the lines of one notice, more
 * pages than there are.
 */
function pack(records,edge) {
  const pending=[...records].sort((a,b)=>b.height-a.height||b.width-a.width);
  const result=[];
  while(pending.length) {
    const first=pending[0],placed=[];
    let width=0,height=0;
    if(first.height+GAP>edge) {
      width=first.width;height=first.height;placed.push({record:pending.shift(),x:0,y:0});
    } else {
      const across=first.width+GAP>edge?Math.max(...pending.map(record=>record.width))+GAP:edge;
      let x=0,y=0,row=0;
      for(let i=0;i<pending.length;) {
        const record=pending[i],w=record.width+GAP,h=record.height+GAP;
        if(w>across||h>edge){i++;continue;}
        if(x+w>across){x=0;y+=row;row=0;}
        if(y+h>edge)break;
        placed.push({record,x,y});pending.splice(i,1);x+=w;row=Math.max(row,h);
        width=Math.max(width,x);height=Math.max(height,y+row);
      }
    }
    if(!placed.length)throw Error('Native atlas could not place a text raster');
    // No picture is wider than LONGEST. The gap behind one that is as wide has no use at the end of its page.
    result.push({width:Math.min(width,LONGEST),height,placed});
  }
  return result;
}

const byteSize=pages=>pages.reduce((total,page)=>total+page.width*page.height*4,0);

/**
 * Scope-owned labels, packed in immutable pages. Each page has one real
 * engine texture lease; individual labels have cropped Bitmap views. Native
 * page publication and GPU recovery consume the exposed snapshot as usual.
 */
export function createNativeAtlasLabels({engine,scope,raster,pixelRatio=2,sampling,firstSlot=224,lastSlot=255,
  maxPages=16,pageEdge=1024,maxLabels=512,maxLabelBytes=16*1024*1024,maxPageBytes=24*1024*1024}={}) {
  // Labels drawn above density two take more pixels: the limits grow with the
  // square of the density and stay as they were at two and below.
  const area=Number.isFinite(pixelRatio)?Math.max(1,(pixelRatio/2)**2):1;
  if(!engine?.assets||!scope?.signal||!Number.isFinite(pixelRatio)||pixelRatio<=0||pixelRatio>4||
    !Number.isInteger(firstSlot)||!Number.isInteger(lastSlot)||firstSlot<1||lastSlot>255||
    !Number.isInteger(maxPages)||maxPages<1||2*maxPages>lastSlot-firstSlot+1||
    !Number.isInteger(pageEdge)||pageEdge<64||pageEdge>1024||
    !Number.isInteger(maxLabels)||maxLabels<1||maxLabels>2048||
    !Number.isSafeInteger(maxLabelBytes)||maxLabelBytes<4||maxLabelBytes>32*1024*1024*area||
    !Number.isSafeInteger(maxPageBytes)||maxPageBytes<4||maxPageBytes>48*1024*1024*area)
    throw TypeError('Invalid native text atlas options');
  if(sampling!==undefined&&sampling!=='nearest'&&sampling!=='linear')throw TypeError('Invalid native atlas label sampling');
  cancel(scope.signal);
  // Opt-in installs a neutral, region-clamped material on each label Sprite.
  // Its generated Bitmap inherits this through packing/repacking; callers may
  // replace the Sprite material. Omission never overrides an ancestor material.
  const labelMaterial=sampling===undefined?null:createSharedMaterial2D({filter:sampling});
  const cache=createTextRasterCache(engine.assets,{provider:createNativeTextRasterProvider(raster)});
  const type=createAssetType('egret.native.atlas.label.'+(++registryId),isTexture);
  const awaiting=new Map(),resident=new Set(),labels=new Set(),queued=new Set();
  let snapshot=Object.freeze([]),closed=false,draining=false,pageId=0,compactions=0,refusals=0;

  engine.assets.register(type,{
    load(ref) {
      const image=awaiting.get(ref.id);
      if(!image)throw Error('Unowned native atlas page');
      return createTexture(image);
    },
    dispose(texture){texture.dispose();}
  });
  function check(){cancel(scope.signal);if(closed)throw Error('Native text atlas closed');}
  function publish() {
    const next=[...resident].filter(page=>page.rows.size).map(page=>page.descriptor).sort((a,b)=>a.slot-b.slot);
    if(next.length!==snapshot.length||next.some((page,i)=>page!==snapshot[i]))snapshot=Object.freeze(next);
  }
  function releasePage(page) {
    // A listener may hide an earlier row before a later row adopts the same page.
    if(page.staging||page.rows.size||!resident.delete(page))return;
    page.lease.release();
  }
  function releaseRow(row) {
    const page=row.page,picture=row.picture;
    row.page=row.picture=row.record=undefined;
    if(picture&&!picture.isDisposed)picture.dispose();
    if(page){page.rows.delete(row);releasePage(page);}
  }
  function current(row,revision) {
    return !closed&&!row.disposed&&row.active&&!row.owner.signal.aborted&&row.revision===revision&&!row.display.isDisposed;
  }
  function settle(row,error) {
    const waiting=row.waiting;if(!waiting)return;
    row.waiting=undefined;
    if(error)waiting.reject(error);else waiting.resolve();
  }
  function schedule(row) {
    if(closed||row.disposed||!row.active)return;
    if(!row.waiting) {
      let resolve,reject;
      row.ready=new Promise((yes,no)=>{resolve=yes;reject=no;});
      row.ready.catch(()=>{});
      row.waiting={resolve,reject};
    }
    queued.add(row);
    if(!draining){draining=true;queueMicrotask(drain);}
  }
  async function prepare(row,revision) {
    const value=row.style;
    const words={text:value.text,fontFamily:value.fontFamily,fontSize:value.fontSize,fontWeight:value.fontWeight,
      fontStyle:value.italic?'italic':'normal',lineHeight:value.lineHeight>0?value.lineHeight:value.fontSize*1.25,
      locale:value.locale,direction:value.direction,density:pixelRatio,fillColor:value.color,
      strokeWidth:value.strokeWidth,strokeColor:value.strokeColor};
    let prepared;
    try{prepared=await cache.acquire(words,{signal:row.owner.signal});}
    catch(error) {
      if(error?.code!=='TEXT_CACHE_BUDGET'||!current(row,revision))throw error;
      // The cache lets old rasters go by their number, not by their size, so a few large texts would fill it for good.
      // Each label has its own pixels, so no words on the stage need the cache.
      cache.invalidate();
      await cache.whenIdle();prepared=await cache.acquire(words,{signal:row.owner.signal});
    }
    try {
      const metrics=prepared.metrics;
      if(prepared.kind!=='image')return {row,revision,metrics};
      const image=prepared.lease.value.imageData;
      return {row,revision,metrics,width:image.width,height:image.height,pixels:copyImageData2DPixels(image)};
    } finally {if(prepared.kind==='image')prepared.lease.release();}
  }
  async function createPages(packed) {
    const slots=new Set([...resident].map(page=>page.descriptor.slot));
    const created=[];
    try {
      for(const packedPage of packed) {
        check();
        let slot=firstSlot;
        while(slots.has(slot)&&slot<=lastSlot)slot++;
        if(slot>lastSlot)throw RangeError('Native text atlas staging slot budget reached');
        slots.add(slot);
        const {width,height,placed}=packedPage;
        const pixels=new Uint8Array(width*height*4);
        for(const {record,x,y} of placed)for(let line=0;line<record.height;line++)
          pixels.set(record.pixels.subarray(line*record.width*4,(line+1)*record.width*4),((y+line)*width+x)*4);
        const image=createImageData2D({width,height,pixels});
        const ref=createAssetRef(type,'page-'+(++pageId));
        awaiting.set(ref.id,image);
        let lease;
        try{lease=await engine.assets.acquire(ref,{signal:scope.signal});}
        finally{awaiting.delete(ref.id);}
        const descriptor=Object.freeze({slot,source:image,width,height,pixels(){return copyImageData2DPixels(image);}});
        created.push({descriptor,lease,rows:new Set(),placed,staging:true});
      }
      return created;
    } catch(error) {
      for(const page of created)page.lease.release();
      throw error;
    }
  }

  async function commit(changes) {
    changes=new Map([...changes].filter(([row,record])=>current(row,record.revision)));
    if(!changes.size)return;
    const all=[...labels].map(row=>changes.get(row)??row.record).filter(record=>record?.pixels);
    if(all.reduce((total,record)=>total+record.pixels.byteLength,0)>maxLabelBytes)
      throw RangeError('Native atlas live text byte budget reached');
    let packed=pack([...changes.values()].filter(record=>record.pixels),pageEdge),compacting=false;
    if(resident.size+packed.length>maxPages||byteSize([...resident].map(page=>page.descriptor))+byteSize(packed)>maxPageBytes) {
      packed=pack(all,pageEdge);compactions++;compacting=true;
    }
    if(packed.length>maxPages||byteSize(packed)>maxPageBytes)
      throw RangeError('Native text atlas page budget reached');
    const created=await createPages(packed),pictures=[];
    const eligible=record=>changes.get(record.row)===record?current(record.row,record.revision):
      !closed&&!record.row.disposed&&record.row.active&&!record.row.display.isDisposed&&record.row.record===record;
    try {
      // If an asynchronously prepared revision changed during staging, the
      // old page may still be visible. Retry that atomic compaction next drain.
      if(compacting&&[...changes].some(([row,record])=>!current(row,record.revision)&&row.record?.pixels)) {
        for(const [row,record] of changes)if(current(row,record.revision))schedule(row);
        return;
      }
      // No existing display changes until every new page has a real lease.
      for(const page of created)for(const {record,x,y} of page.placed) {
        const {row,revision,metrics,width,height}=record;
        if(!eligible(record))continue;
        // The stable display is scope-owned. Staging and releaseRow own each
        // replaceable picture so an old glyph cannot accumulate in the scope.
        const bitmap=new Bitmap(page.lease);
        pictures.push({row,record,bitmap,page});
        bitmap.sourceRect={x,y,width,height};
        bitmap.x=metrics.raster.x;bitmap.y=metrics.raster.y;
        bitmap.scaleX=metrics.raster.logicalWidth/width;
        bitmap.scaleY=metrics.raster.logicalHeight/height;
      }
      check();
      for(const page of created)resident.add(page);
      for(const {row,record,bitmap,page} of pictures) {
        if(!eligible(record)){bitmap.dispose();continue;}
        const before=row.revision;
        row.display.addChild(bitmap);
        releaseRow(row);
        // Detaching an old Bitmap listener may synchronously hide or retire this row.
        if(!current(row,before)){if(!bitmap.isDisposed)bitmap.dispose();continue;}
        row.picture=bitmap;row.record=record;row.page=page;page.rows.add(row);
        row.bounds=Object.freeze({...record.metrics.contentBounds});
        if(changes.get(row)===record)settle(row);
      }
      for(const [row,record] of changes)if(!record.pixels&&current(row,record.revision)) {
        releaseRow(row);
        // Clearing the text can also trigger a fresh request from the retiring bitmap.
        if(!current(row,record.revision))continue;
        row.bounds=Object.freeze({...record.metrics.contentBounds});settle(row);
      }
    } finally {
      // Any cancelled or unreferenced staging page retires without native
      // publication. Old descriptors stay alive for the prior captured frame.
      for(const {row,bitmap} of pictures)if(row.picture!==bitmap&&!bitmap.isDisposed)bitmap.dispose();
      for(const page of created) {
        page.staging=false;
        if(resident.has(page))releasePage(page);
        else page.lease.release();
      }
      publish();
    }
  }

  /** Shows these labels. A text too many is refused alone: a batch without room changes nothing, so its halves go in. */
  async function admit(changes) {
    try{await commit(changes);}
    catch(error) {
      if(error instanceof RangeError&&changes.size>1) {
        const all=[...changes],half=all.length>>1;
        await admit(new Map(all.slice(0,half)));
        await admit(new Map(all.slice(half)));
        return;
      }
      refusals++;
      for(const [row,record] of changes)if(current(row,record.revision))settle(row,error);
    }
  }

  async function drain() {
    const prepared=new Map();let preparedBytes=0;
    try {
      while(!closed&&queued.size) {
        const row=queued.values().next().value;queued.delete(row);
        const revision=row.revision;
        if(!current(row,revision))continue;
        try {
          const record=await prepare(row,revision);
          if(current(row,revision)) {
            const charge=record.pixels?.byteLength??0,previous=prepared.get(row)?.pixels?.byteLength??0;
            if(preparedBytes-previous+charge>maxLabelBytes)throw RangeError('Native atlas pending text byte budget reached');
            preparedBytes+=charge-previous;prepared.set(row,record);
          }
        } catch(error) {if(current(row,revision)){refusals++;settle(row,error);}}
      }
      if(!closed)await admit(prepared);
    } finally {
      draining=false;
      if(!closed&&queued.size){draining=true;queueMicrotask(drain);}
    }
  }

  function disposeLabel(row) {
    if(row.disposed)return;
    row.disposed=true;row.revision++;queued.delete(row);labels.delete(row);
    row.owner.signal.removeEventListener('abort',row.end);
    releaseRow(row);settle(row);
    if(!row.display.isDisposed)row.display.dispose();
    publish();
  }
  function dispose() {
    if(closed)return;closed=true;
    scope.signal.removeEventListener('abort',dispose);
    for(const row of [...labels])disposeLabel(row);
    queued.clear();cache.dispose();awaiting.clear();publish();
  }
  scope.signal.addEventListener('abort',dispose,{once:true});

  async function createAtlasLabel(options={}) {
    check();
    if(!options||typeof options!=='object'||Array.isArray(options))throw TypeError('Invalid native label options');
    if(labels.size>=maxLabels)throw RangeError('Native atlas label count reached');
    const {scope:owner=scope,...style}=options;cancel(owner.signal);
    const row={owner,style:{...DEFAULTS,...style},display:owner.use(new Sprite()),
      revision:1,active:true,disposed:false,bounds:emptyBounds(),ready:Promise.resolve()};
    if(labelMaterial)row.display.sharedMaterial=labelMaterial;
    row.end=()=>disposeLabel(row);owner.signal.addEventListener('abort',row.end,{once:true});labels.add(row);
    function set(next) {
      if(!next||typeof next!=='object'||Array.isArray(next))throw TypeError('Invalid native label options');
      if(row.disposed)return;
      row.style={...row.style,...next};row.revision++;schedule(row);
    }
    schedule(row);
    return Object.freeze({display:row.display,get bounds(){return row.bounds;},get text(){return row.style.text;},
      set text(text){if(text!==row.style.text)set({text});},get ready(){return row.ready;},set,
      setRasterActive(active) {
        if(typeof active!=='boolean')throw TypeError('Invalid native label active state');
        if(row.disposed||row.active===active)return;
        row.active=active;row.revision++;
        if(active)schedule(row);else{queued.delete(row);releaseRow(row);settle(row);publish();}
      },
      dispose:row.end
    });
  }
  return Object.freeze({createAtlasLabel,dispose,get pages(){return snapshot;},
    snapshot:()=>Object.freeze({labels:labels.size,pages:snapshot.length,pageBytes:byteSize(snapshot),
      compactions,refusals,queued:queued.size,closed})});
}
