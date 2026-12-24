// SPDX-License-Identifier: Apache-2.0
// The code field of the workbench: line numbers, coloured text and marked mistakes behind a real textarea, which keeps
// native input, IME and undo. The source editor and the shader editor are both made of it.
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { declaredNames, glslTokens } from './shader/glsl';
import './retro-workspace.css';
import './retro-source.css';

export const LINE_HEIGHT = 22;
export const isShaderFile = (path: string) => /^src\/shaders\/.+\.ts$/.test(path);

// Never interpret game source as HTML.
export function highlight(code: string, shader = false) {
  if (code.length > 300000) return code;
  const tokens =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\.|[^\x60\\])*\x60|\b(?:import|from|export|as|const|let|var|function|type|new|class|extends|interface|return|if|else|for|of|in|while|switch|case|break|continue|async|await|try|catch|void|true|false|null|undefined|string|number|boolean|this)\b|\b\d+(?:\.\d+)?\b)/g;
  const own = shader ? declaredNames(code) : undefined;
  return code.split(tokens).map((s, i) =>
    i % 2 === 0 ? (
      s
    ) : shader && s.startsWith('\x60') ? (
      <span key={i}>
        {glslTokens(s, own).map((token, j) =>
          token.kind ? (
            <span key={j} className={token.kind}>
              {token.text}
            </span>
          ) : (
            token.text
          )
        )}
      </span>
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

/** Replaces a part of the text as typing would, so that the browser's own undo can take it back. */
export function typeInto(
  el: HTMLTextAreaElement,
  text: string,
  start: number,
  end: number,
  edit: (value: string) => void
) {
  el.focus();
  el.setSelectionRange(start, end);
  if (!document.execCommand(text ? 'insertText' : 'delete', false, text)) {
    el.setRangeText(text, start, end, 'end');
    edit(el.value);
  }
}

/** Enter keeps the indent and Tab moves the selected lines. Shift+Tab without a selection leaves the field. */
export function indentKey(
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  code: string,
  replace: (text: string, start: number, end: number) => void
) {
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

/** A place in the text, counted from 0. Without an end the mark reaches to the end of the line. */
export type CodeMark = { line: number; character: number; endLine?: number; endCharacter?: number; soft?: boolean };
type BufferProps = {
  /** The caller's textarea: it reads the selection and scrolls through it. */
  area: React.RefObject<HTMLTextAreaElement | null>;
  path: string;
  code: string;
  marks: CodeMark[];
  readOnly: boolean;
  label: string;
  linesLabel: string;
  testId: string;
  describedBy?: string;
  stops?: { lines: number[]; title: (line: number) => string; toggle: (line: number) => void };
  onEdit: (text: string, composing: boolean) => void;
  onSelect: (range: [number, number]) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onLeave?: () => void;
  children?: React.ReactNode;
};
export function CodeBuffer(props: BufferProps) {
  const { area, path, code, marks, stops } = props;
  const mirror = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => code.split('\n'), [code]);
  const rendered = useMemo(() => highlight(code, isShaderFile(path)), [code, path]);
  function sync() {
    const el = area.current;
    if (!el) return;
    if (gutter.current) gutter.current.scrollTop = el.scrollTop;
    if (mirror.current) {
      mirror.current.scrollTop = el.scrollTop;
      mirror.current.scrollLeft = el.scrollLeft;
    }
  }
  useLayoutEffect(sync, [code]);
  return (
    <div className="rs-buffer">
      <div ref={gutter} className="rs-lines" aria-label={props.linesLabel}>
        {rows.map((_, i) => {
          const n = i + 1;
          const bad = marks.some(d => d.line === i && !d.soft) ? 'rs-line-bad ' : '';
          return stops ? (
            <button
              type="button"
              key={n}
              tabIndex={-1}
              className={bad + (stops.lines.includes(n) ? 'rs-stop' : '')}
              title={stops.title(n)}
              aria-pressed={stops.lines.includes(n)}
              onClick={() => stops.toggle(n)}
            >
              {n}
            </button>
          ) : (
            <span key={n} className={bad}>
              {n}
            </span>
          );
        })}
      </div>
      <pre ref={mirror} aria-hidden="true">
        {marks.slice(0, 120).map((d, i) => (
          <span
            key={'error' + i}
            className={'rs-wave' + (d.soft ? ' rs-wave-soft' : '')}
            aria-hidden="true"
            style={{ top: 13 + d.line * LINE_HEIGHT }}
          >
            {rows[d.line]?.slice(0, d.character)}
            <i>{rows[d.line]?.slice(d.character, d.endLine === d.line ? d.endCharacter : undefined) || ' '}</i>
          </span>
        ))}
        {rendered}
        {'\n'}
      </pre>
      <textarea
        ref={area}
        data-path={path}
        aria-label={props.label}
        aria-describedby={props.describedBy}
        data-testid={props.testId}
        value={code}
        readOnly={props.readOnly}
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        wrap="off"
        onScroll={sync}
        onBlur={props.onLeave}
        onPointerDown={props.onLeave}
        onSelect={e => props.onSelect([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
        onChange={e => props.onEdit(e.target.value, !!(e.nativeEvent as InputEvent).isComposing)}
        onKeyDown={props.onKeyDown}
      />
      {props.children}
    </div>
  );
}
