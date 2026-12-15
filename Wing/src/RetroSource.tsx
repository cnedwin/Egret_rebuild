// SPDX-License-Identifier: Apache-2.0
import { useVersionWriter } from './workbench/git-editor';
import { workbenchFetch as fetch } from './workbench/request';
import { workFetch } from './WorkProgress';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMembers } from './RetroMembers';
import { RetroPreview } from './RetroPreview';
import type { Layout } from './retro-layout';
import { RetroAssistant } from './RetroAssistant';
import { Icon } from './RetroIcon';
import type { EditorProps } from './RetroWorkspace';

import CodeExplorer, { CodeReader } from './RetroExplorer';
import {
  editable,
  fromDisk,
  modified,
  changes,
  applyChanges,
  lf,
  requestHeaders,
  language,
  offset,
  useProblems,
  useRecovery,
  type Document as SourceDocument,
  type Position,
  type SourceFile
} from './retro-documents';
import './retro-source.css';
export type { SourceFile } from './retro-documents';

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

export type SourceCheckpoint = {
  file: SourceFile;
  range: number[];
  scroll: number;
  previous?: { path: string; before: string; after: string };
};
type SourceProps = EditorProps & {
  files: SourceFile[];
  initialFile?: string;
  jump?: { path: string; line: number; code?: string };
  origin: string;
  layout: Layout;
};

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
      const response = await workFetch(
        '正在复制项目并创建初始备份',
        '/api/projects/' + encodeURIComponent(project.id) + '/fork',
        {
          method: 'POST',
          headers: requestHeaders(project.projectKey),
          body: JSON.stringify({ title: project.title + ' · TypeScript' })
        }
      );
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
    <div className="rs-work collapsed">
      <CodeExplorer key={project.projectKey} project={project} busy={busy} active="" />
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
    </div>
  );
}

function TypeScriptEditor({
  memory,
  project,
  files,
  onState,
  onContext,
  onSaved,
  initialFile,
  jump,
  origin,
  layout,
  onRefresh
}: SourceProps) {
  const [preview, showPreview] = useState(true);
  const [docs, updateDocs] = useState<SourceDocument[]>(() => files.filter(f => editable(f.path)).map(fromDisk));
  const latestDocs = useRef(docs);
  latestDocs.current = docs;
  const [resume] = useState(() => {
    const state = memory?.source;
    return state && !jump && docs.some(d => d.path === state.file.path && d.base?.content === state.file.content)
      ? state
      : undefined;
  });
  const firstFile = docs.find(d => d.path === (resume?.file.path ?? initialFile)) ?? docs[0];
  const [current, choose] = useState(firstFile?.path ?? '');
  const [tabs, setTabs] = useState([current]);
  const file = docs.find(d => d.path === current) ?? docs[0];
  const code = file?.content ?? '';
  const [search, find] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [range, select] = useState(resume?.range ?? [0, 0]);
  const [lastSave, setLastSave] = useState<SourceCheckpoint['previous']>(memory?.source?.previous);
  const [locations, showResults] = useState<Position[]>([]);
  const [info, describe] = useState('');
  const [panel, showPanel] = useState<'issues' | 'locations' | 'info' | ''>('');
  const [conflict, setConflict] = useState<SourceFile>();
  const [breaks, setBreaks] = useState<Record<string, number[]>>({});
  const [pendingCode, snippet] = useState(jump?.code);
  const request = useRef(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const count = docs.filter(modified).length,
    dirty = count > 0;
  const recovery = useRecovery(project.projectKey, docs);
  const [reference, showReference] = useState<SourceDocument>();
  const { items, status } = useProblems(project, docs, current);
  const hints = useMembers(project.id, ref, project.projectKey, (value, at) =>
    language(
      project,
      docs.map(d => (d.path === current ? { ...d, content: value } : d)),
      current,
      'completion',
      at
    )
  );
  const activeIssues = items.filter(d => d.path === current);
  const history = useRef<Position[]>([]);
  const scrollPositions = useRef(new Map<string, [number, number, number]>());
  const latest = conflict ?? files.find(f => f.path === file?.base?.path);
  const codeBase = file?.base?.content;
  const external = !!latest && codeBase !== undefined && latest.content !== codeBase;
  const revert =
    lastSave &&
    !conflict &&
    latest?.content === lastSave.after &&
    current === lastSave.path &&
    codeBase === lastSave.after &&
    (code === lf(lastSave.after) || code === lf(lastSave.before))
      ? lastSave
      : undefined;
  useLayoutEffect(() => {
    if (memory && !dirty && !busy && file?.base && !external)
      memory.source = { file: file.base, range, scroll: ref.current?.scrollTop ?? 0, previous: lastSave };
  }, [memory, dirty, busy, file, external, range, lastSave]);
  const actionRef = useRef<HTMLDialogElement>(null);
  const [action, intent] = useState<'new' | 'move' | 'rename'>('new');
  const [name, setName] = useState('');
  const [actionError, explain] = useState('');
  const [previous, checkpoint] = useState<{ docs: SourceDocument[]; path: string; next: SourceDocument[] } | null>(
    null
  );
  function edit(text: string) {
    request.current++;
    updateDocs(prev => prev.map(d => (d.path === current ? { ...d, content: text } : d)));
    describe('');
    if (panel === 'locations' || panel === 'info') showPanel('');
  }
  function place(path: string, start: number, end = start, scroll?: number) {
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el || el.dataset.path !== path) return;
      el.focus();
      el.setSelectionRange(start, end);
      select([start, end]);
      const line = el.value.slice(0, start).split('\n').length;
      el.scrollTop = scroll ?? Math.max(0, (line - 5) * 22);
      el.scrollLeft = 0;
      sync();
    });
  }
  function changeFile(path: string, area?: Position) {
    if (busy) return;
    const next = docs.find(f => f.path === path);
    if (!next) return;
    const el = ref.current;
    if (el) scrollPositions.current.set(current, [el.selectionStart, el.selectionEnd, el.scrollTop]);
    request.current++;
    hints.close();
    choose(path);
    setConflict(undefined);
    fail('');
    setTabs(old => (old.includes(path) ? old : [...old, path]));
    if (area)
      place(
        path,
        offset(next.content, area.line, area.character),
        offset(next.content, area.endLine ?? area.line, area.endCharacter ?? area.character)
      );
    else {
      const [a, b, top] = scrollPositions.current.get(path) ?? [0, 0, 0];
      place(path, a, b, top);
    }
  }
  function navigate(area: Position, remember = true) {
    if (remember) history.current.push({ path: current, line: row - 1, character: column - 1 });
    changeFile(area.path, area);
  }
  useLayoutEffect(() => {
    if (jump?.line && file) place(file.path, offset(code, jump.line - 1, 0));
    else if (resume && file) {
      ref.current?.setSelectionRange(resume.range[0], resume.range[1]);
      if (ref.current) ref.current.scrollTop = resume.scroll;
    }
  }, []);
  function insertSnippet() {
    if (!pendingCode) return;
    const match =
      /\bsetup\s*(?:[:=]\s*)?(?:async\s+)?\(\s*game\s*(?::[^,)]*)?,\s*wing\s*(?::[^)]*)?\)\s*(?:=>\s*)?\{/m.exec(code);
    if (!match) {
      fail('请在需要插入代码的 setup(game, wing) 函数体内放置光标，再点「插入到光标」。');
      return;
    }
    const at = match.index + match[0].length;
    replace('\n    ' + pendingCode + '\n', at, at);
    snippet(undefined);
    scrollToLine(at);
  }
  function begin(op: typeof action) {
    if (busy) return;
    intent(op);
    const suggested = code.slice(range[0], range[1]);
    setName(op === 'rename' ? (suggested.length < 60 ? suggested : '') : op === 'move' ? current : 'src/');
    explain('');
    actionRef.current?.showModal();
  }
  async function submitAction() {
    if (busy) return;
    wait(true);
    explain('');
    try {
      const to = name.trim();
      if (action !== 'rename') {
        if (
          !/^src\/(?:[^./\\:]+\/)*[^./\\:][^/\\:]*\.ts$/.test(to) ||
          !editable(to) ||
          to.split('/').some(s => /^(?:assets|private|backups|node_modules)$/i.test(s) || /[?*"<>|]/.test(s))
        )
          throw Error('请输入 src/ 下的文件名，如 src/ui/rewards.ts');
        if (docs.some(d => d.path === to || d.base?.path === to)) throw Error('这个文件名已使用。');
      }
      let next: SourceDocument[];
      const target = action === 'rename' ? current : to;
      if (action === 'new') {
        next = [...docs, { path: to, content: 'export {};\n' }];
      } else {
        const result = await language(
          project,
          docs,
          current,
          action,
          range[0],
          action === 'move' ? { to } : { name: to }
        );
        next = applyChanges(docs, result.edits, action === 'move' ? { from: current, to } : undefined);
      }
      checkpoint({ docs, path: current, next });
      request.current++;
      updateDocs(next);
      choose(target);
      fail('');
      showPanel('');
      setTabs(old => Array.from(new Set([...old.filter(t => action !== 'move' || t !== current), target])));
      actionRef.current?.close();
      place(target, action === 'rename' ? range[0] : 0);
    } catch (err) {
      explain(err instanceof Error ? err.message : '操作失败');
    } finally {
      wait(false);
    }
  }
  async function inspect(op: 'hover' | 'signatureHelp' | 'definition' | 'references') {
    const round = ++request.current;
    const pos = ref.current?.selectionStart ?? range[0];
    try {
      const answer = await language(project, docs, current, op, pos);
      if (round !== request.current) return;
      if (op === 'definition' && answer.locations?.length) navigate(answer.locations[0]);
      else if (op === 'references' && answer.locations?.length) {
        showResults(answer.locations);
        showPanel('locations');
      } else {
        let text = answer.info;
        if (!text && op === 'definition') text = (await language(project, docs, current, 'hover', pos)).info;
        if (round !== request.current) return;
        describe(text || '这里没有找到相关信息，请把光标放在符号或函数参数上。');
        showPanel('info');
      }
    } catch (err) {
      if (round === request.current) fail(err instanceof Error ? err.message : '类型服务不可用');
    }
  }
  function restore() {
    if (!recovery.offer || dirty || busy) return;
    const drafts = recovery.offer.drafts;
    if (drafts.some(d => !d.base && docs.some(existing => existing.path === d.path)))
      return fail('磁盘已有与新建草稿同名的文件，请先改名后再恢复。');
    const byOriginal = new Map(drafts.map(d => [d.base?.path ?? d.path, d]));
    const next = docs.map(d => byOriginal.get(d.path) ?? d);
    for (const d of drafts) if (!next.includes(d)) next.push(d);
    if (new Set(next.map(d => d.path)).size !== next.length)
      return fail('恢复时文件名存在冲突，请先处理磁盘中的同名文件。');
    updateDocs(next);
    choose(drafts[0].path);
    setTabs([drafts[0].path]);
    recovery.accept();
  }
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
  const lines = code.split('\n').length;
  const before = code.slice(0, range[0]);
  const row = before.split('\n').length;
  const column = range[0] - before.lastIndexOf('\n');
  const fragment = code.slice(range[0], range[1]);
  const sourceRows = useMemo(() => code.split('\n'), [code]);
  const rendered = useMemo(() => highlight(code), [code]);
  const numbers = useMemo(() => Array.from({ length: lines }, (_, i) => i + 1), [lines]);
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
    if (latestDocs.current !== docs) throw Error('草稿已变更，请重新排版。');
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
  useVersionWriter(save);
  async function save() {
    if (!dirty || busy || !file) return;
    wait(true);
    fail('');
    try {
      const [{ format }, ts, estree] = await Promise.all([
        import('prettier/standalone'),
        import('prettier/plugins/typescript'),
        import('prettier/plugins/estree')
      ]);
      const prepared: SourceDocument[] = [];
      for (const doc of docs) {
        if (!modified(doc)) {
          prepared.push(doc);
          continue;
        }
        try {
          const content =
            doc === file
              ? await formatCode()
              : await format(doc.content, {
                  parser: 'typescript',
                  plugins: [ts.default, estree.default],
                  printWidth: 110,
                  tabWidth: 2,
                  singleQuote: true,
                  trailingComma: 'none'
                });
          prepared.push({ ...doc, content });
        } catch {
          throw Error(doc.path + ' 语法尚未完成，其他文件也未写入。请先修正问题。');
        }
      }
      const batch = changes(prepared);
      if (!batch.edits.length && !batch.creates.length && !batch.renames.length) {
        updateDocs(prepared);
        return { projectId: project.id, projectKey: project.projectKey };
      }
      const simple = batch.edits.length === 1 && !batch.creates.length && !batch.renames.length;
      const url = '/api/projects/' + encodeURIComponent(project.id);
      const response = await fetch(url + (simple ? '/files' : '/ts-files'), {
        method: 'POST',
        headers: requestHeaders(project.projectKey),
        body: JSON.stringify(simple ? batch.edits[0] : batch)
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.code === 'MODULE_STALE') {
          const fresh = await fetch(url + '/files', { headers: requestHeaders(project.projectKey) });
          if (fresh.ok) {
            const currentFiles = await fresh.json();
            const disk = currentFiles.files.find((f: SourceFile) => f.path === (data.filePath || file.base?.path));
            if (disk) {
              const target = docs.find(d => d.base?.path === disk.path);
              if (target) {
                choose(target.path);
                setTabs(old => Array.from(new Set([...old, target.path])));
                setConflict(disk);
              }
            }
          }
        }
        throw Error((data.filePath ? data.filePath + ' · ' : '') + (data.error || '无法保存源码'));
      }
      const target = data.bundle?.project;
      if (
        !target?.projectKey ||
        (data.autoForked
          ? !project.isTemplate || target.id !== data.projectId || target.projectKey === project.projectKey
          : target.projectKey !== project.projectKey)
      )
        throw Error('保存目标已改变，源码草稿已保留。');
      const savedFiles: SourceFile[] = data.bundle.sourceFiles;
      const edit = simple ? batch.edits[0] : undefined;
      const after = edit && savedFiles.find(f => f.path === edit.filePath);
      if (edit && !after) throw Error('没有找到已保存的文件，源码草稿已保留。');
      setLastSave(edit && after ? { path: edit.filePath, before: edit.baseContent, after: after.content } : undefined);
      recovery.clear();
      setConflict(undefined);
      checkpoint(null);
      updateDocs(savedFiles.filter(f => editable(f.path)).map(fromDisk));
      onSaved({ ...data, filePath: file.path });
      return data;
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
  if (!file)
    return (
      <div className="rs-work collapsed">
        <CodeExplorer key={project.projectKey} project={project} busy={busy} active="" />
        <p>在 src 目录中没有找到可编辑的 TypeScript 模块。可在左侧查阅工程代码。</p>
      </div>
    );
  return (
    <div
      className={'rs-work' + (preview ? '' : ' collapsed')}
      data-testid="retro-source"
      onKeyDown={e => {
        if (e.target instanceof Element && e.target.closest('dialog')) return;
        if (!busy) {
          if (e.key === 'F12') {
            e.preventDefault();
            void inspect(e.shiftKey ? 'references' : 'definition');
            return;
          }
          if (e.key === 'F2') {
            e.preventDefault();
            begin('rename');
            return;
          }
        }
        if (e.ctrlKey || e.metaKey) {
          if (e.key.toLowerCase() === 'i') {
            e.preventDefault();
            void inspect('hover');
            return;
          }
          if (e.shiftKey && e.code === 'Space') {
            e.preventDefault();
            void inspect('signatureHelp');
            return;
          }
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
      <CodeExplorer
        key={project.projectKey}
        project={project}
        drafts={docs}
        busy={busy}
        active={current}
        open={changeFile}
        create={() => begin('new')}
        move={() => begin('move')}
      />
      <dialog
        ref={actionRef}
        className="retro-advice"
        aria-label="文件与符号"
        onCancel={e => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={e => {
            e.preventDefault();
            void submitAction();
          }}
        >
          <h3>{action === 'new' ? '新建 TypeScript 文件' : action === 'move' ? '重命名文件' : '重命名符号'}</h3>
          <p>
            {action === 'rename'
              ? '输入新名称，检查修改后再保存。'
              : '支持 src/ 下的子目录。引用与文件改动将一起保存。'}
          </p>
          <input
            autoFocus
            value={name}
            aria-label="新名称"
            data-testid="retro-filename"
            onChange={e => setName(e.target.value)}
            disabled={busy}
          />
          {actionError && <p role="alert">{actionError}</p>}
          <footer>
            <button type="button" disabled={busy} onClick={() => actionRef.current?.close()}>
              取消
            </button>
            <button
              type="submit"
              data-testid="retro-file-accept"
              className="retro-primary"
              disabled={busy || !name.trim()}
            >
              确认文件操作
            </button>
          </footer>
        </form>
      </dialog>
      <section className="rs-editor">
        <nav className="rs-tabs" aria-label="已打开文件">
          {tabs.map(path => (
            <span key={path} className={path === current ? 'current' : ''}>
              <button
                type="button"
                aria-pressed={path === current}
                title={path}
                disabled={busy}
                onClick={() => changeFile(path)}
              >
                {docs.some(d => d.path === path && modified(d)) ? '● ' : ''}
                {path.split('/').pop()}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={'关闭标签 ' + path}
                  title="关闭标签，保留草稿"
                  onClick={() => {
                    const keep = tabs.filter(t => t !== path);
                    if (current === path) changeFile(keep[keep.length - 1]);
                    setTabs(keep);
                  }}
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </nav>
        <div className="rw-tools">
          <button
            type="button"
            title="跳回上个位置"
            disabled={busy}
            onClick={() => {
              const at = history.current.pop();
              if (at) navigate(at, false);
            }}
          >
            ←
          </button>
          <details className="rs-fns">
            <summary>导航 ▾</summary>
            <div
              onClick={e => {
                e.currentTarget.closest('details')?.removeAttribute('open');
              }}
            >
              <button type="button" onClick={() => void inspect('definition')}>
                跳到定义　 F12
              </button>
              <button type="button" onClick={() => void inspect('references')}>
                查找引用　 ⇧ F12
              </button>
              <button type="button" onClick={() => void inspect('hover')}>
                类型说明　 ⌘ I
              </button>
              <button type="button" onClick={() => void inspect('signatureHelp')}>
                参数提示　 ⌘ ⇧ 空格
              </button>
              <button type="button" onClick={() => begin('rename')}>
                重命名符号　F2
              </button>
            </div>
          </details>
          <button
            type="button"
            className={items.length ? 'rs-count' : ''}
            data-testid="retro-problems"
            onClick={() => showPanel(panel === 'issues' ? '' : 'issues')}
            aria-pressed={panel === 'issues'}
          >
            {status}
          </button>
          <div className="rw-gap" />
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
            context={{
              around:
                code.slice(Math.max(0, range[0] - 640), range[0]) + ' [选区] ' + code.slice(range[1], range[1] + 640),
              types:
                info ||
                code
                  .split('\n')
                  .filter(line => /^\s*(?:import (?:type )?|(?:export )?(?:interface|type) )/.test(line))
                  .join('\n')
                  .slice(0, 2200),
              issues: activeIssues.length
                ? activeIssues.slice(0, 8).map(d => ({ line: d.line + 1, code: d.code, message: d.message }))
                : undefined
            }}
            disabled={busy || !fragment.trim() || fragment.length > 12000}
            onApply={patch => replace(patch.replacement)}
          />
          {revert && (
            <button
              type="button"
              data-testid="retro-source-savepoint"
              disabled={busy}
              title="只替换当前草稿，保存后才写入文件"
              onClick={() => replace(lf(modified(file) ? revert.after : revert.before), 0, code.length)}
            >
              {modified(file) ? '回到保存点' : '撤销上次保存'}
            </button>
          )}
          <button
            type="button"
            data-testid="retro-source-save"
            className="retro-primary"
            onClick={save}
            disabled={busy || !dirty}
          >
            <Icon name="save" />
            {busy ? '保存中…' : project.isTemplate ? '保存为副本' : count > 1 ? '全部保存' : '保存'}
          </button>
        </div>
        {recovery.references.length > 0 && (
          <div className="rs-note">
            旧版只读草稿
            {recovery.references.map((draft, i) => (
              <button
                type="button"
                key={i}
                title={draft.path}
                data-testid="retro-recovery-reference"
                onClick={() => showReference(draft)}
              >
                {draft.path}
              </button>
            ))}
          </div>
        )}
        {reference && (
          <CodeReader
            project={project}
            entry={{
              path: reference.path,
              editable: false,
              reason: '这是旧版暂存的草稿，未写入工程。请及时复制所需内容。'
            }}
            draft={reference.content}
            close={() => showReference(undefined)}
          />
        )}
        {recovery.offer && !dirty && (
          <div className="rs-note">
            发现 {recovery.offer.drafts.length} 份本地草稿
            <button type="button" disabled={busy} onClick={restore}>
              恢复草稿
            </button>
            <button type="button" disabled={busy} onClick={recovery.dismiss}>
              忽略
            </button>
          </div>
        )}
        {recovery.failed && (
          <div role="alert" className="rw-error">
            浏览器无法暂存草稿，请及时保存。
          </div>
        )}
        {previous && previous.next === docs && (
          <div className="rs-note">
            文件操作已暂存，还没有写入项目。
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                updateDocs(previous.docs);
                choose(previous.path);
                setTabs([previous.path]);
                checkpoint(null);
              }}
            >
              撤销文件操作
            </button>
          </div>
        )}
        {pendingCode && (
          <div className="rs-snippet">
            <code>{pendingCode}</code>
            <button type="button" className="retro-primary" disabled={busy} onClick={insertSnippet}>
              插入 setup
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                replace(pendingCode);
                snippet(undefined);
              }}
            >
              插入到光标
            </button>
            <button type="button" onClick={() => snippet(undefined)}>
              取消
            </button>
          </div>
        )}
        <div className="rs-buffer">
          <div ref={gutter} className="rs-lines" aria-label="行号与临时断点">
            {numbers.map(n => (
              <button
                type="button"
                key={n}
                tabIndex={-1}
                className={
                  (activeIssues.some(d => d.line === n - 1) ? 'rs-line-bad ' : '') +
                  (breaks[current]?.includes(n) ? 'rs-stop' : '')
                }
                title={'第 ' + n + ' 行 · 在独立语句前设置临时断点，需打开浏览器开发者工具'}
                aria-pressed={!!breaks[current]?.includes(n)}
                onClick={() => {
                  const list = breaks[current] ?? [];
                  setBreaks({ ...breaks, [current]: list.includes(n) ? list.filter(m => m !== n) : [...list, n] });
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <pre ref={mirror} aria-hidden="true">
            {activeIssues.slice(0, 120).map((d, i) => (
              <span key={'error' + i} className="rs-wave" aria-hidden="true" style={{ top: 13 + d.line * 22 }}>
                {sourceRows[d.line]?.slice(0, d.character)}
                <i>
                  {sourceRows[d.line]?.slice(d.character, d.endLine === d.line ? d.endCharacter : undefined) || ' '}
                </i>
              </span>
            ))}
            {rendered}
            {'\n'}
          </pre>
          <textarea
            ref={ref}
            data-path={file.path}
            aria-label="编辑源代码"
            aria-describedby="retro-typing-guide"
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
        {panel && (
          <div className="rs-console">
            <header>
              <strong>{panel === 'issues' ? '问题列表' : panel === 'locations' ? '符号引用' : '类型说明'}</strong>
              <button type="button" onClick={() => showPanel('')} aria-label="关闭信息">
                ×
              </button>
            </header>
            {panel === 'info' ? (
              <pre>{info}</pre>
            ) : panel === 'locations' ? (
              locations.map((at, i) => (
                <button key={i} type="button" onClick={() => navigate(at)}>
                  {at.path} ({at.line + 1},{at.character + 1})　
                  {docs
                    .find(d => d.path === at.path)
                    ?.content.split('\n')
                    [at.line]?.trim()
                    .slice(0, 82)}
                </button>
              ))
            ) : items.length ? (
              items.map((d, i) => (
                <button key={i} type="button" onClick={() => navigate(d)}>
                  <strong>TS{d.code}</strong> {d.path} ({d.line + 1},{d.character + 1})　{d.message}
                </button>
              ))
            ) : (
              <p>{status}</p>
            )}
          </div>
        )}
        {Object.values(breaks).some(lines => lines.length > 0) && (
          <div className="rs-note">
            已启用预览断点 · 打开开发者工具查看局部变量和调用栈
            <button type="button" onClick={() => setBreaks({})}>
              清除断点
            </button>
          </div>
        )}
        {external && (
          <div className="rs-note">
            磁盘文件已变化，草稿仍保留。
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (modified(file) && !window.confirm('用磁盘文件替换当前草稿？其他文件的修改将保留。')) return;
                setConflict(undefined);
                updateDocs(old => old.map(d => (d.path === current ? fromDisk(latest!) : d)));
                choose(latest!.path);
                setTabs(old => old.map(t => (t === current ? latest!.path : t)));
                fail('');
                onRefresh();
              }}
            >
              重新读取文件
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm('确认已核对外部修改？保留草稿，下一次保存将覆盖该文件。')) {
                  updateDocs(old => old.map(d => (d.path === current ? { ...d, base: latest! } : d)));
                  fail('');
                }
              }}
            >
              保留我的稿件
            </button>
          </div>
        )}
        <div className="rw-status">
          <span id="retro-typing-guide" title="Tab 缩进，Shift + Tab 在无选区时退出编辑区">
            {current}　{row}:{column}　
            {fragment ? '已选 ' + fragment.length + ' 字符' : 'F12 定义 · F2 重命名 · 无选区时 ⇧Tab 离开'}
          </span>
          <span>{dirty ? count + ' 份草稿' : '已载入'}　UTF-8</span>
        </div>
      </section>
      {preview && (
        <RetroPreview
          id={project.id}
          projectKey={project.projectKey}
          origin={origin}
          docs={docs}
          layout={layout}
          breaks={breaks}
          jump={(path, line) => navigate({ path, line: line - 1, character: 0 })}
        />
      )}
    </div>
  );
}
