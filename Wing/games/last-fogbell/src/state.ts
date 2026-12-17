import {content} from './data.ts';
// 单一可序列化的游戏状态。坐标以米计，朝向为 atan2(东向, 南向) 的弧度。
export interface Spot {
  x: number;
  z: number;
}
export interface Item {
  id: string;
  kind: string;
  col: number;
  row: number;
  w: number;
  h: number;
  grams: number;
  origin: string;
}
export interface Crate extends Spot {
  id: string;
  carrierId?: string;
  kind: string;
  opened: boolean;
  openedAt?:number;
  items: Item[];
}
export interface Guard extends Spot {
  id: string;
  kind: string;
  angle: number;
  hp: number;
  mode: string;
  windup: number;
  cooldown: number;
  lastCall: number;
  lastSeen: number;
  awareness: number;
  memory: Spot;
  approach?: Spot;
  aimAngle?: number;
  swingCount?:number;
  pulse?:boolean;
  pauseUntil?: number;
  route: Spot[];
  waypoint: number;
  searchTime: number;
}
export interface Input {
  moveX?: number;
  moveZ?: number;
  aimX?: number;
  aimZ?: number;
  fareExitId?: string;
  cableExitId?: string;
  fire?: boolean;
  reload?: boolean;
  roll?: boolean;
  crouch?: boolean;
  interact?: boolean;
  insure?: boolean;
  toggleAuto?: boolean;
  use?: boolean;
  itemId?: string;
  arrange?: { col:number; row:number; rotate?:boolean };
  drop?:boolean;
}
export type TakeSource = Readonly<Pick<Crate, 'id' | 'kind' | 'x' | 'z' | 'opened'>>;
export interface SimEvent extends Spot {
  type: string;
  reach?:number;
  takeSource?: TakeSource;
  id?: string;
  kind?: string;
}
export interface Receipt {
  runId:number;
  district:string;
  exitId:string;
  outcome:'won'|'lost';
  reason:string;
  cols:number;
  rows:number;
  insuredId:string;
  paidItems:Item[];
  warehouseDelta:Record<string,number>;
}
export function createState() {
  const district=content.maps[0], gun=content.weapons[0], hero=content.salvager;
  return {
    active: false,
    outcome: 'playing' as 'playing' | 'won' | 'lost',
    reason: '',
    seed: 1,
    runId: 0,
    player: { ...district.spawn, angle: Math.PI, hp: hero.hp },
    vx: 0,
    vz: 0,
    stepDistance: 0,
    stance: 'walk',
    crouched: false,
    rollAge: 1,
    rollCooldown: 0,
    rollDir: { x: 0, z: -1 },
    elapsed: 0,
    remainingSeconds: district.seconds,
    secondsFraction: 0,
    pendingInput: {} as Input,
    magazineRounds: gun.clip,
    reserveRounds: hero.supply,
    autoFire: true,
    fireCooldown: 0,
    reloadLeft: 0,
    guards: [] as Guard[],
    crates: [] as Crate[],
    litThreatId: '',
    guardAlert: 'patrol',
    openExitId: '',
    guidedExitId:'',
    trackWeight:false,
    authorizedExitId: '',
    cableExitId: '',
    rallyExitId: '',
    lastBell: '',
    searchId: '',
    searchProgress: 0,
    nearbyCrateId: '',
    bag: [] as Item[],
    insured: null as Item | null,
    carriedGrams: 0,
    selectedDistrictId:district.id, selectedWeaponId:gun.id, weaponId:gun.id,
    fieldGear:{armor:0,cols:hero.cols,rows:hero.rows,capacity:hero.capacity},
    currentDistrictId: district.id,
    installedUpgradeIds: [] as string[],
    unlockedDistrictIds: [district.id],
    districtWins: {} as Record<string, number>,
    heartInstalled: false,
    weightTakenAt:-1,
    quietKeeperId:'',
    totalRecoveredGrams:0,
    benchReceipt:false,
    trackSalvage:false,
    warehouse: {} as Record<string, number>,
    stockItems: [] as Item[],
    loadout: [] as Item[],
    bundleSerial: 0,
    lastNewGrams: 0,
    lastNewCount: 0,
    lastManifest: [] as Item[],
    lastReceipt:null as Receipt|null,
    lastRecoveredGrams: 0,
    record: { runs: 0, wins: 0, best: 0 },
    kills: 0,
    shots: 0,
    hits: 0,
    tutorialStep: 0,
    firstPickupComplete:false,
    bandageLeft: 0,
    bandageId: '',
  };
}
export type GameState = ReturnType<typeof createState>;
export const state = createState();
export function report(s = state): Record<string, unknown> {
  return {
    remainingSeconds: s.remainingSeconds,
    stance: s.stance,
    playerX:s.player.x,playerZ:s.player.z,aimAngle:s.player.angle,
    reserveRounds:s.reserveRounds,reloadLeft:s.reloadLeft,autoFire:s.autoFire,
    litThreatId: s.litThreatId,
    magazineRounds: s.magazineRounds,
    guardAlert: s.guardAlert,
    carriedGrams: s.carriedGrams,
    packedItems:s.bag.length,stagedItems:s.loadout.length,lastNewGrams:s.lastNewGrams,
    insuredItemId: s.insured?.id ?? '',
    openExitId: s.openExitId,
    cableExitId:s.cableExitId,searchId:s.searchId,searchProgress:s.searchProgress,
    rallyExitId: s.rallyExitId,
    lastRecoveredGrams: s.lastRecoveredGrams,
    outcome: s.outcome,
    district:s.currentDistrictId,weapon:s.weaponId,armor:s.fieldGear.armor,capacity:s.fieldGear.capacity,
    hp: s.player.hp,
    shots: s.shots,
    hits: s.hits,
    kills: s.kills,
    tutorialStep: s.tutorialStep,
    accessibleDistrictCount: s.unlockedDistrictIds.length,
    installedUpgradeCount: s.installedUpgradeIds.length,
    runId:s.runId,
    carryingWeight:s.bag.some(i=>i.kind==='heart'),
    manifestHasWeight:s.lastManifest.some(i=>i.kind==='heart'),
    heartInstalled: s.heartInstalled
  };
}
