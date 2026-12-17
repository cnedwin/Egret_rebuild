// SPDX-License-Identifier: Apache-2.0
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { directionFor } from '../server/rig-subject.mjs';
import { designRig, recognizeRig, type RigDraft, type RigKind } from './retro-rig-design';
import { RetroRehearsal, actionLabel } from './RetroRehearsal';
import './retro-rig-create.css';

const names: Record<RigKind, string> = { human: '人形', dragon: '西方龙', beast: '狼形四足兽', phoenix: '凤凰' };

type Choice = RigKind | 'auto';
type Mode = 'ai' | 'directed';
type Source = RigKind | Mode;
type Result =
  | { state: 'idle' | 'working' | 'cancelled' }
  | { state: 'failed'; message: string }
  | { state: 'image' | 'ready'; draft: RigDraft };

// The host form owns the destination and write lock. Only a draft the editor
// has actually displayed may reach that form. A preview never saves a project.
export function useRigDesign(
  projectId: string,
  projectKey: string,
  active: boolean,
  disabled: boolean,
  initialPrompt = ''
) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [choice, setChoice] = useState<Choice>('auto');
  const [rehearse, setRehearse] = useState(false);
  const [ai, setAI] = useState<Mode | false>(false);
  const [result, setResult] = useState<Result>({ state: 'idle' });
  const request = useRef<{ controller: AbortController; source: Source } | null>(null);
  const help = useId();
  const input = prompt.trim();
  const detected = input ? recognizeRig(input) : 'human';
  const kind = choice === 'auto' ? detected : choice;
  const available = !!detected && directionFor(input) === detected && kind === detected;
  const localDraft = !ai && (kind !== 'human' || input) ? kind : null;

  function abort() {
    request.current?.controller.abort();
    request.current = null;
  }
  function clear() {
    setRehearse(false);
    abort();
    setResult({ state: 'idle' });
  }
  async function prepare(source: Source, repaint?: RigDraft) {
    if (!active || request.current || ((source === 'ai' || source === 'directed') && !input)) return;
    const controller = new AbortController();
    request.current = { controller, source };
    setResult({ state: 'working' });
    try {
      const draft = repaint?.repaint
        ? await repaint.repaint(repaint.scale === 1 ? 1.5 : 1, controller.signal)
        : await designRig({ projectId, projectKey, prompt: input, kind: source, signal: controller.signal });
      if (!controller.signal.aborted) setResult({ state: 'image', draft });
    } catch (error) {
      if (!controller.signal.aborted)
        setResult({ state: 'failed', message: error instanceof Error ? error.message : String(error) });
    } finally {
      if (request.current?.controller === controller) request.current = null;
    }
  }

  // Only the built-in templates can run on a keystroke. The model requires
  // a fresh explicit request, including after editing a previous AI prompt.
  useLayoutEffect(() => {
    if (!active) {
      // Keep the chosen method when the user returns from an import, never its previous draft.
      clear();
      return;
    }
    if (!localDraft) return;
    const timer = window.setTimeout(() => void prepare(localDraft), 220);
    return () => window.clearTimeout(timer);
  }, [active, localDraft, prompt, choice, projectId, projectKey]);
  useLayoutEffect(() => abort, []);

  function sendAI(mode: Mode) {
    if (!input || disabled || request.current?.source === 'ai' || request.current?.source === 'directed') return;
    clear();
    setAI(mode);
    void prepare(mode);
  }

  const draft = 'draft' in result ? result.draft : null;
  const pending = result.state === 'working' || result.state === 'image';
  const human = !ai && kind === 'human';
  const body =
    human && (!input || result.state === 'ready')
      ? { baseRig: 'human' as const, prompt: input || undefined }
      : result.state === 'ready'
        ? { artwork: result.draft.artwork, prompt: input || result.draft.title }
        : null;
  const label = ai ? '确认创建角色' : kind ? '创建' + names[kind] + '骨架' : '请先选择骨架';
  const recognition = choice !== 'auto' ? '手动选择' : !input ? '默认骨架' : detected ? '自动识别' : '未识别';
  const notice =
    ai === 'ai'
      ? '自由精绘由 AI 从零绘制图层和动作，耗时较长。'
      : available
        ? detected === 'phoenix'
          ? 'AI 编导沿用凤凰骨架，定制羽翼、尾羽、配色和动作节奏。'
          : 'AI 编导沿用西方龙骨架，定制配色、振翅和动作节奏。'
        : kind
          ? '本地使用预设原画和动作。自由精绘可从零绘制新角色。'
          : '未识别角色类型，请手选骨架或改用 AI 自由精绘。';

  return {
    body,
    label,
    content: (
      <div className="rr-design">
        <label>
          角色描述 <small>{ai ? '必填' : choice === 'auto' ? '留空可直接创建默认人形' : '使用手选骨架'}</small>
          <textarea
            data-testid="retro-rig-description"
            aria-describedby={help}
            disabled={disabled}
            maxLength={1000}
            rows={2}
            value={prompt}
            onChange={e => {
              clear();
              if (ai === 'directed' && directionFor(e.target.value) !== detected) setAI('ai');
              setPrompt(e.target.value);
            }}
            placeholder="例如，一条有金色翼爪的西方火龙"
          />
        </label>
        <div className="rr-design-method" role="group" aria-label="角色设计方式">
          <button
            type="button"
            data-testid="retro-design-local"
            aria-pressed={!ai}
            disabled={disabled}
            onClick={() => {
              if (ai) {
                clear();
                setAI(false);
              }
            }}
          >
            本地骨架
          </button>
          {available && (
            <button
              type="button"
              data-testid="retro-design-directed"
              aria-pressed={ai === 'directed'}
              aria-describedby={help}
              disabled={disabled || (!!ai && pending)}
              onClick={() => sendAI('directed')}
            >
              {ai === 'directed' && draft ? '重新编导' : 'AI 编导'}
            </button>
          )}
          <button
            type="button"
            data-testid="retro-design-ai"
            aria-pressed={ai === 'ai'}
            aria-describedby={help}
            disabled={disabled || !input || (!!ai && pending)}
            onClick={() => sendAI('ai')}
          >
            {ai === 'ai' && draft ? '重新精绘' : 'AI 自由精绘'}
          </button>
          {!ai && (
            <select
              data-testid="retro-rig-kind"
              aria-label="本地骨架类型"
              disabled={disabled}
              value={choice}
              onChange={e => {
                clear();
                setChoice(e.target.value as Choice);
              }}
            >
              <option value="auto">自动识别</option>
              <option value="human">人形</option>
              <option value="dragon">西方龙</option>
              <option value="phoenix">凤凰 · 冰雪或火焰</option>
              <option value="beast">狼形四足兽</option>
            </select>
          )}
        </div>
        <small id={help}>
          {notice}
          {' 点击 AI 按钮只向所选模型发送角色描述。'}
        </small>
        <div data-testid="retro-design-status" role="status" aria-live="polite" className="rr-design-status">
          {!ai && (
            <strong>
              {recognition}
              {kind ? ' · ' + names[kind] : ''}
            </strong>
          )}
          {ai && result.state === 'idle' && '请点击 AI 按钮生成新的预览。'}
          {result.state === 'cancelled' && '已取消预览，项目未修改。'}
          {pending && (
            <>
              <progress aria-label="生成角色预览" />
              {ai ? 'AI 正在设计角色…' : '正在准备原画…'}
            </>
          )}
          {ai && result.state === 'ready' && (
            <strong>{ai === 'directed' ? 'AI 编导' : 'AI 自由精绘'} · 等待确认</strong>
          )}
          {result.state === 'failed' && <span className="rr-design-error">{result.message || '预览生成失败。'}</span>}
          {ai && pending && (
            <button
              type="button"
              data-testid="retro-design-cancel"
              onClick={() => {
                abort();
                setResult({ state: 'cancelled' });
              }}
            >
              取消
            </button>
          )}
          {result.state === 'failed' && (ai || localDraft) && (
            <button
              type="button"
              data-testid="retro-design-retry"
              disabled={disabled}
              onClick={() => {
                if (ai) sendAI(ai);
                else if (localDraft) void prepare(localDraft);
              }}
            >
              重试
            </button>
          )}
        </div>
        {draft && (
          <>
            <figure className="rr-design-preview">
              <img
                data-testid="retro-design-preview"
                src={draft.preview}
                alt={draft.title + '原画预览'}
                onLoad={() =>
                  setResult(old => (old.state === 'image' && old.draft === draft ? { state: 'ready', draft } : old))
                }
                onError={() =>
                  setResult(old =>
                    old.state === 'image' && old.draft === draft
                      ? { state: 'failed', message: '原画显示失败，请重试。' }
                      : old
                  )
                }
              />
              <figcaption>
                <strong>{draft.title}</strong>
                <span>
                  {draft.bones} 根骨骼 · {draft.clips.length} 个动作
                </span>
                <div className="rr-design-clips">
                  {draft.clips.map(clip => (
                    <span key={clip} title={clip}>
                      {actionLabel(clip)}
                    </span>
                  ))}
                </div>
                {draft.size && <span>{draft.size.join(' × ')} px · 原画可见区域</span>}
              </figcaption>
            </figure>
            {draft.review && (
              <div className="rr-motion-review" data-testid="retro-motion-review">
                <div>
                  AI 编排 · {draft.review.authored.map(actionLabel).join('、')}
                  {draft.review.supplied.length > 0 && (
                    <span>Wing 补齐 · {draft.review.supplied.map(actionLabel).join('、')}</span>
                  )}
                </div>
                {draft.review.adjustments.length > 0 && <div>本地校正 · {draft.review.adjustments.join('，')}</div>}
                {draft.review.warnings.map(note => (
                  <div key={note}>{note}</div>
                ))}
                {draft.review.spots.length > 0 && <div>有肢体大幅位移，请在动作预演里点击「检查关节」核对连接。</div>}
              </div>
            )}
            <div className="rr-art-actions">
              <button
                type="button"
                disabled={disabled || result.state !== 'ready'}
                data-testid="retro-design-rehearse"
                onClick={() => setRehearse(true)}
              >
                {draft.artwork.length ? '大图与动作预演' : '查看大图'}
              </button>
              {draft.repaint && (
                <button
                  type="button"
                  disabled={disabled || result.state !== 'ready'}
                  data-testid="retro-design-resolution"
                  title="本地重新绘制相同设计，不会再次请求模型"
                  onClick={() => void prepare(ai || kind!, draft)}
                >
                  {draft.scale === 1 ? '移动端 · 切换高清' : '高清 · 切换移动端'}
                </button>
              )}
            </div>
            {rehearse && (
              <RetroRehearsal
                projectId={projectId}
                projectKey={projectKey}
                draft={draft}
                close={() => setRehearse(false)}
              />
            )}
          </>
        )}
      </div>
    )
  };
}
