import type { TextRun } from '@egret/2d';
import { data } from '../data.ts';

/**
 * The colours a line of the score is written in. What is counted together keeps its colour from the seal case to the
 * ending: the base is celadon, the multiplier vermilion, and the points they make are gold.
 */
export interface Inks { base:number; multiplier:number; points:number; sign:number; season(id:string, color:number):number }
const lighten=(color:number, by:number)=>[16,8,0].reduce((sum,at)=>{
  const part=color>>at&255;
  return sum|Math.round(part+(255-part)*by)<<at;
},0);
/** On lacquer and wood. */
export const lamplit:Inks={base:0x9fe6d6,multiplier:0xff9a6e,points:0xffd27a,sign:0xd8cfb8,season:(_id,color)=>lighten(color,.5)};
/** On paper. */
export const onPaper:Inks={base:0x17625c,multiplier:0xac3517,points:0x80500b,sign:0x6a5638,season:(_id,color)=>color};

type Words=(string|TextRun)[];

const sum=/(\d+)(\s*[×x]\s*)(\d+)(?:(\s*[=＝]\s*)(\d+))?/;
/** `25 × 8 = 200` in the three colours, wherever it stands in a sentence. The words stay those of the strings table. */
export function sumInks(words:string, inks:Inks, big?:number):Words {
  const found=sum.exec(words);
  if(!found) return [words];
  const [all,base,times,multiplier,equals,points]=found;
  const at=(text:string, color:number):TextRun=>({text,color,bold:true,size:big});
  // The space before the sum is as wide as the numbers are large, or their outline would touch the word.
  const said=words.slice(0,found.index), word=said.trimEnd();
  const runs:Words=[word,at(said.slice(word.length)+base,inks.base),at(times,inks.sign),at(multiplier,inks.multiplier)];
  if(points!==undefined) runs.push(at(equals,inks.sign),at(points,inks.points));
  runs.push(words.slice(found.index+all.length));
  return runs.filter(run=>typeof run!=='string' || run.length>0);
}

/** A sentence whose numbers stand out: `{n}` and the rest are given with the look each is to have. */
export function inkNumbers(say:(values:Record<string,string>)=>string, values:Record<string,string|number|TextRun>):Words {
  const keys=Object.keys(values), said=say(Object.fromEntries(keys.map((key,i)=>[key,'\u0001'+i+'\u0001'])));
  return said.split('\u0001').flatMap((part,i)=>{
    if(i%2===0) return part ? [part] : [];
    const value=values[keys[Number(part)]];
    return [typeof value==='object' ? value : String(value)];
  });
}

const count='[一二三四五六七八九十]+';
// A stop belongs to the stretch before it: between two stretches a line may break, and none should begin with one.
const stop='[，。、；：！？,.;:!?]*';
const kinds:[kind:'multiplier'|'base'|'points',words:string][]=[
  ['multiplier','(?:[+＋×]\\d+ )?(?:倍率|multipliers?)(?: ?[+＋×≥]\\d+|加'+count+'|翻倍)?'],
  ['base','(?:[+＋]\\d+ )?(?:底分|字分|base|word points?)(?: ?[+＋×≥]\\d+|加'+count+'|减 ?\\d+)?|加'+count+'底分'],
  ['points','[+＋−×]?\\d+(?:[–-]\\d+)?']
];
let key='', seasons=new Map<string,[id:string,color:number]>(), pattern=/$^/g;
function readRules() {
  const next=data.seasons.map(row=>row.zh+'/'+row.en+'/'+row.color).join();
  if(next===key) return;
  key=next;
  seasons=new Map(data.seasons.flatMap(row=>[[row.zh,[row.id,row.color]],[row.en.toLowerCase(),[row.id,row.color]]]));
  const season=data.seasons.map(row=>row.zh+'笺?|\\b'+row.en+'\\b').join('|');
  pattern=new RegExp('(?:'+kinds.map(([,words])=>'('+words+')').join('|')+'|('+season+'))'+stop,'gi');
}
/** The stretches of a rule or an effect: what it does to the base or to the multiplier has that colour. */
export function tint(words:string, inks:Inks):Words {
  readRules();
  const runs:Words=[];
  let from=0;
  for(const found of words.matchAll(pattern)) {
    if(found.index>from) runs.push(words.slice(from,found.index));
    const text=found[0], at=kinds.findIndex((_,i)=>found[i+1]!==undefined);
    const season=at<0 ? seasons.get(found[kinds.length+1].replace('笺','').toLowerCase()) : undefined;
    runs.push({text,bold:true,color:season ? inks.season(...season) : inks[kinds[at][0]]});
    from=found.index+text.length;
  }
  if(from<words.length) runs.push(words.slice(from));
  return runs;
}
