// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useRef, useState } from 'react';

type Reply = {
  enabled?: boolean;
  ready?: boolean;
  busy?: boolean;
  error?: string;
  lease?: string;
  out?: string;
  frame?: number | null;
  paused?: boolean;
  recording?: boolean;
  cpu?: number | null;
  gpu?: number | null;
  fps?: number | null;
  privateBytes?: number | null;
  sampleMs?: number | null;
  audibleFrames?: number | null;
  image?: string | null;
  video?: string;
  count?: number;
  truncated?: boolean;
  audio?: boolean;
  report?: boolean;
};

function number(value: number | null | undefined, suffix = '') {
  return value == null ? '—' : value.toFixed(1) + suffix;
}

/** This panel only controls the child it starts. It never connects to an existing game process. */
export function PlayerPanel({ project, projectKey }: { project: string; projectKey: string }) {
  const endpoint = '/api/desktop/player/' + encodeURIComponent(project);
  const [available, setAvailable] = useState<Reply>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Reply>();
  const [sample, setSample] = useState<Reply>();
  const [picture, setPicture] = useState('');
  const [video, setVideo] = useState('');
  const [keyboard, setKeyboard] = useState('Space');
  const [point, setPoint] = useState(['0', '0']);
  const lease = useRef('');
  const alive = useRef(false);
  const running = !!result?.lease;

  async function send(op: string, args: Record<string, unknown> = {}, closing = false) {
    const response = await fetch(endpoint, {
      method: 'POST',
      keepalive: closing,
      headers: { 'Content-Type': 'application/json', 'X-Wing-Player': 'control', 'X-Wing-Project-Key': projectKey },
      body: JSON.stringify({ op, ...args, ...(lease.current ? { lease: lease.current } : {}) })
    });
    const data: Reply = await response.json();
    if (!response.ok) {
      if (response.status === 410 || response.status === 403) {
        lease.current = '';
        if (alive.current) setResult(old => old && { ...old, lease: undefined, recording: false });
      }
      throw Error(data.error || '无法连接播放器。');
    }
    return data;
  }

  function release() {
    if (!lease.current) return;
    void send('stop', {}, true).catch(() => {});
    lease.current = '';
  }

  useEffect(() => {
    alive.current = true;
    void send('status')
      .then(data => {
        if (alive.current) setAvailable(data);
      })
      .catch(() => {});
    const leave = () => {
      release();
      setResult(undefined);
    };
    window.addEventListener('pagehide', leave);
    return () => {
      alive.current = false;
      window.removeEventListener('pagehide', leave);
      release();
    };
  }, [endpoint, projectKey]);

  async function act(op: string, args: Record<string, unknown> = {}) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await send(op, args);
      if (data.lease) lease.current = data.lease;
      if (!alive.current) {
        release();
        return;
      }
      if (data.video) setVideo(data.video + ' · ' + (data.count ?? 0) + ' 帧' + (data.truncated ? ' · 已截断' : ''));
      if (op === 'start') {
        setResult(data);
        setSample(undefined);
        setPicture('');
        setVideo('');
      } else if (op === 'stop') {
        lease.current = '';
        setResult(old => ({ ...old, ...data, lease: undefined, recording: false }));
      } else {
        if (op === 'inspect') setSample(data);
        if (op === 'screenshot') {
          setPicture(data.image || '');
          if (!data.image) setError('截图已保存，超过 16 MiB 的图片请在输出目录中查看。');
        }
        setResult(old => ({ ...old, frame: data.frame ?? old?.frame, paused: data.paused, recording: data.recording }));
      }
    } catch (problem) {
      if (alive.current) setError((problem as Error).message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  if (!available?.enabled) return null;
  const paused = result?.paused;
  const recording = result?.recording;
  return (
    <div className="mobile-result player-debug" data-testid="player-debug">
      <strong>桌面播放器调试</strong>
      {!available.ready ? (
        <div className="mobile-detail" role="alert">
          请检查本机配置的开发版播放器和预打包场景，重新启动 Wing。
        </div>
      ) : (
        <>
          <div className="mobile-detail">
            只运行启动 Wing 时指定的场景。改动后请重新打包并重启 Wing。关闭面板或闲置两分钟后停止。
          </div>
          <div className="mobile-row">
            {running ? (
              <>
                <span role="status">
                  第 {result?.frame ?? '—'} 帧 · {paused ? '暂停' : '运行中'}
                  {recording ? ' · 正在录制' : ''}
                </span>
                <button type="button" className="mobile-link" disabled={busy} onClick={() => act('stop')}>
                  停止并保存
                </button>
              </>
            ) : (
              <button
                type="button"
                className="mobile-primary"
                data-testid="player-start"
                disabled={busy}
                onClick={() => act('start')}
              >
                启动无头调试
              </button>
            )}
          </div>
          {running && (
            <>
              <div className="mobile-actions">
                <button
                  type="button"
                  className="mobile-primary"
                  disabled={busy || recording}
                  onClick={() => act(paused ? 'resume' : 'pause')}
                >
                  {paused ? '继续' : '暂停'}
                </button>
                {[1, 10, 30].map(frames => (
                  <button
                    key={frames}
                    type="button"
                    className="mobile-link"
                    disabled={busy || !paused}
                    onClick={() => act('advance', { frames })}
                  >
                    推进 {frames} 帧
                  </button>
                ))}
                <button type="button" className="mobile-link" disabled={busy} onClick={() => act('inspect')}>
                  采样指标
                </button>
                <button type="button" className="mobile-link" disabled={busy} onClick={() => act('screenshot')}>
                  截图
                </button>
                <button
                  type="button"
                  className="mobile-link"
                  disabled={busy || !paused}
                  onClick={() => act(recording ? 'endRecord' : 'record')}
                >
                  {recording ? '结束录制' : '录制画面'}
                </button>
              </div>
              <div className="mobile-detail">
                暂停时录制，手动推进后结束录制。画面按 30 帧/秒保存为 AVI，原生混音另存为 WAV。录制前请确认磁盘空间。
              </div>
              <div className="mobile-actions">
                <select aria-label="按键" value={keyboard} onChange={e => setKeyboard(e.target.value)}>
                  {[
                    'Space',
                    'Enter',
                    'Escape',
                    'ArrowUp',
                    'ArrowDown',
                    'ArrowLeft',
                    'ArrowRight',
                    'KeyW',
                    'KeyA',
                    'KeyS',
                    'KeyD'
                  ].map(k => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="mobile-link"
                  disabled={busy}
                  onClick={() => act('key', { key: keyboard, down: true })}
                >
                  按下
                </button>
                <button
                  type="button"
                  className="mobile-link"
                  disabled={busy}
                  onClick={() => act('key', { key: keyboard, down: false })}
                >
                  松开
                </button>
                <button type="button" className="mobile-link" disabled={busy} onClick={() => act('release')}>
                  释放输入
                </button>
              </div>
              <div className="mobile-actions">
                {['X', 'Y'].map((name, i) => (
                  <label key={name}>
                    {name}{' '}
                    <input
                      type="number"
                      min="0"
                      max="16384"
                      value={point[i]}
                      onChange={e => setPoint(point.map((v, j) => (i === j ? e.target.value : v)))}
                    />
                  </label>
                ))}
                <button
                  type="button"
                  className="mobile-link"
                  disabled={busy || point.some(v => !v)}
                  onClick={() => act('tap', { x: Number(point[0]), y: Number(point[1]) })}
                >
                  点按
                </button>
                <span className="mobile-detail">
                  经典场景用舞台坐标，WebGPU 用窗口左上角起算的 CSS 像素。暂停时按键推进 1 帧，点按至少推进 3 帧。
                </span>
              </div>
            </>
          )}
          {sample && (
            <div className="mobile-detail">
              <dl className="player-metrics">
                <div>
                  <dt>CPU</dt>
                  <dd>{number(sample.cpu, '%')}</dd>
                </div>
                <div>
                  <dt>GPU 最忙引擎</dt>
                  <dd>{number(sample.gpu, '%')}</dd>
                </div>
                <div>
                  <dt>私有内存</dt>
                  <dd>{number(sample.privateBytes == null ? null : sample.privateBytes / 1048576, ' MiB')}</dd>
                </div>
                <div>
                  <dt>每秒推进</dt>
                  <dd>{number(sample.fps, ' 帧')}</dd>
                </div>
                <div>
                  <dt>混音有声帧</dt>
                  <dd>{sample.audibleFrames ?? '—'}</dd>
                </div>
              </dl>
              采样于第 {sample.frame ?? '—'} 帧，CPU 采样窗口 {number(sample.sampleMs, ' ms')}。缺项显示
              —，推进速度不代表屏幕帧率。
            </div>
          )}
          {picture && <img src={picture} alt="播放器最近一次截图" />}
          {video && <div className="mobile-detail">{video}</div>}
          {result?.out && (
            <>
              <code>{result.out}</code>
              {!running && (
                <div className="mobile-detail">
                  已停止{result.report ? ' · report.json' : ''}
                  {result.audio ? ' · mix.wav' : ''}
                </div>
              )}
            </>
          )}
          {error && <div role="alert">{error}</div>}
        </>
      )}
    </div>
  );
}
