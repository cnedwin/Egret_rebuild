// SPDX-License-Identifier: Apache-2.0
import {EgretError,isImageData2D} from '@egret/engine';

// Match Egret's existing readonly Canvas paragraph break policy. Unlike a
// caret provider, this planner retains whole native-shaped raster runs.
const HARD=/^(?:\r\n|[\r\n\u2028\u2029])$/u;
const NO_START=new Set(Array.from('，。、；：！？）》」』】〕〉〗〙〛’”…‥·・%‰℃,.;:!?)]}>ー々〻ゝゞヽヾぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ〜～'));
const NO_END=new Set(Array.from('（《「『【〔〈〖〘〚‘“([{<￥$£€#'));
const WIDE=/^[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const BIDI=/[\u0590-\u08ff\u200e\u200f\u202a-\u202e\u2066-\u2069\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
const LIMIT=4096,PIXELS=1024*1024, EPS=0.001;
const capabilities=Object.freeze({styledRuns:true,textAlign:true,maxLines:true,fontSets:false,textGeometry:false});
const fail=code=>{throw new EgretError(code);};
const unsupported=()=>fail('PARAGRAPH_FEATURE_UNSUPPORTED');
const invalid=()=>fail('PARAGRAPH_REQUEST_INVALID');
const rgb=value=>'#'+value.toString(16).padStart(6,'0');
function number(value,min,max){return typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;}
const metricsKeys=['width','ascent','descent','left','top','right','bottom'];
function checkedMetric(metric) {
  if(!metric||metricsKeys.some(key=>!Number.isFinite(metric[key]))||metric.width<0||metric.ascent<0||metric.descent<0||
    metric.left>metric.right||metric.top>metric.bottom) fail('PARAGRAPH_PROVIDER_RESULT_INVALID');
  return metric;
}

/** Native readonly paragraph raster using platform graphemes, shaping and paint.
 * A single literal family uses native glyph fallback. No bidi/caret geometry or
 * font-set registration is advertised until the host provides those services. */
export function createNativeParagraphProvider(raster,{signal,onRaster}={}) {
  if(!['graphemes','measureTextInk','drawText'].every(name=>typeof raster?.[name]==='function'))
    throw TypeError('Native paragraphs require platform whole-run shaping and raster');
  if(onRaster!==undefined&&typeof onRaster!=='function')throw TypeError('Invalid native paragraph image observer');
  const check=requestSignal=>{
    if(signal?.aborted)throw signal.reason;
    if(requestSignal?.aborted)throw requestSignal.reason;
  };
  return Object.freeze({identity:'egret-native-paragraph-run-raster-v1',capabilities,
    async prepare(request,context) {
      check(context?.signal);
      if(!request||typeof request.text!=='string'||request.text.length>8192||!number(request.width,.25,4096)||
        !number(request.density,.25,4)||!number(request.lineHeight??1,1,1024)||
        !['left','right','center','start','end','justify'].includes(request.textAlign??'left')||
        (request.maxLines!==undefined&&(!Number.isInteger(request.maxLines)||!number(request.maxLines,1,8193))))invalid();
      if(request.direction!=='ltr'||BIDI.test(request.text)||request.fontSet!==undefined||request.textGeometry)unsupported();
      const styles=new Map();
      const style=(families,size,color)=>{
        if(!Array.isArray(families)||!families.length||typeof families[0]!=='string'||!families[0].length||families[0].length>256||
          !Number.isInteger(color)||!number(color,0,0xffffff))invalid();
        if(!number(size,1,512)||/[\x00-\x1f\x7f]/u.test(families[0]))invalid();
        if(families.length!==1||!number(size*request.density,1,256))unsupported();
        const key=JSON.stringify([families[0],size,color]);
        if(!styles.has(key))styles.set(key,{fontFamily:families[0],size:size*request.density,color:rgb(color),id:styles.size});
        return styles.get(key);
      };
      const base=style(request.fontFamilies,request.fontSize,request.fillColor),runs=request.runs??[];
      if(!Array.isArray(runs)||runs.length>256)invalid();
      const pieces=raster.graphemes(request.text);
      check(context?.signal);
      if(!Array.isArray(pieces)||pieces.some(piece=>typeof piece!=='string'||!piece.length)||pieces.join('')!==request.text)
        fail('PARAGRAPH_PROVIDER_RESULT_INVALID');
      let offset=0;
      const boundaries=new Set([0]);
      const clusters=pieces.map(piece=>{
        const start=offset;offset+=piece.length;
        const next=request.text.charCodeAt(offset),before=request.text.charCodeAt(offset-1);
        if((next>=0xdc00&&next<=0xdfff)||(before===13&&next===10))fail('PARAGRAPH_PROVIDER_RESULT_INVALID');
        boundaries.add(offset);
        return {start,end:offset,text:piece==='\t'?' ':piece,kind:HARD.test(piece)?'break':piece===' '||piece==='\t'?'space':WIDE.test(piece)?'wide':'word',style:base};
      });
      // Native segmentation is the authority for style boundaries; splitting a
      // combining sequence, surrogate or CRLF would change painted text.
      const rowStyles=[];let previous=0;
      for(const row of runs){
        if(!row||!Number.isInteger(row.start)||!Number.isInteger(row.end)||row.start<previous||row.end<=row.start||
          !boundaries.has(row.start)||!boundaries.has(row.end))invalid();
        const own=style(row.fontFamilies??request.fontFamilies,row.fontSize??request.fontSize,row.fillColor??request.fillColor);
        rowStyles.push({...row,style:own});previous=row.end;
      }
      let rowIndex=0;
      for(const cluster of clusters){
        while(rowStyles[rowIndex]?.end<=cluster.start)rowIndex++;
        const row=rowStyles[rowIndex];if(row&&row.start<=cluster.start&&cluster.end<=row.end)cluster.style=row.style;
      }
      const cache=new Map();let measuredUnits=0;
      const measure=(own,text)=>{
        const key=own.id+':'+text;
        if(cache.has(key))return cache.get(key);
        // Bound quadratic long-prefix requests and the native bridge call size.
        if(text.length>4096||cache.size>=32768||(measuredUnits+=text.length)>2*1024*1024)unsupported();
        check(context?.signal);
        const values=raster.measureTextInk([{text,fontFamily:own.fontFamily,size:own.size,weight:400,italic:false}]);
        check(context?.signal);
        if(!Array.isArray(values)||values.length!==1)fail('PARAGRAPH_PROVIDER_RESULT_INVALID');
        const value=checkedMetric(values[0]);cache.set(key,value);return value;
      };
      const density=request.density,width=request.width*density;
      const visibleEnd=(from,to)=>{while(to>from&&clusters[to-1].kind==='space')to--;return to;};
      const mayBreak=index=>{
        const before=clusters[index-1],after=clusters[index];
        if(after.kind==='space'||after.kind==='break'||NO_START.has(after.text)||NO_END.has(before.text))return false;
        if(before.kind==='space'||before.kind==='wide'||after.kind==='wide')return true;
        return ['-','‐','/'].includes(before.text)&&after.kind==='word';
      };
      // Group by paint style, measuring each shaped run, not summed single
      // glyph widths. Color boundaries are explicit run shaping boundaries.
      function compose(from,to,marker,split=new Set()) {
        const segments=[];
        for(let at=from;at<to;){
          const own=clusters[at].style;let end=at+1;
          while(end<to&&!split.has(end)&&clusters[end].style===own)end++;
          segments.push({text:clusters.slice(at,end).map(cluster=>cluster.text).join(''),style:own,gap:split.has(at)});
          at=end;
        }
        if(marker){
          const last=segments.at(-1);
          if(last?.style===marker)last.text+='…';else segments.push({text:'…',style:marker,gap:false});
        }
        let advance=0;
        for(const segment of segments){segment.ink=measure(segment.style,segment.text);segment.x=advance;advance+=segment.ink.width;}
        return {segments,advance};
      }
      const fits=(from,to)=>compose(from,visibleEnd(from,to)).advance<=width+EPS;
      const lines=[];let tooMany=false;
      function line(from,to,last){
        if(request.maxLines!==undefined&&lines.length===request.maxLines){tooMany=true;return;}
        const start=clusters[from]?.start??request.text.length,end=to>from?clusters[to-1].end:start;
        lines.push({from,to,start,end,last});
      }
      // Respect the existing paragraph policy: preserve trailing source spaces,
      // honor explicit empty lines, and force at least one grapheme at tiny widths.
      for(let index=0;;){
        let stop=index;while(stop<clusters.length&&clusters[stop].kind!=='break')stop++;
        if(index===stop)line(index,stop,true);
        for(let from=index;from<stop&&!tooMany;){
          let fit=from;
          while(fit<stop){
            let end=fit+1;while(end<stop&&!mayBreak(end))end++;
            if(!fits(from,end))break;fit=end;
          }
          if(fit===from){fit=from+1;while(fit<stop&&clusters[fit].kind!=='space'&&fits(from,fit+1))fit++;}
          while(fit<stop&&clusters[fit].kind==='space')fit++;
          line(from,fit,fit===stop);from=fit;
        }
        if(tooMany||stop>=clusters.length)break;index=stop+1;
      }
      let marker;
      if(tooMany){
        const last=lines.at(-1);let keep=visibleEnd(last.from,last.to);
        for(;;){
          marker=keep>last.from?clusters[keep-1].style:base;
          if(compose(last.from,keep,marker).advance<=width+EPS)break;
          if(keep===last.from)fail('PARAGRAPH_ELLIPSIS_DOES_NOT_FIT');
          keep=visibleEnd(last.from,keep-1);
        }
        last.to=keep;last.end=keep>last.from?clusters[keep-1].end:last.start;
      }
      const painted=[],metricLines=[];
      let top=0,left=Infinity,right=-Infinity,inkTop=Infinity,bottom=-Infinity;
      for(const [index,line] of lines.entries()){
        const shown=visibleEnd(line.from,line.to),ellipsis=index===lines.length-1?marker:undefined;
        let layout=compose(line.from,shown,ellipsis);
        const align=request.textAlign==='start'?'left':request.textAlign==='end'?'right':request.textAlign??'left';
        let advance=layout.advance;
        if(align==='justify'&&!line.last&&!ellipsis&&advance<width){
          let gaps=[];
          for(let at=line.from+1;at<shown;at++)if(clusters[at-1].kind==='space'&&clusters[at].kind!=='space')gaps.push(at);
          if(!gaps.length)for(let at=line.from+1;at<shown;at++)if(mayBreak(at)&&
            (clusters[at-1].kind==='wide'||clusters[at].kind==='wide'))gaps.push(at);
          if(gaps.length){
            const split=compose(line.from,shown,undefined,new Set(gaps));
            if(split.advance<=width){
              const each=(width-split.advance)/gaps.length;let add=0;
              for(const part of split.segments){if(part.gap)add+=each;part.x+=add;}
              layout=split;advance=width;
            }
          }
        }
        const lineLeft=align==='center'?Math.max(0,width-advance)/2:align==='right'?Math.max(0,width-advance):0;
        const readings=layout.segments.map(part=>part.ink);
        // An empty line still uses actual font metrics; trailing styled spaces
        // can contribute height but do not paint or extend its visible width.
        for(let at=shown;at<line.to;at++)readings.push(measure(clusters[at].style,' '));
        if(!readings.length)readings.push(measure(base,' '));
        // Native system fallback can extend beyond nominal typeface metrics.
        // Keep line boxes large enough for the actual reported glyph ink.
        const ascent=Math.max(...readings.map(ink=>Math.max(ink.ascent,-ink.top))),
          descent=Math.max(...readings.map(ink=>Math.max(ink.descent,ink.bottom)));
        const height=Math.max(ascent+descent,(request.lineHeight??0)*density);
        const baseline=top+ascent+(height-ascent-descent)/2;
        for(const part of layout.segments){
          const x=lineLeft+part.x,ink=part.ink;
          if(ink.right<=ink.left||ink.bottom<=ink.top)continue;
          // Existing native painter skips zero-advance runs; refuse visible
          // zero-advance ink instead of silently dropping it.
          if(ink.width<=0)unsupported();
          left=Math.min(left,x+ink.left);right=Math.max(right,x+ink.right);
          inkTop=Math.min(inkTop,baseline+ink.top);bottom=Math.max(bottom,baseline+ink.bottom);
          painted.push({text:part.text,style:part.style,x,baseline,ink});
        }
        metricLines.push({start:line.start,end:line.end,baseline:baseline/density,ascent:ascent/density,descent:descent/density,
          height:height/density,width:advance/density});top+=height;
      }
      const metrics={width:request.width,height:top/density,lines:metricLines,
        ...(request.maxLines===undefined?{}:{truncated:tooMany})};
      check(context?.signal);
      function paint(width,height,runs) {
        const image=raster.drawText(width,height,runs);check(context?.signal);
        if(!isImageData2D(image)||image.width!==width||image.height!==height||image.alphaMode!=='straight'||image.colorSpace!=='srgb')
          fail('PARAGRAPH_PROVIDER_RESULT_INVALID');
        // Source observers only see actual images, never a layout estimate or
        // a cache's implicit placeholder. A weak identity registry may own them.
        onRaster?.(image);check(context?.signal);return image;
      }
      // The core cache otherwise synthesizes its own transparent placeholder,
      // which the native source identity registry could not recognize.
      if(!painted.length)return {metrics,image:paint(1,1,[]),offsetX:0,offsetY:0};
      // Bounds derive from platform ink including signed bearings. Draw text
      // uses physical top coordinates; undo its reported alphabetic ascent.
      const pixelLeft=Math.floor(left)-1,pixelTop=Math.floor(inkTop)-1;
      const rasterWidth=Math.ceil(right)+1-pixelLeft,rasterHeight=Math.ceil(bottom)+1-pixelTop;
      if(rasterWidth>LIMIT||rasterHeight>LIMIT||rasterWidth*rasterHeight>PIXELS||painted.length>256)unsupported();
      const drawRuns=painted.map(part=>({text:part.text,fontFamily:part.style.fontFamily,size:part.style.size,weight:400,italic:false,
        color:part.style.color,x:part.x-pixelLeft,y:part.baseline-pixelTop-part.ink.ascent,maxWidth:Math.max(1,part.ink.width)}));
      if(drawRuns.some(run=>run.maxWidth>LIMIT||Math.abs(run.x)>LIMIT||Math.abs(run.y)>LIMIT))unsupported();
      const image=paint(rasterWidth,rasterHeight,drawRuns);
      return {metrics,image,offsetX:pixelLeft/density,offsetY:pixelTop/density};
    }
  });
}
