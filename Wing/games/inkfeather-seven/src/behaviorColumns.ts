/** Validate the columns used by each combat behavior while the Wing tables load. */
import type { Boss, Evolution, FoeBehavior, Species, Weapon } from './content.ts';

const weaponColumns: Record<Weapon['behavior'], string[]> = {
  brush: ['arc'],
  dart: ['shots', 'speed', 'lifetime'],
  vortex: ['radius', 'interval', 'ticks'],
  chain: ['jumps', 'jumpRange', 'retention'],
  gust: ['arc', 'knockback'],
  seven: ['segmentSeconds', 'strokeWidth']
};
const cast = ['castRange', 'tell', 'range', 'attackEvery', 'recovery'];
const enemyColumns: Record<FoeBehavior, string[]> = {
  ant: ['reach'], hound: [...cast, 'reach', 'rushSpeed'], guard: [...cast, 'armor', 'rearArc'],
  archer: [...cast, 'projectileRadius', 'projectileSpeed', 'keepAway'], burst: ['reach', 'tell', 'range'],
  elite: [...cast, 'width', 'offset'], reed: [], eave: [], abyss: []
};
const fan = ['spread', 'fanShots', 'projectileSpeed', 'projectileRadius'];
const bossColumns: Record<string, string[]> = {
  reed: ['secondaryTell', 'width'], eave: ['secondaryTell', 'radius', ...fan],
  abyss: ['radius', 'width', 'gap', 'fanTell', ...fan]
};
const evolutionColumns: Partial<Record<Weapon['behavior'], string[]>> = {
  brush: ['arc', 'returnDelay', 'returnFactor'], dart: ['shots', 'pierces', 'pierceFactor'],
  vortex: ['radiusFactor', 'ticks', 'pull'], chain: ['jumps', 'retention', 'splashRadius', 'splashFactor']
};

function invalid(table: string, id: string, column: string): never {
  throw Error('Invalid Wing table column ' + table + '/' + id + '/' + column);
}
function numbers(table: string, id: string, source: object, columns: string[], prefix = ''): void {
  for (const column of columns) {
    const value = Reflect.get(source, column);
    if (!Number.isFinite(value)) invalid(table, id, prefix + column);
  }
}
export function validateBehaviorColumns(weapons: Weapon[], enemies: Species[], bosses: Boss[], evolutions: Evolution[]): void {
  for (const w of weapons) {
    if (!Object.hasOwn(weaponColumns, w.behavior)) invalid('weapons', w.id, 'behavior');
    numbers('weapons', w.id, w, ['damage', 'range', 'cooldown', 'minLevel', 'strongPriority', 'casualPriority', ...weaponColumns[w.behavior]]);
    if (w.behavior === 'seven') {
      if (!Array.isArray(w.path) || w.path.length !== 3) invalid('weapons', w.id, 'path');
      for (const [i, point] of w.path.entries()) {
        if (!point) invalid('weapons', w.id, 'path.' + i);
        numbers('weapons', w.id, point, ['x', 'z'], 'path.' + i + '.');
      }
    }
  }
  for (const e of enemies) {
    if (!Object.hasOwn(enemyColumns, e.behavior)) invalid('enemies', e.id, 'behavior');
    numbers('enemies', e.id, e, ['hp', 'speed', 'damage', 'xp', ...enemyColumns[e.behavior]]);
  }
  for (const b of bosses) {
    const enemy = enemies.find(e => e.id === b.enemy);
    if (!enemy || !Object.hasOwn(bossColumns, enemy.behavior)) invalid('bosses', b.id, 'enemy');
    numbers('bosses', b.id, b, ['second', 'phaseAt', 'tell', 'attackEvery', 'recovery', 'castRange', 'length', ...bossColumns[enemy.behavior]]);
  }
  for (const e of evolutions) {
    const main = weapons.find(w => w.id === e.main);
    if (!main) invalid('evolutions', e.id, 'main');
    const columns = evolutionColumns[main.behavior];
    if (!columns) invalid('evolutions', e.id, 'main');
    if (!e.params) invalid('evolutions', e.id, 'params');
    numbers('evolutions', e.id, e.params, columns, 'params.');
  }
}
