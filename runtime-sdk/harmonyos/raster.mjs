// SPDX-License-Identifier: Apache-2.0
import {createIosImages} from '../ios/images.mjs';
import {createPortableRunRaster} from '../project/portable-run-raster.mjs';
import {createPortableRasterGlyphs} from '../project/portable-android-text.mjs';

// Accents, the marks of Thai and Japanese, and what an emoji is made of. Written out, as a JSVM may know no Unicode property.
const JOINS=/^[\u0300-\u036f\u0e31\u0e33-\u0e3a\u0e47-\u0e4e\u1ab0-\u1aff\u1dc0-\u1dff\u200c\u200d\u20d0-\u20ff\u3099\u309a\ufe00-\ufe0f\ufe20-\ufe2f\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}\u{e0100}-\u{e01ef}]$/u;
const FLAG=/^[\u{1f1e6}-\u{1f1ff}]$/u,PICTURE=/^[\u2190-\u2bff\u{1f000}-\u{1faff}]$/u;

/** Where the characters that a reader sees end, without data of Unicode: right for Chinese, Japanese, Korean, Thai, Latin and emoji. */
function plainEnds(text){
  const ends=[];
  let before='',flags=0,end=0;
  for(const point of text){
    const isFlag=FLAG.test(point);
    const joins=JOINS.test(point)||(before==='\u200d'&&PICTURE.test(point))||(isFlag&&flags%2===1)||(point==='\n'&&before==='\r');
    flags=isFlag?flags+1:0;
    end+=point.length;
    if(joins&&ends.length)ends[ends.length-1]=end;else ends.push(end);
    before=point;
  }
  return ends;
}
/** The system finds the characters of a text. An older host does not ask it, and a JSVM may have no Unicode data: a game opens all the same. */
function graphemeEnds(native){
  if(typeof native?.graphemes==='function')return text=>native.graphemes(text);
  try{
    const segmenter=new globalThis.Intl.Segmenter(undefined,{granularity:'grapheme'});
    const find=text=>Array.from(segmenter.segment(text),item=>item.index+item.segment.length);
    if(find('e\u0301\u4e2d').join()==='2,3')return find;
  }catch{ /* No Intl, or one without its data. */ }
  return plainEnds;
}

export function createHarmonyMedia(native,host) {
  const images=createIosImages(native??{},host.signal,'HarmonyOS');
  const raster=createPortableRunRaster(native,host,images,'Harmony',graphemeEnds(native));
  return raster?{images,raster,text:createPortableRasterGlyphs(raster,host.signal)}:{};
}
