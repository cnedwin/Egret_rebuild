// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { restWithPreview } from '../workbench/request';
import { openSample, type Backend, type Sample, type SampleStage } from './sample';
import { hasErrors, type ShaderItem, type Value } from './model';
import { t } from './text';

export type Picture = { id: string; label: string; url: string };
type Props = {
  stageHost: SampleStage;
  item: ShaderItem;
  values: Record<string, Value>;
  textures: Record<string, string>;
  pictures: Picture[];
  /** The other backend can be tried where code is written; a simple panel shows one picture. */
  choices: boolean;
  /** It is drawn with values that show it, not with those of the game. */
  demo?: boolean;
};
export function ShaderSample({ stageHost, item, values, textures, pictures, choices, demo }: Props) {
  const [backend, setBackend] = useState<Backend>('webgl2');
  const [picture, setPicture] = useState('');
  const [trouble, setTrouble] = useState('');
  const [pictureError, setPictureError] = useState('');
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<'opening' | 'drawing' | 'failed'>('opening');
  const canvas = useRef<HTMLCanvasElement>(null);
  const sample = useRef<Sample | undefined>(undefined);
  const stage = item.stage;
  const now = useRef({ item, values, textures, picture });
  now.current = { item, values, textures, picture };
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const resting = useRef(false);
  useEffect(
    () =>
      restWithPreview(active => {
        resting.current = active;
        sample.current?.rest(active);
      }),
    []
  );
  const draw = () => {
    const one = sample.current;
    const { item, values, textures } = now.current;
    if (!one || !item.stage || hasErrors(item.problems)) return;
    chain.current = chain.current
      .then(() => one.shader(item, item.stage!, values, textures))
      .then(said => {
        if (sample.current !== one) return;
        // The sliders may have moved while the new material was loading its pictures.
        if (!said) one.values(now.current.values);
        setTrouble(said ?? '');
        setState('drawing');
      })
      .catch(error => sample.current === one && setTrouble(String(error?.message ?? error)));
  };
  useEffect(() => {
    let gone = false;
    let opened: Sample | undefined;
    setState('opening');
    setPictureError('');
    setTrouble('');
    openSample(canvas.current!, backend, stageHost, message => gone || setTrouble(message)).then(
      async one => {
        opened = one;
        if (gone) return one.close();
        sample.current = one;
        const startingPicture = now.current.picture;
        await one.picture(startingPicture).catch(error => {
          if (gone || now.current.picture !== startingPicture) return;
          setPictureError(String(error?.message ?? error));
          return one.picture('');
        });
        if (gone) return;
        draw();
        if (resting.current) one.rest(true);
      },
      error => {
        if (gone) return;
        setState('failed');
        setTrouble(String(error?.message ?? error));
      }
    );
    return () => {
      gone = true;
      if (sample.current === opened) sample.current = undefined;
      opened?.close();
    };
  }, [backend, stageHost.origin, stageHost.frame]);
  const source = stage ? JSON.stringify([stage.fragment, stage.vertex, item.shape, item.kind]) : '';
  // A stage going away can explicitly refuse an image before the new stage is ready.
  // Retry failed reads when it comes back. Already loaded textures stay cached.
  useEffect(() => {
    if (!pictureError && !(trouble && Object.keys(textures).length)) return;
    const ready = (event: MessageEvent) => {
      if (
        event.origin !== stageHost.origin ||
        event.source !== stageHost.frame.current?.contentWindow ||
        event.data?.source !== 'egret-wing-stage' ||
        event.data?.type !== 'ready'
      )
        return;
      setRetry(n => n + 1);
    };
    window.addEventListener('message', ready);
    return () => window.removeEventListener('message', ready);
  }, [pictureError, trouble, stageHost.origin, stageHost.frame, JSON.stringify(textures)]);
  useEffect(draw, [source, JSON.stringify(textures), retry]);
  useEffect(() => sample.current?.values(values), [JSON.stringify(values)]);
  useEffect(() => {
    const one = sample.current;
    let gone = false;
    setPictureError('');
    one
      ?.picture(picture)
      .catch(error => !gone && sample.current === one && setPictureError(String(error?.message ?? error)));
    return () => {
      gone = true;
    };
  }, [picture, retry]);
  const gpu = 'gpu' in navigator;
  return (
    <section className="sh-sample" data-testid="shader-sample" data-state={state} data-backend={backend}>
      <header>
        <strong>{t('sample')}</strong>
        {choices && (
          <div className="segmented" role="group" aria-label={t('sample')}>
            {(['webgl2', 'webgpu'] as Backend[]).map(one => (
              <button
                type="button"
                key={one}
                className={one === backend ? 'active' : ''}
                aria-pressed={one === backend}
                disabled={one === 'webgpu' && !gpu}
                title={one === 'webgpu' && !gpu ? t('webgpuMissing') : undefined}
                onClick={() => setBackend(one)}
              >
                {one === 'webgl2' ? 'WebGL2' : 'WebGPU'}
              </button>
            ))}
          </div>
        )}
      </header>
      {/* A canvas keeps its first kind of context, so another backend needs another canvas. */}
      <canvas key={backend} ref={canvas} role="img" aria-label={t('sample') + ' · ' + item.name} />
      {pictures.length > 0 && (
        <label>
          <span>{t('samplePicture')}</span>
          <select value={picture} onChange={e => setPicture(e.target.value)} data-testid="shader-sample-picture">
            <option value="">{t('figure')}</option>
            {pictures.map(one => (
              <option key={one.id} value={one.url}>
                {one.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {state === 'failed' ? (
        <small role="status">
          {t('sampleFailed')} {choices && trouble}
        </small>
      ) : hasErrors(item.problems) ? (
        <small role="status">{t('sampleWaiting')}</small>
      ) : (
        ((pictureError || trouble) && <small role="status">{pictureError || trouble}</small>) ||
        (demo && <small>{t('demo')}</small>)
      )}
    </section>
  );
}
