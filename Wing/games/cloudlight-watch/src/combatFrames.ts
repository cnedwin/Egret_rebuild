import type { Fact } from './rules.ts';

// A fast-forwarded frame can span several volleys. Present recent contacts at a readable
// cadence while keeping every economic, wave and boss transition from the fixed simulation.
const cadence: Partial<Record<Fact['kind'], number>> = {
    shoot: .070, hit: .070, frost: .12, impact: .17, heal: .28,
    shieldHit: .18, die: .085, leak: .12, reveal: .18, split: .18, healWindup: .22
};
export function combatFrames() {
    let clock = 0;
    const next = new Map<string,number>();
    const due = new Map<number,number>();
    const hops: {fact:Fact;at:number}[]=[];
    let featuredUntil=0;
    return (facts: Fact[], seconds: number, accelerated: boolean, featuredChain?:number) => {
        clock += seconds;
        for(const [id,last] of due)if(last+.65<clock)due.delete(id);
        const transition=facts.some(f=>f.kind==='bossDown'||f.kind==='bossArrival'||f.kind==='bossBreach');
        if(transition){hops.length=0;due.clear();}
        // Contacts from a single catch-up update can belong to several different
        // discharges. Hold the selected bolt's identity and original endpoints.
        for(const fact of facts){
            if(transition || fact.kind!=='arc' || fact.sourceId===undefined)continue;
            const id=fact.sourceId;
            const last=due.get(id);
            if(featuredChain!==undefined && id!==featuredChain)continue;
            if(id!==featuredChain && accelerated && last===undefined && (clock<featuredUntil||fact.hop!==0))continue;
            const at=Math.max(clock,(last??-1)+.085);
            due.set(id,at);
            hops.push({fact,at});
            if(accelerated) featuredUntil=Math.max(featuredUntil,at+.19);
        }
        const contacts:Fact[]=[];
        // One contact per chain per display frame also preserves the stepping
        // order on frames longer than a hop's lifetime.
        const drawn=new Set<number>();
        for(let i=0;i<hops.length;){
            const {fact,at}=hops[i],id=fact.sourceId!;
            if(featuredChain!==undefined && id!==featuredChain){hops.splice(i,1);continue;}
            if(clock+1e-9<at || drawn.has(id)){i++;continue;}
            drawn.add(id);contacts.push(fact);hops.splice(i,1);
        }
        const immediate=facts.filter(f=>f.kind!=='arc');
        if (!accelerated) return [...immediate,...contacts];
        const latest = new Map<string,Fact>();
        for (const fact of immediate) {
            if (!cadence[fact.kind]) continue;
            const key = fact.kind === 'shoot' ? fact.kind+fact.weapon :
                fact.kind === 'shieldHit' && fact.broken ? 'shieldBreak' : fact.kind;
            if ((next.get(key)??0) <= clock) latest.set(key,fact);
        }
        for (const [key,fact] of latest) next.set(key,clock+cadence[fact.kind]!);
        const visible = new Set(latest.values());
        return [...immediate.filter(fact=>!cadence[fact.kind] || visible.has(fact)),...contacts];
    };
}
