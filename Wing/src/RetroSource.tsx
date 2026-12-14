// SPDX-License-Identifier: Apache-2.0
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMembers } from './RetroMembers';
import { RetroPreview } from './RetroPreview';
import type { Layout } from './retro-layout';
import { RetroAssistant } from './RetroAssistant';
import { Icon } from './RetroIcon';
import type { EditorProps } from './RetroWorkspace';

export type SourceFile = { path: string; content: string };

// The transparent textarea preserves native input, IME and undo. Never interpret game source as HTML.
function highlight(code: string) {
  if (code.length > 300000) return code;
  const tokens =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\.|[^\x60\\])*\x60|\b(?:import|from|export|as|const|let|var|function|type|new|class|extends|interface|return|if|else|for|of|in|while|switch|case|break|continue|async|await|try|catch|void|true|false|null|undefined|string|number|boolean|this)\b|\b\d+(?:\.\d+)?\b)/g;
  return code.split(tokens).map((s, i) =>
    i % 2 === 0 ? (
      s
    ) : (
      <span
        key={i}
        className={
          s.startsWith('/')
            ? 'tok-comment'
            : /^['"\x60]/.test(s)
              ? 'tok-string'
              : /^\d/.test(s)
                ? 'tok-number'
                : 'tok-word'
        }
      >
        {s}
      </span>
    )
  );
}

type SourceProps = EditorProps & { files: SourceFile[]; initialFile?: string; origin: string; layout: Layout };

export function RetroSource(props: SourceProps) {
  const { project, onState, onSaved, onContext } = props;
  const [busy, wait] = useState(false);
  const [message, fail] = useState('');
  useLayoutEffect(() => {
    if (!project.isModularTs) {
      onState(false, busy);
      onContext('');
    }
  }, [project.isModularTs, busy, onState, onContext]);
  if (project.isModularTs) return <TypeScriptEditor {...props} />;
  async function upgrade() {
    wait(true);
    fail('');
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(project.id) + '/fork', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: project.title + ' · TypeScript' })
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || '转换失败');
      if (!data.bundle?.project?.isModularTs) throw Error('副本已创建，转换失败。原项目保持不变。');
      onSaved({ ...data, projectId: data.project.id, autoForked: true, filePath: 'src/main.ts' });
    } catch (error) {
      fail(error instanceof Error ? error.message : '转换失败');
    } finally {
      wait(false);
    }
  }
  return (
    <div className="rw-pane">
      <h3>转换为 TypeScript 工程</h3>
      <p>
        这个旧项目还没有 TypeScript 源码。转换后可从 src/main.ts 开始编辑。 Wing 会在新副本里生成 TypeScript
        模块，原项目保持不变。
      </p>
      <div className="rw-row">
        <button type="button" disabled={busy} className="retro-primary" onClick={upgrade}>
          {busy ? '转换中…' : '转换为 TypeScript'}
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </div>
  );
}

// Textarea offsets count LF only. Preserve the exact source separately for optimistic writes.
function editorText(text: string) {
  return text.replace(/\r\n?/g, '\n');
}

function TypeScriptEditor({
  project,
  files,
  onState,
  onContext,
  onSaved,
  initialFile,
  origin,
  layout,
  onRefresh
}: SourceProps) {
  const [preview, showPreview] = useState(true);
  const sources = files.filter(f => /^src\/.+\.ts$/.test(f.path) && !f.path.endsWith('.d.ts'));
  const [file, choose] = useState(() => sources.find(f => f.path === initialFile) ?? sources[0]);
  const [code, edit] = useState(() => editorText(file?.content ?? ''));
  const [query, filter] = useState('');
  const [search, find] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [conflict, setConflict] = useState<SourceFile>();
  const [range, select] = useState([0, 0]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const hints = useMembers(project.id, ref);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Native selection changes include IME, find-next and selections made by accessibility tools.
    const remember = () => {
      const start = el.selectionStart,
        end = el.selectionEnd;
      select(prev => (prev[0] === start && prev[1] === end ? prev : [start, end]));
    };
    el.addEventListener('selectionchange', remember);
    el.addEventListener('select', remember);
    return () => {
      el.removeEventListener('selectionchange', remember);
      el.removeEventListener('select', remember);
    };
  }, []);
  const mirror = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const initialCode = useMemo(() => editorText(file?.content ?? ''), [file]);
  const dirty = !!file && code !== initialCode;
  const lines = code.split('\n').length;
  const before = code.slice(0, range[0]);
  const row = before.split('\n').length;
  const column = range[0] - before.lastIndexOf('\n');
  const fragment = code.slice(range[0], range[1]);
  const rendered = useMemo(() => highlight(code), [code]);
  const numbers = useMemo(() => Array.from({ length: lines }, (_, i) => i + 1).join('\n'), [lines]);
  useLayoutEffect(() => {
    onState(dirty, busy);
  }, [dirty, busy, onState]);
  useLayoutEffect(() => {
    onContext(file ? '源码 ' + file.path + '，第 ' + row + ' 行，第 ' + column + ' 列' : '');
  }, [file, row, column, onContext]);

  function sync() {
    const el = ref.current;
    if (!el) return;
    if (gutter.current) gutter.current.scrollTop = el.scrollTop;
    if (mirror.current) {
      mirror.current.scrollTop = el.scrollTop;
      mirror.current.scrollLeft = el.scrollLeft;
    }
  }
  useLayoutEffect(sync, [code]);
  function changeFile(next: SourceFile) {
    if (busy || (dirty && !window.confirm('放弃该文件尚未保存的修改？'))) return;
    choose(next);
    if (conflict) onRefresh();
    setConflict(undefined);
    edit(editorText(next.content));
    fail('');
    select([0, 0]);
    if (ref.current) ref.current.scrollTop = ref.current.scrollLeft = 0;
  }
  async function formatCode() {
    const [{ formatWithCursor }, ts, estree] = await Promise.all([
      import('prettier/standalone'),
      import('prettier/plugins/typescript'),
      import('prettier/plugins/estree')
    ]);
    const { formatted, cursorOffset } = await formatWithCursor(code, {
      parser: 'typescript',
      plugins: [ts.default, estree.default],
      cursorOffset: range[0],
      printWidth: 110,
      tabWidth: 2,
      singleQuote: true,
      trailingComma: 'none'
    });
    if (formatted !== code) {
      edit(formatted);
      select([cursorOffset, cursorOffset]);
      requestAnimationFrame(() => ref.current?.setSelectionRange(cursorOffset, cursorOffset));
    }
    return formatted;
  }
  async function format() {
    wait(true);
    fail('');
    try {
      await formatCode();
    } catch (error) {
      fail(error instanceof Error ? error.message : '排版失败');
    } finally {
      wait(false);
    }
  }
  async function save() {
    if (!dirty || busy || !file) return;
    wait(true);
    fail('');
    try {
      const formatted = await formatCode();
      const response = await fetch('/api/projects/' + encodeURIComponent(project.id) + '/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: file.path, baseContent: file.content, content: formatted })
      });
      const data = await response.json();
      if (response.status === 409 && data.code === 'MODULE_STALE') {
        const fresh = await fetch('/api/projects/' + encodeURIComponent(project.id) + '/files');
        if (fresh.ok) {
          const current = await fresh.json();
          setConflict(current.files.find((f: SourceFile) => f.path === file.path));
        }
      }
      if (!response.ok) throw Error(data.error || '无法保存源码');
      setConflict(undefined);
      choose({ path: file.path, content: formatted });
      onSaved({ ...data, filePath: file.path });
    } catch (err) {
      fail(err instanceof Error ? err.message : '无法保存源码');
    } finally {
      wait(false);
    }
  }
  const scrollToLine = (at: number) => {
    const el = ref.current!;
    el.scrollTop = Math.max(0, (code.slice(0, at).split('\n').length - 4) * 22);
  };
  function searchNext() {
    if (!search) return;
    const from = code.indexOf(search, range[1]);
    const at = from < 0 ? code.indexOf(search) : from;
    if (at < 0) return;
    ref.current?.focus();
    ref.current?.setSelectionRange(at, at + search.length);
    select([at, at + search.length]);
    scrollToLine(at);
  }
  function replace(text: string, start = range[0], end = range[1]) {
    const el = ref.current!;
    el.focus();
    el.setSelectionRange(start, end);
    // insertText keeps this operation in the browser's native undo history.
    if (!document.execCommand(text ? 'insertText' : 'delete', false, text)) {
      el.setRangeText(text, start, end, 'end');
      edit(el.value);
    }
  }
  function indent(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (busy || e.nativeEvent.isComposing || e.keyCode === 229 || hints.handle(e)) return;
    if (e.ctrlKey || e.altKey || e.metaKey || (e.key !== 'Enter' && e.key !== 'Tab')) return;
    const el = e.currentTarget;
    const start = el.selectionStart,
      end = el.selectionEnd;
    const line = start === 0 ? 0 : code.lastIndexOf('\n', start - 1) + 1;
    if (e.key === 'Enter') {
      const prefix = code.slice(line, start);
      const base = /^[ \t]*/.exec(prefix)?.[0] ?? '';
      const open = prefix.trimEnd().slice(-1);
      const pair = ['{', '[', '('].indexOf(open);
      if (!base && pair < 0) return;
      e.preventDefault();
      const next = '\n' + base + (pair >= 0 ? '  ' : '');
      const split = pair >= 0 && code[end] === '}])'[pair];
      replace(next + (split ? '\n' + base : ''), start, end);
      if (split) el.setSelectionRange(start + next.length, start + next.length);
      return;
    }
    if (start === end && e.shiftKey) return; // Preserve keyboard focus navigation.
    e.preventDefault();
    if (!e.shiftKey && !code.slice(start, end).includes('\n')) return replace('  ', start, end);
    const last = code.indexOf('\n', end - 1);
    const stop = last < 0 ? code.length : last;
    const block = code.slice(line, stop);
    const shifted = e.shiftKey ? block.replace(/^(?: {1,2}|\t)/gm, '') : block.replace(/^/gm, '  ');
    if (shifted === block) return;
    replace(shifted, line, stop);
    el.setSelectionRange(line, line + shifted.length);
  }
  if (!file) return <p>在 src 目录中没有找到可编辑的 TypeScript 模块。</p>;
  const language = 'TypeScript';
  const latest = conflict ?? sources.find(f => f.path === file.path);
  return (
    <div
      className={'rs-work' + (preview ? '' : ' collapsed')}
      data-testid="retro-source"
      onKeyDown={e => {
        if (e.target instanceof Element && e.target.closest('dialog')) return;
        if (e.ctrlKey || e.metaKey) {
          if (e.key.toLowerCase() === 's') {
            e.preventDefault();
            void save();
          }
          if (e.key.toLowerCase() === 'f') {
            e.preventDefault();
            searchBox.current?.select();
          }
        }
      }}
    >
      <aside className="rw-pane rs-tree">
        <h3>
          <Icon name="layers" />
          工程资源管理器 <small>{sources.length}</small>
        </h3>
        <input aria-label="筛选源码" placeholder="筛选文件…" value={query} onChange={e => filter(e.target.value)} />
        <nav>
          {sources
            .filter(f => f.path.toLowerCase().includes(query.toLowerCase()))
            .map(f => (
              <button
                type="button"
                key={f.path}
                title={f.path}
                disabled={busy}
                aria-pressed={file.path === f.path}
                onClick={() => {
                  if (file.path !== f.path) changeFile(f);
                }}
              >
                <b>TS</b>
                <span>{f.path}</span>
              </button>
            ))}
        </nav>
      </aside>
      <section className="rs-editor">
        <div className="rw-tools">
          <strong>
            {dirty ? '● ' : ''}
            {file.path}
          </strong>
          <input
            ref={searchBox}
            aria-label="查找代码"
            placeholder="查找…"
            value={search}
            onChange={e => find(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') searchNext();
            }}
          />
          <button type="button" onClick={searchNext} disabled={!search || !code.includes(search)} title="查找下一个">
            <Icon name="search" />
          </button>
          <button type="button" onClick={format} disabled={busy} data-testid="retro-format">
            排版
          </button>
          <button type="button" aria-pressed={preview} onClick={() => showPreview(!preview)}>
            预览
          </button>
          <RetroAssistant
            kind="source"
            selection={{ path: file.path, code: fragment, row }}
            disabled={busy || !fragment.trim() || fragment.length > 12000}
            onApply={patch => replace(patch.replacement)}
          />
          <button
            type="button"
            data-testid="retro-source-save"
            className="retro-primary"
            onClick={save}
            disabled={busy || !dirty}
          >
            <Icon name="save" />
            {busy ? '保存中…' : project.isTemplate ? '保存为副本' : '保存'}
          </button>
        </div>
        <div className="rs-buffer">
          <div ref={gutter} aria-hidden="true" className="rs-lines">
            {numbers}
          </div>
          <pre ref={mirror} aria-hidden="true">
            {rendered}
            {'\n'}
          </pre>
          <textarea
            ref={ref}
            aria-label="编辑源代码"
            data-testid="retro-source-editor"
            value={code}
            readOnly={busy}
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            wrap="off"
            onScroll={sync}
            onBlur={hints.close}
            onPointerDown={hints.close}
            onSelect={e => select([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
            onChange={e => {
              edit(e.target.value);
              fail('');
              if (!(e.nativeEvent as InputEvent).isComposing) hints.suggest();
            }}
            onKeyDown={indent}
          />
          {hints.popup}
        </div>
        {error && (
          <div className="rw-error" role="alert">
            {error}
          </div>
        )}
        <div className="rw-status">
          <span>
            {language}　行 {row}，列 {column}　
            {fragment ? '已选 ' + fragment.length + ' 字符' : '输入 game. 或 wing. 查看 API'}
          </span>
          {latest && latest.content !== file.content && (
            <button type="button" onClick={() => changeFile(latest)}>
              重新读取文件
            </button>
          )}
          <span>{dirty ? '尚未保存' : '已载入'}　UTF-8</span>
        </div>
      </section>
      {preview && <RetroPreview id={project.id} origin={origin} filePath={file.path} content={code} layout={layout} />}
    </div>
  );
}
