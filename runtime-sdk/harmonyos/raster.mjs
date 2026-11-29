// SPDX-License-Identifier: Apache-2.0
import {createImageData2D} from '@egret/engine';
import {createIosImages} from '../ios/images.mjs';
import {createPortableRasterGlyphs} from '../project/portable-android-text.mjs';

const MAX_PIXELS = 1024*1024;
const MAX_FILE = 8*1024*1024;
const PNG_SIGNATURE = [137,80,78,71,13,10,26,10];
const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function invalid(message) { throw new RangeError(message); }
function dimensions(width,height) {
  if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=4096) || width*height>MAX_PIXELS)
    invalid('Invalid Harmony raster dimensions');
}
function number(value,min,max) {
  if (!Number.isFinite(value)||value<min||value>max) invalid('Invalid Harmony raster number');
  return value;
}
function rgb(value) {
  if (typeof value!=='string'||!/^#[0-9a-fA-F]{6}$/.test(value)) throw TypeError('Expected #RRGGBB');
  return 0xff000000+Number.parseInt(value.slice(1),16);
}
function normalize(runs,painted) {
  if (!Array.isArray(runs)||runs.length>256) invalid('Too many Harmony text runs');
  let units=0;
  return runs.map(run=>{
    const {text,size,weight=400,fontFamily='sans-serif',italic=false}=run;
    if (typeof text!=='string'||text.length>4096||text.includes('\0')||
      typeof fontFamily!=='string'||!fontFamily||fontFamily.length>256||fontFamily.includes('\0')||
      !Number.isInteger(weight)||typeof italic!=='boolean') throw TypeError('Invalid Harmony text run');
    if ((units+=text.length+fontFamily.length)>43690) invalid('Harmony text run budget exceeded');
    const result={text,fontFamily,italic,size:number(size,1,256),weight:number(weight,1,1000)};
    return painted ? {...result,x:number(run.x,-4096,4096),y:number(run.y,-4096,4096),
      maxWidth:number(run.maxWidth,0,4096),color:rgb(run.color),strokeWidth:number(run.strokeWidth??0,0,512),
      strokeColor:rgb(run.strokeColor??'#000000')} : result;
  });
}
function png(bytes) { return PNG_SIGNATURE.every((value,i)=>bytes[i]===value); }
function decodeBase64(value) {
  if (typeof value!=='string'||value.length>87384||value.length%4||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw TypeError('Invalid BitmapData PNG Base64');
  const padding=value.endsWith('==')?2:value.endsWith('=')?1:0;
  const bytes=new Uint8Array(value.length/4*3-padding);
  let target=0;
  for(let offset=0;offset<value.length;offset+=4){
    let bits=0;
    for(let i=0;i<4;i++)bits=(bits<<6)|Math.max(0,base64Alphabet.indexOf(value[offset+i]));
    for(let shift=16;shift>=0&&target<bytes.length;shift-=8)bytes[target++]=(bits>>>shift)&255;
  }
  return bytes;
}

export function createHarmonyMedia(native,host) {
  if (!native||typeof native.decodeImage!=='function'||typeof native.measureText!=='function'||
      typeof native.measureTextInk!=='function'||typeof native.drawText!=='function') return {};
  const lifetime=host.signal;
  const check=signal=>{
    if(lifetime.aborted)throw lifetime.reason;
    if(signal?.aborted)throw signal.reason;
  };
  const images=createIosImages(native,lifetime,'HarmonyOS');
  function decodePng(bytes,signal){
    check(signal);
    if(!png(bytes))throw Error('Harmony raster requires encoded PNG');
    const image=images.decode(bytes,signal);
    dimensions(image.width,image.height);
    return image;
  }
  async function loadPng(path,width,height,signal){
    dimensions(width,height);
    check(signal);
    const parts=[];
    let count=0;
    // Reuse the bounded manifest reader even for files too large for readBytes.
    for await(const part of host.assets.readChunks(path,signal)){
      check(signal);
      count+=part.length;
      if(count>MAX_FILE)invalid('Harmony encoded PNG exceeds 8 MiB');
      parts.push(part);
    }
    const bytes=new Uint8Array(count);
    let at=0;
    for(const part of parts){bytes.set(part,at);at+=part.length;}
    const image=decodePng(bytes,signal);
    if(image.width!==width||image.height!==height)throw Error('Harmony PNG dimensions differ from the request');
    return image;
  }
  function measureText(runs){
    check();
    const normalized=normalize(runs,false);
    const values=native.measureText(normalized);
    if(!Array.isArray(values)||values.length!==normalized.length||!values.every(v=>Number.isFinite(v)&&v>=0))
      throw Error('Invalid Harmony text widths');
    return values;
  }
  function measureTextInk(runs){
    check();
    const normalized=normalize(runs,false);
    const values=native.measureTextInk(normalized);
    if(!Array.isArray(values)||values.length!==normalized.length||!values.every(v=>v&&
      ['width','ascent','descent','left','top','right','bottom'].every(key=>Number.isFinite(v[key])) &&
      v.width>=0&&v.ascent>=0&&v.descent>=0&&v.left<=v.right&&v.top<=v.bottom))
      throw Error('Invalid Harmony text metrics');
    return values;
  }
  const raster=Object.freeze({
    loadPng,
    decodeBitmapPng(data){
      check();
      const bytes=decodeBase64(data);
      if(bytes.length<24||bytes.length>65536)invalid('BitmapData PNG exceeds 64 KiB or is truncated');
      return decodePng(bytes);
    },
    measureText,
    measureTextInk,
    graphemes(text){
      check();
      if(typeof text!=='string'||text.length>8192)invalid('Harmony grapheme input exceeds limit');
      if(typeof globalThis.Intl?.Segmenter!=='function')throw Object.assign(Error('Native JSVM has no grapheme segmenter'),{name:'NotSupportedError'});
      return Array.from(new globalThis.Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),item=>item.segment);
    },
    drawText(width,height,runs){
      check();
      dimensions(width,height);
      const result=native.drawText(width,height,normalize(runs,true));
      check();
      if(!result||result.width!==width||result.height!==height)throw Error('Invalid Harmony text bitmap dimensions');
      return createImageData2D(result);
    }
  });
  return {images,raster,text:createPortableRasterGlyphs(raster,lifetime)};
}
