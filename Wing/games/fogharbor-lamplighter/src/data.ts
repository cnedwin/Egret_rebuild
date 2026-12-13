import type { MusicMood, SfxRecipe } from '@egret/2d';
// A single editable content source. Rules and tests consume the same table rows as Wing.
interface Named { tourReturn?:boolean; atTicketDesk?:boolean; id: string; zh: string; en: string }
interface Asset extends Named { slot: string }
interface Rules {
  id:string; tourSeed:number;returnSeed:number;openingEnemy:string; tutorialDistance:number;
  duration:number; hp:number; walkSpeed:number; accelSeconds:number; brakeSeconds:number;
  heroRadius:number; contactGrace:number; hitFlash:number; knockback:number; pickRadius:number; absorbRadius:number;
  gemStartSpeed:number; gemTopSpeed:number; gemAcceleration:number; gemCap:number; levelBase:number; levelStep:number;
  slowSeconds:number; slowFactor:number; winBonus:number; weaponSlots:number; openingX:number; openingY:number; spawnMargin:number;
  lateLevelStart:number;lateLevelStep:number;
  passiveSlots:number; maxWalkSpeed:number; minCooldownFactor:number;
  foeCap:number; formationLaneHalfWidth:number; formationSpacing:number; netSpacing:number; bossEnrageFraction:number; formationReserveSeconds:number; formationTelegraph:number; formationSafeRadius:number;
  strongCap:number; eliteKnockback:number; bossKnockback:number;
  evolutionZoomAt:number; evolutionZoom:number; evolutionSlow:number; evolutionReleaseAt:number; evolutionEnd:number;
  chargeThreshold:number; chargeStrongRange:number; chargeWindup:number; chargeSweep:number; pressureRadius:number; galaxySeconds:number;
  coinChance:number; dropCellSize:number;
  reviveHpFraction:number;reviveProtection:number;reviveRadius:number;
}
export interface Enemy extends Asset {
  rank:'ordinary'|'elite'|'boss'; artWidth?:number;
  hp:number; speed:number; damage:number; xp:number; radius:number; telegraph:number; behaviorId:string;
  flankDegrees?:number; closeRange?:number; interval?:number; windup?:number; dashSpeed?:number;
  dashDuration?:number; shellSeconds?:number; amplitude?:number; period?:number;
  shotSpeed?:number; shotRange?:number; shotRadius?:number;
}
export interface EncounterMove extends Named {
  kind:'claw'|'ram'|'hollow'|'lanes'|'sweep'|'breath'|'roll'; hintZh:string; hintEn:string;
  windup:number; active:number; distance:number; width:number; gap:number; angle:number;
  radius:number; startRadius:number; recover:number;
}
export interface Encounter extends Named {
  enemy:string; rank:'elite'|'boss'; at:number; warningAt:number; spawnAngle:number; spawnDistance:number;
  appearance:number; bagId:string; interval:number; enragedInterval:number; weakMultiplier:number;
  hintZh:string; hintEn:string; fallZh:string; fallEn:string; moves:EncounterMove[];
}
export interface Wave extends Named { start:number; rate:number; cap:number; pattern:string[]; formationAt?:number }
export interface FormationSlot {
  id:string; x:number; y:number;
  enemy:string; facing:number;
}
export interface Weapon extends Asset {
  sound:string;
  kind:'chain'|'ring'|'return'|'orbit'|'pierce'|'fan'|'mark'|'net'; range:number; jumpRange:number;
  draftPriority?:number; behaviorZh:string; behaviorEn:string; countZh:string; countEn:string;
  speed?:number; radius?:number; turnsPerSecond?:number; spreadDegrees?:number; delay?:number;
  cellSize?:number; duration?:number; interval?:number;
}
export interface WeaponLevel { id:string; weapon:string; level:number; damage:number; cooldown:number; targets:number; extraRadius:number }
export interface Evolution extends Asset {
  weapon:string; passive:string; 
  damage:number; cooldown:number; range:number; targets:number; pierce:number; radius:number;
  secondRadius:number; interval:number; duration:number; lanes:number; laneSpacing:number;
  firstDamage:number; strongDamage:number; chargeSeconds:number;
}
export interface Passive extends Asset {
  draftPriority?:number;
  stat:'range'|'area'|'speed'|'regen'|'armor'|'damage'|'cooldown'|'pickup'; amount:number;
  maxRank:number; unit:'percent'|'flat'|'perSecond'; attributeZh:string; attributeEn:string;
}
export interface Upgrade extends Asset {
  kind:'weapon'|'passive'|'heal'|'coins'|'regen'; amount?:number; seconds?:number; effectZh?:string; effectEn?:string;
}
export interface MetaUpgrade extends Asset {
  stat:'hp'|'speed'|'damage'|'cooldown'|'armor'|'pickup'|'xp'|'regen'; amount:number; basePrice:number; maxRank:number;
  unit:'flat'|'percent'|'perSecond'; statZh:string; statEn:string;
}

export function supplyDescription(card:Upgrade, language:'zh'|'en',count=1):string {
  const description = language==='zh' ? card.effectZh : card.effectEn;
  const amount=(card.amount??0)*(card.kind==='regen'?1:count);
  return (description ?? '').replace('{n}',String(amount)).replace('{s}',String((card.seconds??0)*count));
}
export interface Character extends Asset {
  starter:string;price:number;bonusJump:number;bonusArea:number;movingBonus:number;movingDelay:number;
  roleZh:string;roleEn:string;talentZh:string;talentEn:string;
}
export interface HarborMap extends Named {
  stepSound:string;washColor:number;washAlpha:number;
  width:number;height:number;sky:string;floor:string;expandEvery:number;expandWidth:number;expandHeight:number;rings:number;
  price:number;spawnRotation:number;chart:string;music:string;routeZh:string;routeEn:string;
  leadingSides:('west'|'east'|'north'|'south')[];
}
export interface Landmark extends Asset {artWidth:number;artOffsetY:number;map:string;x:number;y:number;radius:number;ring:number;chartPin:[number,number]}
interface Contents {
  soundEffects:{id:string;recipe:SfxRecipe}[];
  scores:{id:string;mood:MusicMood;tempo:number;seed:number;intensity:number;slot?:string}[];
  input:{stickRadius:number;stickDeadZone:number}; draftPriority:string[];
  rules:Rules;map:HarborMap;maps:HarborMap[];character:Character;characters:Character[];
  landmarks:Landmark[];allLandmarks:Landmark[];
  moth:Enemy; enemies:Enemy[]; waves:Wave[]; formationSlots:FormationSlot[]; encounters:Encounter[];
  weapons:Weapon[]; weaponLevels:WeaponLevel[]; passives:Passive[]; upgrades:Upgrade[]; evolutions:Evolution[]; voiceLines:Asset[];
  pickups:(Asset & {size:number;value:number;kind:'xp'|'coins'})[];
  metaUpgrades:MetaUpgrade[];
}
export const data = {} as Contents;
export function characterFor(id:string):Character {
  return data.character?.id===id?data.character:data.characters.find(c=>c.id===id)??data.characters[0];
}
export function bindVoyage(characterId:string,mapId:string):void {
  // Re-read the catalog here, including when Wing reloads an edited table with the same IDs.
  data.character=data.characters.find(c=>c.id===characterId)??data.characters[0];
  data.map=data.maps.find(m=>m.id===mapId)??data.maps[0];
  data.landmarks=data.allLandmarks.filter(p=>p.map===data.map.id);
}
const levelsByWeapon = new Map<string, Map<number, WeaponLevel>>();
const enemiesById = new Map<string,Enemy>();
const evolutionsByWeapon = new Map<string,Evolution>();
export function evolutionFor(weapon:string) { return evolutionsByWeapon.get(weapon); }
export function enemyOf(id?:string):Enemy { return enemiesById.get(id ?? data.rules.openingEnemy) ?? data.moth; }

export interface Catalog {
  tables:Record<string,{rows:unknown[]}>;
  tuning:Record<string,number>;
}
interface ContentHooks {
  table<Row>(id:string, fallback:Row[]):Row[];
  tune(key:string, fallback:number):number;
}
export function loadData(wing:ContentHooks, defaults:Catalog):void {
  function table<T>(key:string):T[] {
    const fallback=(defaults.tables[key]?.rows ?? []) as T[];
    let rows:T[];
    try {rows=wing.table(key,fallback);} catch {rows=fallback;}
    if (!rows?.length && !fallback.length) throw new Error('Missing game table: '+key);
    return rows?.length ? rows : fallback;
  }
  function tune(key:string):number {
    const fallback=defaults.tuning[key];
    let value:number;
    try {value=wing.tune(key,fallback) ?? fallback;} catch {value=fallback;}
    if (!Number.isFinite(value)) throw new Error('Missing tuning value: '+key);
    return value;
  }
  data.rules={...table<Rules>('runRules')[0],walkSpeed:tune('walkSpeed'),pickRadius:tune('pickRadius')};
  data.input={stickRadius:tune('stickRadius'),stickDeadZone:tune('stickDeadZone')};
  data.soundEffects=table('soundEffects');
  data.scores=table('scores');
  data.maps=table<HarborMap>('maps');data.characters=table<Character>('characters');
  data.allLandmarks=table<Landmark>('landmarks');
  bindVoyage(data.character?.id ?? data.characters[0].id, data.map?.id ?? data.maps[0].id);
  data.enemies = table<Enemy>('enemies');
  enemiesById.clear();
  for (const enemy of data.enemies) enemiesById.set(enemy.id,enemy);
  data.moth = enemiesById.get(data.rules.openingEnemy) ?? data.enemies[0];
  data.waves = table<Contents['waves'][number]>('waves').slice().sort((a,b) => a.start-b.start);
  data.formationSlots = table<FormationSlot>('formationSlots');
  for (const wave of data.waves) {
    if (!wave.pattern.length || wave.pattern.some(id=>!enemiesById.has(id)))
      throw new Error('Wave has an invalid enemy pattern: ' + wave.id);
  }
  if (data.formationSlots.some(slot=>!enemiesById.has(slot.enemy)) ||
      new Set(data.formationSlots.map(slot=>slot.id)).size !== data.formationSlots.length)
    throw new Error('Invalid formation enemy or duplicate formation slot ID');
  data.weapons = table<Weapon>('weapons');
  data.weaponLevels = table<WeaponLevel>('weaponLevels');
  data.passives = table<Passive>('passives');
  const equipmentCards:Upgrade[]=[
    ...data.weapons.map(row=>({...row,kind:'weapon' as const})),
    ...data.passives.map(row=>({...row,kind:'passive' as const}))
  ];
  data.upgrades=[...equipmentCards,...table<Upgrade>('upgrades')];
  data.draftPriority=[...data.weapons,...data.passives].sort((a,b)=>
    (a.draftPriority??Infinity)-(b.draftPriority??Infinity)).map(row=>row.id);
  data.metaUpgrades = table<MetaUpgrade>('metaUpgrades');
  data.evolutions = table<Evolution>('evolutions');
  data.voiceLines = table<Asset>('voiceLines');
  evolutionsByWeapon.clear();
  for (const row of data.evolutions) {
    const weapon=data.weapons.find(w=>w.id===row.weapon);
    if (!weapon || !data.passives.some(p=>p.id===row.passive) || evolutionsByWeapon.has(row.weapon))
      throw new Error('Invalid evolution recipe: '+row.id);
    evolutionsByWeapon.set(row.weapon,row);
  }
  data.pickups = table<Contents['pickups'][number]>('pickups');
  const xpDrops=data.pickups.filter(p=>p.kind==='xp');
  if(!xpDrops.some(p=>p.value===1) || xpDrops.some(p=>!Number.isSafeInteger(p.value) || p.value<1))
    throw new Error('Experience denominations must be positive integers and include one point');
  if(!(data.rules.coinChance>=0 && data.rules.coinChance<=1) || !Number.isFinite(data.rules.dropCellSize) || data.rules.dropCellSize<=0)
    throw new Error('Invalid ordinary coin chance or pickup cell size');
  data.encounters = table<Encounter>('encounters').slice().sort((a,b)=>a.at-b.at);
  for(const e of data.encounters) {
    if(enemiesById.get(e.enemy)?.rank!==e.rank || !e.moves.length)
      throw new Error('Encounter needs a matching enemy and attack sequence: '+e.id);
    const purse=data.pickups.find(p=>p.id===e.bagId);
    if(purse?.kind!=='coins')
      throw new Error('Encounter purse is missing: '+e.id);
  }
  if (new Set(data.upgrades.map(card => card.id)).size !== data.upgrades.length)
    throw new Error('Upgrade IDs must be unique');
  if (data.upgrades.filter(card => card.kind !== 'weapon' && card.kind !== 'passive').length < 3)
    throw new Error('Three distinct supplies are needed when all equipment is capped');
  levelsByWeapon.clear();
  for (const weapon of data.weapons) {
    const levels = new Map<number, WeaponLevel>();
    const rows = data.weaponLevels.filter(row => row.weapon === weapon.id);
    for (const row of rows) levels.set(row.level, row);
    if (!levels.size || levels.size !== rows.length || [...levels.keys()].some(rank =>
      !Number.isInteger(rank) || rank < 1 || rank > levels.size))
      throw new Error('Weapon ranks must be consecutive from 1: ' + weapon.id);
    levelsByWeapon.set(weapon.id,levels);
  }
  for (const card of data.upgrades) {
    if (card.kind === 'weapon' && !levelsByWeapon.has(card.id)) throw new Error('Unknown card weapon: ' + card.id);
    if (card.kind === 'passive' && !data.passives.some(p => p.id === card.id)) throw new Error('Unknown card item: ' + card.id);
  }
  for(const c of data.characters)if(!data.weapons.some(w=>w.id===c.starter))
    throw new Error('Unknown starting weapon: '+c.starter);
  if(data.allLandmarks.some(p=>!data.maps.some(m=>m.id===p.map && p.ring>=1 && p.ring<=m.rings)))
    throw new Error('Landmark must name a playable map and ring');
  for(const m of data.maps){
    if(![0,90,180,270].includes(m.spawnRotation))throw new Error('Map rotation must be a quarter turn');
    if(!m.leadingSides.every(side=>['west','east','north','south'].includes(side)))throw new Error('Unknown tide gate');
  }
  for(const group of [data.maps,data.characters]) {
    if(new Set(group.map(row=>row.id)).size!==group.length || group.some(row=>!Number.isSafeInteger(row.price)||row.price<0))
      throw new Error('Unlocks need unique IDs and nonnegative whole prices');
  }
}
export function weaponLevel(id:string, level:number) {
  return levelsByWeapon.get(id)?.get(level);
}

export function maxWeaponLevel(id:string):number {
  return levelsByWeapon.get(id)?.size ?? 0;
}
export function pairedItem(id:string):string|undefined {
  return evolutionFor(id)?.passive;
}
