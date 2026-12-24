// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react';
import { CodeBuffer, indentKey, LINE_HEIGHT, typeInto, type CodeMark } from '../CodeBuffer';
import { offset } from '../retro-documents';
import { useVersionWriter } from '../workbench/git-editor';
import { hasErrors, repairBrief, type Problem } from './model';
import { say, t } from './text';
import type { Studio } from './useShaderStudio';

/** The source of one shader with its mistakes beside it. The same code field as the source editor's. */
export function ShaderEditor({ studio, busy }: { studio: Studio; busy: boolean }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [range, select] = useState<[number, number]>([0, 0]);
  const { code, path, problems, live } = studio;
  useVersionWriter(studio.save as never);
  const marks: CodeMark[] = problems
    .filter(one => one.path === path)
    .map(one => ({
      line: one.line - 1,
      character: one.column - 1,
      endLine: one.line - 1,
      endCharacter: one.endColumn ? one.endColumn - 1 : wordEnd(code, one),
      soft: one.severity === 'warning'
    }));
  function go(one: Problem) {
    if (one.path !== path) return studio.select(one.path);
    const el = area.current;
    if (!el) return;
    const start = offset(code, one.line - 1, one.column - 1);
    el.focus();
    const end = offset(code, one.line - 1, one.endColumn ? one.endColumn - 1 : wordEnd(code, one));
    el.setSelectionRange(start, end);
    select([start, end]);
    el.scrollTop = Math.max(0, (one.line - 5) * LINE_HEIGHT);
    el.scrollLeft = 0;
  }
  const errors = problems.filter(one => one.severity === 'error').length;
  const before = code.slice(0, range[0]);
  const row = before.split('\n').length;
  const stageWords = !live
    ? ''
    : live.state === 'compiling'
      ? t('compiling')
      : live.state === 'failed'
        ? t('kept')
        : live.reload
          ? t('reload')
          : live.unused
            ? t('hotUnused')
            : t('hot');
  return (
    <section
      className="rs-editor sh-editor"
      onKeyDown={e => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void studio.save();
        } else if (e.key === 'F8' && problems.length) {
          e.preventDefault();
          const next = problems.find(one => one.line > row) ?? problems[0];
          go(next);
        }
      }}
    >
      <div className="rw-tools">
        <strong title={path}>
          {studio.dirty ? '● ' : ''}
          {path.split('/').pop()}
        </strong>
        <span
          role="status"
          className={'sh-status' + (errors ? ' bad' : '')}
          data-testid="shader-check"
          data-state={studio.checking ? 'checking' : errors ? 'failed' : 'passed'}
        >
          {studio.checking ? t('checking') : errors ? `${t('problems')} ${errors}` : t('noProblems')}
        </span>
        <div className="rw-gap" />
        {studio.dirty && (
          <button
            type="button"
            data-testid="shader-discard"
            disabled={busy}
            onClick={() => window.confirm(t('discardAsk')) && studio.discard()}
          >
            {t('discard')}
          </button>
        )}
        <button
          type="button"
          className="retro-primary"
          data-testid="shader-save"
          disabled={busy || !studio.dirty}
          onClick={() => void studio.save()}
        >
          {studio.saving === 'code' ? t('saving') : studio.project.isTemplate ? t('saveCopy') : t('save')}
        </button>
      </div>
      <CodeBuffer
        area={area}
        path={path}
        code={code}
        marks={marks}
        readOnly={busy}
        label={t('editCode')}
        linesLabel={t('lineNumbers')}
        testId="shader-editor"
        describedBy="shader-typing-guide"
        onSelect={select}
        onEdit={studio.edit}
        onKeyDown={e => {
          if (busy || e.nativeEvent.isComposing || e.keyCode === 229) return;
          indentKey(e, code, (text, start, end) => typeInto(area.current!, text, start, end, studio.edit));
        }}
      />
      {studio.gone && studio.dirty && (
        <p className="sh-error" role="alert" data-testid="shader-gone">
          {t('goneDraft')}
        </p>
      )}
      {studio.conflict && (
        <p className="sh-error" role="alert" data-testid="shader-conflict">
          {t('conflict')}{' '}
          <button type="button" data-testid="shader-keep-mine" onClick={studio.keepMine}>
            {t('keepMine')}
          </button>
        </p>
      )}
      {problems.length > 0 && (
        <div className="rs-console sh-problems" data-testid="shader-problems">
          <header>
            <strong>
              {t('problems')} {problems.length}
            </strong>
            {hasErrors(problems) && (
              <button
                type="button"
                data-testid="shader-repair"
                title={t('repairAbout')}
                disabled={busy || studio.checking}
                onClick={async () => {
                  const brief = repairBrief(path, problems);
                  if (studio.dirty && !(await studio.save())) return;
                  studio.ask(brief);
                }}
              >
                {t('repair')}
              </button>
            )}
          </header>
          {problems.map((one, i) => (
            <button key={i} type="button" onClick={() => go(one)} data-severity={one.severity}>
              <strong>
                {one.path === path ? '' : one.path + ' '}
                {one.line}:{one.column}
              </strong>{' '}
              {say(one.message)}
            </button>
          ))}
        </div>
      )}
      <div className="rw-status">
        <span id="shader-typing-guide" title={t('leave')}>
          {row}:{range[0] - before.lastIndexOf('\n')}　{t('leave')}
        </span>
        <span role="status" data-testid="shader-live" data-state={live?.state}>
          {stageWords}
          {live?.state === 'ready' && live.reload && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                // Saving starts the stage anew by itself when names or types changed.
                if (studio.dirty) await studio.save();
                else studio.reload();
              }}
            >
              {t('reloadNow')}
            </button>
          )}
        </span>
      </div>
    </section>
  );
}
/** Where a mistake without an end stops: after the word it starts at. */
function wordEnd(code: string, one: Problem) {
  const line = code.split('\n')[one.line - 1] ?? '';
  const word = /^\w+/.exec(line.slice(one.column - 1))?.[0].length ?? 1;
  return one.column - 1 + word;
}
