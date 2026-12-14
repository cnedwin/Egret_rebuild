// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import type { Layout } from './retro-layout';
import { Icon } from './RetroIcon';

type Props = { id: string; origin: string; layout: Layout; filePath: string; content: string };

// The last working frame stays live while the next draft is checked. Loading a new iframe resets the
// module graph and game's transient state, without restarting the workbench or writing a project revision.
export function RetroPreview({ id, origin, layout, filePath, content }: Props) {
  const [alias, open] = useState('');
  const [cycle, refresh] = useState(0);
  const [state, report] = useState('等待编译');
  const [message, fail] = useState('');
  const player = useRef<HTMLIFrameElement>(null);
  const latestLayout = useRef(layout);
  latestLayout.current = layout;

  useEffect(() => {
    const abort = new AbortController();
    report('等待编译');
    fail('');
    const timer = window.setTimeout(async () => {
      report('编译中…');
      try {
        const response = await fetch('/api/projects/' + encodeURIComponent(id) + '/ts-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filePath, content }),
          signal: abort.signal
        });
        const data = await response.json();
        if (abort.signal.aborted) return;
        if (!response.ok) throw Error(data.error || '无法编译');
        open(data.previewProjectId);
        report('启动中…');
      } catch (error) {
        if (abort.signal.aborted) return;
        report('编译失败');
        fail(error instanceof Error ? error.message : '预览失败');
      }
    }, 680);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [filePath, content, id, cycle]);

  useEffect(() => {
    function handle(event: MessageEvent) {
      const data = event.data;
      if (
        event.origin !== origin ||
        event.source !== player.current?.contentWindow ||
        data?.source !== 'egret-wing-stage'
      )
        return;
      if (data.type === 'ready') {
        player.current?.contentWindow?.postMessage(
          {
            target: 'egret-wing-stage',
            type: 'retro-apply',
            requestId: 1,
            playing: true,
            layout: latestLayout.current
          },
          origin
        );
      }
      if (data.type === 'runtime-error' || (data.type === 'retro-frame' && data.error)) {
        report('运行出错');
        fail(String(data.message || data.error));
      } else if (data.type === 'retro-frame')
        report(prev => (prev === '启动中…' || prev === '等待游戏启动' ? '运行中' : prev));
    }
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, [origin]);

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
        <small data-testid="retro-preview-status">{state}</small>
        <button type="button" onClick={() => refresh(cycle + 1)} title="重新编译运行">
          <Icon name="reload" />
        </button>
      </div>
      {message && (
        <div className="rw-error" role="alert">
          {message}
          {state === '编译失败' && alias && '（保留上次预览）'}
        </div>
      )}
      <div>
        {alias && (
          <iframe
            ref={player}
            key={alias}
            data-testid="retro-source-preview"
            title="TypeScript 游戏预览"
            sandbox="allow-scripts allow-same-origin"
            src={origin + '/stage.html?retro=1&draft=1&project=' + encodeURIComponent(alias)}
          />
        )}
      </div>
    </aside>
  );
}
