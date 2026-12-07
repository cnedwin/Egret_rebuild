import { rowsOf } from './content.ts';
import type { WingContext } from '@egret/wing/runtime';
import type { Level } from './rules.ts';

/** Validate fixed endpoint positions before exposing the editable table to a scene. */
function copyPortals(level:Level): [number,number][] {
  const pairs=level.portals ?? [];
  if (!Array.isArray(pairs) || pairs.length>2) throw new Error('潮门须为零至两对：'+level.id);
  if (!pairs.length) return [];
  const used=new Set([
    ...level.sources.map(s=>s.cell),...level.targets.map(t=>t.cell),
    ...level.mirrors.map(m=>m.cell),...level.walls,...(level.stones ?? []),
    ...level.sockets,...(level.prismSockets ?? []),...(level.filters ?? []).map(f=>f.cell)
  ]);
  return pairs.map((pair,index): [number,number]=>{
    if (!Array.isArray(pair) || pair.length!==2) throw new Error('潮门须有两个端点：'+level.id+' / '+(index+1));
    for (const cell of pair) {
      if (!Number.isInteger(cell) || cell<0 || cell>=level.size*level.size || used.has(cell)) {
        throw new Error('潮门格号重叠或越界：'+level.id+' / '+cell);
      }
      used.add(cell);
    }
    return [pair[0],pair[1]];
  });
}

/** The Wing boot payload carries tables.json in both the editor and the exported game. */
export function loadLevels(wing: WingContext): Level[] {
  const rows = rowsOf<Level>(wing,'levels');
  if (!rows.length) throw new Error('关卡表为空：tables.json / levels');

  const chapters = rowsOf<{ id: string; order: number }>(wing,'chapters');
  const chapterOrder = new Map(chapters.map(chapter => [chapter.id, chapter.order]));
  return rows.map(level => ({
    ...level,
    panel: level.panel || level.id,
    sources: level.sources.map(source => ({ ...source })),
    targets: level.targets.map(target => ({ ...target })),
    mirrors: level.mirrors.map(mirror => ({ ...mirror })),
    sockets: [...level.sockets],
    prismSockets: [...(level.prismSockets ?? [])],
    walls: [...level.walls],
    filters: (level.filters ?? []).map(filter => ({...filter})),
    portals: copyPortals(level),
    stones: [...(level.stones ?? [])],
    rails: (level.rails ?? []).map(([a, b]): [number, number] => [a, b]),
  })).sort((a, b) => (chapterOrder.get(a.chapter) ?? 1000) - (chapterOrder.get(b.chapter) ?? 1000)
    || a.order - b.order);
}
