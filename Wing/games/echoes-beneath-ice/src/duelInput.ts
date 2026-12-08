export interface CombatInput {
    x?: number;
    z?: number;
    light?: boolean;
    heavy?: boolean;
    dodge?: boolean;
    guard?: boolean;
    ultimate?: boolean;
    execute?: boolean;
}
export interface CombatEvent {
    kind: 'light' | 'heavy' | 'dodge' | 'guard' | 'block' | 'stumble' | 'hit' | 'hurt' | 'miss' | 'deny' | 'telegraph' | 'chargeBeat' | 'bossStrike' | 'win' | 'lose' | 'parry' | 'riposte' | 'break' | 'rise' | 'phaseBreak' | 'phaseRise' | 'floodWarn' | 'floodSurge' | 'floodHit' | 'ultimate' | 'execution' | 'executeHit' | 'executeEnd' | 'reward' | 'pithQi';
    move?: string;
    amount?: number;
    formGain?: { id:string; amount:number };
    qiGain?: { base: number; bonus: number };
    shortage?: 'stamina'|'qi';
    /** 桨尖落冰的世界坐标，在有效段开始时锁定。 */
    tap?: { x: number; z: number; beat: number };
}
