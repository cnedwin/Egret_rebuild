import type { Game } from './data.ts';
import type { Fact } from './rules.ts';

type Tone = {wave:'triangle'|'sine'|'noise'|'saw';from:number;to:number;seconds:number;volume:number;noise?:number;decay?:number};
const bell=(from:number,to:number,seconds:number,volume=.45):Tone=>({wave:'sine',from,to,seconds,volume,decay:3});
const reed=(from:number,to:number,seconds:number,volume=.42):Tone=>({wave:'triangle',from,to,seconds,volume});
const knock=(from:number,to:number,seconds:number,noise:number,volume=.52):Tone=>({wave:'triangle',from,to,seconds,volume,noise});

const cues:Record<string,Tone|Tone[]>={
    focus:bell(475,650,.06,.32), button:reed(480,360,.08), deny:reed(155,88,.17),
    build:[knock(330,90,.06,.42),bell(440,740,.17)], upgrade:[knock(430,180,.09,.34),bell(580,920,.21)],
    crown:[knock(330,160,.09,.32),bell(528,660,.1),bell(792,1056,.2)],
    wave:[reed(340,410,.12),reed(500,520,.22)], arrow:knock(1150,210,.085,.18,.31),
    cannon:[knock(173,43,.15,.46,.74),reed(710,390,.10,.20)], impact:[knock(105,33,.18,.52,.75),knock(355,85,.07,.65,.28)],
    'tesla':knock(205,1070,.13,.17),link:bell(690,1160,.115,.44), 'ice':bell(1670,720,.14,.34),
    slow:[bell(1390,1230,.065,.31),bell(1520,810,.09,.32)], aura:bell(495,742,.24),
    hit:knock(300,105,.06,.37,.24), death:knock(175,57,.13,.31,.35), gain:bell(760,990,.093,.34),
    split:knock(270,75,.18,.46), shield:knock(485,154,.12,.22), heal:[bell(620,740,.085),bell(815,925,.15)],
    reveal:bell(580,1250,.15), leak:[knock(260,97,.11,.42),reed(160,79,.19)],
    boss:[reed(84,128,.64,.70),bell(124,48,.79,.72)], rupture:knock(240,65,.43,.56,.70),
    lights:[bell(196,192,.32,.83),bell(392,393,.12,.57),bell(588,590,.12,.46),bell(784,787,.56,.43)],
    win:[bell(440,440,.12),bell(550,550,.12),bell(660,880,.37)],
    fail:[knock(305,90,.17,.54),bell(135,53,.39)], research:[reed(440,660,.11),bell(700,990,.22)],save:reed(750,500,.11)
};

export function sounds(g:Game) {
    for (const [id,recipe] of Object.entries(cues)) g.sfx.define(id,recipe);
}

const scores = {
    calm:{seed:17,tempo:72,intensity:.32},battle:{seed:23,tempo:96,intensity:.64},
    tense:{seed:44,tempo:72,intensity:.73},triumph:{seed:67,tempo:84,intensity:.83},
    mystery:{seed:31,tempo:58,intensity:.18}
};
export function music(g:Game,mood:keyof typeof scores) {
    const {seed,tempo,intensity}=scores[mood];
    g.music.intensity=intensity;
    void g.music.play({mood,seed,tempo,bars:mood==='triumph'?8:4});
}

interface Voice {id:string;priority:number;spacing:number;pitch:number;pan:number}
// The ending bell and breach take the foreground. A packed combat frame
// keeps at most three distinct attacks or contacts, including delayed hops.
export function combatMix(g:Game) {
    let clock=0, quietUntil=0;
    const next=new Map<string,number>();
    return (facts:Fact[],seconds:number,newSupportLink=false)=>{
        clock+=seconds;
        const choices=new Map<string,Voice>();
        if(newSupportLink && clock>=(next.get('aura')??0))
            choices.set('aura',{id:'aura',priority:10,spacing:.27,pitch:1,pan:0});
        for(const e of facts){
            const pan=Math.max(-.65,Math.min(.65,(e.x??0)/16));
            const cue=(id:string,priority:number,spacing=.10,pitch=1)=>{
                if((next.get(id)??0)>clock)return;
                const earlier=choices.get(id);
                if(!earlier || earlier.priority<=priority)choices.set(id,{id,priority,spacing,pitch,pan});
            };
            switch(e.kind){
                case 'bossArrival':cue('boss',20);break;
                case 'bossDown':cue('impact',22,.10,.68);break;
                case 'bossRupture':cue('rupture',19);break;
                case 'bossBreach':case 'leak':cue('leak',16,.25);break;
                case 'arc':cue('link',13,.045,1+(e.hop??0)*.18);break;
                case 'impact':cue('impact',12,.16);break;
                case 'crown':case 'upgrade':cue(e.kind,15);break;
                case 'shoot':cue(e.weapon??'arrow',e.weapon==='cannon'?12:6,.09);break;
                case 'shieldHit':cue('shield',e.broken?13:7,.10,e.broken?1.32:.86);break;
                case 'heal':case 'reveal':case 'split':cue(e.kind,10,.2);break;
                case 'frost':if(e.deepened)cue('slow',8,.17);break;
                case 'wave':cue('wave',14,.15);break;
                case 'clear':cue('gain',14,.22);break;
                case 'die':cue('death',5,.14,(e.amount??0)>5?.82:1.12);cue('gain',4,.24);break;
                case 'hit':cue('hit',2,.06);break;
            }
        }
        const voices=[...choices.values()].sort((a,b)=>b.priority-a.priority);
        const featured=(voices[0]?.priority??0)>=19;
        if(featured) quietUntil=clock+.48;
        for(const [index,v] of voices.slice(0,featured?1:3).entries()){
            if(!featured && clock<quietUntil && v.priority<14)continue;
            g.sfx.play(v.id,{pitch:v.pitch,pan:v.pan,volume:[1,.68,.44][index]});
            next.set(v.id,clock+v.spacing);
        }
    };
}
