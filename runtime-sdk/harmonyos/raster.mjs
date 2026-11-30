// SPDX-License-Identifier: Apache-2.0
import {createIosImages} from '../ios/images.mjs';
import {createPortableRunRaster} from '../project/portable-run-raster.mjs';
import {createPortableRasterGlyphs} from '../project/portable-android-text.mjs';

export function createHarmonyMedia(native,host) {
  const images=createIosImages(native??{},host.signal,'HarmonyOS');
  const raster=createPortableRunRaster(native,host,images,'Harmony',text=>{
    if(typeof globalThis.Intl?.Segmenter!=='function')
      throw Object.assign(Error('Native JSVM has no grapheme segmenter'),{name:'NotSupportedError'});
    return Array.from(new globalThis.Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),
      item=>item.index+item.segment.length);
  });
  return raster?{images,raster,text:createPortableRasterGlyphs(raster,host.signal)}:{};
}
