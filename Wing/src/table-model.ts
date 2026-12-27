// SPDX-License-Identifier: Apache-2.0
// Preserve the game's JSON structure. Cell identities are tuples, never executable paths.
export type Row = Record<string, any>;
export type Column = {
  label?: string;
  unit?: string;
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  readOnly?: boolean;
  onlyWhen?: Record<string, Cell['value'] | Cell['value'][]>;
};
export type Table = Row[] | { label?: string; rows: Row[]; columns?: Record<string, Column> };
export type Tables = Record<string, Table>;
export type Part = string | number;
export type Cell = {
  value: number | string | boolean;
  path: Part[];
  label: string;
  description: string;
  locked: boolean;
};
export type Draft = {
  base: Tables;
  source: Tables;
  edits: Record<string, string>;
  additions: { table: string; label: string }[];
};
const labels: Record<string, string> = {
  elem: '元素',
  hits: '命中次数',
  pierce: '穿透',
  block: '格挡',
  counter: '反击',
  chill: '寒意',
  growth: '成长',
  multiplier: '倍率',
  amount: '数量',
  energy: '能量',
  width: '宽度',
  height: '高度',
  size: '大小',
  direction: '方向',
  facing: '朝向',
  rank: '级别',
  order: '顺序',
  offset: '偏移',
  targets: '目标数',
  col: '列',
  row: '行',
  tier: '阶级',
  xp: '经验',
  intensity: '强度',
  arc: '弧度',
  angle: '角度',
  minDistance: '最短距离',
  maxDistance: '最远距离',
  minLevel: '最低等级',
  maxRank: '最高级别',
  cap: '上限',
  reach: '触及范围',
  fee: '费用',
  seed: '种子',
  hp: '生命值',
  maxHp: '生命上限',
  stamina: '体力',
  qi: '气力',
  damage: '伤害',
  speed: '速度',
  count: '数量',
  cooldown: '冷却时间',
  attack: '攻击',
  armor: '护甲',
  power: '威力',
  chance: '概率',
  rate: '比率',
  crit: '暴击',
  range: '射程',
  score: '分数',
  price: '价格',
  reward: '奖励',
  bounty: '赏金',
  cost: '消耗',
  value: '数值',
  gold: '金币',
  coins: '金币',
  heal: '回复',
  weight: '权重',
  duration: '持续时间',
  interval: '间隔',
  time: '时间',
  level: '等级',
  reload: '装填时间',
  windup: '前摇',
  recovery: '后摇',
  name: '名称',
  nameZh: '中文名',
  nameEn: '英文名',
  en: '英文',
  zh: '中文',
  id: '标识',
  number: '编号',
  valueMs: '时长',
  seconds: '时长',
  stack: '层数',
  distance: '距离',
  wave: '波次',
  radius: '半径',
  delay: '延迟',
  x: '横坐标',
  y: '纵坐标',
  z: '深度'
};
export const rowsOf = (table?: Table): Row[] => (Array.isArray(table) ? table : (table?.rows ?? []));
export const tableName = (name: string, table: Table) =>
  !Array.isArray(table) && table?.label ? String(table.label) : name;
export const rowName = (row: Row, i: number) =>
  String(row?.nameZh ?? row?.zh ?? row?.name ?? row?.title ?? row?.id ?? '第 ' + (i + 1) + ' 行').slice(0, 70);
export const cellKey = (name: string, index: number, path: Part[]) => JSON.stringify([name, index, ...path]);
export function mergeDiscovered(tables: Tables, name: string, rows: Row[]): Tables {
  if (!name || Object.hasOwn(tables, name) || !Array.isArray(rows)) return tables;
  return { ...tables, [name]: { label: name, rows } };
}

export function appendRow(tables: Tables, name: string, from = rowsOf(tables[name]).at(-1)): Tables {
  const table = tables[name],
    rows = rowsOf(table);
  const next = structuredClone(from);
  if (!next || typeof next !== 'object' || Array.isArray(next)) throw Error('请选择对象行');
  if (Object.hasOwn(next, 'id')) {
    const ids = new Set(rows.map(row => row?.id));
    let n = rows.length + 1;
    const numeric = typeof next.id === 'number';
    while (ids.has(numeric ? n : name + '_' + n)) n++;
    next.id = numeric ? n : name + '_' + n;
  }
  const added = [...rows, next];
  return { ...tables, [name]: Array.isArray(table) ? added : { ...table, rows: added } };
}

export function columnSpec(table: Table | undefined, path: Part[]): Column {
  const key = path[0];
  if (!table || Array.isArray(table) || typeof key !== 'string' || !Object.hasOwn(table.columns ?? {}, key)) return {};
  const col = table.columns?.[key];
  if (!col || typeof col !== 'object') return {};
  return path.length === 1 ? col : { readOnly: col.readOnly, onlyWhen: col.onlyWhen };
}
// Match plain row values only. Table metadata never supplies code or expressions.
export function canEdit(row: Row, spec: Column) {
  const when = spec.onlyWhen;
  return (
    spec.readOnly !== true &&
    (when === undefined ||
      (!!row &&
        !!when &&
        typeof when === 'object' &&
        !Array.isArray(when) &&
        Object.entries(when).every(
          ([key, value]) =>
            Object.hasOwn(row, key) && (Array.isArray(value) ? value.includes(row[key]) : row[key] === value)
        )))
  );
}
function fieldLabel(table: Table | undefined, path: Part[]) {
  const spec = columnSpec(table, path);
  const key = String([...path].reverse().find(p => typeof p === 'string') ?? '');
  const match = key.match(/(Ms|Seconds|Frames|Percent)$/);
  const clean = match ? key.slice(0, -match[0].length) : key;
  const label = typeof spec.label === 'string' ? spec.label : Object.hasOwn(labels, clean) ? labels[clean] : clean;
  const unit =
    typeof spec.unit === 'string'
      ? spec.unit
      : ({ Ms: '毫秒', Seconds: '秒', Frames: '帧', Percent: '%' } as Record<string, string>)[match?.[0] ?? ''];
  return [label, unit].filter(Boolean).join(' · ') || path.join('.');
}
export function fields(row: Row, table?: Table): Cell[] {
  const result: Cell[] = [];
  const visit = (value: unknown, path: Part[]) => {
    if (value === null) return;
    if (typeof value === 'object') {
      for (const [key, child] of Object.entries(value))
        visit(child, [...path, Array.isArray(value) ? Number(key) : key]);
    } else if (path.length && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')) {
      const col = columnSpec(table, path);
      result.push({
        value,
        path,
        label: fieldLabel(table, path),
        description: typeof col.description === 'string' ? col.description : '',
        locked: path.at(-1) === 'id' || !canEdit(row, col)
      });
    }
  };
  visit(row, []);
  return result;
}

function parse(raw: string, before: Cell['value'], spec: Column) {
  if (typeof before === 'boolean') return ['true', 'false'].includes(raw) ? raw === 'true' : undefined;
  if (typeof before === 'string') return raw;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim())) return;
  const n = Number(raw);
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return;
  if ((typeof spec.min === 'number' && n < spec.min) || (typeof spec.max === 'number' && n > spec.max)) return;
  if (typeof spec.step === 'number' && spec.step > 0) {
    const steps = (n - (typeof spec.min === 'number' ? spec.min : 0)) / spec.step;
    if (!Number.isFinite(steps) || Math.abs(steps - Math.round(steps)) > 1e-8) return;
  }
  return n;
}

export function materialize(source: Tables, edits: Record<string, string>) {
  const changes: { key: string; label: string; before: Cell['value']; after: Cell['value'] }[] = [];
  const errors: { key: string; label: string }[] = [];
  // Copy only touched sheets and rows. A keystroke should not clone unrelated level and formation data.
  const tables = Object.keys(edits).length ? { ...source } : source;
  for (const [key, raw] of Object.entries(edits)) {
    const [name, index, ...path] = JSON.parse(key);
    if (
      !Object.hasOwn(tables, name) ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      !path.length ||
      path.at(-1) === 'id'
    )
      throw Error('无效单元格');
    const table = source[name];
    const spec = columnSpec(table, path);
    const row = rowsOf(table)[index];
    if (!canEdit(row, spec)) throw Error('此列只读');
    let owner: any = row;
    for (const part of path) {
      if (
        !owner ||
        typeof owner !== 'object' ||
        !Object.hasOwn(owner, part) ||
        (Array.isArray(owner) ? !Number.isInteger(part) : typeof part !== 'string')
      )
        throw Error('配表已变化');
      if (typeof owner[part] === 'object' && part === path.at(-1) && !owner[part]) throw Error('空单元格');
      owner = owner[part];
    }
    const before = owner;
    if (!['number', 'boolean', 'string'].includes(typeof before)) throw Error('配表字段类型已变化');
    const label = [
      tableName(name, table),
      rowName(rowsOf(source[name])[index], index),
      fieldLabel(table, path),
      '(' + path.join('.') + ')'
    ].join(' / ');
    const after = parse(raw, before, spec);
    if (after === undefined) {
      errors.push({ key, label });
      continue;
    }
    if (before === after) continue;
    changes.push({ key, label, before, after });
    if (tables[name] === table) {
      tables[name] = Array.isArray(table) ? table.slice() : { ...table, rows: table.rows.slice() };
    }
    const rows = rowsOf(tables[name]);
    if (rows[index] === row) rows[index] = structuredClone(row);
    const target = path.slice(0, -1).reduce((obj: Row, part: Part) => obj[part], rows[index]);
    target[path.at(-1)] = after;
  }
  // Changing a discriminator in the same draft must not leave an inapplicable numeric edit.
  for (const { key, label } of changes) {
    const [name, index, ...path] = JSON.parse(key);
    if (!canEdit(rowsOf(tables[name])[index], columnSpec(tables[name], path)))
      errors.push({ key, label: label + '（当前条目不适用）' });
  }
  return { tables, changes, errors };
}
export function adjust(value: number, percent: number) {
  return percent === 0 ? value : Number((value * (1 + percent / 100)).toPrecision(12));
}
export function columnSummary(values: number[]) {
  if (!values.length) return '';
  let min = values[0],
    max = min,
    total = 0;
  for (const n of values) {
    min = Math.min(min, n);
    max = Math.max(max, n);
    total += n;
  }
  return '均值 ' + Number((total / values.length).toPrecision(5)) + '，范围 ' + min + ' 至 ' + max;
}
export function proposals(keys: string[], changes: { id: string; value: number }[]) {
  const edits: Record<string, string> = {};
  for (const { id, value } of changes) {
    const n = Number(id?.slice(1));
    const key = keys[n];
    if (!key || id !== 'c' + n || Object.hasOwn(edits, key) || !Number.isFinite(value))
      throw Error('建议包含无效或重复的字段');
    edits[key] = String(value);
  }
  return edits;
}
