// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import type { StrikeCheck } from './retro-strike-check';
import type { RigDraft } from './retro-rig-design';
import { createRigView, type RigSource } from './retro-rig-view';

export const actionLabel = (name: string) =>
  new Map(
    Object.entries({
      idle: '待机',
      move: '移动',
      attack: '攻击',
      hit: '受击',
      rise: '腾空',
      dive: '俯冲',
      draw: '拔刀',
      quickdraw: '拔刀快斩',
      land: '落地'
    })
  ).get(name) ?? name;

type Take = RigSource & { textureBytes: number };
type Props = { draft: RigDraft; projectId: string; projectKey: string; close: () => void };

export function RetroRehearsal({ draft, projectId, projectKey, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [take, setTake] = useState<Take>();
  const [strike, setStrike] = useState<StrikeCheck>();
  const [error, setError] = useState('');
  const [light, setLight] = useState(false);
  const [clip, setClip] = useState('idle');
  const [zoom, setZoom] = useState(1);
  const [running, setRunning] = useState(true);
  const [phase, setPhase] = useState(0);
  const player = useRef<Awaited<ReturnType<typeof createRigView>> | null>(null);
  const cursor = useRef(0);
  const percentage = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const ctrl = new AbortController();
    const { signal } = ctrl;
    async function load() {
      if (!draft.artwork.length) return;
      const r = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/retro-rig-rehearse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-wing-project-key': projectKey },
        body: JSON.stringify({ artwork: draft.artwork }),
        signal
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || '预演失败，请检查图层。');
      signal.throwIfAborted();
      const view = await createRigView(canvas.current!, data, signal, true);
      if (signal.aborted) {
        view.dispose();
        return;
      }
      player.current = view;
      if (draft.review?.groundStrike) setStrike(view.inspectStrike());
      setTake(data);
    }
    void load().catch(e => {
      if (!signal.aborted) setError(e.message);
    });
    return () => {
      ctrl.abort();
      player.current?.dispose();
      player.current = null;
      el.close();
    };
  }, [draft, projectId, projectKey]);

  useEffect(() => {
    const view = player.current;
    if (!take || !view || error) return;
    let frame = 0,
      previous = 0;
    const display = (now: number) => {
      try {
        if (previous && running) cursor.current += Math.min(0.1, (now - previous) / 1000);
        previous = now;
        const duration = view.show(take.document.animations, clip, cursor.current, zoom, { x: 0, y: 0 }).duration;
        if (duration > 0 && cursor.current >= duration && running) cursor.current %= duration;
        if (percentage.current) percentage.current.value = String(Math.min(1, cursor.current / (duration || 1)));
        if (running) frame = requestAnimationFrame(display);
      } catch (e) {
        setError(e instanceof Error ? e.message : '动作播放失败');
      }
    };
    const resize = new ResizeObserver(() => {
      if (!running) display(performance.now());
    });
    resize.observe(canvas.current!);
    frame = requestAnimationFrame(display);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [take, clip, zoom, running, phase, error]);

  function inspect(clipName: string, at: number) {
    const view = player.current;
    if (!view || !take) return;
    const duration = view.show(take.document.animations, clipName, 0, zoom, { x: 0, y: 0 }).duration;
    cursor.current = at * duration;
    setClip(clipName);
    setRunning(false);
    setPhase(n => n + 1);
  }
  return (
    <dialog
      className="rr-rehearsal"
      ref={dialog}
      data-testid="retro-rehearsal"
      onCancel={e => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <strong>{draft.title}</strong>
        <span>
          {draft.bones} 根骨骼 · {draft.clips.length} 个动作
        </span>
        <button type="button" onClick={() => setLight(!light)}>
          {light ? '深色背景' : '浅色背景'}
        </button>
        <button type="button" data-testid="retro-rehearsal-close" onClick={close}>
          返回设计
        </button>
      </header>
      <div className="rr-stage-art" data-light={light}>
        <canvas aria-label="龙骨动作预演" ref={canvas} hidden={!take || !!error} />
        {(!take || error) && <img src={draft.preview} alt="原画" />}
        {error ? (
          <span role="alert">{error}</span>
        ) : !take && draft.artwork.length > 0 ? (
          <span role="status">正在检查关节与动作…</span>
        ) : null}
      </div>
      {take && !error && (
        <footer>
          <div>
            {draft.clips.map(name => (
              <button
                key={name}
                type="button"
                data-testid={'retro-rehearse-' + name}
                aria-pressed={clip === name}
                onClick={() => {
                  cursor.current = 0;
                  setClip(name);
                  setRunning(true);
                }}
              >
                {actionLabel(name)}
              </button>
            ))}
            {strike && (
              <button
                type="button"
                data-testid="retro-strike-check"
                onClick={() => inspect('attack', strike.at)}
                title="按攻击动作中武器或手部与足底的网格边界估计，请核对实际画面"
              >
                {strike.note}
              </button>
            )}
            {draft.review?.spots.map(spot => (
              <button
                key={'spot-' + spot.clip}
                type="button"
                data-testid={'retro-spot-' + spot.clip}
                title={'检查 ' + spot.part + ' 与相邻部件是否脱节'}
                onClick={() => inspect(spot.clip, spot.at)}
              >
                检查关节 · {actionLabel(spot.clip)} {Math.round(spot.at * 100)}%
              </button>
            ))}
          </div>
          <div>
            <button type="button" onClick={() => setRunning(!running)}>
              {running ? '暂停' : '播放'}
            </button>
            <input
              aria-label="动作进度"
              type="range"
              min="0"
              max="1"
              step=".001"
              ref={percentage}
              onInput={e => {
                const view = player.current;
                if (!view) return;
                const t = Number(e.currentTarget.value);
                const duration = view.show(take.document.animations, clip, 0, zoom, { x: 0, y: 0 }).duration;
                cursor.current = t * duration;
                setPhase(v => v + 1);
                setRunning(false);
              }}
            />
            <label>
              缩放{' '}
              <input
                aria-label="画面缩放"
                type="range"
                min=".45"
                max="2.6"
                step=".05"
                value={zoom}
                onChange={e => setZoom(Number(e.currentTarget.value))}
              />
            </label>
            <span>图集 RGBA 估算 {(take.textureBytes / 1048576).toFixed(2)} MiB</span>
          </div>
        </footer>
      )}
    </dialog>
  );
}
