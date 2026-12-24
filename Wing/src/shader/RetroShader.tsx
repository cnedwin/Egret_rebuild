// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { workbenchFetch as fetch } from '../workbench/request';
import { requestHeaders } from '../retro-documents';
import type { SourceFile } from '../RetroSource';
import type { EditorProps } from '../RetroWorkspace';
import type { Layout } from '../retro-layout';
import { Icon } from '../RetroIcon';
import { answer } from './model';
import { ShaderStudio } from './ShaderStudio';
import { t } from './text';

type Props = EditorProps & {
  files: SourceFile[];
  layout: Layout;
  origin: string;
  slots: { id: string; label?: string; kind?: string; url?: string | null }[];
  onAsk: (request: string) => void;
};
/** The shader page of the retro workspace. It has a stage of its own, which plays the saved game and takes drafts. */
export function RetroShader({ project, files, layout, origin, slots, onSaved, onState, onContext, onAsk }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [token, setToken] = useState(1);
  const [error, fail] = useState('');
  const base = useRef<unknown>(layout);
  const turn = useRef<Promise<void>>(Promise.resolve());
  const [pending, setPending] = useState<string>();
  const [status, setStatus] = useState({ dirty: false, busy: false });
  useEffect(() => {
    base.current = layout;
  }, [layout]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== origin) return;
      const d = event.data;
      if (d?.source !== 'egret-wing-stage') return;
      if (d.type === 'ready') fail('');
      // Shown here and nowhere else: this page never asks an agent for a repair by itself.
      if (d.type === 'runtime-error') fail(String(d.message ?? ''));
      if (d.type === 'layout-updated' && d.layout)
        turn.current = turn.current.then(async () => {
          try {
            const data = await answer(
              await fetch('/api/projects/' + encodeURIComponent(project.id) + '/layout', {
                method: 'POST',
                headers: requestHeaders(project.projectKey),
                body: JSON.stringify({ layout: d.layout, baseLayout: base.current })
              })
            );
            base.current = data.layout;
            onSaved(data);
          } catch (err) {
            fail(err instanceof Error ? err.message : String(err));
          }
        });
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [origin, project.id, project.projectKey, onSaved]);
  // The workspace hands a request over only when nothing is left to save.
  useEffect(() => {
    if (pending === undefined || status.dirty || status.busy) return;
    setPending(undefined);
    onAsk(pending);
  }, [pending, status, onAsk]);
  const report = useRef((dirty: boolean, busy: boolean) => {
    setStatus(old => (old.dirty === dirty && old.busy === busy ? old : { dirty, busy }));
  });
  useEffect(() => onState(status.dirty, status.busy), [status, onState]);
  return (
    <ShaderStudio
      mode="retro"
      project={project}
      files={files}
      layout={layout as any}
      slots={slots}
      frame={frame}
      origin={origin}
      onSaved={onSaved}
      onReload={() => setToken(n => n + 1)}
      onAsk={setPending}
      onState={report.current}
      onContext={onContext}
    >
      <section className="sh-stage">
        <div className="rw-tools">
          <strong>{t('stage')}</strong>
          <div className="rw-gap" />
          <button
            type="button"
            title={t('play')}
            aria-label={t('play')}
            onClick={() =>
              frame.current?.contentWindow?.postMessage(
                { target: 'egret-wing-stage', type: 'set-paused', paused: false, inspect: false },
                origin
              )
            }
          >
            <Icon name="play" />
          </button>
          <button type="button" title={t('retry')} aria-label={t('retry')} onClick={() => setToken(n => n + 1)}>
            <Icon name="reload" />
          </button>
        </div>
        <iframe
          ref={frame}
          title={t('stage')}
          data-testid="shader-stage"
          sandbox="allow-scripts allow-same-origin"
          style={{ aspectRatio: `${project.width} / ${project.height}` }}
          src={`${origin}/stage.html?project=${encodeURIComponent(project.id)}&t=${token}`}
        />
        {error && (
          <p className="sh-error" role="alert">
            {error}
          </p>
        )}
      </section>
    </ShaderStudio>
  );
}
