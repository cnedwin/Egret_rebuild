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
  clips?: string[];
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
    animated?: boolean;
    rigBody?: string;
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
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const rotate = (x: number, y: number) => change(([a, b, z]) => [a + x, Math.max(-85, Math.min(85, b + y)), z]);
  const reset = () => change([-54, 15, 100]);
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
    let snapshot: Capture['current'] = null;
    const release = () => {
      observer.disconnect();
      paint.current = null;
      if (capture.current === snapshot) capture.current = null;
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
      snapshot = () => {
        try {
          return fourViews(surface, draw);
        } finally {
          paint.current?.();
        }
      };
      capture.current = snapshot;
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
        aria-label="三维草稿。拖动或按方向键旋转，按 Home 复位"
        width={520}
        height={330}
        tabIndex={0}
        onKeyDown={e => {
          if (e.altKey || e.metaKey || e.ctrlKey) return;
          switch (e.key) {
            case 'ArrowLeft':
              rotate(-15, 0);
              break;
            case 'ArrowRight':
              rotate(15, 0);
              break;
            case 'ArrowUp':
              rotate(0, 10);
              break;
            case 'ArrowDown':
              rotate(0, -10);
              break;
            case 'Home':
              reset();
              break;
            default:
              return;
          }
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onLostPointerCapture={e => {
          if (drag.current?.id === e.pointerId) drag.current = null;
        }}
        onPointerMove={e => {
          const previous = drag.current;
          if (previous?.id === e.pointerId && e.currentTarget.hasPointerCapture(e.pointerId)) {
            rotate((previous.x - e.clientX) * 0.6, (e.clientY - previous.y) * 0.5);
            previous.x = e.clientX;
            previous.y = e.clientY;
          }
        }}
      />
      {error ? (
        <p role="alert">无法显示模型。请检查 WebGL2，原模型已保留。</p>
      ) : (
        <div className="model-tools">
          <div className="model-directions" role="group" aria-label="查看角度">
            {['正面', '侧面', '背面', '俯视'].map((label, i) => (
              <button
                key={label}
                type="button"
                className="btn-outline"
                aria-pressed={angle[0] === [0, 90, 180, 0][i] && angle[1] === (i === 3 ? 82 : 5)}
                onClick={() => change([[0, 90, 180, 0][i], i === 3 ? 82 : 5, angle[2]])}
              >
                {label}
              </button>
            ))}
            <button type="button" className="btn-outline" onClick={reset} title="恢复初始角度和缩放">
              复位
            </button>
          </div>
          <label>
            缩放{' '}
            <input
              type="range"
              min="65"
              max="215"
              value={angle[2]}
              onChange={e => change([angle[0], angle[1], +e.target.value])}
            />
            <output>{angle[2]}%</output>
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
  const refinement = useRef<HTMLInputElement>(null);
  const previous = useRef<Draft | null>(null);
  const [busy, wait] = useState('');
  const [error, report] = useState('');
  const [ready, loaded] = useState(false);
  const generating = busy === 'preview' || busy === 'refine';
  const changed = !!draft && draft.description !== prompt.trim();
  const originalMotion = slot.rig || slot.rigBody || slot.animated || slot.clips?.length;
  const [stopped, markStopped] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [draft]);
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
    if (generation && pending.current?.signal.aborted) {
      if (data.token) discard(data.token);
      throw new DOMException('已取消', 'AbortError');
    }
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
    markStopped(false);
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
    if (busy) return;
    markStopped(false);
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
        if (previous.current) discard(previous.current.token);
        ticket.current = '';
        previous.current = null;
        onApply(data);
        return;
      }
      if (previous.current) discard(previous.current.token);
      previous.current = draft;
      if (!previous.current) discard(ticket.current);
      ticket.current = data.token;
      loaded(false);
      const description = action === 'refine' ? prompt.trim() + '\n' + change : prompt.trim();
      describe(description);
      revise('');
      update({ ...data, description });
    } catch (e) {
      if (live.current && pending.current?.signal.aborted) markStopped(true);
      else if (live.current) report(e instanceof Error ? e.message : '模型生成失败，原模型已保留。');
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
      <header className="model-heading">
        <h2 id="model-design-heading">Agent 建模 · {slot.label || slot.id}</h2>
        <span className="model-phase" role="status">
          {busy === 'open'
            ? '读取中'
            : generating
              ? '生成中'
              : !draft
                ? '描述模型'
                : draft.applied
                  ? '使用中'
                  : '待确认'}
        </span>
      </header>
      <div ref={scroll} className={draft ? 'model-body has-model' : 'model-body'}>
        {draft && (
          <div className="model-stage">
            <Turntable key={draft.token} model={draft.model} loaded={loaded} capture={capture} />
            <p className="model-stats">
              {draft.provider && (
                <>
                  {draft.provider}
                  {(draft.requested || draft.modelStats) && ' · '}
                </>
              )}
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

            <div className="model-caption">
              <span>拖动或用方向键旋转</span>
              {draft.canRefine && !changed && (
                <button
                  type="button"
                  className="model-text-link model-jump"
                  disabled={!!busy}
                  onClick={() => {
                    refinement.current?.focus();
                    refinement.current?.scrollIntoView({ block: 'center' });
                  }}
                >
                  去精修
                </button>
              )}
              {previous.current && (
                <button type="button" className="model-text-link" disabled={!!busy} onClick={restorePreview}>
                  回到上一稿
                </button>
              )}
            </div>
          </div>
        )}
        <div className="model-inspector">
          {!draft && <p className="model-lead">先生成预览，再旋转查看和精修。应用前不会改动游戏。</p>}
          {!draft && planner && (
            <p data-testid="model-planner">
              沿用工作室「搭建」设置 · {planner.model || '命令行默认模型'} · {planner.effort || '默认强度'}。
            </p>
          )}
          <label>
            <span className="model-label">
              造型与材质 <span>{prompt.length} / 4000</span>
            </span>
            <textarea
              className="field-input"
              placeholder="例如，青铜飞鱼，尾鳍像两片展开的银杏叶"
              value={prompt}
              onChange={e => describe(e.target.value)}
              maxLength={4000}
              rows={draft ? 3 : 4}
              disabled={!!busy}
            />
          </label>

          {changed && draft && (
            <p role="status" className="model-hint">
              描述已改动，重新生成后才能应用。
              <button
                type="button"
                className="model-text-link"
                disabled={!!busy}
                onClick={() => describe(draft.description)}
              >
                恢复原描述
              </button>
            </p>
          )}
          {draft && (
            <>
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
                  <label htmlFor="model-refine-request">精修这一稿</label>
                  <input
                    ref={refinement}
                    id="model-refine-request"
                    className="field-input"
                    aria-label="精修要求"
                    placeholder="例如，只把灯塔的宝石改成琥珀色"
                    value={edit}
                    onChange={e => revise(e.target.value)}
                    disabled={!!busy || changed}
                    maxLength={Math.max(0, 3999 - draft.description.length)}
                  />
                  <div className="model-revise-actions">
                    <button
                      type="button"
                      className="btn-outline"
                      disabled={!!busy || !edit.trim() || changed}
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
                          changed ||
                          draft.description.length + (edit.trim() || reviewRequest).length >= 4000
                        }
                        onClick={() => void act('refine', true)}
                      >
                        按四视图精修
                      </button>
                    )}
                  </div>
                  {edit.trim() && !busy && (
                    <button type="button" className="model-text-link" onClick={() => revise('')}>
                      清空精修要求
                    </button>
                  )}
                </div>
              )}

              {draft.canRefine && draft.canSeeViews && (
                <p>按四视图精修会把正面、侧面、背面和斜视图交给所选 Codex。留空时自动检查轮廓、接缝和材质。</p>
              )}
              {draft.canRefine && draft.description.length >= 3999 && (
                <p className="model-hint">描述已满。缩短描述并重新生成后，可继续精修。</p>
              )}
            </>
          )}
          <p className="model-note">
            {draft
              ? draft.clips?.length
                ? `含 ${draft.clips.length} 个动作（预览为静止姿态）：${draft.clips.join('、')}。`
                : '这一稿是静态 GLB。'
              : '生成 GLB 模型。'}
            {!draft && template ? '应用时会创建个人副本。' : ''}
          </p>
          <details className="model-about">
            <summary>生成方式和发送的内容</summary>
            <p>
              所选 AI 按名称和描述写建模代码，Wing 在断网的隔离页面运行，将检查结果和可用的四视图交给 AI
              复查。浏览器不可用或代码制作失败时，会改用部件参数拼装。精修会发送当前草稿的代码或参数、原描述和之前的修改要求。回答无效时会请同一个模型再改一次。
            </p>
          </details>
        </div>
      </div>
      {generating && (
        <p className="model-feedback" role="status">
          可能需要几分钟。停止后会保留当前输入和已有预览。
        </p>
      )}
      {stopped && (
        <p className="model-feedback" role="status">
          已停止生成，游戏未改动。
        </p>
      )}
      {error && (
        <p className="model-error" role="alert">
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

      {draft && !draft.applied && (originalMotion || template) && (
        <p className="model-feedback model-note">
          {originalMotion ? '替换不会继承原模型的骨骼和动作。' : ''}
          {template ? '应用时会创建个人副本。' : ''}
        </p>
      )}
      <footer>
        {generating ? (
          <button type="button" className="btn-outline" onClick={() => pending.current?.abort()}>
            停止生成
          </button>
        ) : (
          <button type="button" className="btn-outline" disabled={busy === 'apply'} onClick={onClose}>
            取消
          </button>
        )}
        <span className="model-spacer" />
        <button
          type="button"
          className="btn-outline"
          disabled={!!busy || !prompt.trim() || (!!draft && !!edit.trim())}
          onClick={() => void act('preview')}
        >
          {busy === 'preview' ? '建模中…' : draft ? '重新生成' : '生成预览'}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={!!busy || !draft || draft.applied || changed || !!edit.trim() || !ready || !!error}
          onClick={() => void act('apply')}
        >
          {busy === 'apply' ? '应用中…' : '应用此模型'}
        </button>
      </footer>
    </dialog>
  );
}
