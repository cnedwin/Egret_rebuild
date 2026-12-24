import type { TextRun } from '@egret/2d';
import { elementRules } from '../data.ts';

export const amountColor=0xffd45e;
/** What an amount is of. An element is written in its own colour, taken from the elements table. */
const kinds:[color:number,words:string][]=[
  [0xffa285,'伤害|damage'],
  [0xcfd0ff,'护盾|破甲|盾|ward|sunder'],
  [0x8ff0c8,'敌方生命|生命|回血|回复|foe hp|hp|heal|health'],
  [0x9fe6ff,'寒意|chill'],
  [0xa6f3a4,'成长|growth|grow'],
  [0xffcf7a,'反击|暴击|剑盾同源|相生|相克|counter|critical|crits|blade and ward|generation|overcoming']
];
const escaped=(words:string)=>words.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

let key='', pattern=/$^/g, briefPattern=/$^/g, colors=new Map<string,number>();
function readRules() {
  const next=elementRules.map(row=>row.zh+'/'+row.en+'/'+row.color).join();
  if(next===key) return;
  key=next;
  colors=new Map();
  for(const [color,words] of kinds) for(const word of words.split('|')) colors.set(word,color);
  for(const row of elementRules) for(const word of [row.zh,row.en.toLowerCase()]) colors.set(word,row.color);
  const words=[...colors.keys()].sort((a,b)=>b.length-a.length);
  const latin=words.filter(word=>/^[a-z ]+$/.test(word)).map(escaped).join('|');
  const other=words.filter(word=>!/^[a-z ]+$/.test(word)).map(escaped).join('|');
  // A stop belongs to the stretch before it: between two stretches a line may break, and none should begin with one.
  pattern=new RegExp('(?:([−+×]?\\d+(?:[./]\\d+)*)|\\b('+latin+')\\b|('+other+'))[，。、；：！？,.;:!?]*','gi');
  // Here a word takes the amount behind it along, "4 → 1" as well, and what parts it from the next. A signed amount
  // takes the word before it, whatever it is: "我方 −9".
  const amount='\\d+(?:[./]\\d+)*(?: *→ *\\d+)*';
  briefPattern=new RegExp('(?:(?:\\d+ )?(?:\\b('+latin+')\\b|('+other+'))(?: *[−+×]? *'+amount+'| *已满| full)?|(?:[^\\s·]+ )?[−+×]'+amount+')(?: *· *| +)?','gi');
}

/**
 * The stretches of one sentence for a skin label: amounts are gold and bold, elements and effects have their colours.
 * The words stay the ones that were given, so a sentence needs no marks of its own in the tables.
 */
export function tint(words:string):(string|TextRun)[] {
  readRules();
  const runs:(string|TextRun)[]=[];
  let from=0;
  for(const found of words.matchAll(pattern)) {
    if(found.index>from) runs.push(words.slice(from,found.index));
    const text=found[0], [,amount,latin,other]=found;
    runs.push(amount ? {text,color:amountColor,bold:true} : {text,color:colors.get((latin ?? other).toLowerCase())!});
    from=found.index+text.length;
  }
  if(from<words.length) runs.push(words.slice(from));
  return runs;
}

/**
 * The same for a line that changes several times a second. The engine draws each stretch as a picture of its own, anew
 * with every change, so a word and its amount are one stretch here, and an amount without a sign or a word stays plain.
 */
export function tintBriefly(words:string):(string|TextRun)[] {
  readRules();
  const runs:(string|TextRun)[]=[];
  let from=0, last:{text:string;color:number;bold:boolean}|undefined;
  for(const found of words.matchAll(briefPattern)) {
    const [text,latin,other]=found, word=latin ?? other, color=word ? colors.get(word.toLowerCase())! : amountColor;
    if(found.index>from) {runs.push(words.slice(from,found.index));last=undefined;}
    if(last?.color===color) last.text+=text;
    else runs.push(last={text,color,bold:true});
    from=found.index+text.length;
  }
  if(from<words.length) runs.push(words.slice(from));
  return runs;
}
