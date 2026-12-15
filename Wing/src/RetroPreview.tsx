// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Layout } from './retro-layout';
import { modified, requestHeaders, type Document } from './retro-documents';
import { Icon } from './RetroIcon';

type Props = {
  id: string;
  projectKey: string;
  origin: string;
  layout: Layout;
  docs: Document[];
  breaks: Record<string, number[]>;
  jump: (file: string, line: number) => void;
};
type Frame = { alias: string; playing: boolean };
type Failure = { message: string; path?: string; line?: number; current?: boolean };

function snapshot(docs: Document[], breaks: Props['breaks']) {
  const main = docs.find(d => d.path === 'src/main.ts') ?? docs[0];
  const draft = (doc: Document) => {
    return { filePath: doc.path, content: doc.content, breakpoints: breaks[doc.path] };
  };
  return {
    ...draft(main),
    files: docs.filter(d => d !== main && (modified(d) || breaks[d.path]?.length)).map(draft),
    removed: docs.flatMap(d => (d.base && d.base.path !== d.path ? [d.base.path] : []))
  };
}

export function RetroPreview({ id, projectKey, origin, layout, docs, breaks, jump }: Props) {
  const [frames, update] = useState<Frame[]>([]);
  const [cycle, refresh] = useState(0);
  const [state, report] = useState('等待编译');
  const [failure, fail] = useState<Failure>();
  const [watch, inspect] = useState(false);
  const [info, display] = useState('');
  const [resume, retain] = useState(true);
  const editor = useRef(crypto.randomUUID());
  const alive = useRef(new Set<string>());
  const active = useRef('');
  const candidate = useRef('');
  const players = useRef(new Map<string, HTMLIFrameElement>());
  const save = useRef<unknown>(null);
  const latestLayout = useRef(layout);
  latestLayout.current = layout;
  const request = useMemo(() => JSON.stringify(snapshot(docs, breaks)), [docs, breaks]);
  const endpoint = '/api/projects/' + encodeURIComponent(id) + '/ts-preview';
  function drop(alias: string) {
    if (!alias || !alive.current.delete(alias)) return;
    void fetch(endpoint + '/' + encodeURIComponent(alias), {
      method: 'DELETE',
      keepalive: true,
      headers: requestHeaders(projectKey)
    }).catch(() => {});
  }
  useEffect(() => {
    function release() {
      for (const alias of alive.current) drop(alias);
    }
    function onHide(e: PageTransitionEvent) {
      if (!e.persisted) release();
    }
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      release();
    };
  }, [endpoint, projectKey]);
  useEffect(() => {
    let cancelled = false;
    if (candidate.current) {
      drop(candidate.current);
      candidate.current = '';
      update(prev => prev.filter(f => f.playing));
    }
    report('等待编译');
    fail(undefined);
    const timer = setTimeout(async () => {
      report('编译中…');
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: requestHeaders(projectKey),
          body: JSON.stringify({
            ...JSON.parse(request),
            editorId: editor.current,
            keepAlive: active.current || undefined
          })
        });
        const data = await response.json();
        if (!response.ok) {
          if (cancelled) return;
          const message = data.error || '无法编译';
          const line = Number(/(?:\(|:)(\d+)[,:]/.exec(message)?.[1]) || 1;
          fail({ message, path: data.filePath, line });
          report('编译失败');
          return;
        }
        const alias = data.previewProjectId;
        alive.current.add(alias);
        if (cancelled) {
          drop(alias);
          return;
        }
        candidate.current = alias;
        update(old => [...old.filter(f => f.playing), { alias, playing: false }]);
        report('启动中…');
      } catch (err) {
        if (!cancelled) {
          report('编译失败');
          fail({ message: err instanceof Error ? err.message : '本地预览不可用' });
        }
      }
    }, 680);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [request, endpoint, projectKey, cycle]);

  useEffect(() => {
    function handle(event: MessageEvent) {
      const d = event.data;
      if (event.origin !== origin || d?.source !== 'egret-wing-stage') return;
      const entry = [...players.current].find(([, el]) => el.contentWindow === event.source);
      if (!entry) return;
      const [alias, el] = entry;
      if (alias === active.current) {
        if ((d.type === 'telemetry' || d.type === 'save-updated') && d.saveData && resume) save.current = d.saveData;
        if (d.type === 'telemetry' && watch) {
          try {
            display(JSON.stringify({ scene: d.currentScene, fps: d.fps, state: d.state }, null, 2).slice(0, 3600));
          } catch {}
        }
        if (d.type === 'runtime-error' && !candidate.current) {
          report('运行出错');
          fail({ message: String(d.message), current: true });
        }
        return;
      }
      if (alias !== candidate.current) return;
      const send = (message: object) =>
        el.contentWindow?.postMessage({ target: 'egret-wing-stage', ...message }, origin);
      if (d.type === 'retro-restore') send({ type: 'retro-resume', saved: resume ? save.current : null });
      if (d.type === 'ready') send({ type: 'retro-apply', requestId: 1, playing: true, layout: latestLayout.current });
      if (d.type === 'runtime-error' || (d.type === 'retro-frame' && d.error)) {
        drop(alias);
        candidate.current = '';
        update(old => old.filter(f => f.playing));
        report('运行出错');
        fail({ message: String(d.message || d.error) });
      } else if (d.type === 'retro-frame') {
        if (resume && d.saveData) save.current = d.saveData;
        drop(active.current);
        active.current = alias;
        candidate.current = '';
        update([{ alias, playing: true }]);
        report('运行中');
        fail(undefined);
      }
    }
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, [origin, watch, resume, endpoint, projectKey]);
  useEffect(() => {
    if (state !== '启动中…') return;
    const timer = setTimeout(() => report('等待游戏启动'), 15000);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <aside className="rs-preview">
      <div className="rw-tools">
        实时预览
        <div className="rw-gap" />
        <small role="status" data-testid="retro-preview-status">
          {state}
        </small>
        <button
          type="button"
          title="查看场景和 wing.state 中的变量"
          aria-pressed={watch}
          onClick={() => inspect(!watch)}
        >
          监视
        </button>
        <button type="button" title="重新编译运行" onClick={() => refresh(cycle + 1)}>
          <Icon name="reload" />
        </button>
      </div>
      {failure && (
        <div className="rw-error" role="alert">
          {failure.path && (
            <button type="button" onClick={() => jump(failure.path!, failure.line ?? 1)}>
              {failure.path} · {failure.line}
            </button>
          )}{' '}
          {failure.message}
          {active.current && !failure.current && '（保留上次预览）'}
        </div>
      )}
      <div className="rs-players">
        {frames.map(({ alias, playing }) => (
          <iframe
            ref={el => {
              if (el) players.current.set(alias, el);
              else players.current.delete(alias);
            }}
            key={alias}
            title={playing ? 'TypeScript 游戏预览' : '正在启动下一版游戏'}
            sandbox="allow-scripts allow-same-origin"
            className={playing ? '' : 'rs-warming'}
            aria-hidden={!playing}
            tabIndex={playing ? 0 : -1}
            data-testid={playing ? 'retro-source-preview' : 'retro-source-candidate'}
            src={origin + '/stage.html?retro=1&draft=1&resume=1&project=' + encodeURIComponent(alias)}
          />
        ))}
        {watch && <pre className="rs-watch">{info || '等待下一帧状态…'}</pre>}
      </div>
      <label className="rs-resume">
        <input
          type="checkbox"
          checked={resume}
          onChange={e => {
            retain(e.target.checked);
            if (!e.target.checked) save.current = null;
          }}
        />{' '}
        重编译时沿用试玩存档
      </label>
    </aside>
  );
}
