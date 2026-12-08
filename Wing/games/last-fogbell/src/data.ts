import {catalog} from './sim/catalog.ts';
const {tables} = catalog;
export const content = {
  streetRules: tables.streetRules.rows.find(row=>row.id==='standard')!,
  salvager: tables.salvagers.rows[0],
  maps: tables.maps.rows,
  weapons: tables.weapons.rows,
  upgrades: tables.upgrades.rows,
  map: tables.maps.rows[0],
  exits: tables.exits.rows,
  weapon: tables.weapons.rows[0],
  enemies: tables.enemies.rows,
  loot: tables.loot.rows,
  containers: tables.containers.rows
};
/** Wing 表可替换地图、班表和各项配置。规则与场景都读取同一份运行时数据。 */
export function loadData(wing: {
  table<T>(key: string, fallback: T[]): T[];
}) {
  const rows = <K extends keyof typeof tables>(key: K) => wing.table(key, tables[key].rows as (typeof tables)[K]['rows'][number][]) as (typeof tables)[K]['rows'];
  Object.assign(content, {
    streetRules: rows('streetRules').find(row=>row.id==='standard')!,
    salvager: rows('salvagers')[0],
    maps: rows('maps'), weapons: rows('weapons'), upgrades: rows('upgrades'),
    exits: rows('exits'),

    enemies: rows('enemies'),
    loot: rows('loot'),
    containers: rows('containers')
  });
  useDistrictKit(content.maps[0].id,content.weapons[0].id);
}
export function lootKind(id: string) {
  return content.loot.find(entry => entry.id === id)!;
}
export function containerKind(id: string) {
  return content.containers.find(entry => entry.id === id)!;
}

/** The picture a slot ships with: the opaque families (backgrounds, maps, blueprints and gun plates) are JPEGs. */
export function packagedArt(id:string) {
  return 'assets/'+id+(/^(?:bg|map|upgrade|weapon)-/.test(id)?'.jpg':'.png');
}

export function enemyKind(id:string) {
  return content.enemies.find(row=>row.id===id) ?? content.enemies[0];
}

export function useDistrictKit(district:string,weapon:string){
  content.map=content.maps.find(m=>m.id===district)??content.maps[0];
  content.weapon=content.weapons.find(w=>w.id===weapon)??content.weapons[0];
}
