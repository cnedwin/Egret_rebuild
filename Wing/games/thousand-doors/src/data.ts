import type { WingContext } from '@egret/wing/runtime';

export interface Point { x:number; y:number }
interface RulesRow {
  id:string; originX:number; originY:number; speed:number; maxSpeed:number; radius:number; maxAngle:number;
  aimLength:number; shotSeconds:number; ammo:number; gateHp:number; gateRow:number; columnX:number[]; rowY:number; rowPitch:number;
  enemyRadius:number; openingPurse:number; waveReward:number; victoryReward:number; fullNight:number;
  step:number; dragThreshold:number; keyAngle:number; heldAnglePerSecond:number; previewReflections:number; maxBounces:number;
  defaultHero:string; defaultArena:string; corridorSlope:number; corridorCooldown:number; salvoBonus:number;
  aimErrorPeriod:number; aimErrorDegrees:number; noviceTargets:number;
  thumbAnchor:number; thumbStart:number; thumbLearnAngle:number; bouncePitchSteps:number;
  signature:Record<'sweep'|'rise'|'apexUntil'|'fall'|'firstCrown'|'saluteEnd'|'fullWicks'|'weave'|'reveal'|'display',number>;
  limitTubes:number;maxTubeLevel:number;levelDamage:number;draftSize:number
}
export interface Obstacle extends Point { id:string; kind:'lantern'|'post'; radius:number }
export interface Rotor extends Point {width:number;height:number;baseDegPerSecond:number;initialAngle:number}
export interface Arch extends Point {width:number;height:number;angle:number}
export interface Corridor {left:number;right:number;top:number;bottom:number;entryX:number;entryY:number;entryWidth:number;direction:1|-1;wallThickness:number}
export interface ArenaRow extends Named {descriptionZh:string;descriptionEn:string; left:number;right:number;top:number;drain:number;price:number;obstacles:Obstacle[];slot:string;lights:Point[];rotor:Rotor;arch:Arch;corridor:Corridor}
export interface HeroRow extends Named { tube:string; price:number; slot:string }
export interface CraftRow extends Named {effect:'gateHp'|'damage'|'aimLength'|'waveReward';descriptionZh:string;descriptionEn:string; slot:string; prices:number[]; values:number[] }
interface Named {id:string;zh:string;en:string}
export interface TubeRow extends Named {
  inkPattern?:string;
  /** A shorter English name for the rack, where the full one needs more than two short lines. */
  enShort?:string;
  slot:string; damage:number; children:number; childAngle?:number; childDamageScale?:number;
  blastRadius?:number; seekRadius?:number; turnDegrees?:number; pierceTargets?:number;
  bouncesPerBead?:number; maxBeads?:number; returns?:number; echoDelay?:number;
  echoDamage?:number; echoColumns?:number; stripArmor?:number; bareBonus?:number;
  childBlastRadius?:number;childDamage?:number;echoRadius?:number;fallColumns?:number;fallTargetsPerColumn?:number;
  fallDamage?:number;forkRadius?:number;forkDamage?:number;lampColor?:number;descriptionZh?:string;descriptionEn?:string;
  falls?:number; fallScale?:number; chainRadius?:number; chainScale?:number; chainJumps?:number;
}
export interface RecipeRow extends Named {a:string;b:string;result:string}
export interface EnemyRow extends Named {
  hideFullHealth?:boolean;hp:number;armor:number;breach:number;bounty:number;slot:string;
  action?:'step'|'guard'|'heal'|'summon'|'ward';period?:number;returnRow?:number;
  healAmount?:number;healRange?:number;exposedDamage?:number;armorGift?:number;armorLimit?:number;
  foldReduction?:number;summonKind?:string;summonCount?:number;summonRow?:number;
  wardCount?:number;reforgeAt?:number;reforgeArmor?:number;
  omenZh?:string;omenEn?:string;castZh?:string;castEn?:string;brokenZh?:string;brokenEn?:string;
  reforgeZh?:string;reforgeEn?:string;reforgedZh?:string;reforgedEn?:string;
}
interface WaveRow extends Named {number:number;frontRow:number;healthBonus:number;formation:string[];boss?:string}
export interface PassiveRow extends Named {slot:string;effect:'capacity'|'radius'|'shield'|'turnAmmo'|'turnDamage'|'firstHit';value:number;cap?:number;repeat?:boolean;heal?:number}
export interface UpgradeRow extends Named {kind:'new'|'level'|'passive';target:string;descriptionZh:string;descriptionEn:string}
interface MechanismRow extends Named {speedScale:number;radius?:number;boostDegPerSecond?:number;decaySeconds?:number}
export type Sheets = Record<string,{rows:unknown[]}>;
export let content: {
  saluteBlooms:(Point & {id:string;r:number;t:number;color:number})[];
  previewOrders:{id:string;visit:'opening'|'dawn';kind:'hero'|'arena'|'craft';item:string;rank:number}[];
  rules:RulesRow; arena:ArenaRow; arenas:Record<string,ArenaRow>; hero:HeroRow; heroes:Record<string,HeroRow>; permanentUpgrades:Record<string,CraftRow>; tube:TubeRow; waves:WaveRow[];
  enemies:Record<string,EnemyRow>; bosses:Record<string,EnemyRow>; mechanisms:Record<string,MechanismRow>;
  baseTubes:Record<string,TubeRow>;evolvedTubes:Record<string,TubeRow>;tubes:Record<string,TubeRow>; recipes:RecipeRow[]; passives:Record<string,PassiveRow>;upgrades:Record<string,UpgradeRow>;
};

function rows<T>(sheets:Sheets,id:string):T[] {
  const list=sheets[id]?.rows;
  if (!Array.isArray(list) || !list.length) throw new Error('缺少配置表 '+id);
  return list as T[];
}
function select<T extends {id:string}>(records:T[],id:string):T {
  const selected=records.find(row=>row.id===id);
  if(!selected) throw new Error('缺少配置行 '+id);
  return selected;
}
function index<T extends {id:string}>(records:T[]):Record<string,T> {
  return Object.fromEntries(records.map(row=>[row.id,row]));
}
/** The editor, offline host and pure tests install exactly the same data rows. */
export function installTables(sheets:Sheets):void {
  for(const [key,sheet] of Object.entries(sheets)) {
    const ids=(sheet.rows as {id:string}[]).map(row=>row.id);
    if(ids.some(id=>!id) || new Set(ids).size!==ids.length) throw new Error('行编号缺失或重复 '+key);
  }
  const waves=rows<WaveRow>(sheets,'waves').slice().sort((a,b)=>a.number-b.number);
  if(waves.some((wave,i)=>wave.number!==i+1)) throw new Error('波号须从一连续递增');
  const rules={...rows<RulesRow>(sheets,'runRules')[0],fullNight:waves.length};
  const heroes=rows<HeroRow>(sheets,'heroes');
  const hero=select(heroes,rules.defaultHero);
  const crafts=rows<CraftRow>(sheets,'permanentUpgrades');
  const mechanisms=index(rows<MechanismRow>(sheets,'mechanisms'));
  const arenas=rows<ArenaRow>(sheets,'arenas').map(arena=>({...arena,
    obstacles:arena.obstacles.map(o=>({...o,radius:o.radius??mechanisms[o.kind].radius!}))}));
  const baseTubes=index(rows<TubeRow>(sheets,'firecrackers'));
  const evolvedTubes=index(rows<TubeRow>(sheets,'evolvedFirecrackers'));
  content={rules,hero,heroes:index(heroes),permanentUpgrades:index(crafts),arena:select(arenas,rules.defaultArena),arenas:Object.fromEntries(arenas.map(a=>[a.id,a])),
    tube:select(rows<TubeRow>(sheets,'firecrackers'),hero.tube),
    waves,saluteBlooms:rows<Point & {id:string;r:number;t:number;color:number}>(sheets,'saluteBlooms').slice().sort((a,b)=>a.t-b.t),previewOrders:rows(sheets,'previewOrders'),
    baseTubes,evolvedTubes,tubes:{...baseTubes,...evolvedTubes},recipes:rows<RecipeRow>(sheets,'recipes'),passives:index(rows<PassiveRow>(sheets,'passives')),
    upgrades:index(rows<UpgradeRow>(sheets,'upgrades')),bosses:index(rows<EnemyRow>(sheets,'bosses')),
    enemies:index([...rows<EnemyRow>(sheets,'enemies'),...rows<EnemyRow>(sheets,'bosses')]),
    mechanisms};
  // Authored slips override the standard offer for the same target and action.
  // A new tube or charm without a bespoke slip is still obtainable immediately.
  const words=index(rows<Named>(sheets,'strings'));
  const existing=new Set(Object.values(content.upgrades).map(card=>card.kind+'/'+card.target));
  function addOffer(item:Named,kind:UpgradeRow['kind'],copy:Named) {
    if(existing.has(kind+'/'+item.id)) return;
    const id=(kind==='passive'?'charm':kind)+'-'+item.id;
    if(content.upgrades[id]) throw new Error('花签编号重复 '+id);
    content.upgrades[id]={id,kind,target:item.id,zh:item.zh,en:item.en,descriptionZh:copy.zh,descriptionEn:copy.en};
  }
  for(const tube of Object.values(baseTubes)) {
    addOffer(tube,'new',words.draftDirect);
    addOffer(tube,'level',words.draftDirect);
  }
  for(const item of Object.values(content.passives)) addOffer(item,'passive',item);
  for(const keeper of heroes) {
    if(!baseTubes[keeper.tube] || !Number.isSafeInteger(keeper.price) || keeper.price<0) throw new Error('守灯人配置无效 '+keeper.id);
  }
  for(const craft of crafts) {
    if(craft.prices.length!==craft.values.length || !craft.prices.length ||
      [...craft.prices,...craft.values].some(n=>!Number.isSafeInteger(n) || n<1)) throw new Error('手艺配置无效 '+craft.id);
  }
  for(const wave of content.waves) for(const line of wave.formation) {
    if(line.length!==rules.columnX.length || [...line].some(cell=>cell!=='.'&&!content.enemies[cell==='B'?wave.boss??'':cell]))
      throw new Error('阵谱不完整 '+wave.id);
  }
  for(const arena of arenas) {
    if(!arena.lights.length || arena.lights.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))
      throw new Error('庙灯阵位不完整 '+arena.id);
  }
  for(const recipe of content.recipes) {
    if(recipe.a===recipe.b || !baseTubes[recipe.a] || !baseTubes[recipe.b] || !evolvedTubes[recipe.result]) throw new Error('合花材料缺失 '+recipe.id);
  }
  for(const card of Object.values(content.upgrades)) {
    const ledger=card.kind==='passive'?content.passives:content.baseTubes;
    if(!Object.hasOwn(ledger,card.target)) throw new Error('花签目标缺失 '+card.id);
  }
  installedSheets=sheets;
}
let installedSheets:Sheets={};
export function gameRows<T>(wing:WingContext,id:string):T[] {
  const fallback=(installedSheets[id]?.rows??[]) as T[];
  const live=wing.table<T>(id,fallback);
  return live?.length?live:fallback;
}

const feelKeys=['trailLife','hitStop','hitShake','slowScale','slowTime','saluteHold','heavyHitStop','heavyHitShake','hitShakeTime','finishHold'] as const;
type FeelKey=typeof feelKeys[number];
type Feel=Partial<Record<FeelKey,number>>;
let feelDefaults:Feel={};

/** Keep editor sliders live. Defaults come from the same boot package or tuning file. */
export function feel(wing:WingContext,key:FeelKey):number {
  return wing.tune(key,feelDefaults[key]);
}
type Boot={tables?:Sheets;tuning?:Feel};
let cachedPack:Boot|undefined;
async function readDocument(base:URL,file:string) {
  const response=await fetch(new URL(file,base));
  if(!response.ok) throw new Error('未能读取庙会配置 '+file);
  return response.json();
}
export async function loadData(wing:WingContext):Promise<void> {
  const ids=['runRules','arenas','heroes','firecrackers','waves','enemies','bosses','mechanisms','upgrades','passives',
    'recipes','evolvedFirecrackers','permanentUpgrades','previewOrders','saluteBlooms','strings','sounds','music','voices','credits'];
  const bundled=(globalThis as typeof globalThis & {__WING_INLINE_BOOT__?:Boot}).__WING_INLINE_BOOT__;
  const base=new URL('../',import.meta.url);
  let pack=bundled??cachedPack;
  if(!pack) {
    if(base.pathname.includes('/games-live/')) pack=await readDocument(base,'boot.json').catch(()=>undefined);
    else {
      // An embedded host can provide its live rows even when standalone files are unavailable.
      const [tables,sliders]=await Promise.all([
        readDocument(base,'tables.json').catch(()=>undefined),readDocument(base,'tuning.json').catch(()=>undefined)
      ]);
      pack={tables,tuning:sliders && Object.fromEntries(sliders.parameters.map((p:{key:string;value:number})=>[p.key,p.value]))};
    }
  }
  if(pack?.tables && pack.tuning) cachedPack=pack;
  const sheets:Sheets={};
  for(const id of ids) {
    const fallback=pack?.tables?.[id]?.rows??[];
    const live=wing.table(id,fallback);
    sheets[id]={rows:live?.length?live:fallback};
  }
  const values:Feel={};
  for(const key of feelKeys) {
    const fallback=pack?.tuning?.[key];
    const value=fallback??wing.tune(key);
    if(!Number.isFinite(value)) throw new Error('缺少手感参数 '+key);
    values[key]=value;
  }
  installTables(sheets);
  feelDefaults=values;
}

export function countWord(n:number,language:'zh'|'en'):string {
  if(language!=='zh' || n<1 || n>=100) return String(n);
  const digit=(i:number)=>'零一二三四五六七八九'[i];
  if(n<10) return digit(n);
  const tens=Math.floor(n/10);
  return (tens===1?'':digit(tens))+'十'+(n%10?digit(n%10):'');
}

/** `wing.text` for a count. English says one thing in the singular: a `strings` row
 * may carry `enOne`, used when `{n}` is 1 ("1 coin", "1 shot left"). */
export function countText(wing:WingContext,id:string,params:Record<string,string|number>):string {
  if(wing.language!=='en' || Number(params.n)!==1) return wing.text(id,params);
  const one=gameRows<{id:string;enOne?:string}>(wing,'strings').find(row=>row.id===id)?.enOne;
  return one?one.replace(/\{(\w+)\}/g,(whole,key:string)=>params[key]===undefined?whole:String(params[key])):wing.text(id,params);
}
