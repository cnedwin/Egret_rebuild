// SPDX-License-Identifier: Apache-2.0
import { workbenchFetch as fetch } from './workbench/request';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  adjust,
  appendRow,
  cellKey,
  canEdit,
  columnSpec,
  columnSummary,
  fields,
  materialize,
  proposals,
  rowName,
  rowsOf,
  tableName
} from './table-model';
import type { Cell, Draft, Tables, Row, Part } from './table-model';
import './table-editor.css';

type Props = {
  projectId: string;
  template: boolean;
  blocked: boolean;
  tables: Tables;
  disk: Tables;
  draft?: Draft;
  revert?: Draft;
  update: (draft?: Draft) => void;
  save: (tables: Tables, base: Tables, inverse?: Record<string, string>) => Promise<void>;
  reload: () => Promise<boolean>;
};
const lower = (value: string) => value.trim().toLowerCase();
const show = (value: unknown) => (typeof value === 'boolean' ? (value ? '是' : '否') : String(value));
function valueAt(row: Row, parts: Part[]) {
  let v: any = row;
  for (const k of parts) {
    if (!v || typeof v !== 'object' || !Object.hasOwn(v, k) || Array.isArray(v) !== (typeof k === 'number')) return;
    v = v[k];
  }
  return v;
}
function available(t: Tables) {
  const names = Object.keys(t);
  return (
    names.find(name =>
      rowsOf(t[name]).some(row => fields(row, t[name]).some(f => typeof f.value === 'number' && !f.locked))
    ) ?? names[0]
  );
}

export function TableEditor({
  projectId,
  template,
  blocked,
  tables,
  disk,
  draft,
  revert,
  update,
  save,
  reload
}: Props) {
  const source = draft?.source ?? tables;
  const [table, setTable] = useState(''),
    [row, setRow] = useState(0);
  const [search, setSearch] = useState(''),
    [column, setColumn] = useState('');
  const [prompt, setPrompt] = useState(''),
    [reason, setReason] = useState('');
  const [error, setError] = useState(''),
    [conflict, setConflict] = useState(false);
  const [waiting, setWaiting] = useState(false),
    [percent, setPercent] = useState('10');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [showRows, setShowRows] = useState(30);
  const [offer, setOffer] = useState<
    { key: string; label: string; before: number; after: string; accepted: boolean }[]
  >([]);
  const request = useRef<AbortController | null>(null);
  const requestedSheet = useRef('');
  useEffect(
    () => () => {
      request.current?.abort();
    },
    []
  );
  const name = useMemo(() => (Object.hasOwn(source, table) ? table : available(source)), [table, source]);
  const rows = rowsOf(source[name]);
  const q = lower(search);
  const matching = useMemo(
    () =>
      rows
        .map((r, i) => ({ r, i }))
        .filter(
          ({ r, i }) =>
            !q ||
            lower(rowName(r, i) + ' ' + JSON.stringify(r)).includes(q) ||
            fields(r, source[name]).some(f => lower(f.label).includes(q))
        ),
    [rows, q, name, source]
  );
  const index = matching.some(m => m.i === row) ? row : (matching[0]?.i ?? -1);
  const selected = rows[index];
  const leaves = useMemo(() => fields(selected, source[name]), [selected, name, source]);
  const numeric = leaves.filter(f => !f.locked && typeof f.value === 'number');
  const selectedField = numeric.find(f => JSON.stringify(f.path) === column);
  const path = selectedField?.path;
  const preview = useMemo(() => materialize(source, draft?.edits ?? {}), [source, draft?.edits]);
  const labels = useMemo(() => {
    const byId = new Map<string, { name: string; index: number; label: string }[]>();
    for (const [key, t] of Object.entries(source))
      rowsOf(t).forEach((r, i) => {
        if (typeof r?.id !== 'string' || !r.id) return;
        const list = byId.get(r.id) ?? [];
        list.push({ name: key, index: i, label: tableName(key, t) + ' · ' + rowName(r, i) });
        byId.set(r.id, list);
      });
    return byId;
  }, [source]);
  const resetRange = (value = '') => {
    setExcluded(new Set());
    setShowRows(30);
    setColumn(value);
    setOffer([]);
    setReason('');
  };
  const choose = (key: string, i = 0) => {
    setTable(key);
    setRow(i);
    setSearch('');
    resetRange();
    setPrompt('');
  };
  const state = draft ?? { base: disk, source, edits: {}, additions: [] };
  const changes = preview.changes.length + state.additions.length;
  const busy = waiting || blocked;
  const invalidKeys = new Set(preview.errors.map(entry => entry.key));
  function edit(patch: Record<string, string>, note = '') {
    const edits = { ...state.edits, ...patch };
    for (const [key, value] of Object.entries(patch)) {
      const [t, i, ...parts] = JSON.parse(key);
      if (value === String(valueAt(rowsOf(source[t])[i], parts))) delete edits[key];
    }
    update(Object.keys(edits).length || state.additions.length ? { ...state, edits } : undefined);
    setOffer([]);
    setReason(note);
    setError('');
  }
  function undo(key: string) {
    setOffer([]);
    const edits = { ...state.edits };
    delete edits[key];
    update(Object.keys(edits).length || state.additions.length ? { ...state, edits } : undefined);
    setError('');
    setReason('');
  }
  function add() {
    const next = appendRow(source, name, rowsOf(preview.tables[name]).at(-1));
    update({
      ...state,
      source: next,
      additions: [
        ...state.additions,
        {
          table: name,
          label: tableName(name, source[name]) + ' / ' + rowName(rowsOf(next[name])[rows.length], rows.length)
        }
      ]
    });
    choose(name, rows.length);
    setReason('');
  }
  const cell = (i: number, field: Cell) => {
    const key = cellKey(name, i, field.path);
    const value = valueAt(rowsOf(preview.tables[name])[i], field.path);
    const id = String(rows[i]?.id ?? i + 1);
    const spec = columnSpec(source[name], field.path);
    const limits = [
      typeof spec.min === 'number' ? 'min=' + spec.min : '',
      typeof spec.max === 'number' ? 'max=' + spec.max : '',
      typeof spec.step === 'number' ? 'step=' + spec.step : ''
    ].filter(Boolean);
    return {
      key,
      i,
      value,
      label:
        id +
        ' · ' +
        rowName(rows[i], i) +
        ' / ' +
        field.label +
        ' (' +
        [field.path.join('.'), ...limits].join(', ') +
        ')'
    };
  };
  const range =
    selectedField && path
      ? matching
          .filter(({ r }) => typeof valueAt(r, path) === 'number' && canEdit(r, columnSpec(source[name], path)))
          .map(({ i }) => cell(i, selectedField))
      : numeric.map(f => cell(index, f));
  const selection = range.filter(c => !excluded.has(c.key));
  const invalid = preview.errors.length > 0;
  const count = selection.length;
  async function ask() {
    const controller = new AbortController();
    request.current = controller;
    requestedSheet.current = JSON.stringify([name, source[name]]);
    setOffer([]);
    setWaiting(true);
    setError('');
    setReason('');
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/table-advice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: prompt.trim(),
          tableKey: name,
          cells: selection.map(({ label, value }, i) => ({ id: 'c' + i, label: label.slice(0, 500), value }))
        })
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || '没有收到可预览的建议');
      if (controller.signal.aborted) return;
      const patch = proposals(
        selection.map(c => c.key),
        data.changes
      );
      setOffer(
        selection
          .filter(c => Object.hasOwn(patch, c.key))
          .map(c => ({
            key: c.key,
            label: c.label,
            before: c.value,
            after: patch[c.key],
            accepted: true
          }))
      );
      setReason(typeof data.summary === 'string' ? data.summary : '');
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '暂时无法生成建议');
    } finally {
      if (!controller.signal.aborted) setWaiting(false);
    }
  }
  async function apply() {
    setError('');
    setConflict(false);
    setWaiting(true);
    try {
      // The stage also reports defaults that only live in the game's code. Saving a different
      // sheet must not pin them to disk. Keep the complete disk baseline for conflict checks.
      const touched = new Set(state.additions.map(row => row.table));
      for (const change of preview.changes) touched.add(JSON.parse(change.key)[0]);
      const patch = Object.fromEntries([...touched].map(name => [name, preview.tables[name]]));
      // Only value edits have a reversible cell diff. Never remove a newly referenced row or table.
      const inverse =
        !state.additions.length && [...touched].every(name => Object.hasOwn(state.base, name))
          ? Object.fromEntries(preview.changes.map(change => [change.key, String(change.before)]))
          : undefined;
      await save(patch, state.base, inverse);
      setReason('');
      setPrompt('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，草稿已保留');
      setConflict(e instanceof Error && e.name === 'TABLES_CONFLICT');
    } finally {
      setWaiting(false);
    }
  }
  function input(f: Cell) {
    const key = cellKey(name, index, f.path),
      testId = 'cell-' + name + '-' + index + '-' + f.path.join('.');
    const raw = state.edits[key] ?? String(f.value);
    const bad = invalidKeys.has(key);
    const links = !f.locked ? labels.get(raw)?.filter(link => link.name !== name) : undefined;
    const spec = columnSpec(source[name], f.path);
    return (
      <div key={key} className={'balance-field' + (bad ? ' is-invalid' : key in state.edits ? ' is-edited' : '')}>
        <label htmlFor={testId}>
          {f.label}
          {f.locked && <small>只读</small>}
          {f.label !== f.path.join('.') && <small>{f.path.join('.')}</small>}
        </label>
        {typeof f.value === 'boolean' ? (
          <select
            id={testId}
            data-testid={testId}
            value={raw}
            disabled={f.locked}
            onChange={e => edit({ [key]: e.target.value })}
          >
            <option value="true">是</option>
            <option value="false">否</option>
          </select>
        ) : (
          <input
            data-testid={testId}
            id={testId}
            type="text"
            inputMode={typeof f.value === 'number' ? 'decimal' : 'text'}
            aria-invalid={bad}
            readOnly={f.locked}
            value={raw}
            onChange={e => edit({ [key]: e.target.value })}
          />
        )}
        {f.description && <small className="balance-wide">{f.description}</small>}
        {f.path.length === 1 && typeof f.value === 'number' && spec && (
          <small className="balance-wide">
            {[
              typeof spec.min === 'number' ? '最小 ' + spec.min : '',
              typeof spec.max === 'number' ? '最大 ' + spec.max : '',
              typeof spec.step === 'number' ? '步长 ' + spec.step : ''
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        )}
        {links?.length === 1 && (
          <button
            className="balance-wide balance-link"
            type="button"
            onClick={() => choose(links[0].name, links[0].index)}
          >
            查看同名条目 → {links[0].label}
          </button>
        )}
        {bad && (
          <span role="alert" className="balance-wide">
            请输入有效数值，并检查范围和步长。
          </span>
        )}
      </div>
    );
  }
  if (!name)
    return (
      <div className="section-card">
        当前游戏没有独立配表。可在导播台要求把实际玩法参数提取到 tables.json，并让游戏读取这些数字。
      </div>
    );
  return (
    <section className="balance-editor" data-testid={'table-card-' + name}>
      <fieldset disabled={busy}>
        <div className="balance-head">
          <strong>游戏数值</strong>
          {!draft && revert && (
            <button
              type="button"
              data-testid="table-undo-save"
              title="先查看反向差异，确认后才写入项目"
              onClick={() => {
                resetRange();
                setError('');
                update(revert);
              }}
            >
              撤销上次保存
            </button>
          )}
          <small>
            {rows.length} 行 · {Object.keys(source).length} 张表
          </small>
        </div>
        <label>
          数据表
          <select data-testid="table-select" value={name} onChange={e => choose(e.target.value)}>
            {Object.entries(source).map(([key, t]) => (
              <option key={key} value={key}>
                {tableName(key, t)}
                {tableName(key, t) !== key ? ' · ' + key : ''} ({rowsOf(t).length})
              </option>
            ))}
          </select>
        </label>
        <input
          data-testid="table-search"
          type="search"
          placeholder="搜索本表的名称、编号或字段"
          aria-label="搜索配表"
          value={search}
          onChange={e => {
            setSearch(e.target.value);
            resetRange();
          }}
        />
        <div className="balance-row">
          <select
            aria-label="选择条目"
            data-testid="table-row"
            disabled={index === -1}
            value={index}
            onChange={e => {
              setRow(Number(e.target.value));
              resetRange();
            }}
          >
            {index === -1 && <option value="-1">没有匹配的条目</option>}
            {matching.map(({ r, i }) => (
              <option key={i} value={i}>
                {i + 1}. {rowName(r, i)}
                {r?.id != null && rowName(r, i) !== String(r.id) ? ' · ' + r.id : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={add}
            disabled={
              invalid || !rows.length || !rows.at(-1) || typeof rows.at(-1) !== 'object' || Array.isArray(rows.at(-1))
            }
          >
            ＋ 复制末行
          </button>
        </div>
        {!!numeric.length && (
          <details className="balance-tools" data-testid="table-tools">
            <summary>多行对照 · 批量调数 · Agent 建议</summary>
            <label>
              修改范围
              <select data-testid="table-column" value={path ? column : ''} onChange={e => resetRange(e.target.value)}>
                <option value="">当前条目的所有数字</option>
                {numeric.map(f => (
                  <option key={JSON.stringify(f.path)} value={JSON.stringify(f.path)}>
                    筛选结果 · {f.label} ({f.path.join('.')})
                  </option>
                ))}
              </select>
            </label>
            {path && (
              <>
                <div className="balance-head">
                  <strong>
                    已选 {count} / {range.length} 行
                  </strong>
                  <button
                    type="button"
                    onClick={() => {
                      setExcluded(count === range.length ? new Set(range.map(c => c.key)) : new Set());
                      setOffer([]);
                      setReason('');
                    }}
                  >
                    {count === range.length ? '取消全选' : '全选'}
                  </button>
                </div>
                {range.length < matching.length && (
                  <small>已略过 {matching.length - range.length} 行缺少此数值或不适用的条目。</small>
                )}
                {selectedField?.description && <small>{selectedField.description}</small>}
                {count > 1 && !invalid && (
                  <div className="balance-summary" data-testid="table-summary">
                    <small>原值 · {columnSummary(selection.map(c => valueAt(rows[c.i], path)))}</small>
                    <small>草稿 · {columnSummary(selection.map(c => c.value))}</small>
                  </div>
                )}
                <div className="balance-grid" data-testid="table-grid">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">条目</th>
                        <th scope="col">原值</th>
                        <th scope="col">草稿</th>
                      </tr>
                    </thead>
                    <tbody>
                      {range.slice(0, showRows).map(({ key, i }) => {
                        const title = rowName(rows[i], i),
                          before = String(valueAt(rows[i], path));
                        return (
                          <tr key={key}>
                            <th scope="row">
                              <label>
                                <input
                                  type="checkbox"
                                  checked={!excluded.has(key)}
                                  data-testid={'grid-check-' + i}
                                  onChange={e => {
                                    const next = new Set(excluded);
                                    if (e.target.checked) next.delete(key);
                                    else next.add(key);
                                    setExcluded(next);
                                    setOffer([]);
                                    setReason('');
                                  }}
                                />
                                {i + 1}. {title}
                              </label>
                            </th>
                            <td>{before}</td>
                            <td>
                              <input
                                aria-label={title + ' 草稿'}
                                data-testid={'grid-value-' + i}
                                inputMode="decimal"
                                type="text"
                                aria-invalid={invalidKeys.has(key)}
                                value={state.edits[key] ?? before}
                                onChange={e => edit({ [key]: e.target.value })}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {showRows < range.length && (
                    <button type="button" onClick={() => setShowRows(n => n + 30)}>
                      再显示 {Math.min(30, range.length - showRows)} 行
                    </button>
                  )}
                </div>
                <small>勾选范围用于调幅与建议。调幅以草稿值为准，负数表示调低。</small>
                <div className="balance-row">
                  <input
                    data-testid="table-percent"
                    aria-label="增减百分比"
                    type="number"
                    step="any"
                    value={percent}
                    onChange={e => setPercent(e.target.value)}
                  />
                  <span>%</span>
                  <button
                    type="button"
                    data-testid="table-scale"
                    disabled={invalid || !percent || !Number.isFinite(Number(percent)) || !count}
                    onClick={() =>
                      edit(Object.fromEntries(selection.map(c => [c.key, String(adjust(c.value, Number(percent)))])))
                    }
                  >
                    预览 {count} 项
                  </button>
                </div>
              </>
            )}
            <textarea
              data-testid="table-goal"
              maxLength={2000}
              placeholder="例如，前两关降低 10% 生命值，首领不变"
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
            />
            <small>
              将需求、表名及所选 {count} 项的标识、名称、数值和列限制发给当前配置的 Agent，最多 100 项。采纳后进入草稿。
            </small>
            <button
              data-testid="table-suggest"
              type="button"
              disabled={!prompt.trim() || !count || count > 100 || invalid}
              onClick={ask}
            >
              生成调整建议
            </button>
          </details>
        )}
        {!rows.length && <small>这张表没有行。请先在游戏中定义一行实际读取的数据。</small>}
        {reason && <p role="status">{reason}</p>}
        {offer.length > 0 && (
          <div className="balance-offer">
            <strong>建议 · 勾选后加入草稿</strong>
            <div className="balance-diff">
              {offer.map((c, i) => (
                <label key={c.key}>
                  <input
                    type="checkbox"
                    checked={c.accepted}
                    onChange={() =>
                      setOffer(offer.map((item, j) => (j === i ? { ...item, accepted: !item.accepted } : item)))
                    }
                  />
                  <span>
                    {c.label}
                    <small>
                      {c.before} → {c.after}
                    </small>
                  </span>
                </label>
              ))}
            </div>
            <div className="balance-row">
              <button
                type="button"
                onClick={() => {
                  setReason('');
                  setOffer([]);
                }}
              >
                取消
              </button>
              <button
                data-testid="table-accept"
                type="button"
                disabled={!offer.some(c => c.accepted)}
                onClick={() => {
                  if (requestedSheet.current !== JSON.stringify([name, source[name]])) {
                    setOffer([]);
                    setReason('');
                    setError('配表已变化，请重新选择并生成建议。');
                    return;
                  }
                  edit(Object.fromEntries(offer.filter(c => c.accepted).map(c => [c.key, c.after])), reason);
                }}
              >
                采纳 {offer.filter(c => c.accepted).length} 项
              </button>
            </div>
          </div>
        )}
        {selected && (
          <div className="balance-fields">
            {numeric.map(input)}
            {leaves.length > numeric.length && (
              <details open={!numeric.length}>
                <summary>名称、标识与其他字段 ({leaves.length - numeric.length})</summary>
                {leaves.filter(f => !numeric.includes(f)).map(input)}
              </details>
            )}
          </div>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {draft && (
        <div className="balance-review" data-testid="table-diff">
          <strong>{changes} 项改动待确认</strong>
          <div className="balance-diff">
            {state.additions.map((added, i) => (
              <div key={i}>新增 · {added.label}</div>
            ))}
            {preview.changes.map(c => (
              <div key={c.key}>
                <small>{c.label}</small>
                <div>
                  {show(c.before)} → <b>{show(c.after)}</b>
                  <button disabled={busy} onClick={() => undo(c.key)}>
                    撤回
                  </button>
                </div>
              </div>
            ))}
            {preview.errors.map(c => (
              <div role="alert" key={c.key}>
                {c.label} · 数值无效
                <button disabled={busy} onClick={() => undo(c.key)}>
                  撤回
                </button>
              </div>
            ))}
          </div>
          <small>{template ? '将保存到个人副本。' : ''}应用后重启预览，当前对局将中断。</small>
          <div className="balance-row">
            <button
              data-testid="table-discard"
              disabled={busy}
              onClick={async () => {
                if (conflict) {
                  setWaiting(true);
                  try {
                    if (!(await reload())) {
                      setError('重载失败，已保留草稿。修复文件后请重试。');
                      return;
                    }
                  } finally {
                    setWaiting(false);
                  }
                }
                update();
                resetRange();
                setError('');
                setConflict(false);
              }}
            >
              {conflict ? '放弃并重载' : '放弃草稿'}
            </button>
            <button
              className="primary"
              data-testid="table-save"
              disabled={busy || invalid || !changes || conflict || !!offer.length}
              onClick={apply}
            >
              保存并重启预览
            </button>
          </div>
        </div>
      )}
      {waiting && <small role="status">正在处理，请稍候…</small>}
      {!draft && <small>修改后先看差异，确认保存才写入 tables.json。游戏只会使用代码读取的字段。</small>}
    </section>
  );
}
