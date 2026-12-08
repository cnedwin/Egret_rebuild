import { authored } from './authored.ts';

interface TableSource {
    table<T>(id: string, defaults: T[]): readonly T[];
}

// Wing supplies edited rows in the studio. Node and the offline fallback use the same published tables.
function readCatalog(wing: TableSource = { table: (_id, defaults) => defaults }) {
    const tables = authored.tables;
    const playerStats = wing.table('playerStats', tables.playerStats.rows);
    const rules = wing.table('duelRules', tables.duelRules.rows);
    const moveRows = wing.table('playerMoves', tables.playerMoves.rows);
    const playerMoves = moveRows.map(move => ({
        ...move,
        nextLight: moveRows.find(child => child.after === move.id && child.kind === 'light')?.id ?? '',
        nextHeavy: moveRows.find(child => child.after === move.id && child.kind === 'heavy')?.id ?? ''
    }));
    const execution = playerMoves.find(move => move.kind === 'execution')!;
    const duelRules = rules.map(rule => ({
        ...rule,
        executionRange: execution.range,
        executionFrames: execution.windup + execution.active + execution.recovery,
        executionContact: execution.windup + 1
    }));
    const bosses = wing.table('bosses', tables.bosses.rows);
    const bossMoves = wing.table('bossMoves', tables.bossMoves.rows);
    const moveFamilies = wing.table('moveFamilies', tables.moveFamilies.rows);
    const bossPhases = wing.table('bossPhases', tables.bossPhases.rows);
    const arenas = wing.table('arenas', tables.arenas.rows);
    const strings = wing.table('strings', tables.strings.rows);
    const credits = wing.table('credits', tables.credits.rows);
    const inputFeel = wing.table('inputFeel', tables.inputFeel.rows);
    const touchButtons = wing.table('touchButtons', tables.touchButtons.rows);
    const floods = wing.table('floods', tables.floods.rows);
    const swordForms = wing.table('swordForms', tables.swordForms.rows).map(form => ({
        ...form,
        descZh: form.descZh.replaceAll('{value}', String(Math.abs(form.value))),
        descEn: form.descEn.replaceAll('{value}', String(Math.abs(form.value)))
    }));
    const choicePositions = wing.table('choicePositions', tables.choicePositions.rows);
    const rewards = wing.table('rewards', tables.rewards.rows);
    const music = wing.table('music', tables.music.rows);
    const soundCues = wing.table('soundCues', tables.soundCues.rows);

    return {
        playerStats, duelRules, playerMoves, bosses, bossMoves, moveFamilies,
        arenas, floods, swordForms, strings, credits, touchButtons, inputFeel, music, soundCues,
        choicePositions: [...choicePositions].sort((a, b) => a.index - b.index),
        bossPhases: bossPhases.map(phase => ({
            ...phase,
            moves: bossMoves.filter(move => move.bossId === phase.bossId && move.fromPhase <= phase.phase).map(move => move.id)
        })),
        rewards: rewards.map(reward => ({
            ...reward,
            forms: swordForms.filter(form => form.bossId === reward.bossId).map(form => form.id),
            nextBossId: bosses[bosses.findIndex(boss => boss.id === reward.bossId) + 1]?.id ?? ''
        }))
    };
}

export const catalog = readCatalog();

export function loadData(wing: TableSource) {
    Object.assign(catalog, readCatalog(wing));
}

export function offeredForms(bossId: string, seed: number) {
    const pool = rewardFor(bossId).forms;
    const count = catalog.choicePositions.length;
    if (pool.length <= count) return pool;
    // A larger pool still deals one card to each fold. Resuming a save repeats the same hand.
    const first = (seed >>> 0) % pool.length;
    return Array.from({ length: count }, (_, i) => pool[(first + i) % pool.length]);
}

export function sword(id: string) { return catalog.playerMoves.find(row => row.id === id); }
export function openingSword(kind: 'light' | 'heavy') {
    return catalog.playerMoves.find(move => move.kind === kind && !move.after)!;
}
export function enemyMove(id: string) { return catalog.bossMoves.find(row => row.id === id); }
export function phaseFor(bossId: string, phase = 1) {
  return catalog.bossPhases.find(row => row.bossId === bossId && row.phase === phase) ?? catalog.bossPhases[0];
}
export function windupFor(id: string, phase = 1, beat = 0) {
  const move = enemyMove(id);
  if (!move) return 0;
  if (move.beats?.[beat]) {
    const previous = move.beats[beat - 1];
    return previous ? move.beats[beat].frame - previous.frame - move.active : move.beats[0].frame - 1;
  }
  const owner = catalog.bosses.find(boss => boss.id === move.bossId)!;
  return move.windup + owner.windupOffset + phaseFor(owner.id, phase).windupDelta;
}

export function chargeBeatFrames(moveId:string,phase:number){
  const duration=windupFor(moveId,phase);
  return [Math.round(duration/3),Math.round(duration*2/3),duration-catalog.duelRules[0].parryWindow+1];
}
export function bossFor(id:string){return catalog.bosses.find(row=>row.id===id) ?? catalog.bosses[0];}
export function arenaFor(id:string){return catalog.arenas.find(row=>row.id===bossFor(id).arenaId) ?? catalog.arenas[0];}
export function floodForBoss(id:string){return catalog.floods.find(row=>row.bossId===id) ?? catalog.floods[0];}
export function rewardFor(id:string){return catalog.rewards.find(row=>row.bossId===id) ?? catalog.rewards[0];}
