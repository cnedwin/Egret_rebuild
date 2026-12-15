// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Suggestion = { summary: string; patch: Record<string, any> };
const options = {
  widget: ['AI 换设计', '例如，换成敦煌配色，提高按钮文字对比度', '选中控件的文字、尺寸和配色'],
  source: ['AI 改选区', '例如，解释这段代码，或将速度改为按秒计算', '当前文件名和选中的代码'],
  pose: ['AI 调姿势', '例如，抬高手腕，向前旋转 15 度', '选中的动作、骨骼和当前帧数值']
};

export function RetroAssistant({
  kind,
  selection,
  context,
  previewPatch,
  onApply,
  disabled = false
}: {
  kind: keyof typeof options;
  selection: Record<string, unknown>;
  context?: Record<string, unknown>;
  previewPatch?: (patch: Record<string, any> | null) => void;
  onApply: (patch: Record<string, any>) => void;
  disabled?: boolean;
}) {
  const [title, example, scope] = options[kind];
  const [open, show] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [pending, wait] = useState(false);
  const [error, fail] = useState('');
  const [answer, setAnswer] = useState<Suggestion | null>(null);
  const [enabled, enable] = useState<string[]>([]);
  const [image, picture] = useState('');
  const [previewing, preview] = useState(false);
  const labels: Record<string, string> = {
    tree: '周围控件与位置',
    style: '场景配色',
    picture: '控件画面',
    chain: '父子骨骼链',
    nearby: '相邻关键帧',
    around: '上下文代码',
    types: '类型与参数',
    issues: '文件诊断'
  };
  const controller = useRef<AbortController | null>(null);
  const sent = useRef('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function resetAnswer() {
    if (previewing) previewPatch?.(null);
    preview(false);
    setAnswer(null);
  }
  function close() {
    controller.current?.abort();
    resetAnswer();
    enable([]);
    picture('');
    show(false);
    wait(false);
    fail('');
    setAnswer(null);
  }
  async function toggle(key: string, checked: boolean) {
    resetAnswer();
    fail('');
    if (!checked) {
      enable(prev => prev.filter(k => k !== key));
      if (key === 'picture') picture('');
      return;
    }
    if (key === 'picture') {
      wait(true);
      const request = new AbortController();
      controller.current = request;
      try {
        const capture = context?.picture;
        if (typeof capture !== 'function') throw Error();
        const result = await capture();
        if (request.signal.aborted) return;
        picture(result);
      } catch {
        if (!request.signal.aborted) fail('暂时无法读取选中控件的画面。');
        return;
      } finally {
        if (!request.signal.aborted) wait(false);
      }
    }
    enable(prev => [...prev, key]);
  }
  async function ask() {
    resetAnswer();
    const included = Object.fromEntries(enabled.map(key => [key, key === 'picture' ? image : context?.[key]]));
    const request = new AbortController();
    controller.current = request;
    sent.current = JSON.stringify(selection);
    wait(true);
    fail('');
    setAnswer(null);
    try {
      const response = await fetch('/api/retro-advice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, selection, prompt, ...(enabled.length ? { context: included } : {}) }),
        signal: request.signal
      });
      const result = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) throw Error(result.error || '暂时无法获取建议');
      setAnswer(result);
    } catch (e) {
      if (!request.signal.aborted) fail(e instanceof Error ? e.message : '请求失败');
    } finally {
      if (!request.signal.aborted) wait(false);
    }
  }
  const changed = sent.current !== JSON.stringify(selection);
  return (
    <>
      <button
        type="button"
        className="retro-assist"
        data-testid={'retro-ai-' + kind}
        disabled={disabled}
        onClick={() => show(true)}
        title={disabled && kind === 'source' ? '请先选中一段代码' : title}
      >
        ✧ {title}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className={'retro-advice' + (kind === 'pose' ? ' rs-pose-advice' : '')}
            aria-label={title}
            onCancel={close}
          >
            <h3>{title}</h3>
            <p>发送范围为{scope}、你的要求和勾选的参考内容。接受后仍可撤销。</p>
            <details className="rs-scope">
              <summary>检查发送范围 · {enabled.length} 项额外参考</summary>
              <pre>{JSON.stringify(selection, null, 2)}</pre>
              {Object.entries(context ?? {})
                .filter(([, value]) => !!value)
                .map(([key, value]) => (
                  <div key={key}>
                    <label>
                      <input
                        type="checkbox"
                        disabled={pending}
                        checked={enabled.includes(key)}
                        onChange={e => void toggle(key, e.target.checked)}
                      />{' '}
                      {labels[key] ?? key}
                    </label>
                    {enabled.includes(key) &&
                      (key === 'picture' ? (
                        <img alt="待发送的局部画面" src={image} />
                      ) : (
                        <pre>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
                      ))}
                  </div>
                ))}
            </details>
            <textarea
              autoFocus
              aria-label="调整要求"
              maxLength={1600}
              value={prompt}
              disabled={pending}
              placeholder={example}
              onChange={e => {
                setPrompt(e.target.value);
                resetAnswer();
              }}
            />
            {error && <p role="alert">{error}</p>}
            {answer && (
              <section>
                <p>{answer.summary}</p>
                {!changed && kind === 'widget' && (
                  <div className="rs-examples">
                    {[selection, { ...selection, ...answer.patch }].map((style: any, i) => (
                      <div key={i}>
                        <small>{i ? '建议样式' : '原样式'}</small>
                        <div
                          style={{
                            color: style.color,
                            backgroundColor: style.backgroundColor || '#18232c',
                            borderColor: style.accentColor,
                            borderRadius: style.radius,
                            fontSize: Math.min(style.fontSize || 16, 32)
                          }}
                        >
                          {style.text || '示例'}
                          {style.bodyText && <p>{style.bodyText}</p>}
                          {style.buttonText && <b style={{ color: style.accentColor }}>{style.buttonText}</b>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!changed && !!previewPatch && (
                  <button
                    type="button"
                    aria-pressed={previewing}
                    onClick={() => {
                      previewPatch(previewing ? null : answer.patch);
                      preview(!previewing);
                    }}
                  >
                    {previewing ? '查看原姿势' : '试放建议姿势'}
                  </button>
                )}
                {kind === 'source' && !!Object.keys(answer.patch).length && (
                  <>
                    <small>原选区</small>
                    <pre>{String(selection.code)}</pre>
                    <small>替换为</small>
                  </>
                )}
                {changed ? (
                  <p role="alert">选择已变化，请重新获取建议。</p>
                ) : (
                  Object.entries(answer.patch).map(([key, value]) => (
                    <pre key={key}>
                      {key === 'replacement' ? (
                        value || '（删除所选代码）'
                      ) : (
                        <>
                          {key} {String(selection[key] ?? '默认')} → {String(value)}
                          {/^(backgroundColor|accentColor|color)$/.test(key) && (
                            <i style={{ backgroundColor: value }} />
                          )}
                        </>
                      )}
                    </pre>
                  ))
                )}
              </section>
            )}
            <footer>
              <button type="button" onClick={close}>
                {pending ? '停止等待' : '取消'}
              </button>
              <button type="button" disabled={pending || !prompt.trim() || disabled} onClick={ask}>
                {pending ? '生成中…' : answer ? '换一版' : '获取建议'}
              </button>
              {answer && Object.keys(answer.patch).length > 0 && (
                <button
                  type="button"
                  className="retro-primary"
                  disabled={changed || disabled}
                  onClick={() => {
                    dialog.current?.close();
                    onApply(answer.patch);
                    setPrompt('');
                    close();
                  }}
                >
                  应用到草稿
                </button>
              )}
            </footer>
          </dialog>,
          document.body
        )}
    </>
  );
}
