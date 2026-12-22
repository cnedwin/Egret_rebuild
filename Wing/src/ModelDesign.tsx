// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { modelView } from './model-view';
import './model-design.css';

type Draft = {
  canRefine: boolean;
  canSeeViews?: boolean;
  requested?: { model: string; effort: string };
  description: string;
  token: string;
  model: string;
  provider: string;
  /** Not known of an applied model whose slot was written anew since. */
  modelStats?: { parts: number; triangles: number; lofts?: number };
  /** Whether the model was written as code or put together from parts, and what stood in the way of code. */
  route: 'code' | 'parts';
  instead?: 'browser' | 'code';
  /** The model the slot already has, opened again to be changed. */
  applied?: boolean;
  /** Whether the model had to correct its first plan, and the parts Wing moved because they stood apart. */
  corrected?: boolean;
  moved?: string[];
};
type Props = {
  project: string;
  slot: {
    id: string;
    label: string;
    prompt: string;
    rig?: boolean;
    clips?: string[];
    url?: string | null;
    glbUrl?: string | null;
  };
  template: boolean;
  planner?: { model: string; effort: string };
  onClose: () => void;
  onApply: (result: any) => void;
};

type Capture = { current: (() => string) | null };
const reviewRequest = '请根据四视图检查轮廓、穿插、接缝和材质层次，优先解决画面中最明显的问题，保留主体设计。';
// Copy the canvas immediately after each render. Do not capture the page, project files or user input.
function fourViews(surface: HTMLCanvasElement, draw: (yaw: number, pitch: number, zoom: number) => void) {
  const sheet = document.createElement('canvas');
  sheet.width = 1000;
  sheet.height = 720;
  const ctx = sheet.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('无法生成四视图，草稿已保留。');
  ctx.fillStyle = '#142d4c';
  ctx.fillRect(0, 0, 1000, 720);
  for (const [index, yaw] of [0, 90, 180, -54].entries()) {
    draw(yaw, index === 3 ? 18 : 5, 1);
    const scale = Math.min(500 / surface.width, 360 / surface.height);
    const w = surface.width * scale,
      h = surface.height * scale;
    const left = (index % 2) * 500,
      top = Math.floor(index / 2) * 360;
    ctx.drawImage(surface, 0, 0, 1, 1, left, top, 500, 360);
    ctx.drawImage(surface, left + (500 - w) / 2, top + (360 - h) / 2, w, h);
  }
  const rgba = ctx.getImageData(0, 0, 1000, 720).data;
  const chunks = [];
  for (let i = 0; i < rgba.length; i += 16384) chunks.push(String.fromCharCode(...rgba.subarray(i, i + 16384)));
  return btoa(chunks.join(''));
}

function Turntable({ model, loaded, capture }: { model: string; loaded: (ok: boolean) => void; capture: Capture }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [angle, change] = useState([-54, 15, 100]);
  const [error, fail] = useState(false);
  const paint = useRef<(() => void) | null>(null);
  const pose = useRef(angle);
  useEffect(() => {
    pose.current = angle;
    paint.current?.();
  }, [angle]);
  useEffect(() => {
    const surface = canvas.current!;
    let app: any,
      asset: any,
      cancel = false;
    const observer = new ResizeObserver(() => paint.current?.());
    const release = () => {
      observer.disconnect();
      paint.current = null;
      capture.current = null;
      asset?.dispose();
      app?.dispose();
      app = asset = null;
    };
    async function mount() {
      const path = '/vendor/egret/egret3d.mjs';
      const E = await import(/* @vite-ignore */ path);
      if (cancel) return;
      app = await E.createWorld3DApp(surface, { backend: 'webgl2', quality: 'high', dynamicResolution: false });
      if (cancel) return release();
      asset = await E.loadGltfFromUrl3D(model);
      if (cancel) return release();
      const draw = modelView(E, app, asset.scene);
      paint.current = () => {
        const [yaw, pitch, scale] = pose.current;
        try {
          draw(yaw, pitch, scale / 100);
        } catch {
          fail(true);
          loaded(false);
          release();
        }
      };
      capture.current = () => {
        try {
          return fourViews(surface, draw);
        } finally {
          paint.current?.();
        }
      };
      observer.observe(surface);
      paint.current();
      if (!cancel && app) loaded(true);
    }
    mount().catch(() => {
      release();
      if (!cancel) {
        fail(true);
        loaded(false);
      }
    });
    return () => {
      cancel = true;
      release();
    };
  }, [model, loaded, capture]);
  return (
    <div className="model-turntable">
      <canvas
        ref={canvas}
        aria-label="三维草稿，可拖动旋转"
        width={520}
        height={330}
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            const { movementX, movementY } = e;
            change(([a, b, z]) => [a - movementX * 0.6, Math.max(-85, Math.min(85, b + movementY * 0.5)), z]);
          }
        }}
      />
      {error ? (
        <p role="alert">无法显示模型。请检查 WebGL2，原模型已保留。</p>
      ) : (
        <div className="model-tools">
          {['正面', '侧面', '背面', '俯视'].map((label, i) => (
            <button
              key={label}
              type="button"
              className="btn-outline"
              onClick={() => change([[0, 90, 180, 0][i], i === 3 ? 82 : 5, 100])}
            >
              {label}
            </button>
          ))}
          <label>
            缩放{' '}
            <input
              type="range"
              min="65"
              max="215"
              value={angle[2]}
              onChange={e => change([angle[0], angle[1], +e.target.value])}
            />
          </label>
        </div>
      )}
    </div>
  );
}

export function ModelDesign({ project, slot, template, planner, onApply, onClose }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const live = useRef(false);
  const [prompt, describe] = useState(slot.prompt || slot.label || '');
  const [draft, update] = useState<Draft | null>(null);
  const [edit, revise] = useState('');
  const previous = useRef<Draft | null>(null);
  const [busy, wait] = useState('');
  const [error, report] = useState('');
  const [ready, loaded] = useState(false);
  const url =
    '/api/projects/' + encodeURIComponent(project) + '/slots/' + encodeURIComponent(slot.id) + '/model-design';
  const ticket = useRef('');
  const pending = useRef<AbortController | null>(null);
  const capture = useRef<Capture['current']>(null);
  async function request(action: string, token = '', change = '', views?: string) {
    const generation = action === 'preview' || action === 'refine';
    if (generation) pending.current = new AbortController();
    const reply = await fetch(url, {
      signal: generation ? pending.current?.signal : undefined,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        action === 'preview'
          ? { action, prompt }
          : action === 'refine'
            ? { action, token, prompt: change, views }
            : { action, token }
      )
    });
    const data = await reply.json();
    if (!reply.ok) throw new Error(data.error || '模型没有更新，请重试。');
    return data;
  }
  function discard(id: string) {
    if (id) void request('discard', id).catch(() => {});
  }
  useEffect(() => {
    live.current = true;
    const dialog = box.current!;
    dialog.showModal();
    // The stage's own message puts the address of a model in `url`, and so does a page that was loaded again.
    if ((slot.glbUrl || slot.url)?.includes('/assets/design-')) void reopen();
    return () => {
      live.current = false;
      pending.current?.abort();
      dialog.close();
      discard(ticket.current);
      if (previous.current) discard(previous.current.token);
    };
  }, [url]);
  // A model that was applied from here starts the panel when Wing kept its code; any other leaves it empty.
  async function reopen() {
    wait('open');
    try {
      const data = await request('open');
      if (!live.current) discard(data.token);
      else if (data.token) {
        ticket.current = data.token;
        describe(data.description);
        update({ ...data, applied: true });
      }
    } catch {
      // The slot keeps its model, and a new one can be made.
    } finally {
      if (live.current) wait('');
    }
  }
  async function restorePreview() {
    const prior = previous.current;
    if (!prior || busy) return;
    wait('restore');
    try {
      await request('restore', prior.token);
      if (!live.current) return;
    } catch {
      if (live.current) report('上一稿已过期或暂时无法取回，当前预览已保留。');
      return;
    } finally {
      if (live.current) wait('');
    }
    previous.current = null;
    discard(ticket.current);
    ticket.current = prior.token;
    loaded(false);
    report('');
    describe(prior.description);
    revise('');
    update(prior);
  }
  async function act(action: 'apply' | 'preview' | 'refine', withViews = false) {
    wait(action);
    report('');
    try {
      const change = edit.trim() || (withViews ? reviewRequest : '');
      const views = withViews ? capture.current?.() : undefined;
      if (withViews && !views) throw new Error('请等待模型载入后重试。');
      const data = await request(action, ticket.current, change, views);
      if (!live.current) {
        if (data.token) discard(data.token);
        return;
      }
      if (action === 'apply') {
        ticket.current = '';
        previous.current = null;
        onApply(data);
        return;
      }
      if (previous.current) discard(previous.current.token);
      previous.current = action === 'refine' ? draft : null;
      if (!previous.current) discard(ticket.current);
      ticket.current = data.token;
      loaded(false);
      const description = action === 'refine' ? prompt.trim() + '\n' + change : prompt.trim();
      describe(description);
      revise('');
      update({ ...data, description });
    } catch (e) {
      if (live.current) report(e instanceof Error ? e.message : '模型生成失败，原模型已保留。');
    } finally {
      pending.current = null;
      if (live.current) wait('');
    }
  }
  return (
    <dialog
      className="model-design"
      ref={box}
      aria-labelledby="model-design-heading"
      onCancel={e => {
        e.preventDefault();
        if (busy !== 'apply') onClose();
      }}
    >
      <h2 id="model-design-heading">Agent 建模 · {slot.label || slot.id}</h2>
      <p>
        所选模型根据名称和描述写一段建模代码，由 Wing
        在断网的隔离页面里运行，再把检查结果发回给它看一次，能看图的模型还会收到四视图。本机没有 Edge 或
        Chrome，或者代码做不成模型时，改用部件参数拼装。精修会发送当前草稿的代码或参数、最初的描述和之前的修改要求。返回的内容不可用时，会让同一个模型改正一次。确认前游戏保持原样。
      </p>
      {!draft && planner && (
        <p data-testid="model-planner">
          沿用工作室「搭建」设置 · {planner.model || '命令行默认模型'} · {planner.effort || '默认强度'}。
        </p>
      )}
      <label>
        造型与材质
        <textarea
          className="field-input"
          value={prompt}
          onChange={e => describe(e.target.value)}
          maxLength={4000}
          rows={3}
          disabled={!!busy}
        />
      </label>
      {draft && (
        <>
          <Turntable key={draft.token} model={draft.model} loaded={loaded} capture={capture} />
          <p>
            {draft.provider} ·{' '}
            {draft.requested && (
              <>
                请求 {draft.requested.model || '命令行默认模型'} · {draft.requested.effort || '默认强度'} ·{' '}
              </>
            )}
            {draft.modelStats && (
              <>
                {draft.modelStats.parts} 件 ·{' '}
                {draft.modelStats.lofts !== undefined && <>{draft.modelStats.lofts} 件曲面 · </>}
                {draft.modelStats.triangles.toLocaleString()} 个三角形
              </>
            )}
          </p>
          <p data-testid="model-route">
            {draft.applied
              ? '这是正在使用的模型，由代码建成。写下修改要求，会接着原来的代码改。'
              : draft.route === 'code'
                ? '这一稿由代码建成。'
                : draft.instead === 'browser'
                  ? '本机没有可用的 Edge 或 Chrome，这一稿用部件参数拼装。安装后重新生成，就能用代码建模。'
                  : draft.instead === 'code'
                    ? '写出的代码没能做成模型，这一稿改用部件参数拼装。'
                    : '这一稿用部件参数拼装。'}
          </p>
          {draft.corrected && <p data-testid="model-corrected">第一次返回的方案无效，这一稿由同一个模型改正。</p>}
          {!!draft.moved?.length && (
            <p data-testid="model-moved">
              {draft.moved.length} 个没有与主体相接的部件已移到相接处：{draft.moved.slice(0, 6).join('、')}
              {draft.moved.length > 6 ? ' 等' : ''}。需要悬浮的部件请加细支撑，或回到导播台用代码建模。
            </p>
          )}
          {draft.canRefine && (
            <div className="model-refine">
              <input
                className="field-input"
                aria-label="精修要求"
                placeholder="例如，只把灯塔的宝石改成琥珀色"
                value={edit}
                onChange={e => revise(e.target.value)}
                disabled={!!busy || draft.description !== prompt.trim()}
                maxLength={Math.max(0, 3999 - draft.description.length)}
              />
              <button
                type="button"
                className="btn-outline"
                disabled={!!busy || !edit.trim() || draft.description !== prompt.trim()}
                onClick={() => void act('refine')}
              >
                {busy === 'refine' ? '精修中…' : '局部精修'}
              </button>
              {draft.canSeeViews && (
                <button
                  type="button"
                  className="btn-outline"
                  disabled={
                    !!busy ||
                    !ready ||
                    draft.description !== prompt.trim() ||
                    draft.description.length + (edit.trim() || reviewRequest).length >= 4000
                  }
                  onClick={() => void act('refine', true)}
                >
                  按四视图精修
                </button>
              )}
              {previous.current && (
                <button type="button" className="btn-outline" disabled={!!busy} onClick={restorePreview}>
                  回到上一稿
                </button>
              )}
            </div>
          )}
          {draft.canRefine && draft.canSeeViews && (
            <p>
              点击「按四视图精修」会把模型的正面、侧面、背面和斜视图随代码或参数发给所选
              Codex。留空时自动检查轮廓、接缝和材质。
            </p>
          )}
        </>
      )}
      <p className="model-note">
        生成静态 GLB，无法继承旧模型的骨骼和动画。
        {slot.rig || slot.clips?.length ? '要保留动作，可回到导播台精修代码模型。' : ''}
        {template ? '应用后会创建个人副本。' : ''}
      </p>
      {draft && prompt.trim() !== draft.description && <p role="status">描述已改动，请重新生成预览后再应用。</p>}
      {error && (
        <p role="alert">
          {error}
          {draft && (
            <>
              {' '}
              仍显示上次预览。
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  report('');
                  revise('');
                  describe(draft.description);
                }}
              >
                保留此稿
              </button>
            </>
          )}
        </p>
      )}
      <footer>
        <button type="button" className="btn-outline" disabled={busy === 'apply'} onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className="btn-outline"
          disabled={!!busy || !prompt.trim()}
          onClick={() => void act('preview')}
        >
          {busy === 'preview' ? '建模中，可能需要几分钟…' : draft ? '重新生成' : '生成预览'}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={
            !!busy ||
            !draft ||
            draft.applied ||
            draft.description !== prompt.trim() ||
            !!edit.trim() ||
            !ready ||
            !!error
          }
          onClick={() => void act('apply')}
        >
          {busy === 'apply' ? '应用中…' : '应用此模型'}
        </button>
      </footer>
    </dialog>
  );
}
